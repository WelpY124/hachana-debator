import 'server-only';
import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export const ADMIN_COOKIE = 'debate_admin';

export function adminPassword(): string {
  return process.env.ADMIN_PASSWORD || 'admin';
}

export function sessionValue(): string {
  return crypto.createHmac('sha256', adminPassword()).update('debate-admin-session-v1').digest('hex');
}

export function checkPassword(input: string): boolean {
  const a = Buffer.from(crypto.createHash('sha256').update(String(input)).digest('hex'));
  const b = Buffer.from(crypto.createHash('sha256').update(adminPassword()).digest('hex'));
  return crypto.timingSafeEqual(a, b);
}

export function isAdmin(req: NextRequest): boolean {
  const v = req.cookies.get(ADMIN_COOKIE)?.value;
  if (!v) return false;
  const expected = sessionValue();
  return v.length === expected.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(expected));
}
