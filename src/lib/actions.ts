// All admin actions are applied here, as a pure function over the event state.
// Side effects on the separate judge/score stores are returned as `effects` for the route to execute.

import { SOUND_PRESETS, type EventState, type MatchMeta, type Scene, type Settings, type Team } from './types';
import { buildBracket, dependents, normalizeSeeding, randomSeeding } from './bracket';
import { adjustTimer, freshTimer, goToStage, pauseTimer, startTimer } from './timer';
import { defaultLive } from './defaults';
import { newId, newJudgeToken, randomInt } from './util';

export type AdminAction =
  | { type: 'updateSettings'; patch: Partial<Settings> }
  | { type: 'setTeams'; teams: Team[] }
  | { type: 'setSeeding'; seeding: (string | null)[] }
  | { type: 'randomDraw'; animate: boolean }
  | { type: 'setTopicPool'; topics: string[] }
  | { type: 'setMatchMeta'; matchId: string; meta: Partial<MatchMeta> }
  | { type: 'setAllMeta'; meta: Record<string, Partial<MatchMeta>> }
  | { type: 'drawTopic'; matchId: string }
  | { type: 'coinFlip'; matchId: string }
  | { type: 'setTopicSecret'; matchId: string; secret: boolean }
  | { type: 'revealTopic'; matchId: string }
  | { type: 'selectMatch'; matchId: string | null }
  | { type: 'startDebate' }
  | { type: 'endDebate' }
  | { type: 'resumeDebate' }
  | { type: 'timerStart' }
  | { type: 'timerPause' }
  | { type: 'timerAdjust'; deltaMs: number }
  | { type: 'timerRestart' }
  | { type: 'stageGo'; index: number }
  | { type: 'stageNext' }
  | { type: 'stagePrev' }
  | { type: 'setScoringOpen'; open: boolean }
  | { type: 'confirmWinner'; matchId: string; winnerId: string; decidedBy: 'auto' | 'admin'; totals?: Record<string, number> }
  | { type: 'reopenMatch'; matchId: string }
  | { type: 'setScene'; scene: Scene }
  | { type: 'revealWinner'; matchId: string }
  | { type: 'advanceBracket'; matchId: string }
  | { type: 'clearFlash' }
  | { type: 'testSound' }
  | { type: 'regenerateJudgeToken' }
  | { type: 'resetResults' }
  | { type: 'newEvent' }
  | { type: 'removeJudge'; judgeId: string }
  | { type: 'renameJudge'; judgeId: string; name: string }
  | { type: 'deleteBallot'; matchId: string; judgeId: string }
  | { type: 'undo' };

/** Actions that are too small to be worth an undo step (they're trivially reversed by hand). */
export const NO_HISTORY = new Set<AdminAction['type']>(['timerStart', 'timerPause', 'timerAdjust', 'clearFlash', 'testSound', 'undo']);
/** Actions that wipe data the undo history can't restore (ballots/judges): history is cleared. */
export const CLEARS_HISTORY = new Set<AdminAction['type']>(['resetResults', 'newEvent']);

export interface Effects {
  clearBallots?: 'all' | string[];
  clearJudges?: boolean;
  removeJudge?: string;
  renameJudge?: { judgeId: string; name: string };
  deleteBallot?: { matchId: string; judgeId: string };
}

export class ActionError extends Error {}

function sanitizeSettingsPatch(patch: Partial<Settings>, current: Settings): Settings {
  const s: Settings = { ...current, ...patch };
  s.scoreMin = Math.round(Number(s.scoreMin));
  s.scoreMax = Math.round(Number(s.scoreMax));
  if (!Number.isFinite(s.scoreMin)) s.scoreMin = current.scoreMin;
  if (!Number.isFinite(s.scoreMax)) s.scoreMax = current.scoreMax;
  if (s.scoreMax <= s.scoreMin) throw new ActionError('טווח הניקוד אינו תקין');
  if (!Array.isArray(s.parameters) || s.parameters.length === 0) throw new ActionError('נדרש לפחות פרמטר ניקוד אחד');
  s.parameters = s.parameters.map((p) => ({ id: p.id || newId('p'), name: String(p.name ?? '').trim() || 'פרמטר' }));
  if (!Array.isArray(s.stages) || s.stages.length === 0) throw new ActionError('נדרש לפחות שלב אחד');
  s.stages = s.stages.map((st) => ({
    id: st.id || newId('s'),
    name: String(st.name ?? '').trim() || 'שלב',
    durationSec: Math.max(1, Math.round(Number(st.durationSec) || 60)),
    owner: ['for', 'against', 'both', 'none'].includes(st.owner) ? st.owner : 'none',
  }));
  s.warningSec = Math.max(0, Math.round(Number(s.warningSec) || 0));
  if (!['total', 'average', 'majority'].includes(s.winnerRule)) s.winnerRule = 'total';
  s.roundNames = Array.isArray(s.roundNames) ? s.roundNames.map((x) => String(x ?? '')) : [];
  s.matchOrder = Array.isArray(s.matchOrder) ? [...new Set(s.matchOrder.map(String))] : [];
  if (!(SOUND_PRESETS as readonly string[]).includes(s.sound) && s.sound !== 'custom') s.sound = 'bell';
  if (s.sound === 'custom' && !s.customSound) s.sound = 'bell';
  s.soundVolume = Math.min(1, Math.max(0, Number(s.soundVolume) || 0));
  s.customSound =
    s.customSound && typeof s.customSound.id === 'string' && /^[a-f0-9]{8,64}$/.test(s.customSound.id)
      ? { id: s.customSound.id, name: String(s.customSound.name ?? '').slice(0, 80) }
      : null;
  return s;
}

export function applyAction(prev: EventState, action: AdminAction, now: number): { state: EventState; effects: Effects } {
  const state: EventState = structuredClone(prev);
  const effects: Effects = {};
  const live = state.live;
  const bracket = () => buildBracket(state);
  const requireMatch = () => {
    if (!live.matchId) throw new ActionError('לא נבחר דיון');
    return live.matchId;
  };

  switch (action.type) {
    case 'updateSettings': {
      const stagesChanged = action.patch.stages !== undefined;
      state.settings = sanitizeSettingsPatch(action.patch, state.settings);
      if (stagesChanged) {
        if (live.stageIndex >= state.settings.stages.length) live.stageIndex = state.settings.stages.length - 1;
        if (!live.timer.running && live.phase !== 'running') live.timer = freshTimer(state.settings, live.stageIndex, false, now);
      }
      break;
    }
    case 'setTeams': {
      const seen = new Set<string>();
      state.teams = action.teams
        .map((t) => ({ id: t.id || newId('t'), name: String(t.name ?? '').trim() || 'קבוצה', color: t.color || '#888888' }))
        .filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
      if (state.teams.length < 2) throw new ActionError('נדרשות לפחות 2 קבוצות');
      state.seeding = normalizeSeeding(state.teams, state.seeding);
      break;
    }
    case 'setSeeding': {
      const before = JSON.stringify(state.seeding);
      state.seeding = normalizeSeeding(state.teams, action.seeding);
      if (JSON.stringify(state.seeding) !== before) {
        state.results = {};
        effects.clearBallots = 'all';
        if (live.matchId) state.live = { ...defaultLive(state.settings.stages[0]?.durationSec ?? 0), scene: live.scene === 'winner' ? 'bracket' : live.scene };
      }
      break;
    }
    case 'randomDraw': {
      state.seeding = randomSeeding(state.teams);
      state.results = {};
      effects.clearBallots = 'all';
      state.live = { ...defaultLive(state.settings.stages[0]?.durationSec ?? 0), scene: action.animate ? 'bracket' : live.scene };
      if (action.animate) state.live.flash = { id: newId(), type: 'draw', at: now };
      break;
    }
    case 'setTopicPool':
      state.topicPool = action.topics.map((t) => t.trim()).filter(Boolean);
      break;
    case 'setMatchMeta': {
      const cur = state.matchMeta[action.matchId] ?? { topic: '', forTeamId: null };
      state.matchMeta[action.matchId] = { ...cur, ...action.meta };
      break;
    }
    case 'setAllMeta':
      for (const [id, meta] of Object.entries(action.meta)) {
        const cur = state.matchMeta[id] ?? { topic: '', forTeamId: null };
        const next = { ...cur, ...meta };
        if (meta.secret !== undefined && !!meta.secret !== !!cur.secret) next.revealed = false;
        state.matchMeta[id] = next;
      }
      break;
    case 'drawTopic': {
      if (state.topicPool.length === 0) throw new ActionError('מאגר הנושאים ריק');
      const used = new Set(Object.entries(state.matchMeta).filter(([id]) => id !== action.matchId).map(([, m]) => m.topic));
      let pool = state.topicPool.filter((t) => !used.has(t));
      if (pool.length === 0) pool = state.topicPool;
      const topic = pool[randomInt(pool.length)];
      const cur = state.matchMeta[action.matchId] ?? { topic: '', forTeamId: null };
      // A drawn topic is shown on the projector right away, so it counts as revealed.
      state.matchMeta[action.matchId] = { ...cur, topic, revealed: cur.secret ? true : cur.revealed };
      live.flash = { id: newId(), type: 'topic', at: now, matchId: action.matchId, topic };
      break;
    }
    case 'setTopicSecret': {
      const cur = state.matchMeta[action.matchId] ?? { topic: '', forTeamId: null };
      state.matchMeta[action.matchId] = { ...cur, secret: action.secret, revealed: false };
      break;
    }
    case 'revealTopic': {
      const cur = state.matchMeta[action.matchId];
      if (!cur?.topic?.trim()) throw new ActionError('אין נושא לחשוף');
      state.matchMeta[action.matchId] = { ...cur, revealed: true };
      live.flash = { id: newId(), type: 'reveal', at: now, matchId: action.matchId, topic: cur.topic };
      break;
    }
    case 'coinFlip': {
      const m = bracket().byId[action.matchId];
      if (!m || !m.teamA || !m.teamB) throw new ActionError('שתי הקבוצות עדיין לא ידועות');
      const forTeamId = randomInt(2) === 0 ? m.teamA : m.teamB;
      const cur = state.matchMeta[action.matchId] ?? { topic: '', forTeamId: null };
      state.matchMeta[action.matchId] = { ...cur, forTeamId };
      live.flash = { id: newId(), type: 'coin', at: now, matchId: action.matchId, teamId: forTeamId };
      break;
    }
    case 'selectMatch': {
      const fresh = defaultLive(state.settings.stages[0]?.durationSec ?? 0);
      // The projector follows the flow: choosing a debate shows its "team vs team" slide.
      state.live = { ...fresh, matchId: action.matchId, scene: action.matchId ? 'debate' : live.scene === 'winner' ? 'bracket' : live.scene };
      break;
    }
    case 'startDebate': {
      const id = requireMatch();
      const m = bracket().byId[id];
      if (!m || !m.teamA || !m.teamB) throw new ActionError('הדיון עדיין לא מוכן');
      live.phase = 'running';
      live.flash = null;
      live.scoringOpen = true;
      live.scene = 'debate';
      live.stageIndex = 0;
      live.timer = freshTimer(state.settings, 0, false, now);
      break;
    }
    case 'endDebate':
      requireMatch();
      live.phase = 'ended';
      live.timer = pauseTimer(live.timer, now);
      break;
    case 'resumeDebate':
      requireMatch();
      if (state.results[live.matchId!]) throw new ActionError('לדיון כבר נקבעה מנצחת');
      live.phase = 'running';
      live.scene = 'debate';
      break;
    case 'timerStart':
      live.timer = startTimer(live.timer, now);
      break;
    case 'timerPause':
      live.timer = pauseTimer(live.timer, now);
      break;
    case 'timerAdjust':
      live.timer = adjustTimer(live.timer, action.deltaMs, now);
      break;
    case 'timerRestart':
      live.timer = freshTimer(state.settings, live.stageIndex, false, now);
      break;
    case 'stageGo':
      state.live = goToStage(live, state.settings, action.index, now, state.settings.autoStartNextStage);
      break;
    case 'stageNext':
      if (live.stageIndex < state.settings.stages.length - 1)
        state.live = goToStage(live, state.settings, live.stageIndex + 1, now, state.settings.autoStartNextStage);
      break;
    case 'stagePrev':
      if (live.stageIndex > 0) state.live = goToStage(live, state.settings, live.stageIndex - 1, now, false);
      break;
    case 'setScoringOpen':
      requireMatch();
      live.scoringOpen = action.open;
      break;
    case 'confirmWinner': {
      const m = bracket().byId[action.matchId];
      if (!m || !m.teamA || !m.teamB) throw new ActionError('הדיון אינו תקין');
      if (action.winnerId !== m.teamA && action.winnerId !== m.teamB) throw new ActionError('הקבוצה אינה משתתפת בדיון');
      // Changing a decided result invalidates later matches.
      const prevResult = state.results[action.matchId];
      if (prevResult && prevResult.winnerId !== action.winnerId) {
        for (const d of dependents(bracket(), action.matchId)) delete state.results[d];
      }
      state.results[action.matchId] = {
        winnerId: action.winnerId,
        decidedBy: action.decidedBy,
        decidedAt: now,
        totals: action.totals,
      };
      if (live.matchId === action.matchId) {
        live.scoringOpen = false;
        live.phase = 'ended';
        live.timer = pauseTimer(live.timer, now);
      }
      break;
    }
    case 'reopenMatch': {
      const b = bracket();
      delete state.results[action.matchId];
      for (const d of dependents(b, action.matchId)) delete state.results[d];
      if (live.revealMatchId === action.matchId) live.revealMatchId = null;
      break;
    }
    case 'setScene':
      live.scene = action.scene;
      live.flash = null;
      break;
    case 'revealWinner':
      if (!state.results[action.matchId]) throw new ActionError('טרם נקבע מנצח');
      live.revealMatchId = action.matchId;
      live.scene = 'winner';
      live.flash = null;
      break;
    case 'advanceBracket':
      live.scene = 'bracket';
      live.flash = null;
      live.bracketAnim = { matchId: action.matchId, at: now };
      break;
    case 'clearFlash':
      live.flash = null;
      break;
    case 'testSound':
      live.flash = { id: newId(), type: 'sound', at: now };
      break;
    case 'regenerateJudgeToken':
      state.judgeToken = newJudgeToken();
      break;
    case 'resetResults':
      state.results = {};
      state.live = defaultLive(state.settings.stages[0]?.durationSec ?? 0);
      effects.clearBallots = 'all';
      break;
    case 'newEvent':
      for (const m of Object.values(state.matchMeta)) if (m.secret) m.revealed = false;
      state.results = {};
      state.live = defaultLive(state.settings.stages[0]?.durationSec ?? 0);
      state.judgeToken = newJudgeToken();
      effects.clearBallots = 'all';
      effects.clearJudges = true;
      break;
    case 'removeJudge':
      effects.removeJudge = action.judgeId;
      break;
    case 'renameJudge':
      effects.renameJudge = { judgeId: action.judgeId, name: action.name.trim() };
      break;
    case 'deleteBallot':
      effects.deleteBallot = { matchId: action.matchId, judgeId: action.judgeId };
      break;
    default:
      throw new ActionError('פעולה לא מוכרת');
  }
  return { state, effects };
}
