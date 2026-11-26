import type { NextRequest } from 'next/server';
import { getStore } from '@/lib/store';
import { json } from '@/lib/http';
import { toPublic } from '@/lib/snapshot';

export const dynamic = 'force-dynamic';

/** Public state for the audience screen. `?rev=N` returns {unchanged:true} when nothing changed. */
export async function GET(req: NextRequest) {
  const store = getStore();
  const rev = await store.getRev();
  const serverNow = Date.now();
  const clientRev = req.nextUrl.searchParams.get('rev');
  if (clientRev !== null && Number(clientRev) === rev) return json({ rev, serverNow, unchanged: true });
  const state = await store.getState();
  return json({ rev, serverNow, state: toPublic(state) });
}
