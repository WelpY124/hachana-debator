'use client';

import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { PublicState } from '@/lib/types';
import { roundName, type Bracket, type MatchView } from '@/lib/bracket';
import { t } from '@/lib/strings';
import { teamOf } from './shared';

interface Props {
  state: PublicState;
  bracket: Bracket;
  now: number;
  liveMatchId?: string | null;
  selectedId?: string | null;
  onSelect?: (matchId: string) => void;
  showTopics?: boolean;
  showChampion?: boolean;
  /** Enable advance / draw animations (audience screen). */
  animate?: boolean;
  className?: string;
}

const ANIM_WINDOW = 8000;
const DRAW_WINDOW = 15000;

export default function BracketView({
  state,
  bracket,
  now,
  liveMatchId,
  selectedId,
  onSelect,
  showTopics = state.settings.showTopicsOnBracket,
  showChampion = true,
  animate = false,
  className = '',
}: Props) {
  const rtl = t.dir === 'rtl';
  const cols = bracket.roundCount + (showChampion ? 1 : 0);
  const colW = 100 / cols;
  const boxW = colW * 0.82;
  const gap = colW - boxW;
  const firstCount = bracket.rounds[0].length;
  const top0 = 7;
  const span = 100 - top0 - 2;

  const leftOf = (c: number) => (rtl ? 100 - (c + 1) * colW + gap / 2 : c * colW + gap / 2);
  const yOf = (m: MatchView) => {
    if (m.kind === 'third') return top0 + span * 0.86;
    const count = bracket.rounds[m.round].length;
    return top0 + ((m.index + 0.5) / count) * span;
  };
  const finalY = yOf(bracket.rounds[bracket.roundCount - 1][0]);

  const anim = animate && state.live.bracketAnim && now - state.live.bracketAnim.at < ANIM_WINDOW ? state.live.bracketAnim : null;
  const drawAt = animate && state.live.flash?.type === 'draw' && now - state.live.flash.at < DRAW_WINDOW ? state.live.flash.at : null;
  const animSrc = anim ? bracket.byId[anim.matchId] : null;

  // Starting size; the effect below shrinks it until no boxes overlap (topics can wrap to 2 lines).
  const factor = showTopics ? 6.6 : 4.6;
  const baseFont = `min(${(100 / (Math.max(firstCount, 2) * factor)).toFixed(3)}cqh, ${(100 / (cols * 9.5)).toFixed(3)}cqw)`;
  const style: CSSProperties = { fontSize: baseFont };
  const rootRef = useRef<HTMLDivElement>(null);
  const fitKey = JSON.stringify([
    baseFont,
    showTopics,
    bracket.order.map((m) => [m.teamA, m.teamB, state.matchMeta[m.id]?.topic ?? '', !!state.matchMeta[m.id]?.secret]),
    state.teams.map((x) => x.name),
  ]);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = baseFont;
      for (let i = 0; i < 10; i++) {
        const H = el.clientHeight;
        if (!H) return;
        const boxes = Array.from(el.querySelectorAll<HTMLElement>('.bm[data-col]'));
        const byCol = new Map<string, { y: number; h: number }[]>();
        for (const b of boxes) {
          const list = byCol.get(b.dataset.col!) ?? [];
          list.push({ y: (Number(b.dataset.y) / 100) * H, h: b.offsetHeight });
          byCol.set(b.dataset.col!, list);
        }
        let worst = 0;
        const topLimit = (top0 / 100) * H * 0.6; // keep clear of the round labels
        for (const list of byCol.values()) {
          list.sort((a, b) => a.y - b.y);
          list.forEach((b, k) => {
            if (k === 0) worst = Math.max(worst, b.h / 2 / Math.max(1, b.y - topLimit));
            if (k === list.length - 1) worst = Math.max(worst, b.h / 2 / Math.max(1, H - b.y));
            if (k > 0) {
              const prev = list[k - 1];
              worst = Math.max(worst, (prev.h / 2 + b.h / 2) / Math.max(1, (b.y - prev.y) * 0.94));
            }
          });
        }
        if (worst <= 1) return;
        const px = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = `${(px / Math.min(worst, 1.6)) * 0.97}px`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Connector paths
  const paths: { d: string; color?: string; animKey?: string }[] = [];
  for (let r = 0; r < bracket.roundCount - 1; r++) {
    for (const m of bracket.rounds[r]) {
      const next = m.next ? bracket.byId[m.next] : null;
      if (!next) continue;
      const x1 = rtl ? leftOf(r) : leftOf(r) + boxW;
      const x2 = rtl ? leftOf(r + 1) + boxW : leftOf(r + 1);
      const mid = (x1 + x2) / 2;
      const y1 = yOf(m);
      const y2 = yOf(next);
      const won = m.winnerId && (m.status === 'decided' || m.status === 'bye') ? teamOf(state, m.winnerId)?.color : undefined;
      paths.push({
        d: `M ${x1} ${y1} H ${mid} V ${y2} H ${x2}`,
        color: won,
        animKey: anim && anim.matchId === m.id ? String(anim.at) : undefined,
      });
    }
  }
  const final = bracket.rounds[bracket.roundCount - 1][0];
  const champ = teamOf(state, bracket.championId);
  if (showChampion) {
    const c = bracket.roundCount - 1;
    const x1 = rtl ? leftOf(c) : leftOf(c) + boxW;
    const x2 = rtl ? leftOf(c + 1) + boxW * 0.9 : leftOf(c + 1) + boxW * 0.1;
    paths.push({
      d: `M ${x1} ${finalY} H ${x2}`,
      color: champ?.color,
      animKey: anim && anim.matchId === final.id ? String(anim.at) : undefined,
    });
  }

  let drawOrder = 0;
  const renderRow = (m: MatchView, teamId: string | null, slot: 'A' | 'B') => {
    const team = teamOf(state, teamId);
    const decided = m.status === 'decided';
    const cls = ['bt'];
    let label: string;
    if (team) {
      label = team.name;
      if (decided) cls.push(m.winnerId === team.id ? 'win' : 'lose');
      if (m.status === 'bye') cls.push('win');
    } else {
      cls.push('empty');
      label = m.status === 'waiting' ? t.common.tbd : t.common.bye;
    }
    const st: CSSProperties & Record<string, string> = { '--c': team?.color ?? '#555' };
    // Advance animation: winner arriving into the next match
    if (anim && animSrc && team) {
      const arrivingWinner = animSrc.next === m.id && animSrc.winnerId === team.id;
      const arrivingLoser = m.kind === 'third' && (m.srcA === animSrc.id || m.srcB === animSrc.id) && animSrc.loserId === team.id;
      if (arrivingWinner || arrivingLoser) cls.push('arrive');
    }
    if (drawAt && m.round === 0 && m.kind === 'main') {
      cls.push('drawin');
      st.animationDelay = `${(drawOrder++ * 0.3).toFixed(2)}s`;
    }
    return (
      <div key={`${slot}-${anim?.at ?? ''}-${drawAt ?? ''}`} className={cls.join(' ')} style={st}>
        <span className="sw" />
        <span className="bn">{label}</span>
      </div>
    );
  };

  const renderMatch = (m: MatchView, c: number) => {
    const meta = state.matchMeta[m.id];
    const topic = meta?.topic;
    const cls = ['bm'];
    if (onSelect) cls.push('clickable');
    if (liveMatchId === m.id) cls.push('live');
    if (selectedId === m.id) cls.push('selected');
    return (
      <div
        key={m.id}
        className={cls.join(' ')}
        data-col={c}
        data-y={yOf(m)}
        style={{ left: `${leftOf(c)}%`, top: `${yOf(m)}%`, width: `${boxW}%` }}
        onClick={onSelect ? () => onSelect(m.id) : undefined}
        title={roundName(state, bracket, m)}
      >
        {m.kind === 'third' && <div className="btitle">{roundName(state, bracket, m)}</div>}
        {renderRow(m, m.teamA, 'A')}
        {renderRow(m, m.teamB, 'B')}
        {showTopics && meta?.secret && !meta.revealed ? (
          <div className="btopic secret">{t.screen.secretTopic}</div>
        ) : showTopics && topic ? (
          <div className="btopic" title={topic}>
            {topic}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div ref={rootRef} className={`bracket ${className}`} style={style}>
      <svg className="lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {paths.map((p, i) => (
          <path
            key={`${i}-${p.animKey ?? ''}`}
            d={p.d}
            pathLength={100}
            className={[p.color ? 'won' : '', p.animKey ? 'anim' : ''].join(' ')}
            style={p.color ? ({ '--c': p.color } as CSSProperties) : undefined}
          />
        ))}
      </svg>
      {bracket.rounds.map((round, r) => (
        <div key={`rl${r}`} className="round-label" style={{ left: `${leftOf(r)}%`, width: `${boxW}%`, top: '2%' }}>
          {roundName(state, bracket, round[0])}
        </div>
      ))}
      {bracket.rounds.map((round, r) => round.map((m) => renderMatch(m, r)))}
      {bracket.third && renderMatch(bracket.third, bracket.roundCount - 1)}
      {showChampion && (
        <div
          className="champ"
          style={{ left: `${leftOf(bracket.roundCount)}%`, width: `${boxW}%`, top: `${finalY}%`, ['--c' as string]: champ?.color ?? 'transparent' }}
        >
          <div className="clabel">{t.screen.champ}</div>
          <div className="cname">
            {champ ? (
              <>
                <span className="sw" />
                {champ.name}
              </>
            ) : (
              <span className="faint">{t.common.tbd}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
