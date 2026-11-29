import type { NextRequest } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { errorJson, json } from '@/lib/http';
import { getStore, migrateState } from '@/lib/store';
import { normalizeSeeding } from '@/lib/bracket';
import { adminSnapshot } from '@/lib/adminSnapshot';
import { newJudgeToken } from '@/lib/util';
import type { Ballot, EventState, Judge } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Import an exported event file.
 * mode=full     -> everything (settings, results, judges, scores)
 * mode=settings -> only setup (settings, teams, seeding, topics); results/scores/judges are cleared
 */
export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return errorJson('unauthorized', 401);
  const body = (await req.json().catch(() => null)) as {
    mode?: 'full' | 'settings';
    data?: { state?: EventState; judges?: Judge[]; ballots?: Record<string, Record<string, Ballot>> };
  } | null;
  if (!body?.data?.state || !Array.isArray(body.data.state.teams)) return errorJson('הקובץ אינו קובץ אירוע תקין');
  const state = migrateState(body.data.state);
  state.seeding = normalizeSeeding(state.teams, state.seeding);
  const store = getStore();
  if (body.mode === 'settings') {
    const s: EventState = {
      ...state,
      judgeToken: newJudgeToken(),
      results: {},
      matchMeta: Object.fromEntries(Object.entries(state.matchMeta).map(([k, v]) => [k, { ...v, forTeamId: v.forTeamId }])),
      live: migrateState(null).live,
    };
    await store.importAll({ state: s, judges: [], ballots: {} });
  } else {
    await store.importAll({
      state,
      judges: Array.isArray(body.data.judges) ? body.data.judges : [],
      ballots: body.data.ballots && typeof body.data.ballots === 'object' ? body.data.ballots : {},
    });
  }
  await store.clearHistory();
  return json(await adminSnapshot());
}
