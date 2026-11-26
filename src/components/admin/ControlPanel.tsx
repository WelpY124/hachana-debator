'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Scene } from '@/lib/types';
import { matchLabel, nextPlayableMatch, sidesOf, type MatchView } from '@/lib/bracket';
import { summarize, ballotTeamTotal, formatScore } from '@/lib/scoring';
import { useBuzzer, useNow } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { t } from '@/lib/strings';
import BracketView from '../BracketView';
import { formatTime, ownerLabel, ownerShort, Swatch, teamOf, timerInfo } from '../shared';
import { useAdmin } from './AdminApp';
import JudgesList, { JudgeLinkBox } from './JudgesList';

export default function ControlPanel() {
  const { snap, bracket } = useAdmin();
  const live = snap.state.live;
  const match = live.matchId ? bracket.byId[live.matchId] ?? null : null;
  return (
    <div className="cp-grid">
      <div className="cp-col">
        <CurrentDebate match={match} />
        {match && <TimerCard match={match} />}
        {match && match.teamA && match.teamB && <ScoringCard match={match} />}
      </div>
      <div className="cp-col">
        <ProjectorCard match={match} />
        <div className="card">
          <h3>{t.admin.judges}</h3>
          <JudgeLinkBox compact />
          <div style={{ marginTop: '.8rem' }}>
            <JudgesList />
          </div>
        </div>
        <BracketCard />
      </div>
    </div>
  );
}

function matchOptionLabel(snap: ReturnType<typeof useAdmin>['snap'], bracket: ReturnType<typeof useAdmin>['bracket'], m: MatchView) {
  const a = teamOf(snap.state, m.teamA)?.name ?? t.common.tbd;
  const b = teamOf(snap.state, m.teamB)?.name ?? (m.status === 'bye' ? t.common.bye : t.common.tbd);
  const status = m.status === 'decided' ? ' ✓' : m.status === 'bye' ? ` (${t.common.bye})` : '';
  return `${matchLabel(snap.state, bracket, m)}: ${a} ${t.common.vs} ${b}${status}`;
}

function CurrentDebate({ match }: { match: MatchView | null }) {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const live = state.live;
  const next = nextPlayableMatch(bracket);
  const meta = match ? state.matchMeta[match.id] : undefined;
  const [topic, setTopic] = useState(meta?.topic ?? '');
  const topicRef = useRef(meta?.topic ?? '');
  useEffect(() => {
    // Sync from server unless the admin is typing something different.
    if ((meta?.topic ?? '') !== topicRef.current) {
      topicRef.current = meta?.topic ?? '';
      setTopic(meta?.topic ?? '');
    }
  }, [meta?.topic, match?.id]);

  const select = (id: string | null) => {
    if (live.phase === 'running' && id !== live.matchId && !confirm(t.admin.confirmSwitchMatch)) return;
    void act({ type: 'selectMatch', matchId: id });
  };
  const saveTopic = () => {
    if (!match || topic === (meta?.topic ?? '')) return;
    topicRef.current = topic;
    void act({ type: 'setMatchMeta', matchId: match.id, meta: { topic } });
  };

  const [forId, againstId] = match ? sidesOf(state, match) : [null, null];
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);
  const ready = !!(match?.teamA && match.teamB);

  return (
    <div className="card">
      <h3>
        {t.admin.currentDebate}
        {match && (
          <span className={`pill ${live.phase === 'running' ? 'live' : live.phase === 'ended' ? 'ok' : ''}`}>
            {live.phase === 'running' ? t.admin.phaseRunning : live.phase === 'ended' ? t.admin.phaseEnded : t.admin.phaseSetup}
          </span>
        )}
      </h3>
      <div className="row">
        <select className="grow" value={live.matchId ?? ''} onChange={(e) => select(e.target.value || null)}>
          <option value="">{t.admin.noMatchSelected}</option>
          {bracket.order.map((m) => (
            <option key={m.id} value={m.id} disabled={!(m.teamA && m.teamB)}>
              {matchOptionLabel(snap, bracket, m)}
            </option>
          ))}
        </select>
        {next && next.id !== live.matchId && (
          <button onClick={() => select(next.id)}>{t.admin.nextInLine}</button>
        )}
      </div>

      {match && (
        <div className="col" style={{ marginTop: '.9rem', gap: '.8rem' }}>
          <div className="row" style={{ gap: '1.2rem' }}>
            <div className="team-line">
              <span className="side-tag for">{state.settings.forLabel}</span>
              <Swatch color={forTeam?.color} /> {forTeam?.name ?? t.common.tbd}
            </div>
            <div className="team-line">
              <span className="side-tag against">{state.settings.againstLabel}</span>
              <Swatch color={againstTeam?.color} /> {againstTeam?.name ?? t.common.tbd}
            </div>
            <span className="spacer" />
            {ready && (
              <>
                <button
                  className="small"
                  disabled={live.phase === 'running'}
                  onClick={() => act({ type: 'setMatchMeta', matchId: match.id, meta: { forTeamId: againstId } })}
                >
                  ⇄ {t.admin.sides}
                </button>
                <button className="small" disabled={live.phase === 'running'} onClick={() => act({ type: 'coinFlip', matchId: match.id })}>
                  {t.admin.coinFlip}
                </button>
              </>
            )}
          </div>
          <label className="field">
            {t.admin.topic}
            <div className="row nowrap">
              <input
                className="grow"
                value={topic}
                placeholder={t.admin.topicPlaceholder}
                onChange={(e) => setTopic(e.target.value)}
                onBlur={saveTopic}
                onKeyDown={(e) => e.key === 'Enter' && saveTopic()}
              />
              <button
                className="small"
                disabled={state.topicPool.length === 0}
                title={state.topicPool.length === 0 ? t.settings.topicPool : ''}
                onClick={() => act({ type: 'drawTopic', matchId: match.id })}
              >
                {t.admin.drawTopic}
              </button>
            </div>
          </label>
          <div className="row">
            {live.phase === 'setup' && (
              <button className="primary big" disabled={!ready || match.status === 'decided'} onClick={() => act({ type: 'startDebate' })}>
                {t.admin.startDebate}
              </button>
            )}
            {live.phase === 'running' && (
              <button className="danger big" onClick={() => act({ type: 'endDebate' })}>
                {t.admin.endDebate}
              </button>
            )}
            {live.phase === 'ended' && match.status !== 'decided' && <span className="muted">↓ {t.admin.scoring}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function TimerCard({ match }: { match: MatchView }) {
  const { snap, act } = useAdmin();
  const { state } = snap;
  const { settings, live } = state;
  const now = useNow(200);
  const ti = timerInfo(live, settings, now);
  useBuzzer(ti.key, ti.remaining, ti.running, settings.buzzerAdmin && live.phase === 'running');
  const [forId, againstId] = sidesOf(state, match);
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);
  const disabled = live.phase !== 'running';

  return (
    <div className="card">
      <h3>
        {t.admin.timer}
        {!disabled && (
          <span className={`pill ${ti.level === 'over' ? 'bad' : ti.running ? 'ok' : 'warn'}`}>
            {ti.level === 'over' ? t.stage.timeUp : ti.running ? '▶' : t.stage.paused}
          </span>
        )}
      </h3>
      <div className="row" style={{ alignItems: 'flex-end', gap: '1.2rem' }}>
        <div className={`admin-clock num ${disabled ? '' : ti.level}`}>{formatClock(ti.remaining)}</div>
        <div className="col" style={{ gap: '.1rem' }}>
          <div style={{ fontWeight: 600, fontSize: '1.15rem' }}>
            {live.stageIndex + 1}. {ti.stageName}
          </div>
          <div className="muted">{ownerLabel(ti.owner, settings, forTeam, againstTeam)}</div>
        </div>
      </div>
      <div className="row" style={{ marginTop: '.8rem' }}>
        {ti.running ? (
          <button className="big" disabled={disabled} onClick={() => act({ type: 'timerPause' })}>
            {t.admin.pause}
          </button>
        ) : (
          <button className="primary big" disabled={disabled} onClick={() => act({ type: 'timerStart' })}>
            {t.admin.start}
          </button>
        )}
        <button disabled={disabled} onClick={() => act({ type: 'stagePrev' })}>
          {t.admin.prevStage}
        </button>
        <button disabled={disabled || live.stageIndex >= settings.stages.length - 1} onClick={() => act({ type: 'stageNext' })}>
          {t.admin.nextStage}
        </button>
        <button disabled={disabled} onClick={() => act({ type: 'timerRestart' })}>
          {t.admin.restart}
        </button>
      </div>
      <div className="row" style={{ marginTop: '.5rem' }}>
        {[-60, -15, 15, 60].map((d) => (
          <button key={d} className="small num" disabled={disabled} onClick={() => act({ type: 'timerAdjust', deltaMs: d * 1000 })}>
            {d > 0 ? '+' : '−'}
            {Math.abs(d) >= 60 ? `${Math.abs(d) / 60} ${t.common.minutes}` : `${Math.abs(d)} ${t.common.seconds}`}
          </button>
        ))}
      </div>
      <h4 className="muted small" style={{ marginTop: '1rem' }}>
        {t.admin.stages}
      </h4>
      <div className="stage-list">
        {settings.stages.map((s, i) => (
          <button
            key={s.id}
            className={`stage-item${i === live.stageIndex ? ' current' : ''}${i < live.stageIndex ? ' done' : ''}`}
            disabled={disabled}
            onClick={() => act({ type: 'stageGo', index: i })}
          >
            <span className="num muted">{i + 1}</span>
            <span className="grow">{s.name}</span>
            <span className="small muted">{ownerShort(s.owner, settings)}</span>
            <span className="num small">{formatClock(s.durationSec * 1000)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ScoringCard({ match }: { match: MatchView }) {
  const { snap, act } = useAdmin();
  const { state, judges } = snap;
  const { settings, live } = state;
  const params = settings.parameters;
  const [forId, againstId] = sidesOf(state, match) as [string, string];
  const teams = [teamOf(state, forId)!, teamOf(state, againstId)!];
  const ballots = Object.values(snap.ballots).filter((b) => b.matchId === match.id);
  const summary = summarize(ballots, forId, againstId, params, settings.winnerRule);
  const result = state.results[match.id];
  const [pick, setPick] = useState<string | null>(null);
  const isLive = live.matchId === match.id;
  const choice = pick ?? result?.winnerId ?? summary.leaderId;

  useEffect(() => setPick(null), [match.id, result?.winnerId]);

  const rows = [
    ...judges.map((j) => ({ id: j.id, name: j.name, ballot: snap.ballots[j.id] })),
    ...ballots.filter((b) => !judges.some((j) => j.id === b.judgeId)).map((b) => ({ id: b.judgeId, name: `(${b.judgeId})`, ballot: b })),
  ];
  const sentCount = rows.filter((r) => r.ballot).length;

  const metricLabel = settings.winnerRule === 'majority' ? t.admin.votes : settings.winnerRule === 'average' ? t.admin.averages : t.admin.totals;

  return (
    <div className="card">
      <h3>
        {t.admin.scoring}
        <span className={`pill ${live.scoringOpen ? 'ok' : ''}`}>{live.scoringOpen ? t.admin.scoringOpen : t.admin.scoringClosed}</span>
        <span className="pill">{t.admin.sentCount(sentCount, rows.length)}</span>
        <span className="spacer" />
        {isLive && live.phase !== 'setup' && (
          <button className="small" onClick={() => act({ type: 'setScoringOpen', open: !live.scoringOpen })}>
            {live.scoringOpen ? t.admin.closeScoring : t.admin.openScoring}
          </button>
        )}
      </h3>

      <div className="scroll-x">
        <table className="grid">
          <thead>
            <tr>
              <th className="name" rowSpan={2}>
                {t.admin.judge}
              </th>
              {teams.map((tm) => (
                <th key={tm.id} colSpan={params.length + 1} style={{ borderBottom: `3px solid ${tm.color}` }}>
                  {tm.name}
                </th>
              ))}
              <th rowSpan={2}>{t.admin.status}</th>
              <th rowSpan={2} />
            </tr>
            <tr>
              {teams.map((tm) => [
                ...params.map((p) => (
                  <th key={tm.id + p.id} title={p.name}>
                    {p.name.length > 10 ? p.name.slice(0, 9) + '…' : p.name}
                  </th>
                )),
                <th key={tm.id + 'tot'}>{t.judge.total}</th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="name">{r.name}</td>
                {teams.map((tm) => [
                  ...params.map((p) => (
                    <td key={tm.id + p.id} className="num">
                      {r.ballot?.scores[tm.id]?.[p.id] ?? '–'}
                    </td>
                  )),
                  <td key={tm.id + 'tot'} className="num total">
                    {r.ballot ? formatScore(ballotTeamTotal(r.ballot, tm.id, params)) : '–'}
                  </td>,
                ])}
                <td className="small">{r.ballot ? `✓ ${formatTime(r.ballot.submittedAt)}` : <span className="muted">{t.admin.notSent}</span>}</td>
                <td>
                  {r.ballot && (
                    <button
                      className="small icon danger"
                      title={t.admin.deleteBallot}
                      onClick={() => confirm(t.admin.deleteBallot + '?') && act({ type: 'deleteBallot', matchId: match.id, judgeId: r.id })}
                    >
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {summary.ballotCount === 0 ? (
        <p className="muted">{t.admin.noBallots}</p>
      ) : (
        <div className="row" style={{ marginTop: '.8rem', gap: '1.5rem', alignItems: 'stretch' }}>
          {teams.map((tm) => (
            <div key={tm.id} className="card" style={{ flex: 1, minWidth: 180, borderTop: `4px solid ${tm.color}`, padding: '.6rem .8rem' }}>
              <div style={{ fontWeight: 700 }}>
                {tm.name} {summary.leaderId === tm.id && '👑'}
              </div>
              <div className="small num">
                {t.admin.totals}: <b>{formatScore(summary.teamTotals[tm.id])}</b>
              </div>
              <div className="small num">
                {t.admin.averages}: <b>{formatScore(summary.teamAverages[tm.id])}</b>
              </div>
              <div className="small num">
                {t.admin.votes}: <b>{summary.votes[tm.id]}</b>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="small muted" style={{ margin: '.6rem 0' }}>
        {t.admin.ruleUsed}: {t.settings.rules[settings.winnerRule]} ({metricLabel})
      </p>
      {summary.tie && <div className="banner small">{t.admin.tie}</div>}

      <div className="row" style={{ marginTop: '.8rem' }}>
        {result && (
          <span className="pill ok">
            {t.admin.decided} {teamOf(state, result.winnerId)?.name}
          </span>
        )}
        <span>{t.admin.pickWinner}:</span>
        {teams.map((tm) => (
          <button
            key={tm.id}
            className={choice === tm.id ? 'active' : ''}
            onClick={() => setPick(tm.id)}
            style={choice === tm.id ? ({ background: tm.color } as CSSProperties) : undefined}
          >
            {tm.name}
          </button>
        ))}
        <button
          className="ok"
          disabled={!choice || (result?.winnerId === choice)}
          onClick={() =>
            choice &&
            act({ type: 'confirmWinner', matchId: match.id, winnerId: choice, decidedBy: choice === summary.leaderId ? 'auto' : 'admin' })
          }
        >
          {t.admin.confirmWinner}
        </button>
        {result && (
          <button className="small danger" onClick={() => confirm(t.admin.confirmReopen) && act({ type: 'reopenMatch', matchId: match.id })}>
            {t.admin.reopen}
          </button>
        )}
      </div>
      {choice && summary.leaderId && choice !== summary.leaderId && <p className="small muted">{t.admin.overrideNote}</p>}
    </div>
  );
}

function ProjectorCard({ match }: { match: MatchView | null }) {
  const { snap, act } = useAdmin();
  const live = snap.state.live;
  const scenes: Scene[] = ['holding', 'bracket', 'debate', 'winner'];
  const decided = match && snap.state.results[match.id];
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="card">
      <h3>{t.admin.projector}</h3>
      <div className="row">
        {scenes.map((s) => (
          <button
            key={s}
            className={live.scene === s ? 'active' : ''}
            disabled={s === 'winner' && !live.revealMatchId && !decided}
            onClick={() => (s === 'winner' && decided && match ? act({ type: 'revealWinner', matchId: match.id }) : act({ type: 'setScene', scene: s }))}
          >
            {t.admin.scene[s]}
          </button>
        ))}
      </div>
      <div className="row" style={{ marginTop: '.5rem' }}>
        <button className="primary" disabled={!decided} onClick={() => match && act({ type: 'revealWinner', matchId: match.id })}>
          {t.admin.revealWinner}
        </button>
        <button disabled={!decided} onClick={() => match && act({ type: 'advanceBracket', matchId: match.id })}>
          {t.admin.advanceBracket}
        </button>
      </div>
      <div className="small muted" style={{ margin: '.7rem 0 .3rem' }}>
        {t.admin.preview} · {t.admin.nowShowing} <b>{t.admin.scene[live.scene]}</b>
      </div>
      <div className="preview-frame" ref={frameRef}>
        <iframe src="/screen?embed=1" title="preview" style={{ transform: `scale(${scale})` }} tabIndex={-1} />
      </div>
    </div>
  );
}

function BracketCard() {
  const { snap, bracket, act } = useAdmin();
  const now = useNow(1000);
  const live = snap.state.live;
  return (
    <div className="card">
      <h3>
        {t.admin.bracket} <span className="small muted">({t.admin.clickToSelect})</span>
      </h3>
      <div className="admin-bracket">
        <BracketView
          state={snap.state}
          bracket={bracket}
          now={now}
          liveMatchId={live.matchId}
          selectedId={live.matchId}
          showTopics={false}
          onSelect={(id) => {
            const m = bracket.byId[id];
            if (!m?.teamA || !m.teamB || id === live.matchId) return;
            if (live.phase === 'running' && !confirm(t.admin.confirmSwitchMatch)) return;
            void act({ type: 'selectMatch', matchId: id });
          }}
        />
      </div>
    </div>
  );
}
