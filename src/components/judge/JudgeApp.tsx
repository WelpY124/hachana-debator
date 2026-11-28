'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Ballot, Judge, Param, PublicState, Team } from '@/lib/types';
import { buildBracket, matchLabel, sidesOf, type MatchView } from '@/lib/bracket';
import { lsGet, lsSet, useNow, usePoll } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { formatScore } from '@/lib/scoring';
import { t } from '@/lib/strings';
import { formatTime, ownerLabel, teamOf, timerInfo, Toast } from '../shared';

interface JudgeResp {
  rev?: number;
  serverNow?: number;
  unchanged?: boolean;
  state?: PublicState;
  judge?: Judge | null;
  ballot?: Ballot | null;
  judgeUnknown?: boolean;
  invalidToken?: boolean;
}

type Scores = Record<string, Record<string, number>>;
interface Me {
  id: string;
  name: string;
}

export default function JudgeApp({ token }: { token: string }) {
  const meKey = `judge:${token}`;
  const [ready, setReady] = useState(false);
  const [me, setMeState] = useState<Me | null>(null);
  useEffect(() => {
    setMeState(lsGet<Me | null>(meKey, null));
    setReady(true);
  }, [meKey]);
  const setMe = useCallback(
    (m: Me | null) => {
      lsSet(meKey, m);
      setMeState(m);
    },
    [meKey],
  );

  const { data, online, refresh } = usePoll<JudgeResp>(
    (rev) => {
      const q = new URLSearchParams();
      if (me) q.set('judgeId', me.id);
      if (rev !== null) q.set('rev', String(rev));
      return `/api/judge/${encodeURIComponent(token)}?${q}`;
    },
    { interval: 1500, fullEvery: 15000, enabled: ready },
  );

  useEffect(() => {
    if (ready) refresh();
  }, [me?.id, ready, refresh]);

  useEffect(() => {
    if (data?.judgeUnknown && me) setMe(null);
  }, [data?.judgeUnknown, me, setMe]);

  if (data?.invalidToken)
    return (
      <main className="judge">
        <div className="judge-msg">{t.judge.invalidLink}</div>
      </main>
    );
  const state = data?.state;
  if (!ready || !state)
    return (
      <main className="judge">
        <div className="judge-msg">{t.common.loading}</div>
      </main>
    );

  const accent = { '--accent': state.settings.accentColor } as CSSProperties;
  return (
    <main className="judge" style={accent}>
      <header className="judge-head">
        {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" />}
        <div className="grow">
          <div style={{ fontWeight: 700 }}>{state.settings.eventName}</div>
          {me && <div className="small muted">{me.name}</div>}
        </div>
        <span className={`dot ${online ? 'ok' : 'bad'}`} title={online ? t.common.online : t.common.offline} />
        {me && (
          <button className="small ghost" onClick={() => setMe(null)}>
            {t.judge.notYou}
          </button>
        )}
      </header>
      {!online && <div className="banner bad small" style={{ marginBottom: '.6rem' }}>{t.common.offline}</div>}
      {me ? (
        <ScoringView token={token} me={me} state={state} serverBallot={data?.ballot ?? null} />
      ) : (
        <NameForm token={token} onJoined={setMe} />
      )}
    </main>
  );
}

function NameForm({ token, onJoined }: { token: string; onJoined: (m: Me) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const res = await fetch(`/api/judge/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'register', name }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'error');
      onJoined({ id: j.judge.id, name: j.judge.name });
    } catch (e) {
      setErr(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card col" onSubmit={submit} style={{ marginTop: '2rem' }}>
      <h2>{t.judge.title}</h2>
      <label className="field">
        {t.judge.enterName}
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t.judge.namePlaceholder} maxLength={40} />
      </label>
      {err && <div className="banner bad small">{err}</div>}
      <button className="primary big" disabled={busy || !name.trim()}>
        {t.judge.join}
      </button>
    </form>
  );
}

function sameScores(a: Scores, b: Scores, teamIds: string[], params: Param[]) {
  return teamIds.every((tid) => params.every((p) => a[tid]?.[p.id] === b[tid]?.[p.id]));
}

function ScoringView({ token, me, state, serverBallot }: { token: string; me: Me; state: PublicState; serverBallot: Ballot | null }) {
  const bracket = useMemo(() => buildBracket(state), [state]);
  const live = state.live;
  const match = live.matchId ? bracket.byId[live.matchId] : null;
  if (!match || !match.teamA || !match.teamB) return <div className="judge-msg">{t.judge.waiting}</div>;
  return <MatchScoring key={match.id} token={token} me={me} state={state} match={match} label={matchLabel(state, bracket, match)} serverBallot={serverBallot?.matchId === match.id ? serverBallot : null} />;
}

function MatchScoring({
  token,
  me,
  state,
  match,
  label,
  serverBallot,
}: {
  token: string;
  me: Me;
  state: PublicState;
  match: MatchView;
  label: string;
  serverBallot: Ballot | null;
}) {
  const { settings, live } = state;
  const params = settings.parameters;
  const [forId, againstId] = sidesOf(state, match);
  const teams = [teamOf(state, forId), teamOf(state, againstId)].filter(Boolean) as Team[];
  const teamIds = teams.map((x) => x.id);
  const draftKey = `draft:${token}:${me.id}:${match.id}`;

  const [draft, setDraft] = useState<Scores>(() => lsGet<Scores | null>(draftKey, null) ?? serverBallot?.scores ?? {});
  const [sent, setSent] = useState<Ballot | null>(null);
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);

  // If the server knows a ballot and we have no local draft (e.g. new phone), adopt it.
  useEffect(() => {
    if (serverBallot && Object.keys(draft).length === 0) setDraft(serverBallot.scores);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverBallot?.submittedAt]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const official = sent && (!serverBallot || sent.submittedAt >= serverBallot.submittedAt) ? sent : serverBallot;
  const setScore = (teamId: string, paramId: string, v: number) => {
    const next = { ...draft, [teamId]: { ...(draft[teamId] ?? {}), [paramId]: v } };
    setDraft(next);
    lsSet(draftKey, next);
  };
  const total = (teamId: string) => params.reduce((s, p) => s + (draft[teamId]?.[p.id] ?? 0), 0);
  const filled = teamIds.reduce((n, tid) => n + params.filter((p) => Number.isFinite(draft[tid]?.[p.id])).length, 0);
  const needed = teamIds.length * params.length;
  const complete = filled === needed;
  const dirty = !official || !sameScores(draft, official.scores, teamIds, params);
  const open = live.scoringOpen;

  const send = async () => {
    setSending(true);
    try {
      const scores: Scores = {};
      for (const tid of teamIds) {
        scores[tid] = {};
        for (const p of params) scores[tid][p.id] = draft[tid][p.id];
      }
      const res = await fetch(`/api/judge/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'score', judgeId: me.id, matchId: match.id, scores }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'error');
      setSent(j.ballot);
      setToast({ msg: t.judge.sent });
    } catch (e) {
      setToast({ msg: String((e as Error).message), bad: true });
    } finally {
      setSending(false);
    }
  };

  let status: string;
  let statusCls = 'muted';
  if (!open) {
    if (official) {
      status = live.phase === 'setup' ? t.judge.waitingStart : t.judge.closedSent;
      statusCls = 'ok';
    } else {
      status = live.phase === 'setup' ? t.judge.waitingStart : t.judge.closedNotSent;
    }
  } else if (official && !dirty) {
    status = t.judge.sentAt(formatTime(official.submittedAt));
    statusCls = 'ok';
  } else if (official && dirty) {
    status = t.judge.unsentChanges;
    statusCls = 'warn';
  } else {
    status = `${t.judge.notSent} · ${t.judge.filled(filled, needed)}`;
  }

  return (
    <>
      <div className="small muted">{label}</div>
      {state.matchMeta[match.id]?.topic && <div className="judge-topic">{state.matchMeta[match.id].topic}</div>}
      <JudgeTimer state={state} forTeam={teamOf(state, forId)} againstTeam={teamOf(state, againstId)} />

      {teams.map((team) => (
        <section key={team.id} className="team-card" style={{ '--team': team.color } as CSSProperties}>
          <h2>
            <span className={`side-tag ${team.id === forId ? 'for' : 'against'}`}>
              {team.id === forId ? settings.forLabel : settings.againstLabel}
            </span>
            {team.name}
            <span className="team-total num">
              {t.judge.total}: <b>{formatScore(total(team.id))}</b>
            </span>
          </h2>
          {params.map((p) => (
            <div key={p.id} className="param">
              <div className="param-name">
                <span>{p.name}</span>
                <span className="num muted">{draft[team.id]?.[p.id] ?? '–'}</span>
              </div>
              <ScoreInput
                min={settings.scoreMin}
                max={settings.scoreMax}
                value={draft[team.id]?.[p.id]}
                onChange={(v) => setScore(team.id, p.id, v)}
              />
            </div>
          ))}
        </section>
      ))}

      <footer className="judge-footer">
        <div className="judge-footer-inner">
          <div className={`center small ${statusCls === 'ok' ? '' : ''}`}>
            <span className={`pill ${statusCls === 'muted' ? '' : statusCls}`}>{status}</span>
          </div>
          {open && (
            <button className="primary" disabled={!complete || !dirty || sending} onClick={send}>
              {sending ? t.judge.sending : official ? t.judge.update : t.judge.send}
            </button>
          )}
          {open && official && !dirty && <div className="center tiny muted">{t.judge.canEdit}</div>}
        </div>
      </footer>
      {toast && <Toast msg={toast.msg} bad={toast.bad} onDone={() => setToast(null)} />}
    </>
  );
}

function JudgeTimer({ state, forTeam, againstTeam }: { state: PublicState; forTeam: Team | null; againstTeam: Team | null }) {
  const now = useNow(250);
  const { live, settings } = state;
  if (live.phase !== 'running') return null;
  const ti = timerInfo(live, settings, now);
  return (
    <div className="judge-timer">
      <div>
        <div style={{ fontWeight: 600 }}>{ti.stageName}</div>
        <div className="small muted">{ownerLabel(ti.owner, settings, forTeam, againstTeam)}</div>
      </div>
      <div className={`clock num ${ti.level}`}>
        {formatClock(ti.remaining)}
        {!ti.running && ti.level !== 'over' && <span className="tiny muted"> ⏸</span>}
      </div>
    </div>
  );
}

function ScoreInput({ min, max, value, onChange }: { min: number; max: number; value?: number; onChange: (v: number) => void }) {
  const count = max - min + 1;
  if (count <= 12) {
    return (
      <div className={`score-buttons${count > 10 ? ' many' : ''}`}>
        {Array.from({ length: count }, (_, i) => min + i).map((v) => (
          <button key={v} type="button" className={value === v ? 'sel' : ''} onClick={() => onChange(v)}>
            {v}
          </button>
        ))}
      </div>
    );
  }
  const cur = value ?? Math.round((min + max) / 2);
  return (
    <div className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, cur - 1))}>−</button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ''}
        placeholder="–"
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
        }}
      />
      <button type="button" onClick={() => onChange(Math.min(max, cur + 1))}>+</button>
      <span className="muted small">
        {min}–{max}
      </span>
    </div>
  );
}
