'use client';

import { useEffect, useRef, useState } from 'react';
import { SOUND_PRESETS, type MatchMeta, type Param, type SoundPreset, type Stage, type StageOwner, type Team, type WinnerRule } from '@/lib/types';
import { bracketSize, defaultRoundName, matchLabel, plannedOrder, sidesOf, slotName, type MatchView } from '@/lib/bracket';
import { TEAM_COLORS } from '@/lib/defaults';
import { playTimeUp, unlockAudio } from '@/lib/client';
import { newId } from '@/lib/util';
import { t } from '@/lib/strings';
import { useAdmin } from './AdminApp';
import JudgesList, { JudgeLinkBox } from './JudgesList';

type Section = keyof typeof t.settings.tabs;
const SECTIONS: Section[] = ['event', 'teams', 'bracket', 'order', 'topics', 'stages', 'scoring', 'judges', 'data'];

export default function SettingsPanel() {
  const [section, setSection] = useState<Section>('event');
  return (
    <div className="settings-layout">
      <nav className="settings-nav">
        {SECTIONS.map((s) => (
          <button key={s} className={section === s ? 'on' : ''} onClick={() => setSection(s)}>
            {t.settings.tabs[s]}
          </button>
        ))}
      </nav>
      <div className="card settings-section" key={section}>
        <h2>{t.settings.tabs[section]}</h2>
        {section === 'event' && <EventSection />}
        {section === 'teams' && <TeamsSection />}
        {section === 'bracket' && <BracketSection />}
        {section === 'topics' && <TopicsSection />}
        {section === 'order' && <OrderSection />}
        {section === 'stages' && <StagesSection />}
        {section === 'scoring' && <ScoringSection />}
        {section === 'judges' && <JudgesSection />}
        {section === 'data' && <DataSection />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Draft helper
/** Local editable copy of server data; adopts server changes while there are no unsaved edits. */
function useDraft<T>(source: T) {
  const key = JSON.stringify(source);
  const [draft, setDraft] = useState<T>(source);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const baseRef = useRef(key);
  useEffect(() => {
    const clean = JSON.stringify(draftRef.current) === baseRef.current;
    baseRef.current = key;
    if (clean) setDraft(JSON.parse(key) as T);
  }, [key]);
  const dirty = JSON.stringify(draft) !== baseRef.current;
  const reset = () => setDraft(JSON.parse(baseRef.current) as T);
  return { draft, setDraft, dirty, reset };
}

function SaveBar({ dirty, onSave, onReset, busy }: { dirty: boolean; onSave: () => void; onReset: () => void; busy?: boolean }) {
  return (
    <div className="save-bar">
      <button className="primary" disabled={!dirty || busy} onClick={onSave}>
        {t.common.save}
      </button>
      {dirty && (
        <>
          <button onClick={onReset}>{t.common.discard}</button>
          <span className="pill warn">{t.common.unsaved}</span>
        </>
      )}
    </div>
  );
}

function move<T>(arr: T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const a = arr.slice();
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}

function RowButtons({ i, len, onMove, onRemove }: { i: number; len: number; onMove: (d: number) => void; onRemove: () => void }) {
  return (
    <>
      <button className="small icon" title={t.common.up} disabled={i === 0} onClick={() => onMove(-1)}>
        ▲
      </button>
      <button className="small icon" title={t.common.down} disabled={i === len - 1} onClick={() => onMove(1)}>
        ▼
      </button>
      <button className="small icon danger" title={t.common.remove} onClick={onRemove}>
        ✕
      </button>
    </>
  );
}

// ---------------------------------------------------------------- Event & branding
function EventSection() {
  const { snap, act, notify } = useAdmin();
  const s = snap.state.settings;
  const { draft, setDraft, dirty, reset } = useDraft({
    eventName: s.eventName,
    subtitle: s.subtitle,
    logoUrl: s.logoUrl,
    accentColor: s.accentColor,
    forLabel: s.forLabel,
    againstLabel: s.againstLabel,
  });
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch });

  const onFile = (file: File) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 512;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      let data = c.toDataURL('image/webp', 0.85);
      if (!data.startsWith('data:image/webp')) data = c.toDataURL('image/png');
      URL.revokeObjectURL(url);
      if (data.length > 600_000) return notify(t.settings.logoTooBig, true);
      set({ logoUrl: data });
    };
    img.onerror = () => notify(t.settings.logoBad, true);
    img.src = url;
  };

  return (
    <>
      <div className="form-grid">
        <label className="field">
          {t.settings.eventName}
          <input value={draft.eventName} onChange={(e) => set({ eventName: e.target.value })} />
        </label>
        <label className="field">
          {t.settings.subtitle}
          <input value={draft.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
        </label>
        <label className="field">
          {t.settings.accentColor}
          <input type="color" value={draft.accentColor} onChange={(e) => set({ accentColor: e.target.value })} />
        </label>
        <label className="field">
          {t.settings.forLabel}
          <input value={draft.forLabel} onChange={(e) => set({ forLabel: e.target.value })} />
        </label>
        <label className="field">
          {t.settings.againstLabel}
          <input value={draft.againstLabel} onChange={(e) => set({ againstLabel: e.target.value })} />
        </label>
      </div>
      <h3>{t.settings.logo}</h3>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        {draft.logoUrl && <img src={draft.logoUrl} alt="" style={{ maxHeight: 90, maxWidth: 200, borderRadius: 8, background: '#fff1' }} />}
        <div className="stack">
          <label className="btn small">
            {t.settings.logoUpload}
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
          <input
            type="url"
            placeholder={t.settings.logoUrl}
            value={draft.logoUrl.startsWith('data:') ? '' : draft.logoUrl}
            onChange={(e) => set({ logoUrl: e.target.value })}
            style={{ direction: 'ltr', minWidth: 260 }}
          />
          {draft.logoUrl && (
            <button className="small danger" onClick={() => set({ logoUrl: '' })}>
              {t.settings.logoRemove}
            </button>
          )}
        </div>
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'updateSettings', patch: draft })} />
    </>
  );
}

// ---------------------------------------------------------------- Teams
function TeamsSection() {
  const { snap, act } = useAdmin();
  const { draft, setDraft, dirty, reset } = useDraft<Team[]>(snap.state.teams);
  const hasResults = Object.keys(snap.state.results).length > 0;
  const update = (i: number, patch: Partial<Team>) => setDraft(draft.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const add = () => {
    const used = new Set(draft.map((x) => x.color));
    const color = TEAM_COLORS.find((c) => !used.has(c)) ?? '#888888';
    setDraft([...draft, { id: newId('t'), name: t.settings.newTeam(draft.length + 1), color }]);
  };
  const sizeChanges = bracketSize(draft.length) !== bracketSize(snap.state.teams.length);
  return (
    <>
      {(hasResults || sizeChanges) && <div className="banner small">{t.settings.teamsWarning}</div>}
      {draft.map((team, i) => (
        <div key={team.id} className="list-row">
          <span className="num muted">{i + 1}</span>
          <input type="color" value={team.color} onChange={(e) => update(i, { color: e.target.value })} title={t.settings.teamColor} />
          <input className="grow" value={team.name} onChange={(e) => update(i, { name: e.target.value })} placeholder={t.settings.teamName} />
          <RowButtons
            i={i}
            len={draft.length}
            onMove={(d) => setDraft(move(draft, i, d))}
            onRemove={() => setDraft(draft.filter((_, k) => k !== i))}
          />
        </div>
      ))}
      <div className="row">
        <button onClick={add}>{t.settings.addTeam}</button>
        <span className="muted small">{t.settings.teamsCount(draft.length, bracketSize(Math.max(2, draft.length)))}</span>
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'setTeams', teams: draft })} />
    </>
  );
}

// ---------------------------------------------------------------- Bracket & seeding
function BracketSection() {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const hasResults = Object.keys(state.results).length > 0;
  const seed = useDraft<(string | null)[]>(state.seeding);
  const opts = useDraft({
    thirdPlace: state.settings.thirdPlace,
    thirdPlaceName: state.settings.thirdPlaceName,
    showTopicsOnBracket: state.settings.showTopicsOnBracket,
    roundNames: Array.from({ length: bracket.roundCount }, (_, r) => state.settings.roundNames[r] ?? ''),
  });
  const [animate, setAnimate] = useState(true);

  const counts = new Map<string, number>();
  seed.draft.forEach((id) => id && counts.set(id, (counts.get(id) ?? 0) + 1));
  const dup = [...counts.values()].some((n) => n > 1);
  const setSlot = (i: number, v: string) => {
    const next = seed.draft.slice();
    next[i] = v || null;
    seed.setDraft(next);
  };
  const confirmIfResults = () => !hasResults || confirm(t.settings.seedingWarning);

  return (
    <>
      <h3>{t.settings.seeding}</h3>
      <div className="form-grid">
        {Array.from({ length: seed.draft.length / 2 }, (_, m) => (
          <div key={m} className="seed-match">
            <div className="small muted">
              {t.settings.match} {m + 1}
            </div>
            {[0, 1].map((k) => {
              const i = 2 * m + k;
              return (
                <select key={k} value={seed.draft[i] ?? ''} onChange={(e) => setSlot(i, e.target.value)} style={{ width: '100%' }}>
                  <option value="">— {t.common.bye} —</option>
                  {state.teams.map((tm) => (
                    <option key={tm.id} value={tm.id}>
                      {tm.name}
                      {(counts.get(tm.id) ?? 0) > 1 ? ' ⚠' : ''}
                    </option>
                  ))}
                </select>
              );
            })}
          </div>
        ))}
      </div>
      {dup && <div className="banner bad small">{t.settings.duplicateTeam}</div>}
      <div className="row">
        <button className="primary" disabled={!seed.dirty || dup} onClick={() => confirmIfResults() && act({ type: 'setSeeding', seeding: seed.draft })}>
          {t.common.save}
        </button>
        {seed.dirty && <button onClick={seed.reset}>{t.common.discard}</button>}
        <span className="spacer" />
        <label className="check small">
          <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} />
          {t.settings.animateDraw}
        </label>
        <button onClick={() => confirmIfResults() && act({ type: 'randomDraw', animate })}>{t.settings.randomDraw}</button>
      </div>

      <h3>{t.settings.bracketOptions}</h3>
      <div className="stack">
        <label className="check">
          <input type="checkbox" checked={opts.draft.thirdPlace} onChange={(e) => opts.setDraft({ ...opts.draft, thirdPlace: e.target.checked })} />
          {t.settings.thirdPlace}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={opts.draft.showTopicsOnBracket}
            onChange={(e) => opts.setDraft({ ...opts.draft, showTopicsOnBracket: e.target.checked })}
          />
          {t.settings.showTopics}
        </label>
      </div>
      <div className="form-grid">
        <label className="field">
          {t.settings.thirdPlaceName}
          <input value={opts.draft.thirdPlaceName} onChange={(e) => opts.setDraft({ ...opts.draft, thirdPlaceName: e.target.value })} />
        </label>
        {opts.draft.roundNames.map((n, r) => (
          <label key={r} className="field">
            {t.settings.roundName(r + 1)}
            <input
              value={n}
              placeholder={defaultRoundName(r, bracket.roundCount)}
              onChange={(e) => opts.setDraft({ ...opts.draft, roundNames: opts.draft.roundNames.map((x, k) => (k === r ? e.target.value : x)) })}
            />
          </label>
        ))}
      </div>
      <SaveBar dirty={opts.dirty} onReset={opts.reset} onSave={() => act({ type: 'updateSettings', patch: opts.draft })} />
    </>
  );
}

// ---------------------------------------------------------------- Topics
function TopicsSection() {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const pool = useDraft(state.topicPool.join('\n'));

  // Which slot currently argues FOR (works before the teams are known, via forSlot).
  const currentSlot = (m: MatchView): 'A' | 'B' => {
    const mm = state.matchMeta[m.id];
    if (m.teamA && m.teamB) return sidesOf(state, m)[0] === m.teamB ? 'B' : 'A';
    return mm?.forSlot ?? 'A';
  };
  type Row = { topic: string; secret: boolean; forSlot: 'A' | 'B' };
  const source: Record<string, Row> = Object.fromEntries(
    bracket.order.map((m) => [m.id, { topic: state.matchMeta[m.id]?.topic ?? '', secret: !!state.matchMeta[m.id]?.secret, forSlot: currentSlot(m) }]),
  );
  const meta = useDraft(source);
  const setRow = (id: string, patch: Partial<Row>) => meta.setDraft({ ...meta.draft, [id]: { ...meta.draft[id], ...patch } });
  const names = { winnerOf: t.settings.winnerOf, loserOf: t.settings.loserOf, bye: t.common.bye };

  const save = () => {
    const out: Record<string, Partial<MatchMeta>> = {};
    for (const [id, row] of Object.entries(meta.draft)) {
      const patch: Partial<MatchMeta> = { topic: row.topic, secret: row.secret, forSlot: row.forSlot };
      // A changed side choice here replaces any earlier swap / coin flip for that debate.
      if (row.forSlot !== source[id]?.forSlot) patch.forTeamId = null;
      out[id] = patch;
    }
    return act({ type: 'setAllMeta', meta: out });
  };

  return (
    <>
      <label className="field">
        {t.settings.topicPool}
        <textarea rows={7} value={pool.draft} onChange={(e) => pool.setDraft(e.target.value)} />
        <span className="hint">{t.settings.topicPoolHint}</span>
      </label>
      <SaveBar dirty={pool.dirty} onReset={pool.reset} onSave={() => act({ type: 'setTopicPool', topics: pool.draft.split('\n') })} />

      <h3>{t.settings.topicPerMatch}</h3>
      <p className="hint">{t.settings.sidesHint}</p>
      {bracket.order
        .filter((m) => m.status !== 'empty')
        .map((m) => {
          const d = meta.draft[m.id] ?? { topic: '', secret: false, forSlot: 'A' as const };
          const nameA = slotName(state, bracket, m, 'A', names);
          const nameB = slotName(state, bracket, m, 'B', names);
          return (
            <div key={m.id} className="list-row topic-row">
              <div style={{ minWidth: 170 }}>
                <div style={{ fontWeight: 600 }}>{matchLabel(state, bracket, m)}</div>
                <div className="small muted">
                  {nameA} {t.common.vs} {nameB}
                </div>
              </div>
              <textarea
                className="grow"
                rows={1}
                value={d.topic}
                placeholder={t.admin.topicPlaceholder}
                onChange={(e) => setRow(m.id, { topic: e.target.value })}
                style={{ minWidth: 200, width: 'auto' }}
              />
              <label className="check small">
                <input type="checkbox" checked={d.secret} onChange={(e) => setRow(m.id, { secret: e.target.checked })} />
                {t.settings.secret}
              </label>
              {m.status !== 'bye' && (
                <label className="row small muted nowrap side-pick">
                  {t.settings.forSide}
                  <select value={d.forSlot} onChange={(e) => setRow(m.id, { forSlot: e.target.value as 'A' | 'B' })}>
                    <option value="A">{nameA}</option>
                    <option value="B">{nameB}</option>
                  </select>
                </label>
              )}
            </div>
          );
        })}
      <SaveBar dirty={meta.dirty} onReset={meta.reset} onSave={save} />
    </>
  );
}

// ---------------------------------------------------------------- Debate order
function OrderSection() {
  const { snap, bracket, act } = useAdmin();
  const { state } = snap;
  const ids = plannedOrder(bracket, state.settings.matchOrder)
    .filter((m) => m.status !== 'empty' && m.status !== 'bye')
    .map((m) => m.id);
  const { draft, setDraft, dirty, reset } = useDraft(ids);
  const team = (id: string | null) => state.teams.find((x) => x.id === id);
  return (
    <>
      <p className="hint">{t.settings.orderIntro}</p>
      <div>
        {draft.map((id, i) => {
          const m = bracket.byId[id];
          if (!m) return null;
          return (
            <div key={id} className="list-row">
              <span className="num muted" style={{ minWidth: '1.5em' }}>
                {i + 1}
              </span>
              <div className="grow">
                <div style={{ fontWeight: 600 }}>{matchLabel(state, bracket, m)}</div>
                <div className="small muted">
                  {team(m.teamA)?.name ?? t.common.tbd} {t.common.vs} {team(m.teamB)?.name ?? t.common.tbd}
                </div>
              </div>
              {m.status === 'decided' && <span className="pill ok">{t.settings.orderPlayed}</span>}
              {m.status === 'waiting' && <span className="pill">{t.settings.orderWaiting}</span>}
              <button className="small icon" title={t.common.up} disabled={i === 0} onClick={() => setDraft(move(draft, i, -1))}>
                ▲
              </button>
              <button className="small icon" title={t.common.down} disabled={i === draft.length - 1} onClick={() => setDraft(move(draft, i, 1))}>
                ▼
              </button>
            </div>
          );
        })}
      </div>
      <div>
        <button className="small ghost" onClick={() => setDraft(bracket.order.filter((m) => draft.includes(m.id)).map((m) => m.id))}>
          {t.settings.orderReset}
        </button>
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'updateSettings', patch: { matchOrder: draft } })} />
    </>
  );
}

// ---------------------------------------------------------------- Stages & timer
const OWNERS: StageOwner[] = ['for', 'against', 'both', 'none'];

function StagesSection() {
  const { snap, act } = useAdmin();
  const s = snap.state.settings;
  const { draft, setDraft, dirty, reset } = useDraft({
    stages: s.stages,
    warningSec: s.warningSec,
    buzzerScreen: s.buzzerScreen,
    buzzerAdmin: s.buzzerAdmin,
    autoStartNextStage: s.autoStartNextStage,
  });
  const setStage = (i: number, patch: Partial<Stage>) => setDraft({ ...draft, stages: draft.stages.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const ownerName = (o: StageOwner) => (o === 'for' ? s.forLabel : o === 'against' ? s.againstLabel : o === 'both' ? t.owner.both : t.owner.none);
  const total = draft.stages.reduce((n, x) => n + x.durationSec, 0);

  return (
    <>
      {draft.stages.map((st, i) => (
        <div key={st.id} className="list-row">
          <span className="num muted">{i + 1}</span>
          <input className="grow" value={st.name} onChange={(e) => setStage(i, { name: e.target.value })} placeholder={t.settings.stageName} />
          <label className="row small muted nowrap" title={t.settings.duration} dir="ltr">
            <input
              type="number"
              min={0}
              style={{ width: '4.5em' }}
              value={Math.floor(st.durationSec / 60)}
              onChange={(e) => setStage(i, { durationSec: Math.max(0, Number(e.target.value) || 0) * 60 + (st.durationSec % 60) })}
            />
            :
            <input
              type="number"
              min={0}
              max={59}
              style={{ width: '4.5em' }}
              value={st.durationSec % 60}
              onChange={(e) => setStage(i, { durationSec: Math.floor(st.durationSec / 60) * 60 + Math.min(59, Math.max(0, Number(e.target.value) || 0)) })}
            />
          </label>
          <select value={st.owner} onChange={(e) => setStage(i, { owner: e.target.value as StageOwner })} title={t.settings.owner}>
            {OWNERS.map((o) => (
              <option key={o} value={o}>
                {ownerName(o)}
              </option>
            ))}
          </select>
          <RowButtons
            i={i}
            len={draft.stages.length}
            onMove={(d) => setDraft({ ...draft, stages: move(draft.stages, i, d) })}
            onRemove={() => setDraft({ ...draft, stages: draft.stages.filter((_, k) => k !== i) })}
          />
        </div>
      ))}
      <div className="row">
        <button onClick={() => setDraft({ ...draft, stages: [...draft.stages, { id: newId('s'), name: t.settings.newStage, durationSec: 120, owner: 'none' }] })}>
          {t.settings.addStage}
        </button>
        <span className="muted small num">
          Σ {Math.floor(total / 60)}:{String(total % 60).padStart(2, '0')}
        </span>
      </div>

      <h3>{t.settings.timerOptions}</h3>
      <div className="stack">
        <label className="row">
          {t.settings.warningSec}
          <input type="number" min={0} style={{ width: '5em' }} value={draft.warningSec} onChange={(e) => setDraft({ ...draft, warningSec: Number(e.target.value) || 0 })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.buzzerScreen} onChange={(e) => setDraft({ ...draft, buzzerScreen: e.target.checked })} />
          {t.settings.buzzerScreen}
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.buzzerAdmin} onChange={(e) => setDraft({ ...draft, buzzerAdmin: e.target.checked })} />
          {t.settings.buzzerAdmin}
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.autoStartNextStage} onChange={(e) => setDraft({ ...draft, autoStartNextStage: e.target.checked })} />
          {t.settings.autoStart}
        </label>
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'updateSettings', patch: draft })} />
      <SoundBlock />
    </>
  );
}

const MAX_SOUND_BYTES = 600 * 1024;

function SoundBlock() {
  const { snap, act, notify } = useAdmin();
  const s = snap.state.settings;
  const { draft, setDraft, dirty, reset } = useDraft({ sound: s.sound, soundVolume: s.soundVolume });
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const custom = s.customSound;
  const options: SoundPreset[] = [...SOUND_PRESETS, 'custom'];

  const preview = (sound: SoundPreset) => {
    unlockAudio();
    void playTimeUp({ sound, volume: draft.soundVolume, customId: custom?.id });
  };

  const upload = async (file: File) => {
    if (file.size > MAX_SOUND_BYTES) return notify(t.settings.soundTooBig, true);
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      // Make sure the browser can actually play it before uploading.
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        await new AC().decodeAudioData(buf.slice(0));
      } catch {
        return notify(t.settings.soundBad, true);
      }
      let bin = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const res = await fetch('/api/admin/sound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, mime: file.type || 'audio/mpeg', data: btoa(bin) }),
      });
      const j = await res.json();
      if (!res.ok) return notify(t.admin.errorPrefix + (j.error ?? res.status), true);
      if (await act({ type: 'updateSettings', patch: { sound: 'custom', customSound: { id: j.id, name: file.name } } })) {
        setDraft({ ...draft, sound: 'custom' });
        notify(t.settings.soundUploaded);
      }
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <>
      <h3>{t.settings.soundTitle}</h3>
      <div className="sound-list">
        {options.map((o) => {
          const disabled = o === 'custom' && !custom;
          return (
            <div key={o} className={`sound-opt${draft.sound === o ? ' on' : ''}`}>
              <label className="check grow">
                <input type="radio" name="sound" disabled={disabled} checked={draft.sound === o} onChange={() => setDraft({ ...draft, sound: o })} />
                <span>
                  <b>{t.settings.soundNames[o]}</b>
                  {o === 'custom' && custom && <span className="muted"> · {custom.name}</span>}
                  <span className="hint" style={{ display: 'block' }}>
                    {o === 'custom' && !custom ? `${t.settings.noCustom}. ${t.settings.soundDesc.custom}` : t.settings.soundDesc[o]}
                  </span>
                </span>
              </label>
              <div className="row">
                {o === 'custom' && (
                  <>
                    <button className="small" disabled={busy} onClick={() => fileRef.current?.click()}>
                      {custom ? t.settings.replaceSound : t.settings.uploadSound}
                    </button>
                    {custom && (
                      <button
                        className="small ghost"
                        onClick={async () => {
                          if (await act({ type: 'updateSettings', patch: { customSound: null, sound: s.sound === 'custom' ? 'bell' : s.sound } }))
                            setDraft({ ...draft, sound: draft.sound === 'custom' ? 'bell' : draft.sound });
                        }}
                      >
                        {t.settings.removeSound}
                      </button>
                    )}
                  </>
                )}
                <button className="small" disabled={disabled} onClick={() => preview(o)}>
                  {"\u25B6\uFE0E"} {t.settings.play}
                </button>
              </div>
            </div>
          );
        })}
        <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </div>
      <label className="row volume">
        {t.settings.soundVolume}
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(draft.soundVolume * 100)}
          onChange={(e) => setDraft({ ...draft, soundVolume: Number(e.target.value) / 100 })}
        />
        <span className="num muted">{Math.round(draft.soundVolume * 100)}%</span>
      </label>
      <div className="stack tight">
        <div>
          <button disabled={dirty} onClick={() => act({ type: 'testSound' })}>
            {t.settings.testOnScreen}
          </button>
        </div>
        <span className="hint">{t.settings.testOnScreenHint}</span>
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'updateSettings', patch: draft })} />
    </>
  );
}

// ---------------------------------------------------------------- Scoring
function ScoringSection() {
  const { snap, act } = useAdmin();
  const s = snap.state.settings;
  const { draft, setDraft, dirty, reset } = useDraft({
    parameters: s.parameters,
    scoreMin: s.scoreMin,
    scoreMax: s.scoreMax,
    winnerRule: s.winnerRule,
  });
  const setParam = (i: number, patch: Partial<Param>) =>
    setDraft({ ...draft, parameters: draft.parameters.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const liveScoring = snap.state.live.scoringOpen;
  return (
    <>
      {liveScoring && <div className="banner small">{t.settings.scoringWarning}</div>}
      <h3>{t.settings.parameters}</h3>
      {draft.parameters.map((p, i) => (
        <div key={p.id} className="list-row">
          <span className="num muted">{i + 1}</span>
          <input className="grow" value={p.name} onChange={(e) => setParam(i, { name: e.target.value })} placeholder={t.settings.paramName} />
          <RowButtons
            i={i}
            len={draft.parameters.length}
            onMove={(d) => setDraft({ ...draft, parameters: move(draft.parameters, i, d) })}
            onRemove={() => setDraft({ ...draft, parameters: draft.parameters.filter((_, k) => k !== i) })}
          />
        </div>
      ))}
      <button style={{ alignSelf: 'flex-start' }} onClick={() => setDraft({ ...draft, parameters: [...draft.parameters, { id: newId('p'), name: t.settings.newParam }] })}>
        {t.settings.addParam}
      </button>

      <h3>{t.settings.scoreRange}</h3>
      <div className="form-grid">
        <label className="field">
          {t.settings.scoreMin}
          <input type="number" value={draft.scoreMin} onChange={(e) => setDraft({ ...draft, scoreMin: Number(e.target.value) })} />
        </label>
        <label className="field">
          {t.settings.scoreMax}
          <input type="number" value={draft.scoreMax} onChange={(e) => setDraft({ ...draft, scoreMax: Number(e.target.value) })} />
        </label>
      </div>

      <h3>{t.settings.winnerRule}</h3>
      <div className="stack">
        {(['total', 'average', 'majority'] as WinnerRule[]).map((r) => (
          <label key={r} className="check">
            <input type="radio" name="rule" checked={draft.winnerRule === r} onChange={() => setDraft({ ...draft, winnerRule: r })} />
            {t.settings.rules[r]}
          </label>
        ))}
      </div>
      <SaveBar dirty={dirty} onReset={reset} onSave={() => act({ type: 'updateSettings', patch: draft })} />
    </>
  );
}

// ---------------------------------------------------------------- Judges
function JudgesSection() {
  const { act } = useAdmin();
  return (
    <>
      <JudgeLinkBox />
      <div className="stack tight">
        <div>
          <button className="danger" onClick={() => confirm(t.settings.confirmRegenerate) && act({ type: 'regenerateJudgeToken' })}>
            {t.settings.regenerateLink}
          </button>
        </div>
        <span className="hint">{t.settings.regenerateHint}</span>
      </div>
      <h3>{t.settings.connectedJudges}</h3>
      <JudgesList />
    </>
  );
}

// ---------------------------------------------------------------- Data
function DataSection() {
  const { snap, act, apply, notify } = useAdmin();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'full' | 'settings'>('full');

  const onImport = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      if (!confirm(t.settings.confirmImport)) return;
      const res = await fetch('/api/admin/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, data }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      apply(j);
      notify(t.common.saved);
    } catch (e) {
      notify(t.admin.errorPrefix + String((e as Error).message), true);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const pick = (m: 'full' | 'settings') => {
    setMode(m);
    setTimeout(() => fileRef.current?.click());
  };

  return (
    <>
      <h3>{t.settings.exportTitle}</h3>
      <div className="row">
        <a className="btn" href="/api/admin/export">
          {t.settings.exportJson}
        </a>
        <a className="btn" href="/api/admin/export?format=csv">
          {t.settings.exportCsv}
        </a>
      </div>
      <h3>{t.settings.importTitle}</h3>
      <div className="stack tight">
        <div className="row">
          <button onClick={() => pick('full')}>{t.settings.importFull}</button>
          <button onClick={() => pick('settings')}>{t.settings.importSettings}</button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
        </div>
        <span className="hint">{t.settings.importNote}</span>
      </div>
      <h3>{t.settings.dangerTitle}</h3>
      <div className="stack tight">
        <div className="row">
          <button className="danger" onClick={() => confirm(t.settings.confirmReset) && act({ type: 'resetResults' })}>
            {t.settings.resetResults}
          </button>
          <button className="danger" onClick={() => confirm(t.settings.confirmNewEvent) && act({ type: 'newEvent' })}>
            {t.settings.newEvent}
          </button>
        </div>
        <span className="hint">{t.settings.dangerNote}</span>
      </div>
      <p className="hint">
        {t.settings.storage}: {snap.storeKind === 'redis' ? t.settings.storageRedis : t.settings.storageFile}
      </p>
    </>
  );
}
