import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/auth';
import { errorJson } from '@/lib/http';
import { getStore } from '@/lib/store';
import { buildBracket, matchLabel, sidesOf } from '@/lib/bracket';
import { ballotTeamTotal } from '@/lib/scoring';

export const dynamic = 'force-dynamic';

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: NextRequest) {
  if (!isAdmin(req)) return errorJson('unauthorized', 401);
  const store = getStore();
  const [state, judges, ballots] = await Promise.all([store.getState(), store.getJudges(), store.getAllBallots()]);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

  if (req.nextUrl.searchParams.get('format') === 'csv') {
    const bracket = buildBracket(state);
    const params = state.settings.parameters;
    const teamName = (id: string | null) => state.teams.find((t) => t.id === id)?.name ?? '';
    const judgeName = (id: string) => judges.find((j) => j.id === id)?.name ?? id;
    const rows: unknown[][] = [
      ['דיון', 'נושא', 'שופט/ת', 'קבוצה', 'צד', ...params.map((p) => p.name), 'סה"כ', 'מנצחת הדיון'],
    ];
    for (const m of bracket.order) {
      const mb = ballots[m.id];
      if (!mb || !m.teamA || !m.teamB) continue;
      const [forId] = sidesOf(state, m);
      for (const b of Object.values(mb)) {
        for (const tid of [m.teamA, m.teamB]) {
          rows.push([
            matchLabel(state, bracket, m),
            state.matchMeta[m.id]?.topic ?? '',
            judgeName(b.judgeId),
            teamName(tid),
            tid === forId ? state.settings.forLabel : state.settings.againstLabel,
            ...params.map((p) => b.scores[tid]?.[p.id] ?? ''),
            ballotTeamTotal(b, tid, params),
            teamName(m.winnerId),
          ]);
        }
      }
    }
    const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="debate-scores-${stamp}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const body = JSON.stringify({ app: 'hachana-debator', exportedAt: Date.now(), state, judges, ballots }, null, 2);
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="debate-event-${stamp}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}
