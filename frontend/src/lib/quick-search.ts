// Single-line controls must show the complete pasted query, rather than dropping lines.
export function normalizeQuickSearch(value: string) {
  return value.replace(/\r\n?|\n/g, ' ');
}
