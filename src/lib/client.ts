'use client';
// Client-side helpers: server clock sync, polling, ticking, audio.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Settings } from './types';
import { renderPreset, type SoundSpec } from './sounds';

// ---------------------------------------------------------------- Server clock
let clockOffset = 0;
let bestRtt = Infinity;

function updateClock(serverNow: number, t0: number, t1: number) {
  const rtt = t1 - t0;
  bestRtt += 2; // slowly forget, so drift gets corrected
  if (rtt <= bestRtt) {
    bestRtt = rtt;
    clockOffset = serverNow - (t0 + t1) / 2;
  }
}

export const serverNow = () => Date.now() + clockOffset;

// ---------------------------------------------------------------- Polling
export interface PollOptions {
  interval: number;
  /** Force a full (non-rev) fetch this often, in ms. */
  fullEvery?: number;
  enabled?: boolean;
}

/**
 * Polls `buildUrl(rev)`; when the response has `unchanged: true`, keeps previous data.
 * The returned `setData` lets callers apply a fresh response (e.g. after a POST) immediately.
 */
export function usePoll<T extends { rev?: number; serverNow?: number; unchanged?: boolean }>(
  buildUrl: (rev: number | null) => string,
  { interval, fullEvery, enabled = true }: PollOptions,
) {
  const [data, setDataState] = useState<T | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [online, setOnline] = useState(true);
  const revRef = useRef<number | null>(null);
  const lastFull = useRef(0);
  const buildRef = useRef(buildUrl);
  buildRef.current = buildUrl;
  const kick = useRef<() => void>(() => {});

  const manualAt = useRef(0);
  const setData = useCallback((d: T) => {
    if (typeof d.rev === 'number') revRef.current = d.rev;
    manualAt.current = Date.now();
    setDataState(d);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let failures = 0;

    const tick = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      const full = fullEvery !== undefined && Date.now() - lastFull.current > fullEvery;
      const url = buildRef.current(full ? null : revRef.current);
      const t0 = Date.now();
      try {
        const res = await fetch(url, { cache: 'no-store' });
        const t1 = Date.now();
        const json = (await res.json()) as T;
        if (typeof json.serverNow === 'number') updateClock(json.serverNow, t0, t1);
        if (!stopped) {
          setStatus(res.status);
          if (full) lastFull.current = Date.now();
          // Ignore a stale in-flight poll that lands right after a fresher POST response.
          const stale =
            typeof json.rev === 'number' && revRef.current !== null && json.rev < revRef.current && Date.now() - manualAt.current < 5000;
          if (!json.unchanged && !stale) {
            if (typeof json.rev === 'number') revRef.current = json.rev;
            setDataState(json);
          }
          failures = 0;
          setOnline(true);
        }
      } catch {
        failures++;
        if (failures >= 2 && !stopped) setOnline(false);
      } finally {
        inFlight = false;
        if (!stopped) timer = setTimeout(tick, document.hidden ? interval * 4 : interval);
      }
    };
    kick.current = () => {
      if (timer) clearTimeout(timer);
      void tick();
    };
    const onVis = () => {
      if (!document.hidden) kick.current();
    };
    document.addEventListener('visibilitychange', onVis);
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [interval, fullEvery, enabled]);

  const refresh = useCallback(() => {
    revRef.current = null;
    kick.current();
  }, []);

  return { data, setData, status, online, refresh };
}

// ---------------------------------------------------------------- Ticking
/** Re-renders every `ms` and returns the current server time. */
export function useNow(ms = 200): number {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return serverNow();
}

// ---------------------------------------------------------------- Audio
let ctx: AudioContext | null = null;

export function unlockAudio(): boolean {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return true;
  } catch {
    return false;
  }
}

export const audioReady = () => !!ctx && ctx.state === 'running';

// ---------------------------------------------------------------- Time's-up sound
const customBuffers = new Map<string, Promise<AudioBuffer | null>>();

function loadCustom(id: string): Promise<AudioBuffer | null> {
  let p = customBuffers.get(id);
  if (!p) {
    p = (async () => {
      try {
        if (!ctx) ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
        const res = await fetch(`/api/sound/${id}`);
        if (!res.ok) return null;
        return await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {
        return null;
      }
    })();
    customBuffers.set(id, p);
  }
  return p;
}

export function soundSpec(settings: Settings): SoundSpec {
  return { sound: settings.sound, volume: settings.soundVolume, customId: settings.customSound?.id ?? null };
}

/** Plays the configured time's-up sound (falls back to the bell if a custom file can't be played). */
export async function playTimeUp(spec: SoundSpec) {
  if (!unlockAudio() || !ctx) return;
  const c = ctx;
  if (spec.sound === 'custom' && spec.customId) {
    const buf = await loadCustom(spec.customId);
    if (buf) {
      const src = c.createBufferSource();
      src.buffer = buf;
      const g = c.createGain();
      g.gain.value = Math.max(0, Math.min(1, spec.volume)) * 1.4;
      src.connect(g);
      g.connect(c.destination);
      src.start();
      return;
    }
  }
  renderPreset(c, spec.sound === 'custom' ? 'bell' : spec.sound, spec.volume, c.currentTime + 0.02);
}

/** Decode an uploaded sound ahead of time so it plays instantly at 0:00. */
export function useSoundPreload(spec: SoundSpec) {
  useEffect(() => {
    if (spec.sound === 'custom' && spec.customId) void loadCustom(spec.customId);
  }, [spec.sound, spec.customId]);
}

/** Plays the time's-up sound once when the running timer crosses zero. */
export function useBuzzer(key: string, remainingMs: number, running: boolean, enabled: boolean, spec: SoundSpec) {
  const prev = useRef<{ key: string; rem: number } | null>(null);
  useSoundPreload(spec);
  useEffect(() => {
    const p = prev.current;
    if (enabled && running && p && p.key === key && p.rem > 0 && remainingMs <= 0) void playTimeUp(spec);
    prev.current = { key, rem: remainingMs };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, remainingMs, running, enabled]);
}

// ---------------------------------------------------------------- Local storage
export function lsGet<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function lsSet(key: string, value: unknown) {
  try {
    if (value === undefined || value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/** Keep the phone screen awake while `active` (judges during a debate). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const l = await (navigator as unknown as { wakeLock: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock.request('screen');
        if (cancelled) void l.release();
        else lock = l;
      } catch {
        /* not allowed (e.g. low battery) – ignore */
      }
    };
    void request();
    const onVis = () => {
      if (!document.hidden) void request();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release();
    };
  }, [active]);
}
