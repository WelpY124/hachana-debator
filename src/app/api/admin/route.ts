import type { NextRequest } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { errorJson, json } from '@/lib/http';
import { getStore } from '@/lib/store';
import { adminSnapshot } from '@/lib/adminSnapshot';
import { ActionError, applyAction, CLEARS_HISTORY, NO_HISTORY, type AdminAction } from '@/lib/actions';
import { actionLabel } from '@/lib/history';
import { t } from '@/lib/strings';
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

  if (action.type === 'undo') {
    const entry = await store.popHistory();
    if (!entry) return errorJson(t.undo.nothing);
    const restored = entry.state;
    if (entry.keepLogo) restored.settings.logoUrl = prev.settings.logoUrl;
    // Never replay one-shot animations, and keep the current judge link unless the undone action changed it.
    restored.live.flash = null;
    restored.live.bracketAnim = null;
    await store.saveState(restored);
    return json(await adminSnapshot(req.nextUrl.searchParams.get('match')));
  }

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
  if (JSON.stringify(state) !== JSON.stringify(prev)) {
    if (CLEARS_HISTORY.has(action.type)) {
      await store.clearHistory();
    } else if (!NO_HISTORY.has(action.type)) {
      const keepLogo = prev.settings.logoUrl === state.settings.logoUrl;
      const snapshot = structuredClone(prev);
      if (keepLogo) snapshot.settings.logoUrl = '';
      await store.pushHistory({ label: actionLabel(action, prev), at: now, state: snapshot, keepLogo });
    }
    await store.saveState(state);
  }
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
