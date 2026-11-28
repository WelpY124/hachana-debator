import type { EventState, PublicState } from './types';

export function toPublic(state: EventState): PublicState {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { judgeToken, ...pub } = state;
  return pub;
}
