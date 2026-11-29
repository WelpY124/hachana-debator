'use client';
// Client-side helpers: server clock sync, polling, ticking, audio.

import { useCallback, useEffect, useRef, useState } from 'react';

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

/**
 * Soft "time's up" chime: three rising bell-like notes (C5 → E5 → G5) and a held C6.
 * Sine tones with a gentle attack and long natural decay, plus a quiet upper partial
 * for a bell colour, so it's clearly audible in a hall without being harsh.
 */
export function playBuzzer() {
  if (!unlockAudio() || !ctx) return;
  const c = ctx;
  const t0 = c.currentTime + 0.02;
  const master = c.createGain();
  master.gain.value = 0.9;
  const comp = c.createDynamicsCompressor();
  master.connect(comp);
  comp.connect(c.destination);

  const bell = (freq: number, at: number, dur: number, level: number) => {
    const partials: [number, number][] = [
      [1, 1],
      [2, 0.25],
      [3.01, 0.08],
    ];
    for (const [mult, amp] of partials) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const g = c.createGain();
      const peak = level * amp;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur / mult ** 0.5);
      o.connect(g);
      g.connect(master);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  };
  bell(523.25, t0, 1.1, 0.32);
  bell(659.25, t0 + 0.18, 1.1, 0.32);
  bell(783.99, t0 + 0.36, 1.2, 0.32);
  bell(1046.5, t0 + 0.6, 2.0, 0.28);
}

/** Plays the buzzer once when the running timer crosses zero. */
export function useBuzzer(key: string, remainingMs: number, running: boolean, enabled: boolean) {
  const prev = useRef<{ key: string; rem: number } | null>(null);
  useEffect(() => {
    const p = prev.current;
    if (enabled && running && p && p.key === key && p.rem > 0 && remainingMs <= 0) playBuzzer();
    prev.current = { key, rem: remainingMs };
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
