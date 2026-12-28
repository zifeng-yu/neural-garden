import { readStore, writeStore } from './storage';
export interface HomeSubmission {
  id: string;
  query: string;
  mode: 'search' | 'ask';
  consumed?: boolean;
}
const consumed = new Set<string>();
export function consumeHomeSubmission(value: HomeSubmission) {
  if (
    !value.id ||
    !value.query.trim() ||
    value.query.trim().length > 200 ||
    !['search', 'ask'].includes(value.mode)
  )
    return false;
  const ids = readStore<string[]>('home-consumed', [], true);
  if (value.consumed || consumed.has(value.id) || ids.includes(value.id)) return false;
  consumed.add(value.id);
  if (consumed.size > 100) consumed.delete(consumed.values().next().value!);
  writeStore('home-consumed', [value.id, ...ids].slice(0, 100), true);
  return true;
}
export function legacySearchPath(search: string) {
  const mode = new URLSearchParams(search).get('mode');
  return mode === 'ask' || mode === 'search' ? `/search?mode=${mode}` : null;
}
