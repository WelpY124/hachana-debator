'use client';

import { useLayoutEffect, useRef } from 'react';
import type { LiveState, PublicState, Settings, StageOwner, Team } from '@/lib/types';
import { timerLevel, timerRemaining, stageDurationMs, type TimerLevel } from '@/lib/timer';
import { t } from '@/lib/strings';

export function teamOf(state: Pick<PublicState, 'teams'>, id: string | null | undefined): Team | null {
  if (!id) return null;
  return state.teams.find((x) => x.id === id) ?? null;
}

export interface TimerInfo {
  remaining: number;
  duration: number;
  level: TimerLevel;
  running: boolean;
  stageIndex: number;
  stageName: string;
  owner: StageOwner;
  /** Unique per stage run, for buzzer edge detection. */
  key: string;
}

export function timerInfo(live: LiveState, settings: Settings, now: number): TimerInfo {
  const stage = settings.stages[live.stageIndex];
  const remaining = timerRemaining(live.timer, now);
  return {
    remaining,
    duration: stageDurationMs(settings, live.stageIndex),
    level: timerLevel(remaining, settings),
    running: live.timer.running,
    stageIndex: live.stageIndex,
    stageName: stage?.name ?? '',
    owner: stage?.owner ?? 'none',
    key: `${live.matchId}:${live.stageIndex}`,
  };
}

/** Human label for who speaks in a stage. */
export function ownerLabel(owner: StageOwner, settings: Settings, forTeam: Team | null, againstTeam: Team | null): string {
  switch (owner) {
    case 'for':
      return forTeam ? `${forTeam.name} (${settings.forLabel})` : settings.forLabel;
    case 'against':
      return againstTeam ? `${againstTeam.name} (${settings.againstLabel})` : settings.againstLabel;
    case 'both':
      return t.owner.both;
    default:
      return t.owner.none;
  }
}

export function ownerShort(owner: StageOwner, settings: Settings): string {
  if (owner === 'for') return settings.forLabel;
  if (owner === 'against') return settings.againstLabel;
  if (owner === 'both') return t.owner.both;
  return t.owner.none;
}

export function Swatch({ color }: { color?: string }) {
  return <span className="swatch" style={{ background: color ?? '#666' }} />;
}

export function Toast({ msg, bad, onDone }: { msg: string; bad?: boolean; onDone: () => void }) {
  return (
    <div className={`toast${bad ? ' bad' : ''}`} onClick={onDone} role="status">
      {msg}
    </div>
  );
}

export function formatTime(ms: number) {
  return new Date(ms).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Black or white text, whichever reads better on the given background colour. */
export function onColor(hex: string | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.35 ? '#111' : '#fff';
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3 className="grow">{title}</h3>
          <button className="ghost small" onClick={onClose} aria-label={t.common.close}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]) {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/**
 * Darken a colour just enough that white text reads well on it (used for full-bleed
 * "slide" backgrounds). Saturated dark colours come back unchanged.
 */
export function deepen(hex: string | undefined, maxLum = 0.13): string {
  const rgb = hexToRgb(hex ?? '');
  if (!rgb) return '#1d2433';
  let [r, g, b] = rgb;
  for (let i = 0; i < 30 && luminance([r, g, b]) > maxLum; i++) {
    r *= 0.92;
    g *= 0.92;
    b *= 0.92;
  }
  const h = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/**
 * Text that shrinks (between `max` and `min` em) until it fits its box, so long topics
 * never get clipped. The element needs a bounded height (e.g. max-height in CSS).
 */
export function FitText({
  text,
  className,
  max,
  min,
  title,
}: {
  text: string;
  className?: string;
  max: number;
  min: number;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      let size = max;
      el.style.fontSize = `${size}em`;
      // Glyphs can poke slightly outside the line box, so allow a small, size-relative tolerance.
      const overflows = () => {
        const tol = parseFloat(getComputedStyle(el).fontSize) * 0.25;
        return el.scrollHeight > el.clientHeight + tol || el.scrollWidth > el.clientWidth + 2;
      };
      for (let i = 0; i < 60 && size > min && overflows(); i++) {
        size = Math.max(min, size * 0.94);
        el.style.fontSize = `${size}em`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (el.parentElement) ro.observe(el.parentElement);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [text, max, min]);
  return (
    <div ref={ref} className={className} title={title}>
      {text}
    </div>
  );
}
