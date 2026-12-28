import type { DocumentItem, Reading } from '../types';

export interface ReadingEntry {
  record: Reading;
  document?: DocumentItem;
  status: 'checking' | 'valid' | 'invalid' | 'unknown';
}

export function readingMatchesDocument(record: Reading, document: DocumentItem) {
  return (
    record.documentId === document.id && !!record.identity && record.identity === document.identity
  );
}

export function recentReadings(records: Reading[], limit = 4) {
  return [...records]
    .sort((a, b) => b.openedAt - a.openedAt)
    .filter((r, i, a) => a.findIndex((x) => x.identity === r.identity) === i)
    .slice(0, limit);
}

export function matchReadingRecords(records: Reading[], documents: DocumentItem[]): ReadingEntry[] {
  return records.map((record) => {
    const document = documents.find((d) => d.id === record.documentId);
    return {
      record,
      document,
      status: document?.available && readingMatchesDocument(record, document) ? 'valid' : 'invalid',
    };
  });
}
