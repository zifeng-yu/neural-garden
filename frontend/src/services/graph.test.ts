import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createMockGraph } from './graph-mock';
import type { Scenario } from '../types';
let scenario: Scenario = 'normal';
const graph = createMockGraph(() => scenario);
beforeEach(() => {
  scenario = 'normal';
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());
async function run<T>(promise: Promise<T>) {
  await vi.advanceTimersByTimeAsync(400);
  return promise;
}
it('关联文章去重后每页10条，本文概念先筛选后分页', async () => {
  const a = await run(graph.conceptDocuments('retrieval', 1)),
    b = await run(graph.conceptDocuments('retrieval', 2));
  expect(a.total).toBe(15);
  expect(a.items).toHaveLength(10);
  expect(b.items).toHaveLength(5);
  expect(new Set([...a.items, ...b.items].map((d) => d.identity)).size).toBe(15);
  scenario = 'graph-large';
  const p = await run(
    graph.documentConcepts('knowledge-garden', 'demo-doc-garden', 'garden-v1', '知识连接', 2),
  );
  expect(p.items).toHaveLength(20);
  expect(p.total).toBe(42);
});
it('关系证据先合并角色去重再分页，原文和所选关系对应', async () => {
  const a = await run(graph.evidence('r-check', 1)),
    b = await run(graph.evidence('r-check', 2));
  expect(a.total).toBe(8);
  expect(a.items).toHaveLength(5);
  expect(b.items).toHaveLength(3);
  expect(a.items[0].roles).toEqual(['both', 'source']);
  expect([...a.items, ...b.items].every((e) => e.relationId === 'r-check')).toBe(true);
});
it('来源失效仍保留快照且无法沿原稳定身份定位', async () => {
  const p = await run(graph.evidence('r-deleted', 1));
  expect(p.state).toBe('invalid');
  expect(p.items[0].source.excerpt).toBeTruthy();
  expect(p.items[0].source.identity).toBe('removed-demo-collections');
});
it('来源关系ID不符不能导航', async () => {
  scenario = 'graph-invalid-source';
  const result = graph.evidence('r-check', 1);
  const assertion = expect(result).rejects.toThrow('不匹配');
  await vi.advanceTimersByTimeAsync(400);
  await assertion;
});
