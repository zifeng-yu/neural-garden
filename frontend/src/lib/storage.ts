import type { Reading } from '../types';
const prefix = 'neural-garden:v1:';
let failed = false;
let readingKey = 'reading';
export function setReadingNamespace(key = 'reading') {
  readingKey = key;
}
export function clearReadings() {
  return writeStore(readingKey, []);
}
export function removeReading(identity: string) {
  return writeStore(
    readingKey,
    readings().filter((r) => r.identity !== identity),
  );
}
export function storageUnavailable() {
  return failed;
}
export function readStore<T>(key: string, fallback: T, session = false): T {
  try {
    const raw = (session ? sessionStorage : localStorage).getItem(prefix + key);
    if (!raw) return fallback;
    const value: unknown = JSON.parse(raw);
    if (
      value === null ||
      typeof value !== typeof fallback ||
      Array.isArray(value) !== Array.isArray(fallback)
    )
      return fallback;
    return value as T;
  } catch {
    failed = true;
    return fallback;
  }
}
export function writeStore(key: string, value: unknown, session = false): boolean {
  try {
    (session ? sessionStorage : localStorage).setItem(prefix + key, JSON.stringify(value));
    return true;
  } catch {
    failed = true;
    return false;
  }
}
export function readings() {
  return readStore<Reading[]>(readingKey, []);
}
export function saveReading(value: Reading) {
  return writeStore(
    readingKey,
    [value, ...readings().filter((r) => r.identity !== value.identity)].slice(0, 20),
  );
}
