// Persistence layer. Uses Upstash Redis when configured (Vercel), otherwise a local JSON file.
import 'server-only';
import fs from 'node:fs';
import path from 'node:path';
import { Redis } from '@upstash/redis';
import type { Ballot, EventState, Judge } from './types';
import type { HistoryEntry, UndoInfo } from './history';
import { defaultSettings, defaultState } from './defaults';

export interface Store {
  kind: 'redis' | 'file';
  getRev(): Promise<number>;
  getState(): Promise<EventState>;
  saveState(s: EventState): Promise<void>;
  getJudges(): Promise<Judge[]>;
  getJudge(id: string): Promise<Judge | null>;
  putJudge(j: Judge, bumpRev?: boolean): Promise<void>;
  deleteJudge(id: string): Promise<void>;
  clearJudges(): Promise<void>;
  getBallots(matchId: string): Promise<Record<string, Ballot>>;
  getBallot(matchId: string, judgeId: string): Promise<Ballot | null>;
  putBallot(b: Ballot): Promise<void>;
  deleteBallot(matchId: string, judgeId: string): Promise<void>;
  clearBallots(matchIds: 'all' | string[]): Promise<void>;
  getAllBallots(): Promise<Record<string, Record<string, Ballot>>>;
  importAll(data: { state: EventState; judges: Judge[]; ballots: Record<string, Record<string, Ballot>> }): Promise<void>;
  pushHistory(e: HistoryEntry): Promise<void>;
  popHistory(): Promise<HistoryEntry | null>;
  peekHistory(): Promise<UndoInfo | null>;
  clearHistory(): Promise<void>;
  /** Uploaded audio files, stored apart from the event state (they can be a few hundred KB). */
  putSound(id: string, sound: StoredSound): Promise<void>;
  getSound(id: string): Promise<StoredSound | null>;
}

export interface StoredSound {
  name: string;
  mime: string;
  /** base64 */
  data: string;
}

export const HISTORY_LIMIT = 25;

/** Fill in fields added in newer versions so old saved/imported events keep working. */
export function migrateState(raw: Partial<EventState> | null | undefined): EventState {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    schema: 1,
    settings: { ...defaultSettings(), ...(raw.settings ?? {}) },
    live: { ...base.live, ...(raw.live ?? {}), timer: { ...base.live.timer, ...(raw.live?.timer ?? {}) } },
    matchMeta: raw.matchMeta ?? {},
    results: raw.results ?? {},
    topicPool: raw.topicPool ?? [],
    teams: raw.teams ?? base.teams,
    seeding: raw.seeding ?? base.seeding,
    judgeToken: raw.judgeToken || base.judgeToken,
  };
}

// ---------------------------------------------------------------- Redis
function redisStore(redis: Redis, prefix: string): Store {
  const k = {
    state: `${prefix}:state`,
    rev: `${prefix}:rev`,
    judges: `${prefix}:judges`,
    scoreIndex: `${prefix}:scoreidx`,
    scores: (m: string) => `${prefix}:scores:${m}`,
    hist: `${prefix}:history`,
    histLabels: `${prefix}:historyLabels`,
    sound: (id: string) => `${prefix}:sound:${id}`,
  };
  const bump = () => redis.incr(k.rev);

  const store: Store = {
    kind: 'redis',
    async getRev() {
      return Number((await redis.get<number>(k.rev)) ?? 0);
    },
    async getState() {
      const raw = await redis.get<EventState>(k.state);
      if (!raw) {
        const s = defaultState();
        await redis.set(k.state, s, { nx: true });
        await bump();
        return migrateState((await redis.get<EventState>(k.state)) ?? s);
      }
      return migrateState(raw);
    },
    async saveState(s) {
      await redis.pipeline().set(k.state, s).incr(k.rev).exec();
    },
    async getJudges() {
      const all = (await redis.hgetall<Record<string, Judge>>(k.judges)) ?? {};
      return Object.values(all).sort((a, b) => a.joinedAt - b.joinedAt);
    },
    async getJudge(id) {
      return (await redis.hget<Judge>(k.judges, id)) ?? null;
    },
    async putJudge(j, bumpRev = true) {
      if (bumpRev) await redis.pipeline().hset(k.judges, { [j.id]: j }).incr(k.rev).exec();
      else await redis.hset(k.judges, { [j.id]: j });
    },
    async deleteJudge(id) {
      await redis.pipeline().hdel(k.judges, id).incr(k.rev).exec();
    },
    async clearJudges() {
      await redis.pipeline().del(k.judges).incr(k.rev).exec();
    },
    async getBallots(matchId) {
      return (await redis.hgetall<Record<string, Ballot>>(k.scores(matchId))) ?? {};
    },
    async getBallot(matchId, judgeId) {
      return (await redis.hget<Ballot>(k.scores(matchId), judgeId)) ?? null;
    },
    async putBallot(b) {
      await redis
        .pipeline()
        .hset(k.scores(b.matchId), { [b.judgeId]: b })
        .sadd(k.scoreIndex, b.matchId)
        .incr(k.rev)
        .exec();
    },
    async deleteBallot(matchId, judgeId) {
      await redis.pipeline().hdel(k.scores(matchId), judgeId).incr(k.rev).exec();
    },
    async clearBallots(matchIds) {
      const ids = matchIds === 'all' ? ((await redis.smembers(k.scoreIndex)) as string[]) : matchIds;
      const p = redis.pipeline();
      for (const id of ids) p.del(k.scores(id));
      if (matchIds === 'all') p.del(k.scoreIndex);
      p.incr(k.rev);
      await p.exec();
    },
    async getAllBallots() {
      const ids = (await redis.smembers(k.scoreIndex)) as string[];
      const out: Record<string, Record<string, Ballot>> = {};
      for (const id of ids) out[id] = await store.getBallots(id);
      return out;
    },
    async importAll({ state, judges, ballots }) {
      await store.clearBallots('all');
      const p = redis.pipeline();
      p.set(k.state, state);
      p.del(k.judges);
      if (judges.length) p.hset(k.judges, Object.fromEntries(judges.map((j) => [j.id, j])));
      for (const [mid, rows] of Object.entries(ballots)) {
        if (!Object.keys(rows).length) continue;
        p.hset(k.scores(mid), rows);
        p.sadd(k.scoreIndex, mid);
      }
      p.incr(k.rev);
      await p.exec();
    },
    async pushHistory(e) {
      await redis
        .pipeline()
        .lpush(k.hist, e)
        .ltrim(k.hist, 0, HISTORY_LIMIT - 1)
        .lpush(k.histLabels, { label: e.label, at: e.at })
        .ltrim(k.histLabels, 0, HISTORY_LIMIT - 1)
        .exec();
    },
    async popHistory() {
      const [e] = await redis.pipeline().lpop<HistoryEntry>(k.hist).lpop(k.histLabels).exec<[HistoryEntry | null, unknown]>();
      return e ?? null;
    },
    async peekHistory() {
      const [top] = await redis.lrange<UndoInfo>(k.histLabels, 0, 0);
      return top ?? null;
    },
    async clearHistory() {
      await redis.del(k.hist, k.histLabels);
    },
    async putSound(id, sound) {
      await redis.set(k.sound(id), sound);
    },
    async getSound(id) {
      return (await redis.get<StoredSound>(k.sound(id))) ?? null;
    },
  };
  return store;
}

// ---------------------------------------------------------------- Local file
interface FileData {
  history?: HistoryEntry[];
  rev: number;
  state: EventState;
  judges: Record<string, Judge>;
  ballots: Record<string, Record<string, Ballot>>;
}

function fileStore(): Store {
  const dir = path.resolve(process.env.DATA_DIR || '.data');
  const file = path.join(dir, 'event.json');
  const g = globalThis as unknown as { __debateFile?: FileData };

  const load = (): FileData => {
    if (g.__debateFile) return g.__debateFile;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as FileData;
      g.__debateFile = {
        rev: raw.rev ?? 1,
        state: migrateState(raw.state),
        judges: raw.judges ?? {},
        ballots: raw.ballots ?? {},
        history: raw.history ?? [],
      };
    } catch {
      g.__debateFile = { rev: 1, state: defaultState(), judges: {}, ballots: {} };
    }
    return g.__debateFile;
  };
  let timer: NodeJS.Timeout | null = null;
  const persist = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file + '.tmp', JSON.stringify(load()));
        fs.renameSync(file + '.tmp', file);
      } catch (e) {
        console.error('[store] failed to save', e);
      }
    }, 150);
  };
  const write = (fn: (d: FileData) => void, bumpRev = true) => {
    const d = load();
    fn(d);
    if (bumpRev) d.rev++;
    persist();
  };
  const clone = <T,>(x: T): T => structuredClone(x);

  return {
    kind: 'file',
    async getRev() {
      return load().rev;
    },
    async getState() {
      return clone(load().state);
    },
    async saveState(s) {
      write((d) => (d.state = clone(s)));
    },
    async getJudges() {
      return Object.values(clone(load().judges)).sort((a, b) => a.joinedAt - b.joinedAt);
    },
    async getJudge(id) {
      return clone(load().judges[id] ?? null);
    },
    async putJudge(j, bumpRev = true) {
      write((d) => (d.judges[j.id] = clone(j)), bumpRev);
    },
    async deleteJudge(id) {
      write((d) => delete d.judges[id]);
    },
    async clearJudges() {
      write((d) => (d.judges = {}));
    },
    async getBallots(matchId) {
      return clone(load().ballots[matchId] ?? {});
    },
    async getBallot(matchId, judgeId) {
      return clone(load().ballots[matchId]?.[judgeId] ?? null);
    },
    async putBallot(b) {
      write((d) => {
        d.ballots[b.matchId] ??= {};
        d.ballots[b.matchId][b.judgeId] = clone(b);
      });
    },
    async deleteBallot(matchId, judgeId) {
      write((d) => {
        if (d.ballots[matchId]) delete d.ballots[matchId][judgeId];
      });
    },
    async clearBallots(matchIds) {
      write((d) => {
        if (matchIds === 'all') d.ballots = {};
        else for (const id of matchIds) delete d.ballots[id];
      });
    },
    async getAllBallots() {
      return clone(load().ballots);
    },
    async importAll({ state, judges, ballots }) {
      write((d) => {
        d.state = clone(state);
        d.judges = Object.fromEntries(judges.map((j) => [j.id, clone(j)]));
        d.ballots = clone(ballots);
      });
    },
    async pushHistory(e) {
      write((d) => {
        d.history = [clone(e), ...(d.history ?? [])].slice(0, HISTORY_LIMIT);
      }, false);
    },
    async popHistory() {
      const d = load();
      const e = d.history?.shift() ?? null;
      persist();
      return e;
    },
    async peekHistory() {
      const e = load().history?.[0];
      return e ? { label: e.label, at: e.at } : null;
    },
    async clearHistory() {
      write((d) => (d.history = []), false);
    },
    async putSound(id, sound) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `sound-${id}.json`), JSON.stringify(sound));
    },
    async getSound(id) {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, `sound-${id}.json`), 'utf8')) as StoredSound;
      } catch {
        return null;
      }
    },
  };
}

// ---------------------------------------------------------------- Factory
let cached: Store | null = null;

export function getStore(): Store {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const prefix = process.env.DEBATE_PREFIX || 'debate';
  cached = url && token ? redisStore(new Redis({ url, token }), prefix) : fileStore();
  return cached;
}

export function storeWarnings(store: Store): string[] {
  const w: string[] = [];
  if (store.kind === 'file' && process.env.VERCEL)
    w.push('לא הוגדר מסד נתונים (Upstash Redis). ב-Vercel הנתונים לא יישמרו בין בקשות – חברו Upstash דרך Storage בלוח הבקרה של Vercel.');
  if (!process.env.ADMIN_PASSWORD) w.push('לא הוגדרה סיסמת מנהל (ADMIN_PASSWORD). כרגע הסיסמה היא "admin".');
  return w;
}
