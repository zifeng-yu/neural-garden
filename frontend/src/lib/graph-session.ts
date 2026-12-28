import type { GraphExploreState } from '../graph-types';
import { readStore, writeStore } from './storage';
interface SavedGraph {
  key: string;
  value: GraphExploreState;
}
let memory: SavedGraph[] = [];
export function rememberGraph(key: string, value: GraphExploreState, historyKeys: string[] = []) {
  const entries = readStore<SavedGraph[]>('graph-session', memory, true);
  const all = [{ key, value: structuredClone(value) }, ...entries.filter((s) => s.key !== key)];
  const protectedKeys = new Set([key, ...historyKeys.slice(-10)]);
  const history = all.filter((s) => protectedKeys.has(s.key));
  memory = [
    ...history,
    ...all.filter((s) => !protectedKeys.has(s.key)).slice(0, Math.max(0, 30 - history.length)),
  ];
  writeStore('graph-session', memory, true);
}
export function restoreGraph(key?: string, center?: string) {
  const entries = readStore<SavedGraph[]>('graph-session', memory, true);
  const item = key
    ? entries.find((s) => s.key === key && (!center || s.value.center === center))
    : entries.find((s) => !center || s.value.center === center);
  return item?.value;
}
export function graphSelection(state: GraphExploreState) {
  return state.selected?.kind === 'relation' ? state.selected.id : undefined;
}
