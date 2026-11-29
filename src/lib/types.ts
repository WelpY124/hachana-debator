// Shared data model for the whole app (server + client).

export type Side = 'for' | 'against';
export type StageOwner = 'for' | 'against' | 'both' | 'none';

export interface Stage {
  id: string;
  name: string;
  durationSec: number;
  owner: StageOwner;
}

export interface Param {
  id: string;
  name: string;
}

export interface Team {
  id: string;
  name: string;
  color: string;
}

export type WinnerRule = 'total' | 'average' | 'majority';

export const SOUND_PRESETS = ['bell', 'beeps', 'gong', 'horn', 'chime'] as const;
export type SoundPreset = (typeof SOUND_PRESETS)[number] | 'custom';

export interface Settings {
  eventName: string;
  subtitle: string;
  logoUrl: string;
  accentColor: string;
  forLabel: string;
  againstLabel: string;

  parameters: Param[];
  scoreMin: number;
  scoreMax: number;
  winnerRule: WinnerRule;

  thirdPlace: boolean;
  /** Custom names per round index (0 = first round). Empty string = automatic name. */
  roundNames: string[];
  thirdPlaceName: string;
  showTopicsOnBracket: boolean;

  stages: Stage[];
  warningSec: number;
  buzzerScreen: boolean;
  buzzerAdmin: boolean;
  autoStartNextStage: boolean;
  /** Planned play order (match ids). Unlisted matches follow in natural order. */
  matchOrder: string[];
  /** Time's-up sound: a built-in preset or an uploaded file. */
  sound: SoundPreset;
  /** 0–1 */
  soundVolume: number;
  customSound: { id: string; name: string } | null;
}

export interface MatchMeta {
  topic: string;
  /** Which of the two teams argues FOR the topic (set by swap / coin flip once teams are known). */
  forTeamId: string | null;
  /**
   * Planned in advance, before the teams are known: which bracket slot argues FOR.
   * 'A' = winner of the first source debate (or the first seeded team), 'B' = the second.
   * Used when `forTeamId` doesn't match a current participant.
   */
  forSlot?: 'A' | 'B';
  /** Secret topics are hidden from the projector and judges until revealed. */
  secret?: boolean;
  revealed?: boolean;
}

export interface MatchResult {
  winnerId: string;
  decidedBy: 'auto' | 'admin';
  decidedAt: number;
  totals?: Record<string, number>;
}

export type Scene = 'holding' | 'bracket' | 'debate' | 'winner';
export type Phase = 'setup' | 'running' | 'ended';

export interface TimerState {
  running: boolean;
  /** Server time (ms) when the timer was last started. */
  startedAt: number | null;
  /** Remaining ms at `startedAt` (or now, when paused). */
  remainingMs: number;
}

export interface Flash {
  id: string;
  type: 'coin' | 'topic' | 'draw' | 'reveal' | 'sound';
  at: number;
  matchId?: string;
  teamId?: string;
  topic?: string;
}

export interface LiveState {
  matchId: string | null;
  phase: Phase;
  scene: Scene;
  stageIndex: number;
  timer: TimerState;
  scoringOpen: boolean;
  revealMatchId: string | null;
  bracketAnim: { matchId: string; at: number } | null;
  flash: Flash | null;
}

export interface EventState {
  schema: 1;
  judgeToken: string;
  settings: Settings;
  teams: Team[];
  /** Bracket slots for the first round, length = bracket size. null = bye. */
  seeding: (string | null)[];
  topicPool: string[];
  matchMeta: Record<string, MatchMeta>;
  results: Record<string, MatchResult>;
  live: LiveState;
}

/** State as sent to the audience screen and judges (no secrets). */
export type PublicState = Omit<EventState, 'judgeToken'>;

export interface Judge {
  id: string;
  name: string;
  joinedAt: number;
  lastSeen: number;
}

export interface Ballot {
  judgeId: string;
  matchId: string;
  /** teamId -> paramId -> score */
  scores: Record<string, Record<string, number>>;
  submittedAt: number;
}

export interface AdminSnapshot {
  rev: number;
  serverNow: number;
  state: EventState;
  judges: Judge[];
  ballots: Record<string, Ballot>;
  storeKind: 'redis' | 'file';
  warnings: string[];
  /** What the Undo button would revert, if anything. */
  undo: { label: string; at: number } | null;
}
