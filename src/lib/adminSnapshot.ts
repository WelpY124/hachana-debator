import 'server-only';
import type { AdminSnapshot } from './types';
import { getStore, storeWarnings } from './store';

export async function adminSnapshot(matchId?: string | null): Promise<AdminSnapshot> {
  const store = getStore();
  const [rev, state, judges, undo] = await Promise.all([store.getRev(), store.getState(), store.getJudges(), store.peekHistory()]);
  const mid = matchId || state.live.matchId;
  const ballots = mid ? await store.getBallots(mid) : {};
  return { rev, serverNow: Date.now(), state, judges, ballots, storeKind: store.kind, warnings: storeWarnings(store), undo };
}
