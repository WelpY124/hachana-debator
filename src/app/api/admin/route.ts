import type { NextRequest } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { errorJson, json } from '@/lib/http';
import { getStore } from '@/lib/store';
import { adminSnapshot } from '@/lib/adminSnapshot';
import { ActionError, applyAction, type AdminAction } from '@/lib/actions';
import { buildBracket } from '@/lib/bracket';
import { summarize } from '@/lib/scoring';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return errorJson('unauthorized', 401);
  return json(await adminSnapshot(req.nextUrl.searchParams.get('match')));
}

export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return errorJson('unauthorized', 401);
  const action = (await req.json().catch(() => null)) as AdminAction | null;
  if (!action || typeof action.type !== 'string') return errorJson('בקשה לא תקינה');
  const store = getStore();
  const prev = await store.getState();
  const now = Date.now();

  // Server computes the official totals when a winner is confirmed.
  if (action.type === 'confirmWinner') {
    const m = buildBracket(prev).byId[action.matchId];
    if (m?.teamA && m.teamB) {
      const ballots = Object.values(await store.getBallots(action.matchId));
      const s = summarize(ballots, m.teamA, m.teamB, prev.settings.parameters, prev.settings.winnerRule);
      action.totals = s.metric;
    }
  }

  let result;
  try {
    result = applyAction(prev, action, now);
  } catch (e) {
    if (e instanceof ActionError) return errorJson(e.message);
    throw e;
  }
  const { state, effects } = result;
  if (JSON.stringify(state) !== JSON.stringify(prev)) await store.saveState(state);
  if (effects.clearBallots) await store.clearBallots(effects.clearBallots);
  if (effects.clearJudges) await store.clearJudges();
  if (effects.removeJudge) await store.deleteJudge(effects.removeJudge);
  if (effects.renameJudge?.name) {
    const j = await store.getJudge(effects.renameJudge.judgeId);
    if (j) await store.putJudge({ ...j, name: effects.renameJudge.name.slice(0, 40) });
  }
  if (effects.deleteBallot) await store.deleteBallot(effects.deleteBallot.matchId, effects.deleteBallot.judgeId);

  return json(await adminSnapshot(req.nextUrl.searchParams.get('match')));
}
