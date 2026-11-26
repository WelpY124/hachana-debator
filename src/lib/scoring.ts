import type { Ballot, Param, WinnerRule } from './types';

export interface ScoreSummary {
  ballotCount: number;
  /** judgeId -> teamId -> total */
  judgeTotals: Record<string, Record<string, number>>;
  teamTotals: Record<string, number>;
  teamAverages: Record<string, number>;
  /** judges whose ballot favoured each team */
  votes: Record<string, number>;
  /** Number used to decide the winner under the current rule. */
  metric: Record<string, number>;
  leaderId: string | null;
  tie: boolean;
}

export function ballotTeamTotal(ballot: Ballot, teamId: string, params: Param[]): number {
  const row = ballot.scores[teamId] ?? {};
  return params.reduce((sum, p) => sum + (Number.isFinite(row[p.id]) ? row[p.id] : 0), 0);
}

export function summarize(
  ballots: Ballot[],
  teamA: string,
  teamB: string,
  params: Param[],
  rule: WinnerRule,
): ScoreSummary {
  const judgeTotals: ScoreSummary['judgeTotals'] = {};
  const teamTotals: Record<string, number> = { [teamA]: 0, [teamB]: 0 };
  const votes: Record<string, number> = { [teamA]: 0, [teamB]: 0 };
  for (const b of ballots) {
    const a = ballotTeamTotal(b, teamA, params);
    const bb = ballotTeamTotal(b, teamB, params);
    judgeTotals[b.judgeId] = { [teamA]: a, [teamB]: bb };
    teamTotals[teamA] += a;
    teamTotals[teamB] += bb;
    if (a > bb) votes[teamA]++;
    else if (bb > a) votes[teamB]++;
  }
  const n = ballots.length;
  const teamAverages = {
    [teamA]: n ? teamTotals[teamA] / n : 0,
    [teamB]: n ? teamTotals[teamB] / n : 0,
  };
  const metric = rule === 'majority' ? votes : rule === 'average' ? teamAverages : teamTotals;
  let leaderId: string | null = null;
  let tie = false;
  if (n > 0) {
    if (Math.abs(metric[teamA] - metric[teamB]) < 1e-9) tie = true;
    else leaderId = metric[teamA] > metric[teamB] ? teamA : teamB;
  }
  return { ballotCount: n, judgeTotals, teamTotals, teamAverages, votes, metric, leaderId, tie };
}

/** Validate & sanitize a judge's submitted scores. Returns null if invalid. */
export function sanitizeScores(
  raw: unknown,
  teamIds: string[],
  params: Param[],
  min: number,
  max: number,
): Record<string, Record<string, number>> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, Record<string, number>> = {};
  for (const t of teamIds) {
    const row = (raw as Record<string, unknown>)[t];
    if (!row || typeof row !== 'object') return null;
    out[t] = {};
    for (const p of params) {
      const v = Number((row as Record<string, unknown>)[p.id]);
      if (!Number.isFinite(v) || v < min || v > max) return null;
      out[t][p.id] = Math.round(v * 100) / 100;
    }
  }
  return out;
}

export function formatScore(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
