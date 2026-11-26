import type { NextRequest } from 'next/server';
import { ADMIN_COOKIE, checkPassword, sessionValue } from '@/lib/auth';
import { errorJson, json } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { password?: string };
  if (!checkPassword(body.password ?? '')) {
    await new Promise((r) => setTimeout(r, 600));
    return errorJson('סיסמה שגויה', 401);
  }
  const res = json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, sessionValue(), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && req.nextUrl.protocol === 'https:',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}

export async function DELETE() {
  const res = json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}
