import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documents } from '../services/fixtures';
import { readingService } from '../services/readings';
import { service } from '../services';
import { readings, saveReading, setReadingNamespace } from './storage';
import { matchReadingRecords } from './readings';
import type { Reading } from '../types';
const record: Reading = {
  documentId: documents[0].id,
  identity: documents[0].identity,
  version: documents[0].version,
  title: '旧资料快照',
  anchor: '',
  offset: 500,
  openedAt: 1,
};
beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  setReadingNamespace();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('缺失、不可用、空身份及 ID 复用均无效；同一身份版本更新仍有效', () => {
  expect(matchReadingRecords([record], [])[0].status).toBe('invalid');
  expect(matchReadingRecords([record], [{ ...documents[0], available: false }])[0].status).toBe(
    'invalid',
  );
  expect(matchReadingRecords([record], [{ ...documents[0], identity: 'other' }])[0].status).toBe(
    'invalid',
  );
  expect(
    matchReadingRecords([{ ...record, identity: '' }], [{ ...documents[0], identity: '' }])[0]
      .status,
  ).toBe('invalid');
  expect(matchReadingRecords([record], [{ ...documents[0], version: 'new' }])[0].status).toBe(
    'valid',
  );
});
it('ID 复用不覆盖旧身份记录，相同身份换 ID 仅更新自己的记录', () => {
  saveReading(record);
  const replacement = { ...record, identity: 'replacement', openedAt: 2 };
  saveReading(replacement);
  expect(readings()).toEqual([replacement, record]);
  const moved = { ...record, documentId: 'new-runtime-id', openedAt: 3 };
  saveReading(moved);
  expect(readings()).toEqual([moved, replacement]);
});
it('核验后按旧快照标题查找失效记录；接口失败不删除本机记录', async () => {
  saveReading(record);
  vi.spyOn(service, 'documents').mockResolvedValue({
    items: [{ ...documents[0], identity: 'replacement', title: '另一篇资料' }],
    total: 1,
  });
  expect((await readingService.recent('旧资料', 1)).items[0]).toMatchObject({
    status: 'invalid',
    record,
  });
  expect((await readingService.recent('另一篇', 1)).total).toBe(0);
  vi.mocked(service.documents).mockRejectedValue(new Error('网络失败'));
  await expect(readingService.recent('', 1)).rejects.toThrow('网络失败');
  expect(readings()).toEqual([record]);
});
