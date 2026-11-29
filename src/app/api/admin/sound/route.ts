import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { errorJson, json } from '@/lib/http';
import { getStore } from '@/lib/store';
import { t } from '@/lib/strings';

export const dynamic = 'force-dynamic';

/** Raw file limit. Base64 adds ~33%, which keeps one stored value under Upstash's 1 MB request limit. */
const MAX_SOUND_BYTES = 600 * 1024;

/**
 * Upload a custom time's-up sound: body { name, mime, data (base64) }.
 * Returns { id }; the client then selects it via an `updateSettings` action (so it's undoable).
 */
export async function POST(req: NextRequest) {
  if (!isAdmin(req)) return errorJson('unauthorized', 401);
  const body = (await req.json().catch(() => null)) as { name?: string; mime?: string; data?: string } | null;
  if (!body?.data || typeof body.data !== 'string') return errorJson(t.settings.soundBad);
  const mime = String(body.mime || '');
  if (!mime.startsWith('audio/')) return errorJson(t.settings.soundBad);
  const bytes = Buffer.from(body.data, 'base64');
  if (bytes.length === 0) return errorJson(t.settings.soundBad);
  if (bytes.length > MAX_SOUND_BYTES) return errorJson(t.settings.soundTooBig);
  const id = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 24);
  await getStore().putSound(id, { name: String(body.name ?? '').slice(0, 80), mime, data: bytes.toString('base64') });
  return json({ id });
}
