import type { AdminAction } from './actions';
import type { EventState } from './types';
import { buildBracket, matchLabel } from './bracket';
import { t } from './strings';

export interface HistoryEntry {
  label: string;
  at: number;
  /** State before the action. `settings.logoUrl` is omitted when it didn't change (see keepLogo). */
  state: EventState;
  keepLogo?: boolean;
}

export interface UndoInfo {
  label: string;
  at: number;
}

/** Short human label for the undo button: "Undo: <label>". */
export function actionLabel(action: AdminAction, prev: EventState): string {
  const L = t.undo.labels;
  const team = (id?: string | null) => prev.teams.find((x) => x.id === id)?.name ?? '';
  const match = (id?: string | null) => {
    if (!id) return '';
    const b = buildBracket(prev);
    const m = b.byId[id];
    return m ? matchLabel(prev, b, m) : '';
  };
  switch (action.type) {
    case 'confirmWinner':
      return `${L.confirmWinner} (${team(action.winnerId)})`;
    case 'selectMatch':
      return action.matchId ? `${L.selectMatch} (${match(action.matchId)})` : L.selectMatch;
    case 'stageGo':
      return `${L.stageGo} (${prev.settings.stages[action.index]?.name ?? ''})`;
    case 'setScene':
      return `${L.setScene} (${t.admin.scene[action.scene]})`;
    case 'reopenMatch':
      return `${L.reopenMatch} (${match(action.matchId)})`;
    default:
      return (L as Record<string, string>)[action.type] ?? L.generic;
  }
}
