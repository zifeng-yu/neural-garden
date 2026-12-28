import type { Reading } from '../types';
import { service } from './index';
import { readings } from '../lib/storage';
import { matchReadingRecords, recentReadings } from '../lib/readings';

async function validate(records: Reading[]) {
  if (!records.length) return [];
  const result = await service.documents({
    name: '',
    sort: 'updated',
    page: 1,
    pageSize: 20,
    ids: [...new Set(records.map((r) => r.documentId))],
  });
  return matchReadingRecords(records, result.items);
}

export const readingService = {
  validate,
  async recent(name: string, page: number) {
    const entries = await validate(recentReadings(readings(), 20));
    const query = name.trim().toLocaleLowerCase();
    const items = entries.filter((entry) =>
      (entry.status === 'valid' ? entry.document!.title : entry.record.title)
        .toLocaleLowerCase()
        .includes(query),
    );
    return { items: items.slice((page - 1) * 20, page * 20), total: items.length };
  },
};
