import { describe, expect, it } from 'vitest';
import { buildBracket, dependents, normalizeSeeding, randomSeeding, spreadByes } from '@/lib/bracket';
import { summarize, sanitizeScores } from '@/lib/scoring';
import { applyAction } from '@/lib/actions';
import { defaultState } from '@/lib/defaults';
import { timerRemaining } from '@/lib/timer';
import type { Ballot, EventState, Team } from '@/lib/types';

const teams = (n: number): Team[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `T${i}`, color: '#000' }));

function stateWith(n: number, third = false): EventState {
  const s = defaultState();
  s.teams = teams(n);
  s.seeding = normalizeSeeding(s.teams, []);
  s.settings.thirdPlace = third;
  return s;
}

describe('bracket', () => {
  it('8 teams -> 7 matches, 3 rounds', () => {
    const b = buildBracket(stateWith(8));
    expect(b.size).toBe(8);
    expect(b.rounds.map((r) => r.length)).toEqual([4, 2, 1]);
    expect(b.order.length).toBe(7);
    expect(b.rounds[0].every((m) => m.status === 'ready')).toBe(true);
  });

  it('6 teams -> two byes advance automatically, never a double bye', () => {
    const s = stateWith(6);
    const b = buildBracket(s);
    expect(b.size).toBe(8);
    const byes = b.rounds[0].filter((m) => m.status === 'bye');
    expect(byes.length).toBe(2);
    expect(b.rounds[0].some((m) => m.status === 'empty')).toBe(false);
  });

  it('5 teams random seeding never has an empty match', () => {
    for (let k = 0; k < 50; k++) {
      const s = stateWith(5);
      s.seeding = randomSeeding(s.teams);
      const b = buildBracket(s);
      expect(b.rounds[0].some((m) => m.status === 'empty')).toBe(false);
    }
  });

  it('spreadByes places every team exactly once', () => {
    const slots = spreadByes(['a', 'b', 'c', 'd', 'e'], 8);
    expect(slots.filter(Boolean).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('winners advance; third place gets semi losers; champion set', () => {
    let s = stateWith(4, true);
    const now = 1000;
    const b0 = buildBracket(s);
    const [m0, m1] = b0.rounds[0];
    s = applyAction(s, { type: 'confirmWinner', matchId: m0.id, winnerId: m0.teamA!, decidedBy: 'admin' }, now).state;
    s = applyAction(s, { type: 'confirmWinner', matchId: m1.id, winnerId: m1.teamB!, decidedBy: 'admin' }, now).state;
    const b1 = buildBracket(s);
    const final = b1.rounds[1][0];
    expect([final.teamA, final.teamB]).toEqual([m0.teamA, m1.teamB]);
    expect(final.status).toBe('ready');
    expect(b1.third?.teamA).toBe(m0.teamB);
    expect(b1.third?.teamB).toBe(m1.teamA);
    s = applyAction(s, { type: 'confirmWinner', matchId: final.id, winnerId: final.teamA!, decidedBy: 'admin' }, now).state;
    expect(buildBracket(s).championId).toBe(m0.teamA);
  });

  it('reopening a match rolls back dependents', () => {
    let s = stateWith(4, true);
    const b0 = buildBracket(s);
    for (const m of b0.rounds[0]) s = applyAction(s, { type: 'confirmWinner', matchId: m.id, winnerId: m.teamA!, decidedBy: 'admin' }, 1).state;
    const f = buildBracket(s).rounds[1][0];
    s = applyAction(s, { type: 'confirmWinner', matchId: f.id, winnerId: f.teamA!, decidedBy: 'admin' }, 1).state;
    expect(dependents(buildBracket(s), 'r0m0').sort()).toEqual(['r1m0', 'third']);
    s = applyAction(s, { type: 'reopenMatch', matchId: 'r0m0' }, 1).state;
    expect(Object.keys(s.results)).toEqual(['r0m1']);
    expect(buildBracket(s).rounds[1][0].status).toBe('waiting');
  });

  it('normalizeSeeding resizes when team count changes', () => {
    const t = teams(8);
    const seeded = normalizeSeeding(t, t.map((x) => x.id));
    const fewer = normalizeSeeding(t.slice(0, 4), seeded);
    expect(fewer.length).toBe(4);
    const more = normalizeSeeding(teams(10), seeded);
    expect(more.length).toBe(16);
    expect(more.filter(Boolean).length).toBe(10);
  });
});

describe('scoring', () => {
  const params = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  const ballot = (j: string, x: [number, number], y: [number, number]): Ballot => ({
    judgeId: j, matchId: 'm', submittedAt: 0,
    scores: { X: { a: x[0], b: x[1] }, Y: { a: y[0], b: y[1] } },
  });
  const ballots = [ballot('1', [10, 10], [1, 1]), ballot('2', [5, 5], [6, 6]), ballot('3', [5, 5], [6, 6])];

  it('total vs majority can disagree', () => {
    expect(summarize(ballots, 'X', 'Y', params, 'total').leaderId).toBe('X');
    expect(summarize(ballots, 'X', 'Y', params, 'majority').leaderId).toBe('Y');
    expect(summarize(ballots, 'X', 'Y', params, 'average').metric.X).toBeCloseTo(40 / 3);
  });

  it('detects ties', () => {
    const s = summarize([ballot('1', [5, 5], [5, 5])], 'X', 'Y', params, 'total');
    expect(s.tie).toBe(true);
    expect(s.leaderId).toBeNull();
  });

  it('sanitizeScores rejects out-of-range and missing', () => {
    expect(sanitizeScores({ X: { a: 1, b: 2 }, Y: { a: 3, b: 4 } }, ['X', 'Y'], params, 1, 10)).toBeTruthy();
    expect(sanitizeScores({ X: { a: 11, b: 2 }, Y: { a: 3, b: 4 } }, ['X', 'Y'], params, 1, 10)).toBeNull();
    expect(sanitizeScores({ X: { a: 1 }, Y: { a: 3, b: 4 } }, ['X', 'Y'], params, 1, 10)).toBeNull();
  });
});

describe('timer', () => {
  it('start / pause / adjust', () => {
    let s = defaultState();
    s = applyAction(s, { type: 'selectMatch', matchId: 'r0m0' }, 0).state;
    s = applyAction(s, { type: 'startDebate' }, 0).state;
    const full = s.settings.stages[0].durationSec * 1000;
    s = applyAction(s, { type: 'timerStart' }, 1000).state;
    expect(timerRemaining(s.live.timer, 6000)).toBe(full - 5000);
    s = applyAction(s, { type: 'timerPause' }, 6000).state;
    expect(timerRemaining(s.live.timer, 99999)).toBe(full - 5000);
    s = applyAction(s, { type: 'timerAdjust', deltaMs: 15000 }, 7000).state;
    expect(timerRemaining(s.live.timer, 7000)).toBe(full + 10000);
    s = applyAction(s, { type: 'stageNext' }, 8000).state;
    expect(s.live.stageIndex).toBe(1);
    expect(timerRemaining(s.live.timer, 8000)).toBe(s.settings.stages[1].durationSec * 1000);
  });
});

describe('debate flow', () => {
  it('end → resume returns to the live debate; resume refused once decided', () => {
    let s = defaultState();
    s = applyAction(s, { type: 'selectMatch', matchId: 'r0m0' }, 0).state;
    s = applyAction(s, { type: 'startDebate' }, 0).state;
    s = applyAction(s, { type: 'endDebate' }, 1).state;
    expect(s.live.phase).toBe('ended');
    s = applyAction(s, { type: 'resumeDebate' }, 2).state;
    expect(s.live.phase).toBe('running');
    const m = buildBracket(s).byId['r0m0'];
    s = applyAction(s, { type: 'confirmWinner', matchId: 'r0m0', winnerId: m.teamA!, decidedBy: 'admin' }, 3).state;
    expect(() => applyAction(s, { type: 'resumeDebate' }, 4)).toThrow();
  });

  it('actionLabel names the winner', async () => {
    const { actionLabel } = await import('@/lib/history');
    const s = defaultState();
    expect(actionLabel({ type: 'confirmWinner', matchId: 'r0m0', winnerId: 't1', decidedBy: 'admin' }, s)).toContain(s.teams[0].name);
    expect(actionLabel({ type: 'stageNext' }, s)).toBeTruthy();
  });
});

describe('planned order and secret topics', () => {
  it('nextPlayableMatch follows the planned order, skipping matches that are not ready', async () => {
    const { nextPlayableMatch, plannedOrder } = await import('@/lib/bracket');
    const s = stateWith(8);
    s.settings.matchOrder = ['r1m0', 'r0m2', 'r0m0'];
    const b = buildBracket(s);
    // r1m0 is waiting for results, so r0m2 comes first
    expect(nextPlayableMatch(b, s.settings.matchOrder)?.id).toBe('r0m2');
    expect(plannedOrder(b, s.settings.matchOrder).map((m) => m.id).slice(0, 4)).toEqual(['r1m0', 'r0m2', 'r0m0', 'r0m1']);
  });

  it('secret topics are hidden from the public snapshot until revealed', async () => {
    const { toPublic } = await import('@/lib/snapshot');
    let s = defaultState();
    s.topicPool = ['A', 'Secret final topic'];
    s = applyAction(s, { type: 'setMatchMeta', matchId: 'r2m0', meta: { topic: 'Secret final topic' } }, 0).state;
    s = applyAction(s, { type: 'setTopicSecret', matchId: 'r2m0', secret: true }, 0).state;
    let pub = toPublic(s);
    expect(pub.matchMeta['r2m0'].topic).toBe('');
    expect(pub.topicPool).toEqual(['A']);
    expect(JSON.stringify(pub)).not.toContain('Secret final topic');
    s = applyAction(s, { type: 'revealTopic', matchId: 'r2m0' }, 1).state;
    pub = toPublic(s);
    expect(pub.matchMeta['r2m0'].topic).toBe('Secret final topic');
    expect(s.live.flash?.type).toBe('reveal');
  });
});

describe('sides planned before teams are known', () => {
  it('forSlot B makes the winner of the second source debate argue FOR', async () => {
    const { sidesOf, slotName } = await import('@/lib/bracket');
    let s = stateWith(8);
    s = applyAction(s, { type: 'setAllMeta', meta: { r1m0: { forSlot: 'B' } } }, 0).state;
    const names = { winnerOf: (l: string) => `W(${l})`, loserOf: (l: string) => `L(${l})`, bye: 'bye' };
    const before = buildBracket(s);
    expect(slotName(s, before, before.byId['r1m0'], 'B', names)).toBe('W(רבע גמר · דיון 2)');
    for (const id of ['r0m0', 'r0m1']) {
      const m = buildBracket(s).byId[id];
      s = applyAction(s, { type: 'confirmWinner', matchId: id, winnerId: m.teamA!, decidedBy: 'admin' }, 1).state;
    }
    const semi = buildBracket(s).byId['r1m0'];
    expect(sidesOf(s, semi)).toEqual([semi.teamB, semi.teamA]);
    // A swap during the event (forTeamId) still wins over the plan
    s = applyAction(s, { type: 'setMatchMeta', matchId: 'r1m0', meta: { forTeamId: semi.teamA } }, 2).state;
    expect(sidesOf(s, buildBracket(s).byId['r1m0'])[0]).toBe(semi.teamA);
  });
});
