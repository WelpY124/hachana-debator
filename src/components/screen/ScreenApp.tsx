'use client';

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PublicState, Scene, Team } from '@/lib/types';
import { buildBracket, matchLabel, sidesOf, type Bracket, type MatchView } from '@/lib/bracket';
import { audioReady, playTimeUp, soundSpec, unlockAudio, useBuzzer, useNow, usePoll, useSoundPreload } from '@/lib/client';
import { formatClock } from '@/lib/util';
import { t } from '@/lib/strings';
import BracketView from '../BracketView';
import { deepen, FitText, onColor, ownerLabel, teamOf, timerInfo } from '../shared';

interface StateResponse {
  rev: number;
  serverNow: number;
  unchanged?: boolean;
  state?: PublicState;
}

const NEUTRAL_SLIDE = '#1a2030';
const BRACKET_SLIDE = '#111726';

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

  const render = (scene: Scene) => {
    switch (scene) {
      case 'bracket':
        return <BracketScene state={state} bracket={bracket} now={now} />;
      case 'debate':
        return match && match.teamA && match.teamB ? (
          <DebateScene state={state} bracket={bracket} match={match} now={now} buzz={!embedded} />
        ) : (
          <HoldingScene state={state} bracket={bracket} />
        );
      case 'winner':
        return <WinnerScene state={state} bracket={bracket} />;
      default:
        return <HoldingScene state={state} bracket={bracket} />;
    }
  };

  const needsSound = state.settings.buzzerScreen && !soundOn;
  return (
    <div className="screen" style={vars}>
      <SlideStage scene={live.scene} render={render} />
      <FlashOverlay state={state} bracket={bracket} now={now} />
      {!embedded && <SoundTest state={state} now={now} />}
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

/** Presentation-style transition: the new slide pushes in, the old one slides out. */
function SlideStage({ scene, render }: { scene: Scene; render: (s: Scene) => React.ReactNode }) {
  const [leaving, setLeaving] = useState<Scene | null>(null);
  const prev = useRef(scene);
  useEffect(() => {
    if (prev.current === scene) return;
    setLeaving(prev.current);
    prev.current = scene;
    const id = setTimeout(() => setLeaving(null), 900);
    return () => clearTimeout(id);
  }, [scene]);
  return (
    <>
      {leaving && (
        <div className="slide-layer leave" key={`leave-${leaving}`}>
          {render(leaving)}
        </div>
      )}
      <div className={`slide-layer${leaving ? ' enter' : ''}`} key={`cur-${scene}`}>
        {render(scene)}
      </div>
    </>
  );
}

function Slide({ bg, className = '', children, deco = true }: { bg: string; className?: string; children: React.ReactNode; deco?: boolean }) {
  return (
    <div className={`slide ${className}`} style={{ '--slide': bg } as CSSProperties}>
      {deco && (
        <div className="deco" aria-hidden>
          <i className="d1" />
          <i className="d2" />
          <i className="d3" />
        </div>
      )}
      {children}
    </div>
  );
}

function SlideHead({ state, right }: { state: PublicState; right?: React.ReactNode }) {
  return (
    <header className="s-head">
      {state.settings.logoUrl && <img className="s-logo" src={state.settings.logoUrl} alt="" />}
      <span className="s-event">{state.settings.eventName}</span>
      <span className="spacer" />
      {right}
    </header>
  );
}

function TeamPill({ team, active, side, settings }: { team: Team | null; active?: boolean; side?: 'for' | 'against'; settings?: PublicState['settings'] }) {
  return (
    <span className={`tpill${active ? ' on' : ''}`} style={{ '--team': team?.color ?? '#888' } as CSSProperties}>
      <i />
      <b>{team?.name ?? t.common.tbd}</b>
      {side && settings && <small>{side === 'for' ? settings.forLabel : settings.againstLabel}</small>}
    </span>
  );
}

// ---------------------------------------------------------------- Holding
function HoldingScene({ state, bracket }: { state: PublicState; bracket: Bracket }) {
  const { settings } = state;
  const m = state.live.matchId ? bracket.byId[state.live.matchId] : null;
  const [forId, againstId] = m ? sidesOf(state, m) : [null, null];
  const a = teamOf(state, forId);
  const b = teamOf(state, againstId);
  const champion = teamOf(state, bracket.championId);
  const debates = bracket.order.filter((x) => x.status !== 'bye' && x.status !== 'empty').length;
  const words = settings.eventName.split(/\s+/).filter(Boolean);
  const len = settings.eventName.length;
  const titleSize = len > 40 ? 3.4 : len > 26 ? 4.3 : 5.4;
  const ticker = state.teams.length ? [...state.teams, ...state.teams] : [];

  return (
    <Slide bg={deepen(settings.accentColor)} className="hz" deco={false}>
      <div className="hz-bg" aria-hidden>
        <svg className="hz-dots d1" viewBox="0 0 100 100">
          <defs>
            <pattern id="hzdots" width="10" height="10" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.3" fill="#fff" />
            </pattern>
          </defs>
          <rect width="100" height="100" fill="url(#hzdots)" />
        </svg>
        <svg className="hz-dots d2" viewBox="0 0 100 100">
          <rect width="100" height="100" fill="url(#hzdots)" />
        </svg>
        <i className="hz-blob b1" />
        <i className="hz-blob b2" />
      </div>

      <div className="hz-main">
        {settings.logoUrl && (
          <div className="hz-logo">
            <img src={settings.logoUrl} alt="" />
          </div>
        )}
        <div className="hz-kicker">{settings.subtitle || t.screen.welcome}</div>
        <h1 className="hz-title" style={{ fontSize: `${titleSize}em` }}>
          {words.map((w, i) => (
            <Fragment key={i}>
              <span style={{ animationDelay: `${0.25 + i * 0.12}s` }}>{w}</span>
              {i < words.length - 1 ? ' ' : ''}
            </Fragment>
          ))}
        </h1>
        <div className="hz-bar" />
        <div className="hz-stats">
          <span>{t.screen.statTeams(state.teams.length)}</span>
          <span>{t.screen.statDebates(debates)}</span>
          <span>{t.screen.statRounds(bracket.roundCount)}</span>
        </div>
        {champion ? (
          <div className="hz-next">
            <div className="kicker">{t.screen.championIs}</div>
            <TeamPill team={champion} active />
          </div>
        ) : (
          m &&
          a &&
          b &&
          !state.results[m.id] && (
            <div className="hz-next">
              <div className="kicker">
                {t.screen.nextUp} · {matchLabel(state, bracket, m)}
              </div>
              <div className="row nowrap" style={{ gap: '1em' }}>
                <TeamPill team={a} />
                <span className="vs">{t.common.vs}</span>
                <TeamPill team={b} />
              </div>
            </div>
          )
        )}
      </div>

      <div className="hz-visual" aria-hidden>
        <svg className="hz-rings" viewBox="0 0 200 200">
          <circle cx="100" cy="100" r="96" />
          <circle cx="100" cy="100" r="74" className="dash" />
          <circle cx="100" cy="100" r="52" />
        </svg>
        <div className="hz-bubble for">
          <Bubble label={settings.forLabel} solid />
        </div>
        <div className="hz-bubble against">
          <Bubble label={settings.againstLabel} />
        </div>
      </div>

      {ticker.length > 0 && (
        <div className="hz-ticker" aria-hidden>
          <div className="track" style={{ animationDuration: `${Math.max(20, state.teams.length * 5)}s` }}>
            {ticker.map((tm, i) => (
              <span key={i} className="tk" style={{ '--team': tm.color } as CSSProperties}>
                <i />
                {tm.name}
              </span>
            ))}
          </div>
        </div>
      )}
    </Slide>
  );
}

/** Flat speech bubble with a label (the debate motif on the opening slide). */
function Bubble({ label, solid }: { label: string; solid?: boolean }) {
  return (
    <svg viewBox="0 0 220 160" className={solid ? 'solid' : 'outline'}>
      <path
        transform={solid ? undefined : 'translate(220 0) scale(-1 1)'}
        d="M30 8 H190 a22 22 0 0 1 22 22 V100 a22 22 0 0 1 -22 22 H92 L58 152 L64 122 H30 a22 22 0 0 1 -22 -22 V30 a22 22 0 0 1 22 -22 Z" />
      <text x="110" y="68" textAnchor="middle" dominantBaseline="middle">
        {label}
      </text>
    </svg>
  );
}

// ---------------------------------------------------------------- Bracket
function BracketScene({ state, bracket, now }: { state: PublicState; bracket: Bracket; now: number }) {
  return (
    <Slide bg={BRACKET_SLIDE} className="s-bracket" deco={false}>
      <SlideHead state={state} />
      <h2 className="s-h2">{t.screen.bracketTitle}</h2>
      <div className="screen-bracket">
        <BracketView state={state} bracket={bracket} now={now} liveMatchId={state.live.matchId} animate />
      </div>
    </Slide>
  );
}

// ---------------------------------------------------------------- Live debate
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
  useBuzzer(ti.key, ti.remaining, ti.running, buzz && settings.buzzerScreen && live.phase === 'running', soundSpec(settings));
  const meta = state.matchMeta[match.id];
  const topic = meta?.topic;
  const secret = !!meta?.secret && !meta.revealed;
  const label = matchLabel(state, bracket, match);
  const ended = live.phase === 'ended' || !!state.results[match.id];
  const running = live.phase === 'running' && !ended;

  // Before the debate: split slide in both team colours.
  if (!running && !ended) {
    return (
      <div className="slide s-versus">
        <div className="half" style={{ '--slide': deepen(forTeam?.color) } as CSSProperties}>
          <span className="side">{settings.forLabel}</span>
          <span className="name">{forTeam?.name}</span>
        </div>
        <div className="half" style={{ '--slide': deepen(againstTeam?.color) } as CSSProperties}>
          <span className="side">{settings.againstLabel}</span>
          <span className="name">{againstTeam?.name}</span>
        </div>
        <div className="vs-badge">{t.common.vs}</div>
        <div className="vs-top">
          <div className="kicker">{label}</div>
          {secret ? (
            <div className="vs-topic secret">{t.screen.secretTopic}</div>
          ) : (
            topic && <FitText className="vs-topic" text={topic} max={2.4} min={1.1} />
          )}
        </div>
        <div className="vs-bottom">{t.screen.startingSoon}</div>
      </div>
    );
  }

  const speaker: Team | null = ti.owner === 'for' ? forTeam : ti.owner === 'against' ? againstTeam : null;
  const bg = ended
    ? deepen(settings.accentColor)
    : speaker
      ? deepen(speaker.color)
      : ti.owner === 'both'
        ? deepen(settings.accentColor)
        : NEUTRAL_SLIDE;
  const pct = ti.duration > 0 ? Math.max(0, Math.min(100, (ti.remaining / ti.duration) * 100)) : 0;
  const nextStage = settings.stages[live.stageIndex + 1];
  const isActive = (side: 'for' | 'against') => running && (ti.owner === side || ti.owner === 'both');

  return (
    <Slide bg={bg} className="s-debate">
      <SlideHead state={state} right={<span className="s-round">{label}</span>} />
      {secret ? (
        <div className="s-topic secret">{t.screen.secretTopic}</div>
      ) : (
        topic && <FitText className="s-topic" text={topic} max={2.1} min={1} />
      )}

      {ended ? (
        <div className="s-main">
          <div className="s-stage-block">
            <div className="s-stage">{t.screen.debateEnded}</div>
            {live.scoringOpen && (
              <div className="s-speaker">
                {t.screen.judgesScoring}
                <span className="dots">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="s-main">
          <div className="s-stage-block" key={`stage-${live.stageIndex}`}>
            <div className="kicker">{t.stage.of(live.stageIndex + 1, settings.stages.length)}</div>
            <FitText className="s-stage" text={ti.stageName} max={6} min={2.6} />
            {ti.owner !== 'none' && (
              <div className="s-speaker">
                <span className="mic">{t.stage.speaking}</span>
                {speaker ? speaker.name : t.owner.both}
                {speaker && <span className="side">{ti.owner === 'for' ? settings.forLabel : settings.againstLabel}</span>}
              </div>
            )}
          </div>
          <div className={`s-clock ${ti.level}${ti.running ? '' : ' paused'}`}>
            <div className="clock num ltr">{formatClock(ti.remaining)}</div>
            <div className="cbar">
              <div style={{ width: `${pct}%` }} />
            </div>
            <div className="cstate">{ti.level === 'over' ? t.stage.timeUp : !ti.running ? t.stage.paused : ' '}</div>
          </div>
        </div>
      )}

      <footer className="s-foot">
        <div className="s-teams">
          <TeamPill team={forTeam} side="for" settings={settings} active={isActive('for')} />
          <TeamPill team={againstTeam} side="against" settings={settings} active={isActive('against')} />
        </div>
        <div className="s-progress">
          <div className="steps">
            {settings.stages.map((s, i) => (
              <i key={s.id} className={ended || i < live.stageIndex ? 'done' : running && i === live.stageIndex ? 'cur' : ''} />
            ))}
          </div>
          {running && (
            <div className="next">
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
      </footer>
    </Slide>
  );
}

// ---------------------------------------------------------------- Winner
function WinnerScene({ state, bracket }: { state: PublicState; bracket: Bracket }) {
  const id = state.live.revealMatchId;
  const m = id ? bracket.byId[id] : null;
  const winner = m ? teamOf(state, m.winnerId) : null;
  if (!m || !winner) return <HoldingScene state={state} bracket={bracket} />;
  const isFinal = m.kind === 'main' && m.round === bracket.roundCount - 1;
  return (
    <Slide bg={deepen(winner.color)} className={`s-winner${isFinal ? ' final' : ''}`}>
      <div className="rings" aria-hidden>
        <i />
        <i />
        <i />
      </div>
      <SlideHead state={state} right={<span className="s-round">{matchLabel(state, bracket, m)}</span>} />
      <div className="s-center">
        <div className="w-label">{isFinal ? t.screen.champion : t.screen.winnerOf}</div>
        <div className="w-name">{winner.name}</div>
        {state.matchMeta[m.id]?.topic && <FitText className="w-topic" text={state.matchMeta[m.id].topic} max={1.7} min={1} />}
      </div>
    </Slide>
  );
}

// ---------------------------------------------------------------- One-shot overlays
const FLASH_MS = { coin: 7000, topic: 8000, reveal: 9000, draw: 0, sound: 0 } as const;

function FlashOverlay({ state, bracket, now }: { state: PublicState; bracket: Bracket; now: number }) {
  const f = state.live.flash;
  if (!f || f.type === 'draw' || f.type === 'sound' || now - f.at > FLASH_MS[f.type] || now - f.at < -2000) return null;
  if (f.type === 'coin') return <CoinOverlay key={f.id} state={state} bracket={bracket} />;
  if (f.type === 'reveal') return <RevealOverlay key={f.id} state={state} />;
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
    <div className="overlay slide" style={{ '--slide': deepen(state.settings.accentColor) } as CSSProperties}>
      <div className="kicker big">{t.screen.coinFlip}</div>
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
    <div className="overlay slide" style={{ '--slide': deepen(state.settings.accentColor) } as CSSProperties}>
      <div className="kicker big">{t.screen.topicDraw}</div>
      <FitText key={landed ? 'l' : 's'} className={`topic-slot ${landed ? 'landed' : 'spinning'}`} text={shown} max={3.8} min={1.5} />
    </div>
  );
}

/** Secret topic reveal: a big question mark, then the topic lands. */
function RevealOverlay({ state }: { state: PublicState }) {
  const f = state.live.flash!;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 1600);
    return () => clearTimeout(id);
  }, [f.id]);
  return (
    <div className="overlay slide" style={{ '--slide': deepen(state.settings.accentColor) } as CSSProperties}>
      <div className="kicker big">{t.screen.topicReveal}</div>
      {shown ? <FitText className="topic-slot landed" text={f.topic ?? ''} max={3.8} min={1.5} /> : <div className="reveal-q">?</div>}
    </div>
  );
}

/** Plays the time's-up sound when the admin presses "test on the projector" (and preloads uploaded sounds). */
function SoundTest({ state, now }: { state: PublicState; now: number }) {
  const spec = soundSpec(state.settings);
  useSoundPreload(spec);
  const played = useRef<string | null>(null);
  const f = state.live.flash;
  useEffect(() => {
    if (f?.type === 'sound' && played.current !== f.id && now - f.at < 5000) {
      played.current = f.id;
      void playTimeUp(spec);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f?.id]);
  return null;
}
