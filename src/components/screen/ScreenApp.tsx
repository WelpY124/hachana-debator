'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { PublicState, Team } from '@/lib/types';
import { buildBracket, matchLabel, sidesOf, type Bracket, type MatchView } from '@/lib/bracket';
import { audioReady, unlockAudio, useBuzzer, useNow, usePoll } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { t } from '@/lib/strings';
import BracketView from '../BracketView';
import { ownerLabel, teamOf, timerInfo } from '../shared';

interface StateResponse {
  rev: number;
  serverNow: number;
  unchanged?: boolean;
  state?: PublicState;
}

export default function ScreenApp({ embedded = false }: { embedded?: boolean }) {
  const { data, online } = usePoll<StateResponse>((rev) => `/api/state${rev !== null ? `?rev=${rev}` : ''}`, {
    interval: 1000,
  });
  const state = data?.state;
  const now = useNow(200);
  const bracket = useMemo(() => (state ? buildBracket(state) : null), [state]);
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setSoundOn(audioReady()), 1000);
    return () => clearInterval(id);
  }, []);

  if (!state || !bracket) return <div className="screen" />;

  const accent = { '--accent': state.settings.accentColor } as CSSProperties;
  const live = state.live;
  const match = live.matchId ? bracket.byId[live.matchId] : null;

  let scene: React.ReactNode;
  switch (live.scene) {
    case 'bracket':
      scene = <BracketScene state={state} bracket={bracket} now={now} />;
      break;
    case 'debate':
      scene = match ? <DebateScene state={state} bracket={bracket} match={match} now={now} buzz={!embedded} /> : <HoldingScene state={state} bracket={bracket} />;
      break;
    case 'winner':
      scene = <WinnerScene state={state} bracket={bracket} />;
      break;
    default:
      scene = <HoldingScene state={state} bracket={bracket} />;
  }

  return (
    <div className="screen" style={accent}>
      <div key={live.scene} className="screen-scene-wrap">
        {scene}
      </div>
      <FlashOverlay state={state} bracket={bracket} now={now} />
      {!online && !embedded && <div className="screen-offline banner bad">{t.common.offline}</div>}
      {!embedded && (
        <div className="screen-controls">
          {state.settings.buzzerScreen && !soundOn && (
            <button className="small" onClick={() => setSoundOn(unlockAudio())}>
              {t.screen.enableSound}
            </button>
          )}
          <button
            className="small"
            onClick={() => {
              unlockAudio();
              if (document.fullscreenElement) void document.exitFullscreen();
              else void document.documentElement.requestFullscreen().catch(() => {});
            }}
          >
            {t.screen.fullscreen}
          </button>
        </div>
      )}
    </div>
  );
}

function TopBar({ state, right }: { state: PublicState; right?: string }) {
  return (
    <div className="screen-top">
      {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" />}
      <div className="event">{state.settings.eventName}</div>
      {right && <div className="round">{right}</div>}
    </div>
  );
}

function HoldingScene({ state, bracket }: { state: PublicState; bracket: Bracket }) {
  const m = state.live.matchId ? bracket.byId[state.live.matchId] : null;
  const [forId, againstId] = m ? sidesOf(state, m) : [null, null];
  const a = teamOf(state, forId);
  const b = teamOf(state, againstId);
  return (
    <div className="screen-scene holding">
      {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" />}
      <h1>{state.settings.eventName}</h1>
      {state.settings.subtitle && <div className="sub">{state.settings.subtitle}</div>}
      {m && a && b && (
        <div className="next">
          <div className="muted">{t.screen.nextUp} · {matchLabel(state, bracket, m)}</div>
          <div style={{ fontSize: '1.6em', fontWeight: 800, marginTop: '1cqh' }}>
            <span style={{ color: a.color }}>{a.name}</span>
            <span className="muted" style={{ margin: '0 .6em', fontWeight: 400 }}>{t.common.vs}</span>
            <span style={{ color: b.color }}>{b.name}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function BracketScene({ state, bracket, now }: { state: PublicState; bracket: Bracket; now: number }) {
  return (
    <div className="screen-scene">
      <TopBar state={state} />
      <div className="screen-bracket">
        <BracketView state={state} bracket={bracket} now={now} liveMatchId={state.live.matchId} animate />
      </div>
    </div>
  );
}

function DebateScene({
  state,
  bracket,
  match,
  now,
  buzz,
}: {
  state: PublicState;
  bracket: Bracket;
  match: MatchView;
  now: number;
  buzz: boolean;
}) {
  const { settings, live } = state;
  const [forId, againstId] = sidesOf(state, match);
  const forTeam = teamOf(state, forId);
  const againstTeam = teamOf(state, againstId);
  const ti = timerInfo(live, settings, now);
  useBuzzer(ti.key, ti.remaining, ti.running, buzz && settings.buzzerScreen && live.phase === 'running');
  const topic = state.matchMeta[match.id]?.topic;
  const pct = ti.duration > 0 ? Math.max(0, Math.min(100, (ti.remaining / ti.duration) * 100)) : 0;
  const running = live.phase === 'running';
  const activeFor = running && (ti.owner === 'for' || ti.owner === 'both');
  const activeAgainst = running && (ti.owner === 'against' || ti.owner === 'both');
  const neutral = !running || ti.owner === 'none';

  const teamCard = (team: Team | null, side: 'for' | 'against', active: boolean) => (
    <div
      className={`debate-team${active ? ' active' : ''}${neutral ? ' neutral' : ''}`}
      style={{ '--team': team?.color ?? '#888' } as CSSProperties}
    >
      <div className={`side ${side}`}>{side === 'for' ? settings.forLabel : settings.againstLabel}</div>
      <div className="name">{team?.name ?? t.common.tbd}</div>
      <div className="speaking">🎤 {t.stage.speaking.replace(':', '')}</div>
    </div>
  );

  const nextStage = settings.stages[live.stageIndex + 1];

  return (
    <div className="screen-scene">
      <TopBar state={state} right={matchLabel(state, bracket, match)} />
      {topic && <div className="debate-topic">{topic}</div>}
      <div className="debate-main">
        {teamCard(forTeam, 'for', activeFor)}
        <div className={`big-timer ${live.phase === 'ended' ? '' : ti.level}`}>
          {live.phase === 'ended' ? (
            <>
              <div className="ended">{t.screen.debateEnded}</div>
              <div className="state">{live.scoringOpen ? t.screen.judgesScoring : ''}</div>
            </>
          ) : (
            <>
              <div className="stage-name">{ti.stageName}</div>
              <div className="muted" style={{ fontSize: '1.3em' }}>{ownerLabel(ti.owner, settings, forTeam, againstTeam)}</div>
              <div className="clock num">{formatClock(ti.remaining)}</div>
              <div className="bar">
                <div style={{ width: `${pct}%` }} />
              </div>
              <div className="state">
                {ti.level === 'over' ? t.stage.timeUp : !ti.running ? t.stage.paused : nextStage ? `${t.stage.next} ${nextStage.name} · ${ownerLabel(nextStage.owner, settings, forTeam, againstTeam)}` : t.stage.lastStage}
              </div>
            </>
          )}
        </div>
        {teamCard(againstTeam, 'against', activeAgainst)}
      </div>
      <div className="stage-strip">
        {settings.stages.map((s, i) => (
          <div key={s.id} className={`st${i === live.stageIndex && live.phase !== 'ended' ? ' current' : ''}${i < live.stageIndex || live.phase === 'ended' ? ' done' : ''}`}>
            <div>{s.name}</div>
            <div className="who">
              {ownerLabel(s.owner, settings, forTeam, againstTeam)} · {formatClock(s.durationSec * 1000)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WinnerScene({ state, bracket }: { state: PublicState; bracket: Bracket }) {
  const id = state.live.revealMatchId;
  const m = id ? bracket.byId[id] : null;
  const winner = m ? teamOf(state, m.winnerId) : null;
  if (!m || !winner) return <HoldingScene state={state} bracket={bracket} />;
  const isFinal = m.kind === 'main' && m.round === bracket.roundCount - 1;
  return (
    <div className="screen-scene winner-scene" style={{ '--team': winner.color } as CSSProperties}>
      <Confetti colors={[winner.color, state.settings.accentColor, '#ffffff']} />
      <div className="label">
        {isFinal ? t.screen.champion : `${t.screen.winnerOf} · ${matchLabel(state, bracket, m)}`}
      </div>
      <div className="wname">{winner.name}</div>
      <div className="trophy">{isFinal ? '🏆' : '🎉'}</div>
      {state.matchMeta[m.id]?.topic && <div className="topic">{state.matchMeta[m.id].topic}</div>}
    </div>
  );
}

function Confetti({ colors }: { colors: string[] }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 90 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 4,
        dur: 3.5 + Math.random() * 3,
        color: colors[i % colors.length],
        rot: Math.random() * 360,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colors.join()],
  );
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p, i) => (
        <i
          key={i}
          style={{
            left: `${p.left}%`,
            background: p.color,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.dur}s`,
            transform: `rotate(${p.rot}deg)`,
          }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Flash overlays
const FLASH_MS = { coin: 7000, topic: 8000, draw: 0 } as const;

function FlashOverlay({ state, bracket, now }: { state: PublicState; bracket: Bracket; now: number }) {
  const f = state.live.flash;
  if (!f || f.type === 'draw' || now - f.at > FLASH_MS[f.type] || now - f.at < -2000) return null;
  if (f.type === 'coin') return <CoinOverlay key={f.id} state={state} bracket={bracket} />;
  return <TopicOverlay key={f.id} state={state} />;
}

function CoinOverlay({ state, bracket }: { state: PublicState; bracket: Bracket }) {
  const f = state.live.flash!;
  const m = f.matchId ? bracket.byId[f.matchId] : null;
  const a = teamOf(state, m?.teamA);
  const b = teamOf(state, m?.teamB);
  const winner = teamOf(state, f.teamId);
  if (!a || !b || !winner) return null;
  const turns = winner.id === a.id ? 1800 : 1980;
  return (
    <div className="overlay">
      <h2>{t.screen.coinFlip}</h2>
      <div className="coin-wrap">
        <div className="coin" style={{ '--turns': `${turns}deg` } as CSSProperties}>
          <div className="face" style={{ background: a.color }}>{a.name}</div>
          <div className="face back" style={{ background: b.color }}>{b.name}</div>
        </div>
      </div>
      <div className="result">
        <span style={{ color: winner.color }}>{winner.name}</span> – {state.settings.forLabel}
      </div>
    </div>
  );
}

function TopicOverlay({ state }: { state: PublicState }) {
  const f = state.live.flash!;
  const final = f.topic ?? '';
  const pool = state.topicPool.length > 1 ? state.topicPool : [final];
  const [shown, setShown] = useState(pool[0]);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    let delay = 60;
    let elapsed = 0;
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      elapsed += delay;
      if (elapsed > 2600) {
        setShown(final);
        setLanded(true);
        return;
      }
      i = (i + 1) % pool.length;
      setShown(pool[i]);
      delay *= 1.12;
      timer = setTimeout(step, delay);
    };
    timer = setTimeout(step, delay);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.id]);
  return (
    <div className="overlay">
      <h2>{t.screen.topicDraw}</h2>
      <div className={`topic-slot ${landed ? 'landed' : 'spinning'}`}>{shown}</div>
    </div>
  );
}
