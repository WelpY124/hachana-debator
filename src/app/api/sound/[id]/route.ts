import { NextResponse } from 'next/server';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

/** Serves an uploaded time's-up sound. Ids are content hashes, so responses are cached forever. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[a-f0-9]{8,64}$/.test(id)) return new NextResponse('not found', { status: 404 });
  const sound = await getStore().getSound(id);
  if (!sound) return new NextResponse('not found', { status: 404 });
  return new NextResponse(Buffer.from(sound.data, 'base64'), {
    headers: { 'Content-Type': sound.mime, 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}
