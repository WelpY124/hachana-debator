import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/store';
import { errorJson, json } from '@/lib/http';
import { toPublic } from '@/lib/snapshot';
import { buildBracket } from '@/lib/bracket';
import { sanitizeScores } from '@/lib/scoring';
import { newId } from '@/lib/util';
import type { Ballot, Judge } from '@/lib/types';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

/**
 * Judge polling. `?rev=N` short-circuits when nothing changed.
 * Omit `rev` (clients do this every ~15s) for a full fetch, which also records the judge as online.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const store = getStore();
  const sp = req.nextUrl.searchParams;
  const rev = await store.getRev();
  const serverNow = Date.now();
  const clientRev = sp.get('rev');
  if (clientRev !== null && Number(clientRev) === rev) return json({ rev, serverNow, unchanged: true });

  const state = await store.getState();
  if (token !== state.judgeToken) return json({ invalidToken: true }, 404);

  const judgeId = sp.get('judgeId');
  let judge: Judge | null = null;
  let ballot: Ballot | null = null;
  if (judgeId) {
    judge = await store.getJudge(judgeId);
    if (!judge) return json({ rev, serverNow, state: toPublic(state), judgeUnknown: true });
    if (serverNow - judge.lastSeen > 10_000) {
      judge = { ...judge, lastSeen: serverNow };
      await store.putJudge(judge, false);
    }
    if (state.live.matchId) ballot = await store.getBallot(state.live.matchId, judgeId);
  }
  return json({ rev, serverNow, state: toPublic(state), judge, ballot });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { token } = await ctx.params;
  const store = getStore();
  const state = await store.getState();
  if (token !== state.judgeToken) return json({ invalidToken: true }, 404);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return errorJson('בקשה לא תקינה');
  const now = Date.now();

  if (body.op === 'register') {
    const name = String(body.name ?? '').trim().slice(0, 40);
    if (!name) return errorJson('יש להזין שם');
    const judges = await store.getJudges();
    const existing = judges.find((j) => j.name.trim().toLowerCase() === name.toLowerCase());
    const judge: Judge = existing
      ? { ...existing, lastSeen: now }
      : { id: newId('j'), name, joinedAt: now, lastSeen: now };
    await store.putJudge(judge, true);
    return json({ judge });
  }

  if (body.op === 'score') {
    const judgeId = String(body.judgeId ?? '');
    const judge = await store.getJudge(judgeId);
    if (!judge) return errorJson('השופט לא נמצא – יש להתחבר מחדש', 403);
    const matchId = String(body.matchId ?? '');
    if (state.live.matchId !== matchId) return errorJson('הדיון הזה כבר אינו פעיל', 409);
    if (!state.live.scoringOpen) return errorJson('הניקוד לדיון זה סגור', 409);
    const m = buildBracket(state).byId[matchId];
    if (!m?.teamA || !m.teamB) return errorJson('הדיון אינו תקין', 409);
    const scores = sanitizeScores(
      body.scores,
      [m.teamA, m.teamB],
      state.settings.parameters,
      state.settings.scoreMin,
      state.settings.scoreMax,
    );
    if (!scores) return errorJson('יש למלא את כל הציונים בטווח המותר');
    const ballot: Ballot = { judgeId, matchId, scores, submittedAt: now };
    await store.putBallot(ballot);
    if (now - judge.lastSeen > 5000) await store.putJudge({ ...judge, lastSeen: now }, false);
    return json({ ballot });
  }

  return errorJson('פעולה לא מוכרת');
}
