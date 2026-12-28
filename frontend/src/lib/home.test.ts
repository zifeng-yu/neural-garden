import { afterEach, expect, it, vi } from 'vitest';
import {
  chapterText,
  collectHomeConcepts,
  noteDateGroup,
  notePreview,
  recentReadings,
} from './home';
import { consumeHomeSubmission, legacySearchPath } from './search-handoff';
import { documents, initialNotes } from '../services/fixtures';
import type { Reading } from '../types';
const doc = documents[0];
const reading: Reading = {
  documentId: doc.id,
  identity: doc.identity,
  title: doc.title,
  version: doc.version,
  anchor: 'raw-anchor',
  chapterLabel: '检索与证据',
  offset: 22,
  openedAt: 1,
};
afterEach(() => vi.unstubAllGlobals());
it('旧根路径只迁移合法 mode，纯根路径为首页', () => {
  expect(legacySearchPath('?mode=ask')).toBe('/search?mode=ask');
  expect(legacySearchPath('?mode=search')).toBe('/search?mode=search');
  expect(legacySearchPath('')).toBeNull();
  expect(legacySearchPath('?mode=other')).toBeNull();
});
it('阅读记录按稳定身份去重和时间倒序、最多4篇', () => {
  const records = Array.from({ length: 6 }, (_, i) => ({
    ...reading,
    identity: 'id-' + i,
    openedAt: i,
  }));
  const result = recentReadings([
    ...records,
    { ...records[0], documentId: 'new-id', openedAt: 99 },
  ]);
  expect(result.map((r) => r.identity)).toEqual(['id-0', 'id-5', 'id-4', 'id-3']);
});
it('旧阅读无章节名合理降级，章节标签只用于匹配版本', () => {
  expect(chapterText({ record: reading, document: doc, status: 'valid' })).toContain('检索与证据');
  expect(
    chapterText({ record: reading, document: { ...doc, version: 'new' }, status: 'valid' }),
  ).toBe('已保存阅读位置');
  expect(
    chapterText({
      record: { ...reading, chapterLabel: undefined },
      document: doc,
      status: 'valid',
    }),
  ).not.toContain('raw-anchor');
  expect(
    chapterText({
      record: { ...reading, chapterLabel: undefined, anchor: '', offset: 0 },
      status: 'valid',
    }),
  ).toBe('从开头阅读');
});
it('概念来自成功的最近资料，稳定去重、保留来源，不产生关系', () => {
  const concepts = Array.from({ length: 8 }, (_, i) => ({
    id: String(i),
    name: '概念' + i,
    aliases: [],
  }));
  const result = collectHomeConcepts([
    { document: doc, concepts },
    { document: documents[1], concepts: [concepts[0]] },
  ]);
  expect(result).toHaveLength(6);
  expect(result[0].articles).toHaveLength(2);
  expect(result[1].articles).toHaveLength(1);
});
it('笔记预览去除Markdown和HTML，不加载图片，分组按本地日期', () => {
  expect(
    notePreview(
      '# 标题\n\n**理解** [链接](https://example.test) ![图片说明](bad.png)\n\n<script>bad</script>',
    ),
  ).toBe('标题 理解 链接 图片说明');
  const now = new Date(2026, 9, 16, 12);
  expect(
    noteDateGroup({ ...initialNotes[0], updatedAt: new Date(2026, 9, 16, 0).toISOString() }, now),
  ).toBe('今天');
  expect(
    noteDateGroup({ ...initialNotes[0], updatedAt: new Date(2026, 9, 15, 23).toISOString() }, now),
  ).toBe('昨天');
});
it('提交先标记再执行，重复、刷新标记和存储失败均不重发', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
  const s = { id: 'unit-handoff-1', query: '问题', mode: 'ask' as const };
  expect(consumeHomeSubmission(s)).toBe(true);
  expect(consumeHomeSubmission(s)).toBe(false);
  expect(consumeHomeSubmission({ ...s, id: 'other', consumed: true })).toBe(false);
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw Error();
    },
    setItem: () => {
      throw Error();
    },
  });
  const next = { ...s, id: 'memory-handoff-2' };
  expect(consumeHomeSubmission(next)).toBe(true);
  expect(consumeHomeSubmission(next)).toBe(false);
});
