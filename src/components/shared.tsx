'use client';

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
