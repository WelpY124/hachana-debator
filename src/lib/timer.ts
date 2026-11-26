import type { LiveState, Settings, TimerState } from './types';

export function timerRemaining(t: TimerState, now: number): number {
  if (!t.running || t.startedAt == null) return Math.max(0, t.remainingMs);
  return Math.max(0, t.remainingMs - (now - t.startedAt));
}

export function stageDurationMs(settings: Settings, index: number): number {
  return (settings.stages[index]?.durationSec ?? 0) * 1000;
}

export type TimerLevel = 'normal' | 'warning' | 'over';

export function timerLevel(remainingMs: number, settings: Settings): TimerLevel {
  if (remainingMs <= 0) return 'over';
  if (remainingMs <= settings.warningSec * 1000) return 'warning';
  return 'normal';
}

export function freshTimer(settings: Settings, index: number, running: boolean, now: number): TimerState {
  return { running, startedAt: running ? now : null, remainingMs: stageDurationMs(settings, index) };
}

export function pauseTimer(t: TimerState, now: number): TimerState {
  return { running: false, startedAt: null, remainingMs: timerRemaining(t, now) };
}

export function startTimer(t: TimerState, now: number): TimerState {
  if (t.running) return t;
  return { running: true, startedAt: now, remainingMs: t.remainingMs };
}

export function adjustTimer(t: TimerState, deltaMs: number, now: number): TimerState {
  if (t.running && t.startedAt != null) {
    // Rebase so overtime doesn't eat added time.
    const rem = Math.max(0, timerRemaining(t, now) + deltaMs);
    return { running: true, startedAt: now, remainingMs: rem };
  }
  return { ...t, remainingMs: Math.max(0, t.remainingMs + deltaMs) };
}

export function goToStage(live: LiveState, settings: Settings, index: number, now: number, autoStart: boolean): LiveState {
  const i = Math.max(0, Math.min(settings.stages.length - 1, index));
  return { ...live, stageIndex: i, timer: freshTimer(settings, i, autoStart, now) };
}
