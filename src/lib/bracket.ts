// Bracket engine: single elimination, any team count (byes), optional 3rd-place match.
// The bracket is *derived* from seeding + results, never stored, so edits and rollbacks stay consistent.

import type { EventState, PublicState, Team } from './types';
import { shuffle } from './util';

export type MatchStatus = 'waiting' | 'ready' | 'decided' | 'bye' | 'empty';

export interface MatchView {
  id: string;
  kind: 'main' | 'third';
  round: number; // for 'third' this equals the final's round
  index: number;
  teamA: string | null;
  teamB: string | null;
  status: MatchStatus;
  winnerId: string | null;
  loserId: string | null;
  /** Source matches (for later rounds). */
  srcA: string | null;
  srcB: string | null;
  /** The match the winner moves on to. */
  next: string | null;
}

export interface Bracket {
  size: number;
  roundCount: number;
  rounds: MatchView[][];
  third: MatchView | null;
  byId: Record<string, MatchView>;
  /** Natural play order (round by round, 3rd place before the final). */
  order: MatchView[];
  championId: string | null;
}

export function bracketSize(teamCount: number): number {
  let p = 2;
  while (p < teamCount) p *= 2;
  return p;
}

export const matchId = (round: number, index: number) => `r${round}m${index}`;
export const THIRD_ID = 'third';

const resolved = (m: MatchView) => m.status === 'decided' || m.status === 'bye' || m.status === 'empty';

type StateLike = Pick<EventState | PublicState, 'teams' | 'seeding' | 'results' | 'settings'>;

export function buildBracket(state: StateLike): Bracket {
  const teamIds = new Set(state.teams.map((t) => t.id));
  const size = bracketSize(Math.max(2, state.teams.length));
  const roundCount = Math.log2(size);
  const seeding = normalizeSeeding(state.teams, state.seeding);
  const rounds: MatchView[][] = [];
  const byId: Record<string, MatchView> = {};

  const finish = (m: MatchView, sourcesResolved: boolean) => {
    const { teamA, teamB } = m;
    if (!sourcesResolved) {
      m.status = 'waiting';
    } else if (teamA && teamB) {
      const r = state.results[m.id];
      if (r && (r.winnerId === teamA || r.winnerId === teamB)) {
        m.status = 'decided';
        m.winnerId = r.winnerId;
        m.loserId = r.winnerId === teamA ? teamB : teamA;
      } else {
        m.status = 'ready';
      }
    } else if (teamA || teamB) {
      m.status = 'bye';
      m.winnerId = teamA ?? teamB;
    } else {
      m.status = 'empty';
    }
    byId[m.id] = m;
  };

  for (let r = 0; r < roundCount; r++) {
    const count = size / 2 ** (r + 1);
    const round: MatchView[] = [];
    for (let i = 0; i < count; i++) {
      const m: MatchView = {
        id: matchId(r, i),
        kind: 'main',
        round: r,
        index: i,
        teamA: null,
        teamB: null,
        status: 'waiting',
        winnerId: null,
        loserId: null,
        srcA: null,
        srcB: null,
        next: r + 1 < roundCount ? matchId(r + 1, Math.floor(i / 2)) : null,
      };
      if (r === 0) {
        const a = seeding[2 * i];
        const b = seeding[2 * i + 1];
        m.teamA = a && teamIds.has(a) ? a : null;
        m.teamB = b && teamIds.has(b) ? b : null;
        finish(m, true);
      } else {
        const A = rounds[r - 1][2 * i];
        const B = rounds[r - 1][2 * i + 1];
        m.srcA = A.id;
        m.srcB = B.id;
        m.teamA = A.winnerId;
        m.teamB = B.winnerId;
        finish(m, resolved(A) && resolved(B));
      }
      round.push(m);
    }
    rounds.push(round);
  }

  let third: MatchView | null = null;
  if (state.settings.thirdPlace && roundCount >= 2) {
    const semis = rounds[roundCount - 2];
    const [A, B] = semis;
    third = {
      id: THIRD_ID,
      kind: 'third',
      round: roundCount - 1,
      index: 1,
      teamA: A.loserId,
      teamB: B.loserId,
      status: 'waiting',
      winnerId: null,
      loserId: null,
      srcA: A.id,
      srcB: B.id,
      next: null,
    };
    finish(third, resolved(A) && resolved(B));
  }

  const order: MatchView[] = [];
  for (let r = 0; r < roundCount - 1; r++) order.push(...rounds[r]);
  if (third) order.push(third);
  order.push(...rounds[roundCount - 1]);

  const final = rounds[roundCount - 1][0];
  return {
    size,
    roundCount,
    rounds,
    third,
    byId,
    order,
    championId: final.status === 'decided' || final.status === 'bye' ? final.winnerId : null,
  };
}

/** Match ids whose participants depend on the given match's outcome (recursive). */
export function dependents(bracket: Bracket, id: string): string[] {
  const out: string[] = [];
  const visit = (mid: string) => {
    const m = bracket.byId[mid];
    if (!m) return;
    const next: string[] = [];
    if (m.next) next.push(m.next);
    if (bracket.third && (bracket.third.srcA === mid || bracket.third.srcB === mid)) next.push(THIRD_ID);
    for (const n of next) {
      if (!out.includes(n)) {
        out.push(n);
        visit(n);
      }
    }
  };
  visit(id);
  return out;
}

/** Make seeding fit the current team list: drop unknown teams, add missing ones, resize to bracket size. */
export function normalizeSeeding(teams: Team[], seeding: (string | null)[]): (string | null)[] {
  const size = bracketSize(Math.max(2, teams.length));
  const ids = new Set(teams.map((t) => t.id));
  const seen = new Set<string>();
  let slots: (string | null)[] = seeding.map((s) => {
    if (s && ids.has(s) && !seen.has(s)) {
      seen.add(s);
      return s;
    }
    return null;
  });
  const missing = teams.map((t) => t.id).filter((id) => !seen.has(id));

  if (slots.length !== size) {
    // Re-pack: keep relative order of placed teams, then spread byes.
    const placed = slots.filter((s): s is string => !!s);
    return spreadByes([...placed, ...missing], size);
  }
  // Same size: fill missing teams into empty slots, preferring slots whose partner is filled.
  for (const id of missing) {
    let idx = slots.findIndex((s, i) => s === null && slots[i ^ 1] !== null);
    if (idx < 0) idx = slots.findIndex((s) => s === null);
    if (idx < 0) break;
    slots[idx] = id;
  }
  slots = slots.slice(0, size);
  return slots;
}

/** Place teams into `size` slots so that no first-round match has two byes (when possible). */
export function spreadByes(teamIds: string[], size: number): (string | null)[] {
  const slots: (string | null)[] = Array(size).fill(null);
  const matches = size / 2;
  const byes = size - teamIds.length;
  // Matches 0..byes-1 get one team + bye (spread across the bracket), the rest get two teams.
  // To spread byes, interleave which matches get them.
  const byeMatches = new Set<number>();
  if (byes > 0) {
    const step = matches / byes;
    for (let k = 0; k < byes && k < matches; k++) byeMatches.add(Math.floor(k * step));
  }
  let t = 0;
  for (let m = 0; m < matches; m++) {
    slots[2 * m] = teamIds[t++] ?? null;
    if (!byeMatches.has(m)) slots[2 * m + 1] = teamIds[t++] ?? null;
  }
  return slots;
}

export function randomSeeding(teams: Team[]): (string | null)[] {
  const size = bracketSize(Math.max(2, teams.length));
  return spreadByes(shuffle(teams.map((t) => t.id)), size);
}

export function defaultRoundName(round: number, roundCount: number): string {
  const fromEnd = roundCount - 1 - round;
  switch (fromEnd) {
    case 0:
      return 'גמר';
    case 1:
      return 'חצי גמר';
    case 2:
      return 'רבע גמר';
    case 3:
      return 'שמינית גמר';
    default:
      return `סיבוב ${round + 1}`;
  }
}

export function roundName(state: Pick<StateLike, 'settings'>, bracket: Bracket, m: { kind: string; round: number }): string {
  if (m.kind === 'third') return state.settings.thirdPlaceName || 'מקום שלישי';
  const custom = state.settings.roundNames[m.round];
  return custom?.trim() ? custom : defaultRoundName(m.round, bracket.roundCount);
}

export function matchLabel(state: Pick<StateLike, 'settings'>, bracket: Bracket, m: MatchView): string {
  const name = roundName(state, bracket, m);
  const count = m.kind === 'third' ? 1 : bracket.rounds[m.round].length;
  return count > 1 ? `${name} · דיון ${m.index + 1}` : name;
}

/** All matches in the admin's planned order (unplanned ones keep their natural order, after the planned ones). */
export function plannedOrder(bracket: Bracket, matchOrder: string[] = []): MatchView[] {
  const rank = new Map(matchOrder.map((id, i) => [id, i]));
  const natural = new Map(bracket.order.map((m, i) => [m.id, i]));
  return bracket.order.slice().sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    if (ra !== rb) return ra - rb;
    return natural.get(a.id)! - natural.get(b.id)!;
  });
}

/** First playable, undecided match, following the planned order. */
export function nextPlayableMatch(bracket: Bracket, matchOrder: string[] = []): MatchView | null {
  return plannedOrder(bracket, matchOrder).find((m) => m.status === 'ready') ?? null;
}

/** True when the topic must not be shown to the audience/judges yet. */
export function isTopicHidden(meta: { secret?: boolean; revealed?: boolean } | undefined): boolean {
  return !!meta?.secret && !meta.revealed;
}

/** Returns [forTeamId, againstTeamId] for a match. */
export function sidesOf(
  state: { matchMeta: EventState['matchMeta'] },
  m: Pick<MatchView, 'id' | 'teamA' | 'teamB'>,
): [string | null, string | null] {
  const meta = state.matchMeta[m.id];
  if (meta?.forTeamId && meta.forTeamId === m.teamB) return [m.teamB, m.teamA];
  if (meta?.forTeamId && meta.forTeamId === m.teamA) return [m.teamA, m.teamB];
  if (meta?.forSlot === 'B') return [m.teamB, m.teamA];
  return [m.teamA, m.teamB];
}

/**
 * Name for one side of a match, even before the team is known:
 * the team name, or "Winner of <debate>" / "Loser of <debate>" (third place), or "Bye".
 */
export function slotName(
  state: StateLike & { matchMeta: EventState['matchMeta'] },
  bracket: Bracket,
  m: MatchView,
  slot: 'A' | 'B',
  names: { winnerOf: (label: string) => string; loserOf: (label: string) => string; bye: string },
): string {
  const teamId = slot === 'A' ? m.teamA : m.teamB;
  const team = state.teams.find((x) => x.id === teamId);
  if (team) return team.name;
  const src = slot === 'A' ? m.srcA : m.srcB;
  if (!src) return names.bye;
  const label = matchLabel(state, bracket, bracket.byId[src]);
  return m.kind === 'third' ? names.loserOf(label) : names.winnerOf(label);
}
