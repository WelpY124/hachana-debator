'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { EventState, Scene } from '@/lib/types';
import { isTopicHidden, matchLabel, nextPlayableMatch, plannedOrder, sidesOf, type MatchView } from '@/lib/bracket';
import { ballotTeamTotal, formatScore, summarize } from '@/lib/scoring';
import { soundSpec, useBuzzer, useNow } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { t } from '@/lib/strings';
import BracketView from '../BracketView';
import { formatTime, ownerLabel, Swatch, teamOf, timerInfo } from '../shared';
import { useAdmin } from './AdminApp';
import { JudgesMini } from './JudgesList';

type Step = 'prepare' | 'live' | 'scoring' | 'result';
const STEPS: Step[] = ['prepare', 'live', 'scoring', 'result'];

function stepOf(state: EventState, m: MatchView): Step {
  if (state.results[m.id]) return 'result';
  if (state.live.phase === 'running') return 'live';
  if (state.live.phase === 'ended') return 'scoring';
  return 'prepare';
}

export default function RunPanel() {
  const { snap, bracket } = useAdmin();
  const live = snap.state.live;
  const match = live.matchId ? bracket.byId[live.matchId] ?? null : null;
  const usable = !!(match && match.teamA && match.teamB);
  const [picking, setPicking] = useState(false);
  useEffect(() => setPicking(false), [live.matchId]);

  return (
    <div className="run">
      <div className="stack loose" style={{ minWidth: 0 }}>
        {!usable || picking ? (
          <PickStep onCancel={usable ? () => setPicking(false) : undefined} />
        ) : (
          <MatchFlow match={match!} onChangeMatch={() => setPicking(true)} />
        )}
      </div>
      <aside className="run-aside">
        <ProjectorPanel />
        <JudgesMini />
        <BracketMini />
      </aside>
    </div>
  );
}

function TeamChip({ color, name, small }: { color?: string; name?: string; small?: boolean }) {
  return (
    <span className={`team-chip${small ? ' small' : ''}`} style={{ '--team': color ?? '#888' } as CSSProperties}>
      <i />
      {name}
    </span>
  );
}

// ---------------------------------------------------------------- Match flow
function MatchFlow({ match, onChangeMatch }: { match: MatchView; onChangeMatch: () => void }) {
  const { snap, bracket } = useAdmin();
  const { state } = snap;
  const step = stepOf(state, match);
  const idx = STEPS.indexOf(step);
  const [forId, againstId] = sidesOf(state, match);
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);

  return (
    <div className="card">
      <div className="match-head">
        <div className="grow">
          <div className="round">{matchLabel(state, bracket, match)}</div>
          <div className="teams">
            <TeamChip color={forTeam?.color} name={forTeam?.name} />
            <span className="vs">{t.common.vs}</span>
            <TeamChip color={againstTeam?.color} name={againstTeam?.name} />
          </div>
        </div>
        <button className="small" onClick={onChangeMatch}>
          {t.admin.otherDebate}
        </button>
      </div>

      <div className="stepper" aria-label="steps">
        {STEPS.map((s, i) => (
          <div key={s} className={`st${i < idx ? ' done' : ''}${i === idx ? ' current' : ''}`} aria-current={i === idx ? 'step' : undefined}>
            <span className="n">{i < idx ? '✓' : i + 1}</span>
            <span className="lbl">{t.admin.steps[s]}</span>
          </div>
        ))}
      </div>

      {step === 'prepare' && <PrepareStep match={match} />}
      {step === 'live' && <LiveStep match={match} />}
      {step === 'scoring' && <ScoringStep match={match} />}
      {step === 'result' && <ResultStep match={match} onChangeMatch={onChangeMatch} />}
    </div>
  );
}

// ---------------------------------------------------------------- 1. Prepare
function PrepareStep({ match }: { match: MatchView }) {
  const { snap, act, openJudges } = useAdmin();
  const { state, judges } = snap;
  const meta = state.matchMeta[match.id];
  const [topic, setTopic] = useState(meta?.topic ?? '');
  const synced = useRef(meta?.topic ?? '');
  useEffect(() => {
    if ((meta?.topic ?? '') !== synced.current) {
      synced.current = meta?.topic ?? '';
      setTopic(meta?.topic ?? '');
    }
  }, [meta?.topic]);

  const saveTopic = async () => {
    if (topic === (meta?.topic ?? '')) return true;
    synced.current = topic;
    return act({ type: 'setMatchMeta', matchId: match.id, meta: { topic } });
  };
  const [forId, againstId] = sidesOf(state, match);
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);
  const poolEmpty = state.topicPool.length === 0;
  const secret = !!meta?.secret;
  const hidden = isTopicHidden(meta);

  return (
    <div className="step">
      <section className="stack tight">
        <label className="field">
          {t.admin.topic}
          <textarea
            rows={2}
            value={topic}
            placeholder={t.admin.topicPlaceholder}
            onChange={(e) => setTopic(e.target.value)}
            onBlur={saveTopic}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                (e.target as HTMLTextAreaElement).blur();
              }
            }}
          />
        </label>
        <div className="row">
          <button className="small" disabled={poolEmpty} onClick={() => act({ type: 'drawTopic', matchId: match.id })}>
            {t.admin.drawTopic}
          </button>
          <span className="hint">{poolEmpty ? t.admin.poolEmpty : t.admin.drawTopicHint}</span>
        </div>
        <div className={`secret-box${secret ? ' on' : ''}`}>
          <label className="check">
            <input type="checkbox" checked={secret} onChange={(e) => act({ type: 'setTopicSecret', matchId: match.id, secret: e.target.checked })} />
            <span>
              <b>{t.admin.secretTopic}</b>
              <span className="hint" style={{ display: 'block' }}>
                {t.admin.secretHint}
              </span>
            </span>
          </label>
          {secret &&
            (hidden ? (
              <button
                className="primary"
                disabled={!topic.trim()}
                onClick={async () => {
                  if (await saveTopic()) void act({ type: 'revealTopic', matchId: match.id });
                }}
              >
                {t.admin.revealTopic}
              </button>
            ) : (
              <span className="pill ok">{t.admin.revealedTopic}</span>
            ))}
        </div>
      </section>

      <section className="stack tight">
        <div className="card-title" style={{ marginBottom: 0 }}>
          {t.admin.sides}
        </div>
        <div className="row" style={{ alignItems: 'stretch', gap: '.75rem' }}>
          {[
            { team: forTeam, side: 'for' as const, label: state.settings.forLabel },
            { team: againstTeam, side: 'against' as const, label: state.settings.againstLabel },
          ].map(({ team, side, label }) => (
            <div key={side} className="side-box">
              <div className="label">
                <span className={`side-label ${side}`}>{label}</span>
              </div>
              <div className="name">
                <Swatch color={team?.color} /> {team?.name}
              </div>
            </div>
          ))}
        </div>
        <div className="row">
          <button className="small" onClick={() => act({ type: 'setMatchMeta', matchId: match.id, meta: { forTeamId: againstId } })}>
            ⇄ {t.admin.swapSides}
          </button>
          <button className="small" onClick={() => act({ type: 'coinFlip', matchId: match.id })}>
            {t.admin.coinFlip}
          </button>
          <span className="hint">{t.admin.coinFlipHint}</span>
        </div>
      </section>

      <div className="step-foot">
        <div className="hint">
          {judges.length ? (
            t.admin.judgesReady(judges.length)
          ) : (
            <>
              {t.admin.noJudgesYet} ·{' '}
              <button className="link" onClick={openJudges}>
                {t.admin.connectJudges}
              </button>
            </>
          )}
          <br />
          {t.admin.startHint}
        </div>
        <button
          className={`lg${hidden ? '' : ' primary'}`}
          onClick={async () => {
            if (hidden && !confirm(t.admin.confirmStartSecret)) return;
            if (await saveTopic()) void act({ type: 'startDebate' });
          }}
        >
          {t.admin.startDebate}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 2. Live
function LiveStep({ match }: { match: MatchView }) {
  const { snap, act } = useAdmin();
  const { state, judges, ballots } = snap;
  const { settings, live } = state;
  const now = useNow(200);
  const ti = timerInfo(live, settings, now);
  useBuzzer(ti.key, ti.remaining, ti.running, settings.buzzerAdmin, soundSpec(settings));
  const [forId, againstId] = sidesOf(state, match);
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);
  const pct = ti.duration > 0 ? Math.max(0, Math.min(100, (ti.remaining / ti.duration) * 100)) : 0;
  const last = live.stageIndex >= settings.stages.length - 1;
  const fresh = !ti.running && ti.remaining === ti.duration;
  const sentCount = judges.filter((j) => ballots[j.id]).length;

  return (
    <div className="step">
      <div className="row between" style={{ alignItems: 'flex-end', gap: '1rem' }}>
        <div className="stage-now">
          <span className="muted small">{t.stage.of(live.stageIndex + 1, settings.stages.length)}</span>
          <span className="name">{ti.stageName}</span>
          <span className="muted">{ownerLabel(ti.owner, settings, forTeam, againstTeam)}</span>
        </div>
        <div className="stack tight" style={{ alignItems: 'flex-end' }}>
          <span className={`pill ${ti.level === 'over' ? 'bad' : ti.running ? 'ok' : ''}`}>
            {ti.level === 'over' ? t.stage.timeUp : ti.running ? t.stage.running : t.stage.paused}
          </span>
          <div className={`clock-xl num ltr ${ti.level}`}>{formatClock(ti.remaining)}</div>
        </div>
      </div>
      <div className={`bar ${ti.level}`}>
        <div style={{ width: `${pct}%` }} />
      </div>

      <div className="row" style={{ gap: '.6rem' }}>
        {ti.running ? (
          <button className="lg" style={{ minWidth: 140 }} onClick={() => act({ type: 'timerPause' })}>
            {t.admin.pause}
          </button>
        ) : (
          <button className="primary lg" style={{ minWidth: 140 }} onClick={() => act({ type: 'timerStart' })}>
            {fresh ? t.admin.start : t.admin.resume}
          </button>
        )}
        <button className={`lg${ti.level === 'over' && !last ? ' primary' : ''}`} disabled={last} onClick={() => act({ type: 'stageNext' })}>
          {t.admin.nextStage} ←
        </button>
      </div>

      <div className="adjust-row">
        <span className="muted small">{t.admin.adjust}</span>
        <div className="adjust">
        {[-60, -15, 15, 60].map((d) => (
          <button key={d} className="small num" onClick={() => act({ type: 'timerAdjust', deltaMs: d * 1000 })}>
            <span className="ltr">
              {d > 0 ? '+' : '−'}
              {Math.abs(d) >= 60 ? `${Math.abs(d) / 60}` : `${Math.abs(d)}`}
            </span>{' '}
            {Math.abs(d) >= 60 ? t.common.minutes : t.common.seconds}
          </button>
        ))}
        </div>
        <span className="spacer" />
        <button className="small ghost" disabled={live.stageIndex === 0} onClick={() => act({ type: 'stagePrev' })}>
          → {t.admin.prevStage}
        </button>
        <button className="small ghost" onClick={() => act({ type: 'timerRestart' })}>
          {t.admin.restart}
        </button>
      </div>

      <section className="stack tight">
        <div className="card-title" style={{ marginBottom: 0 }}>
          {t.admin.allStages}
        </div>
        <div className="stage-list">
          {settings.stages.map((s, i) => (
            <button
              key={s.id}
              className={i === live.stageIndex ? 'current' : i < live.stageIndex ? 'done' : ''}
              onClick={() => i !== live.stageIndex && act({ type: 'stageGo', index: i })}
            >
              <span className="num faint" style={{ minWidth: '1.2em' }}>
                {i < live.stageIndex ? '✓' : i + 1}
              </span>
              <span className="grow" style={{ textAlign: 'start' }}>
                {s.name}
              </span>
              <span className="small muted">{ownerLabel(s.owner, settings, forTeam, againstTeam)}</span>
              <span className="num small ltr">{formatClock(s.durationSec * 1000)}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="step-foot">
        <div className="hint">
          {t.admin.judgesSent(sentCount, judges.length)}
          <br />
          {t.admin.endHint}
        </div>
        <button className={`lg${last && ti.level === 'over' ? ' primary' : ''}`} onClick={() => act({ type: 'endDebate' })}>
          {t.admin.endDebate}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 3. Scoring
function ScoringStep({ match }: { match: MatchView }) {
  const { snap, act } = useAdmin();
  const { state, judges } = snap;
  const { settings, live } = state;
  const params = settings.parameters;
  const [forId, againstId] = sidesOf(state, match) as [string, string];
  const teams = [teamOf(state, forId)!, teamOf(state, againstId)!];
  const ballots = Object.values(snap.ballots).filter((b) => b.matchId === match.id);
  const summary = summarize(ballots, forId, againstId, params, settings.winnerRule);
  const [pick, setPick] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const choice = pick ?? summary.leaderId;

  const rows = [
    ...judges.map((j) => ({ id: j.id, name: j.name, ballot: snap.ballots[j.id] })),
    ...ballots.filter((b) => !judges.some((j) => j.id === b.judgeId)).map((b) => ({ id: b.judgeId, name: b.judgeId, ballot: b })),
  ];
  const sentCount = rows.filter((r) => r.ballot).length;
  const waiting = rows.filter((r) => !r.ballot).map((r) => r.name);
  const metricFmt = (id: string) =>
    settings.winnerRule === 'majority'
      ? String(summary.votes[id])
      : settings.winnerRule === 'average'
        ? summary.teamAverages[id].toFixed(1)
        : formatScore(summary.teamTotals[id]);
  const metricName = settings.winnerRule === 'majority' ? t.admin.votes : settings.winnerRule === 'average' ? t.admin.averages : t.admin.totals;

  return (
    <div className="step">
      <section className="stack tight">
        <div className="progress-line">
          <span className="small">{t.admin.judgesSent(sentCount, rows.length)}</span>
          <div className="bar">
            <div style={{ width: `${rows.length ? (sentCount / rows.length) * 100 : 0}%` }} />
          </div>
          <span className={`pill ${live.scoringOpen ? 'ok' : ''}`}>{live.scoringOpen ? t.admin.scoringOpen : t.admin.scoringClosed}</span>
        </div>
        <div className="hint">{waiting.length ? `${t.admin.waitingFor} ${waiting.join(', ')}` : rows.length ? t.admin.allSent : t.admin.noBallots}</div>
      </section>

      <section className="stack tight">
        <div className="card-title" style={{ marginBottom: 0 }}>
          {t.admin.pickWinner}
          <span className="faint" style={{ fontWeight: 400 }}>
            · {t.admin.ruleUsed}: {t.settings.rules[settings.winnerRule]}
          </span>
        </div>
        <div className="choice-row">
          {teams.map((tm) => (
            <button key={tm.id} className={`choice${choice === tm.id ? ' on' : ''}`} onClick={() => setPick(tm.id)} aria-pressed={choice === tm.id}>
              <span className="cname">
                <Swatch color={tm.color} />
                {tm.name}
                {summary.leaderId === tm.id && <span className="pill">{t.admin.suggested}</span>}
              </span>
              {summary.ballotCount > 0 && (
                <>
                  <span className="metric num">{metricFmt(tm.id)}</span>
                  <span className="sub">
                    {metricName} · {t.admin.totals} {formatScore(summary.teamTotals[tm.id])} · {t.admin.votes} {summary.votes[tm.id]}
                  </span>
                </>
              )}
            </button>
          ))}
        </div>
        {summary.tie && <div className="banner">{t.admin.tie}</div>}
        {choice && summary.leaderId && choice !== summary.leaderId && <div className="hint">{t.admin.overrideNote}</div>}
      </section>

      {ballots.length > 0 && (
        <section className="stack tight">
          <div>
            <button className="link small" onClick={() => setDetails((x) => !x)}>
              {details ? t.admin.hideDetails : t.admin.showDetails}
            </button>
          </div>
          {details && (
            <div className="scroll-x">
              <table className="grid">
                <thead>
                  <tr>
                    <th className="name" rowSpan={2}>
                      {t.admin.judge}
                    </th>
                    {teams.map((tm) => (
                      <th key={tm.id} colSpan={params.length + 1} style={{ borderBottom: `2px solid ${tm.color}` }}>
                        {tm.name}
                      </th>
                    ))}
                    <th rowSpan={2} />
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
                      <td className="small muted">{r.ballot ? formatTime(r.ballot.submittedAt) : t.admin.notSent}</td>
                      <td>
                        {r.ballot && (
                          <button
                            className="small icon ghost"
                            title={`${t.admin.deleteBallot} ${r.name}`}
                            onClick={() => confirm(`${t.admin.deleteBallot} ${r.name}?`) && act({ type: 'deleteBallot', matchId: match.id, judgeId: r.id })}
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
          )}
        </section>
      )}

      <div className="step-foot">
        <button className="ghost" onClick={() => act({ type: 'resumeDebate' })}>
          → {t.admin.backToDebate}
        </button>
        <button className="small" onClick={() => act({ type: 'setScoringOpen', open: !live.scoringOpen })}>
          {live.scoringOpen ? t.admin.closeScoring : t.admin.openScoring}
        </button>
        <span className="spacer" />
        <button
          className="primary lg"
          disabled={!choice}
          onClick={() =>
            choice && act({ type: 'confirmWinner', matchId: match.id, winnerId: choice, decidedBy: choice === summary.leaderId ? 'auto' : 'admin' })
          }
        >
          {t.admin.confirmWinner}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 4. Result
function ResultStep({ match, onChangeMatch }: { match: MatchView; onChangeMatch: () => void }) {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const result = state.results[match.id];
  const winner = teamOf(state, result?.winnerId);
  const revealed = state.live.revealMatchId === match.id;
  const advanced = state.live.bracketAnim?.matchId === match.id;
  const next = nextPlayableMatch(bracket, state.settings.matchOrder);
  const totals = result?.totals
    ? Object.entries(result.totals)
        .map(([id, v]) => `${teamOf(state, id)?.name}: ${formatScore(v)}`)
        .join(' · ')
    : '';

  const steps = [
    { done: revealed, label: t.admin.revealWinner, onClick: () => act({ type: 'revealWinner', matchId: match.id }) },
    { done: advanced, label: t.admin.advanceBracket, onClick: () => act({ type: 'advanceBracket', matchId: match.id }) },
  ];
  const firstOpen = steps.findIndex((s) => !s.done);

  return (
    <div className="step">
      <div className="result-card" style={{ borderInlineStart: `4px solid ${winner?.color ?? 'var(--border)'}` }}>
        <div>
          <div className="muted small">{t.admin.winnerIs}</div>
          <div className="bigname">{winner?.name}</div>
          {totals && <div className="small muted num">{totals}</div>}
        </div>
      </div>

      <div className="result-actions">
        {steps.map((s, i) => (
          <div key={i} className={`ra${s.done ? ' done' : ''}`}>
            <span className="n">{s.done ? '✓' : i + 1}</span>
            <button className={i === firstOpen ? 'primary' : ''} onClick={s.onClick}>
              {s.label}
            </button>
            {s.done && <span className="small muted">{t.admin.revealed}</span>}
          </div>
        ))}
        <div className="ra">
          <span className="n">3</span>
          {next ? (
            <div className="row">
              <button className={firstOpen === -1 ? 'primary lg' : ''} onClick={() => act({ type: 'selectMatch', matchId: next.id })}>
                {t.admin.nextDebate}: {teamOf(state, next.teamA)?.name} {t.common.vs} {teamOf(state, next.teamB)?.name} ←
              </button>
              <button className="link small" onClick={onChangeMatch}>
                {t.admin.otherDebate}
              </button>
            </div>
          ) : (
            <span className="muted">{bracket.championId ? t.admin.tournamentDone : t.admin.pickNone}</span>
          )}
        </div>
      </div>

      <div className="step-foot">
        <span className="spacer" />
        <button className="small danger" onClick={() => confirm(t.admin.confirmReopen) && act({ type: 'reopenMatch', matchId: match.id })}>
          {t.admin.reopen}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Pick a debate
function PickStep({ onCancel }: { onCancel?: () => void }) {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const live = state.live;
  const ordered = plannedOrder(bracket, state.settings.matchOrder);
  const ready = ordered.filter((m) => m.status === 'ready');
  const done = ordered.filter((m) => m.status === 'decided');
  const waiting = ordered.filter((m) => m.status === 'waiting');
  const next = nextPlayableMatch(bracket, state.settings.matchOrder);
  const [showDone, setShowDone] = useState(false);
  const champion = teamOf(state, bracket.championId);
  const final = bracket.rounds[bracket.roundCount - 1][0];

  const select = (id: string) => {
    if (live.phase === 'running' && live.matchId && id !== live.matchId && !confirm(t.admin.confirmSwitchMatch)) return;
    void act({ type: 'selectMatch', matchId: id });
  };

  const item = (m: MatchView, primary: boolean) => {
    const a = teamOf(state, m.teamA);
    const b = teamOf(state, m.teamB);
    const topic = state.matchMeta[m.id]?.topic;
    return (
      <div key={m.id} className={`match-item${primary ? ' next' : ''}`}>
        <span className="mi-label">
          {matchLabel(state, bracket, m)}
          {primary && (
            <>
              <br />
              <span className="pill" style={{ marginTop: 4 }}>
                {t.admin.pickNext}
              </span>
            </>
          )}
        </span>
        <div className="grow">
          <div className="mi-teams">
            <TeamChip color={a?.color} name={a?.name} small /> <span className="faint">{t.common.vs}</span> <TeamChip color={b?.color} name={b?.name} small />
            {m.status === 'decided' && <span className="small muted">· {teamOf(state, m.winnerId)?.name} ✓</span>}
          </div>
          {topic && (
            <div className="small muted topic-line">
              {state.matchMeta[m.id]?.secret && <span className="pill">{t.admin.secretTopic}</span>} {topic}
            </div>
          )}
        </div>
        <button className={primary ? 'primary' : ''} onClick={() => select(m.id)}>
          {t.admin.pick}
        </button>
      </div>
    );
  };

  return (
    <div className="card stack loose">
      <div className="row between">
        <h2 style={{ fontSize: '1.2rem' }}>{t.admin.pickTitle}</h2>
        {onCancel && (
          <button className="small ghost" onClick={onCancel}>
            {t.common.cancel}
          </button>
        )}
      </div>

      {champion && ready.length === 0 ? (
        <div className="result-card" style={{ borderInlineStart: `4px solid ${champion.color}` }}>
          <div className="grow">
            <div className="muted small">{t.admin.tournamentDone}</div>
            <div className="bigname">
              {t.admin.champion}: {champion.name}
            </div>
          </div>
          <button className="primary" onClick={() => act({ type: 'revealWinner', matchId: final.id })}>
            {t.admin.showChampion}
          </button>
        </div>
      ) : ready.length === 0 ? (
        <p className="muted">{t.admin.pickNone}</p>
      ) : (
        <>
          <div className="match-list">{ready.map((m) => item(m, m.id === next?.id))}</div>
          {ready.length > 1 && <p className="hint">{t.admin.orderHint}</p>}
        </>
      )}

      {waiting.length > 0 && (
        <p className="hint">
          {t.admin.pickWaiting}: {waiting.map((m) => matchLabel(state, bracket, m)).join(' · ')}
        </p>
      )}

      {done.length > 0 && (
        <div className="stack tight">
          <div>
            <button className="link small" onClick={() => setShowDone((x) => !x)}>
              {t.admin.pickDone} ({done.length})
            </button>
          </div>
          {showDone && <div className="match-list">{done.map((m) => item(m, false))}</div>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Side column
function ProjectorPanel() {
  const { snap, bracket, act } = useAdmin();
  const live = snap.state.live;
  const scenes: Scene[] = ['holding', 'bracket', 'debate', 'winner'];
  const match = live.matchId ? bracket.byId[live.matchId] : null;
  const decided = match && snap.state.results[match.id];
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="card">
      <div className="card-title">
        {t.admin.projector}
        <span className="spacer" />
        <span className="small" style={{ fontWeight: 400 }}>
          {t.admin.nowShowing}: <b style={{ color: 'var(--text)' }}>{t.admin.scene[live.scene]}</b>
        </span>
      </div>
      <div className="preview-frame" ref={frameRef}>
        <iframe src="/screen?embed=1" title="preview" style={{ transform: `scale(${scale})` } as CSSProperties} tabIndex={-1} />
      </div>
      <div className="hint" style={{ margin: '.75rem 0 .35rem' }}>
        {t.admin.override}
      </div>
      <div className="seg">
        {scenes.map((s) => (
          <button
            key={s}
            className={live.scene === s ? 'on' : ''}
            disabled={s === 'winner' && !live.revealMatchId && !decided}
            onClick={() =>
              s === 'winner' && decided && match && live.revealMatchId !== match.id
                ? act({ type: 'revealWinner', matchId: match.id })
                : act({ type: 'setScene', scene: s })
            }
          >
            {t.admin.scene[s]}
          </button>
        ))}
      </div>
    </div>
  );
}

function BracketMini() {
  const { snap, bracket } = useAdmin();
  const now = useNow(2000);
  return (
    <div className="card">
      <div className="card-title">{t.admin.bracket}</div>
      <div className="admin-bracket">
        <BracketView state={snap.state} bracket={bracket} now={now} liveMatchId={snap.state.live.matchId} showTopics={false} />
      </div>
    </div>
  );
}
