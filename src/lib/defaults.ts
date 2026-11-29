import type { EventState, LiveState, Settings } from './types';
import { newJudgeToken } from './util';

export const TEAM_COLORS = [
  '#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4',
  '#f032e6', '#bfef45', '#fabed4', '#469990', '#dcbeff', '#9a6324',
  '#fffac8', '#800000', '#aaffc3', '#ffd8b1',
];

export function defaultSettings(): Settings {
  return {
    eventName: 'טורניר הדיבייט',
    subtitle: '',
    logoUrl: '',
    accentColor: '#4c8dff',
    forLabel: 'בעד',
    againstLabel: 'נגד',
    parameters: [
      { id: 'p1', name: 'איכות הטיעונים' },
      { id: 'p2', name: 'רטוריקה והעברת מסר' },
      { id: 'p3', name: 'מענה לטיעוני היריב' },
      { id: 'p4', name: 'עבודת צוות' },
    ],
    scoreMin: 1,
    scoreMax: 10,
    winnerRule: 'total',
    thirdPlace: false,
    roundNames: [],
    thirdPlaceName: 'מקום שלישי',
    showTopicsOnBracket: true,
    stages: [
      { id: 's1', name: 'נאום פתיחה', durationSec: 180, owner: 'for' },
      { id: 's2', name: 'נאום פתיחה', durationSec: 180, owner: 'against' },
      { id: 's3', name: 'הכנה', durationSec: 60, owner: 'none' },
      { id: 's4', name: 'שאלות מהקהל', durationSec: 300, owner: 'both' },
      { id: 's5', name: 'נאום סיכום', durationSec: 120, owner: 'against' },
      { id: 's6', name: 'נאום סיכום', durationSec: 120, owner: 'for' },
    ],
    warningSec: 30,
    buzzerScreen: true,
    buzzerAdmin: false,
    autoStartNextStage: false,
    matchOrder: [],
    sound: 'bell',
    soundVolume: 0.9,
    customSound: null,
  };
}

export function defaultLive(firstStageSec = 0): LiveState {
  return {
    matchId: null,
    phase: 'setup',
    scene: 'holding',
    stageIndex: 0,
    timer: { running: false, startedAt: null, remainingMs: firstStageSec * 1000 },
    scoringOpen: false,
    revealMatchId: null,
    bracketAnim: null,
    flash: null,
  };
}

export function defaultState(): EventState {
  const teams = Array.from({ length: 8 }, (_, i) => ({
    id: `t${i + 1}`,
    name: `קבוצה ${i + 1}`,
    color: TEAM_COLORS[i],
  }));
  const settings = defaultSettings();
  return {
    schema: 1,
    judgeToken: newJudgeToken(),
    settings,
    teams,
    seeding: teams.map((t) => t.id),
    topicPool: [],
    matchMeta: {},
    results: {},
    live: defaultLive(settings.stages[0]?.durationSec ?? 0),
  };
}
