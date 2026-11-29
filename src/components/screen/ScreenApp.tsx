'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { PublicState, Team } from '@/lib/types';
import { buildBracket, matchLabel, sidesOf, type Bracket, type MatchView } from '@/lib/bracket';
import { audioReady, unlockAudio, useBuzzer, useNow, usePoll } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { t } from '@/lib/strings';
import BracketView from '../BracketView';
import { onColor, ownerLabel, teamOf, timerInfo } from '../shared';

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

  const vars = {
    '--accent': state.settings.accentColor,
    '--on-accent': onColor(state.settings.accentColor),
  } as CSSProperties;
  const live = state.live;
  const match = live.matchId ? bracket.byId[live.matchId] : null;

  let scene: React.ReactNode;
  switch (live.scene) {
    case 'bracket':
      scene = <BracketScene state={state} bracket={bracket} now={now} />;
      break;
    case 'debate':
      scene =
        match && match.teamA && match.teamB ? (
          <DebateScene state={state} bracket={bracket} match={match} now={now} buzz={!embedded} />
        ) : (
          <HoldingScene state={state} bracket={bracket} />
        );
      break;
    case 'winner':
      scene = <WinnerScene state={state} bracket={bracket} />;
      break;
    default:
      scene = <HoldingScene state={state} bracket={bracket} />;
  }

  const needsSound = state.settings.buzzerScreen && !soundOn;
  return (
    <div className="screen" style={vars}>
      <div key={live.scene}>{scene}</div>
      <FlashOverlay state={state} bracket={bracket} now={now} />
      {!online && !embedded && <div className="screen-offline banner bad">{t.common.offline}</div>}
      {!embedded && (
        <div className={`screen-controls${needsSound ? ' attention' : ''}`}>
          {needsSound && (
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
    <div className="sc-top">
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
    <div className="scene holding">
      {state.settings.logoUrl && <img className="logo" src={state.settings.logoUrl} alt="" />}
      <h1>{state.settings.eventName}</h1>
      {state.settings.subtitle && <div className="sub">{state.settings.subtitle}</div>}
      {m && a && b && !state.results[m.id] && (
        <div className="next">
          <div className="lbl">
            {t.screen.nextUp} · {matchLabel(state, bracket, m)}
          </div>
          <div className="teams">
            <span>{a.name}</span>
            <span className="vs">{t.common.vs}</span>
            <span>{b.name}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function BracketScene({ state, bracket, now }: { state: PublicState; bracket: Bracket; now: number }) {
  return (
    <div className="scene">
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
  const ended = live.phase === 'ended' || !!state.results[match.id];
  const speaker: Team | null = ti.owner === 'for' ? forTeam : ti.owner === 'against' ? againstTeam : null;
  const isActive = (side: 'for' | 'against') => running && (ti.owner === side || ti.owner === 'both');
  const nextStage = settings.stages[live.stageIndex + 1];

  const teamChip = (team: Team | null, side: 'for' | 'against') => (
    <div
      className={`dz-team${isActive(side) ? ' active' : ''}${!running || ti.owner === 'none' ? ' neutral' : ''}`}
      style={{ '--team': team?.color ?? '#666' } as CSSProperties}
    >
      <span className="sw" />
      <span className="tn">{team?.name}</span>
      <span className="tl">{side === 'for' ? settings.forLabel : settings.againstLabel}</span>
    </div>
  );

  let main: React.ReactNode;
  if (ended) {
    main = (
      <div>
        <div className="dz-ended">{t.screen.debateEnded}</div>
        {live.scoringOpen && <div className="dz-ended-sub">{t.screen.judgesScoring}</div>}
      </div>
    );
  } else if (!running) {
    main = (
      <div>
        <div className="dz-stage">{t.screen.startingSoon}</div>
        <div className="dz-speaker">
          <span>{forTeam?.name}</span>
          <span className="side">{t.common.vs}</span>
          <span>{againstTeam?.name}</span>
        </div>
      </div>
    );
  } else {
    main = (
      <>
        <div>
          <div className="dz-stage">{ti.stageName}</div>
          {ti.owner !== 'none' && (
            <div className="dz-speaker" style={{ '--team': speaker?.color ?? 'var(--accent)' } as CSSProperties}>
              <span className="bar-mark" />
              <span>{speaker ? speaker.name : t.owner.both}</span>
              {speaker && <span className="side">{ti.owner === 'for' ? settings.forLabel : settings.againstLabel}</span>}
            </div>
          )}
        </div>
        <div className={`dz-clock ${ti.level}`}>
          <div className="clock num ltr">{formatClock(ti.remaining)}</div>
          <div className={`bar ${ti.level}`}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="state">{ti.level === 'over' ? t.stage.timeUp : !ti.running ? t.stage.paused : ''}</div>
        </div>
      </>
    );
  }

  return (
    <div className="scene">
      <TopBar state={state} right={matchLabel(state, bracket, match)} />
      {topic && <div className="dz-topic">{topic}</div>}
      <div className="dz-main">{main}</div>
      <div className="dz-teams">
        {teamChip(forTeam, 'for')}
        {teamChip(againstTeam, 'against')}
      </div>
      <div className="dz-progress">
        <div className="dz-steps">
          {settings.stages.map((s, i) => (
            <i key={s.id} className={ended || i < live.stageIndex ? 'done' : running && i === live.stageIndex ? 'cur' : ''} />
          ))}
        </div>
        {running && (
          <div className="dz-next">
            {nextStage ? (
              <>
                {t.stage.next}: <b>{nextStage.name}</b> · {ownerLabel(nextStage.owner, settings, forTeam, againstTeam)}
              </>
            ) : (
              t.stage.lastStage
            )}
          </div>
        )}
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
    <div className="scene winner-scene" style={{ '--team': winner.color } as CSSProperties}>
      <div className="label">{isFinal ? t.screen.champion : `${t.screen.winnerOf} · ${matchLabel(state, bracket, m)}`}</div>
      <div className="wbar" />
      <div className="wname">{winner.name}</div>
      {state.matchMeta[m.id]?.topic && <div className="topic">{state.matchMeta[m.id].topic}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- One-shot overlays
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
          <div className="face" style={{ background: a.color, color: onColor(a.color) }}>
            {a.name}
          </div>
          <div className="face back" style={{ background: b.color, color: onColor(b.color) }}>
            {b.name}
          </div>
        </div>
      </div>
      <div className="result">
        {winner.name} <span className="side">· {state.settings.forLabel}</span>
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
    let delay = 70;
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
      <div key={landed ? 'l' : 's'} className={`topic-slot ${landed ? 'landed' : 'spinning'}`}>
        {shown}
      </div>
    </div>
  );
}
