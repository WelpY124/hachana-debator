'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Ballot, Judge, Param, PublicState, Team } from '@/lib/types';
import { buildBracket, matchLabel, sidesOf, type MatchView } from '@/lib/bracket';
import { lsGet, lsSet, useNow, usePoll, useWakeLock } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { formatScore } from '@/lib/scoring';
import { t } from '@/lib/strings';
import { deepen, formatTime, onColor, ownerLabel, teamOf, timerInfo, Toast } from '../shared';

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

  const state = data?.state;
  useWakeLock(!!(me && state?.live.matchId && state.live.phase !== 'setup'));

  if (data?.invalidToken)
    return (
      <main className="j">
        <div className="j-empty">
          <h2>{t.judge.title}</h2>
          <p>{t.judge.invalidLink}</p>
        </div>
      </main>
    );
  if (!ready || !state)
    return (
      <main className="j">
        <div className="j-empty">{t.common.loading}</div>
      </main>
    );

  const vars = { '--accent': state.settings.accentColor, '--on-accent': onColor(state.settings.accentColor) } as CSSProperties;
  return (
    <main className="j" style={vars}>
      {me ? (
        <JudgeHome token={token} me={me} state={state} serverBallot={data?.ballot ?? null} online={online} onLogout={() => setMe(null)} />
      ) : (
        <NameForm token={token} state={state} onJoined={setMe} />
      )}
    </main>
  );
}

// ---------------------------------------------------------------- Sign-in
function NameForm({ token, state, onJoined }: { token: string; state: PublicState; onJoined: (m: Me) => void }) {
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
    <form className="j-empty" onSubmit={submit} style={{ alignItems: 'stretch', textAlign: 'start', justifyContent: 'center' }}>
      {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" style={{ alignSelf: 'center' }} />}
      <div className="center" style={{ marginBottom: '1rem' }}>
        <div className="muted small">{state.settings.eventName}</div>
        <h2>{t.judge.title}</h2>
      </div>
      <label className="field">
        {t.judge.enterName}
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.judge.namePlaceholder}
          maxLength={40}
          autoComplete="name"
          enterKeyHint="go"
          style={{ minHeight: 52, fontSize: '1.1rem' }}
        />
      </label>
      <div className="hint">{t.judge.nameHint}</div>
      {err && <div className="banner bad">{err}</div>}
      <button className="primary lg block" disabled={busy || !name.trim()}>
        {t.judge.join}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------- Top bar
function TopBar({
  state,
  match,
  me,
  online,
  onLogout,
}: {
  state: PublicState;
  match: MatchView | null;
  me: Me;
  online: boolean;
  onLogout: () => void;
}) {
  const now = useNow(250);
  const [menu, setMenu] = useState(false);
  const { live, settings } = state;
  let content: React.ReactNode = <span className="stage">{settings.eventName}</span>;
  if (match && live.phase === 'running') {
    const [forId, againstId] = sidesOf(state, match);
    const ti = timerInfo(live, settings, now);
    content = (
      <>
        <span className="stage">
          <b>{ti.stageName}</b> · {ownerLabel(ti.owner, settings, teamOf(state, forId), teamOf(state, againstId))}
        </span>
        {!ti.running && ti.level !== 'over' && <span className="muted tiny">{t.stage.paused}</span>}
        <span className={`time num ltr ${ti.level}`}>{formatClock(ti.remaining)}</span>
      </>
    );
  }
  return (
    <div className="j-bar">
      <span className={`dot ${online ? 'ok' : 'bad'}`} title={online ? t.common.online : t.common.offline} />
      {content}
      <button className="ghost small icon" aria-label={t.judge.menu} onClick={() => setMenu((x) => !x)}>
        ⋮
      </button>
      {menu && (
        <div className="j-menu" onClick={() => setMenu(false)}>
          <div className="small muted" style={{ padding: '.4rem .6rem' }}>
            {me.name}
          </div>
          <button onClick={() => confirm(t.judge.confirmSwitch) && onLogout()}>{t.judge.notYou}</button>
        </div>
      )}
    </div>
  );
}

function JudgeHome({
  token,
  me,
  state,
  serverBallot,
  online,
  onLogout,
}: {
  token: string;
  me: Me;
  state: PublicState;
  serverBallot: Ballot | null;
  online: boolean;
  onLogout: () => void;
}) {
  const bracket = useMemo(() => buildBracket(state), [state]);
  const match = state.live.matchId ? bracket.byId[state.live.matchId] ?? null : null;
  const ready = match && match.teamA && match.teamB;
  return (
    <>
      <TopBar state={state} match={ready ? match : null} me={me} online={online} onLogout={onLogout} />
      {!online && (
        <div className="banner bad small" style={{ margin: '.75rem 1rem 0' }}>
          {t.common.offline}
        </div>
      )}
      {ready ? (
        <MatchScoring
          key={match.id}
          token={token}
          me={me}
          state={state}
          match={match}
          label={matchLabel(state, bracket, match)}
          serverBallot={serverBallot?.matchId === match.id ? serverBallot : null}
        />
      ) : (
        <div className="j-empty">
          {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" />}
          <h2>{t.judge.waitingTitle}</h2>
          <p>{t.judge.waitingBody}</p>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Scoring
const countFilled = (draft: Scores, teamId: string, params: Param[]) => params.filter((p) => Number.isFinite(draft[teamId]?.[p.id])).length;
const sameScores = (a: Scores, b: Scores, teamIds: string[], params: Param[]) =>
  teamIds.every((tid) => params.every((p) => a[tid]?.[p.id] === b[tid]?.[p.id]));
const teamTotal = (draft: Scores, teamId: string, params: Param[]) => params.reduce((s, p) => s + (draft[teamId]?.[p.id] ?? 0), 0);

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
  const [reviewing, setReviewing] = useState(false);
  const [toast, setToast] = useState<{ msg: string; bad?: boolean } | null>(null);
  const [tab, setTab] = useState<string>(() => teamIds.find((id) => countFilled(draft, id, params) < params.length) ?? teamIds[0]);

  useEffect(() => {
    if (serverBallot && Object.keys(draft).length === 0) setDraft(serverBallot.scores);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverBallot?.submittedAt]);

  // Before any score is entered, follow side changes (e.g. a coin flip) so the "For" team opens first.
  useEffect(() => {
    if (Object.keys(draft).length === 0) setTab(teamIds[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamIds[0]]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(id);
  }, [toast]);

  const official = sent && (!serverBallot || sent.submittedAt >= serverBallot.submittedAt) ? sent : serverBallot;
  const open = live.scoringOpen;
  const closed = !open && live.phase !== 'setup';
  const editable = !closed;
  const filled = teamIds.reduce((n, tid) => n + countFilled(draft, tid, params), 0);
  const needed = teamIds.length * params.length;
  const complete = filled === needed;
  const dirty = !official || !sameScores(draft, official.scores, teamIds, params);

  const setScore = (teamId: string, paramId: string, v: number) => {
    if (!editable) return;
    const next = { ...draft, [teamId]: { ...(draft[teamId] ?? {}), [paramId]: v } };
    setDraft(next);
    lsSet(draftKey, next);
    try {
      navigator.vibrate?.(8);
    } catch {
      /* ignore */
    }
  };

  const switchTab = (id: string) => {
    setTab(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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
      setReviewing(false);
      setToast({ msg: t.judge.sent });
    } catch (e) {
      setToast({ msg: String((e as Error).message), bad: true });
    } finally {
      setSending(false);
    }
  };

  const team = teams.find((x) => x.id === tab) ?? teams[0];
  const other = teams.find((x) => x.id !== team.id)!;
  const teamDone = countFilled(draft, team.id, params) === params.length;
  const otherDone = countFilled(draft, other.id, params) === params.length;

  // Footer status + button
  let status = '';
  let statusCls = '';
  let button: React.ReactNode = null;
  if (closed) {
    status = official ? t.judge.closedSent : t.judge.closedNotSent;
    statusCls = official ? 'ok' : 'warn';
  } else if (!open) {
    status = t.judge.notOpen;
    button = (
      <button className="primary" disabled>
        {t.judge.review}
      </button>
    );
  } else if (!complete) {
    status = official && dirty ? t.judge.unsentChanges : '';
    statusCls = 'warn';
    button = (
      <button className="primary" disabled>
        {t.judge.remaining(needed - filled)}
      </button>
    );
  } else if (official && !dirty) {
    status = `${t.judge.sent} · ${t.judge.sentAt(formatTime(official.submittedAt))}`;
    statusCls = 'ok';
    button = <div className="hint center">{t.judge.reviewHint}</div>;
  } else {
    status = official ? t.judge.unsentChanges : '';
    statusCls = 'warn';
    button = (
      <button className="primary" onClick={() => setReviewing(true)}>
        {official ? t.judge.update : t.judge.review}
      </button>
    );
  }

  return (
    <>
      <div className="j-body">
        <div className="j-match">
          <div className="round">{label}</div>
          {state.matchMeta[match.id]?.topic && <div className="topic">{state.matchMeta[match.id].topic}</div>}
        </div>

        <div className="j-tabs" role="tablist">
          {teams.map((tm) => {
            const n = countFilled(draft, tm.id, params);
            const done = n === params.length;
            return (
              <button
                key={tm.id}
                role="tab"
                aria-selected={tm.id === team.id}
                className={`j-tab${tm.id === team.id ? ' on' : ''}`}
                style={{ '--team': tm.color, '--team-deep': deepen(tm.color) } as CSSProperties}
                onClick={() => switchTab(tm.id)}
              >
                <span className="tname">{tm.name}</span>
                <span className="tmeta">
                  <span>{tm.id === forId ? settings.forLabel : settings.againstLabel}</span>·
                  {done ? (
                    <span className="complete">
                      ✓ {formatScore(teamTotal(draft, tm.id, params))}
                    </span>
                  ) : (
                    <span>{t.judge.filled(n, params.length)}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {live.phase === 'setup' && <div className="banner info">{t.judge.setupBody}</div>}

        <section
          key={team.id}
          className="j-card"
          style={{ '--team': team.color, '--team-deep': deepen(team.color), '--on-team': onColor(team.color) } as CSSProperties}
        >
          <div className="j-card-head">
            <div className="grow">
              <div className="kicker">{t.judge.scoringFor}</div>
              <div className="who">{team.name}</div>
            </div>
            <span className="side">{team.id === forId ? settings.forLabel : settings.againstLabel}</span>
          </div>
          <div className="j-card-body">
            {params.map((p) => {
              const v = draft[team.id]?.[p.id];
              return (
                <div key={p.id} className="j-param">
                  <div className="pname">
                    <span>{p.name}</span>
                    <span className={`pval num${v !== undefined ? ' set' : ''}`}>{v ?? '–'}</span>
                  </div>
                  <ScoreInput min={settings.scoreMin} max={settings.scoreMax} value={v} disabled={!editable} onChange={(x) => setScore(team.id, p.id, x)} />
                </div>
              );
            })}
            <div className="j-team-total">
              <span>
                {t.judge.total} · {team.name}
              </span>
              <b className="num">{formatScore(teamTotal(draft, team.id, params))}</b>
            </div>
          </div>
        </section>
        {editable && teamDone && !otherDone && (
          <button
            className="block lg j-next"
            style={{ '--team-deep': deepen(other.color), '--team': other.color } as CSSProperties}
            onClick={() => switchTab(other.id)}
          >
            {t.judge.continueTo(other.name)}
          </button>
        )}
      </div>

      <footer className="j-foot">
        <div className="j-foot-inner">
          {status && <div className={`status ${statusCls}`}>{status}</div>}
          {button}
        </div>
      </footer>

      {reviewing && (
        <div className="j-sheet-backdrop" onClick={() => !sending && setReviewing(false)}>
          <div className="j-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: '1.2rem' }}>{t.judge.reviewTitle}</h2>
            {teams.map((tm) => (
              <div key={tm.id} className="review-team" style={{ '--team': tm.color } as CSSProperties}>
                <div className="rt-head">
                  <span>{tm.name}</span>
                  <span className="num">
                    {t.judge.total}: {formatScore(teamTotal(draft, tm.id, params))}
                  </span>
                </div>
                {params.map((p) => (
                  <div key={p.id} className="rt-row">
                    <span>{p.name}</span>
                    <b>{draft[tm.id]?.[p.id]}</b>
                  </div>
                ))}
              </div>
            ))}
            <div className="hint center">{t.judge.reviewHint}</div>
            <button className="primary lg block" disabled={sending} onClick={send}>
              {sending ? t.judge.sending : t.judge.confirmSend}
            </button>
            <button className="lg block" disabled={sending} onClick={() => setReviewing(false)}>
              {t.judge.backToEdit}
            </button>
          </div>
        </div>
      )}
      {toast && <Toast msg={toast.msg} bad={toast.bad} onDone={() => setToast(null)} />}
    </>
  );
}

function ScoreInput({
  min,
  max,
  value,
  disabled,
  onChange,
}: {
  min: number;
  max: number;
  value?: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  const count = max - min + 1;
  if (count <= 12) {
    const cols = count <= 4 ? 'c4' : count > 10 ? 'c6' : '';
    return (
      <div className={`nums ${cols}`}>
        {Array.from({ length: count }, (_, i) => min + i).map((v) => (
          <button key={v} type="button" disabled={disabled} className={value === v ? 'sel' : ''} onClick={() => onChange(v)} aria-pressed={value === v}>
            {v}
          </button>
        ))}
      </div>
    );
  }
  const cur = value ?? Math.round((min + max) / 2);
  return (
    <div className="stepper-in ltr">
      <button type="button" disabled={disabled} onClick={() => onChange(Math.max(min, cur - 1))}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        disabled={disabled}
        value={value ?? ''}
        placeholder="–"
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
        }}
      />
      <button type="button" disabled={disabled} onClick={() => onChange(Math.min(max, cur + 1))}>
        +
      </button>
      <span className="muted small">
        {min}–{max}
      </span>
    </div>
  );
}
