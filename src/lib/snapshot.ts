import type { EventState, PublicState } from './types';
import { isTopicHidden } from './bracket';

/** State for the projector and judges: no judge token, and secret topics stay hidden until revealed. */
export function toPublic(state: EventState): PublicState {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { judgeToken, ...pub } = state;
  const hidden = new Set<string>();
  const matchMeta: PublicState['matchMeta'] = {};
  for (const [id, meta] of Object.entries(state.matchMeta)) {
    if (isTopicHidden(meta)) {
      if (meta.topic) hidden.add(meta.topic);
      matchMeta[id] = { ...meta, topic: '' };
    } else {
      matchMeta[id] = meta;
    }
  }
  return { ...pub, matchMeta, topicPool: state.topicPool.filter((x) => !hidden.has(x)) };
}
