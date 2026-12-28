import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  boundNeighborhood,
  evidenceState,
  filteredGraph,
  initialPositions,
  matchConcepts,
  mergeEvidence,
  relationGroups,
  relationTypeLabel,
} from './graph';
import {
  concepts,
  relations,
  extraConcepts,
  extraRelations,
  evidenceFor,
} from '../services/graph-fixtures';
import { rememberGraph, restoreGraph } from './graph-session';
import type { Neighborhood } from '../graph-types';
const raw: Neighborhood = {
  center: 'retrieval',
  nodes: concepts,
  relations,
  version: 'v2',
  truncated: false,
};
it('真实关系类型显示中文，筛选继续使用原始值，保留自定义类型名称', () => {
  expect(relationTypeLabel('document_internal')).toBe('文内关系');
  expect(relationTypeLabel('cross_document')).toBe('跨文档关系');
  expect(relationTypeLabel('阅读实践')).toBe('阅读实践');
  expect(relationTypeLabel()).toBe('未分类');
  const graph = { ...raw, relations: [{ ...relations[0], type: 'document_internal' }] };
  expect(filteredGraph(graph, 'document_internal').relations).toEqual(graph.relations);
});
describe('图谱数据与证据边界', () => {
  it('只保留中心的出入一跳、排除自关联、邻居间边及无效端点', () => {
    const graph = boundNeighborhood({
      ...raw,
      relations: [
        ...relations,
        { ...relations[0], id: 'self', source: 'retrieval', target: 'retrieval' },
        { ...relations[0], id: 'invalid', target: 'lost' },
      ],
    });
    expect(graph.relations.some((r) => r.id === 'r-semantic')).toBe(true);
    expect(graph.relations.some((r) => r.id === 'r-keyword')).toBe(true);
    expect(
      graph.relations.some((r) => ['self', 'invalid', 'r-keyword-complement'].includes(r.id)),
    ).toBe(false);
    expect(graph.relations.every((r) => r.source === 'retrieval' || r.target === 'retrieval')).toBe(
      true,
    );
  });
  it('多关系和反向关系按 ID 保留，折叠数仍为原始条数', () => {
    const graph = boundNeighborhood(raw);
    const group = relationGroups(graph.relations).find((g) => g.some((r) => r.id === 'r-check'))!;
    expect(group.map((r) => r.id).sort()).toEqual(['r-check', 'r-reverse', 'r-second']);
  });
  it('超过40节点、60关系时排序截断确定、没有悬空端点', () => {
    const large = {
      ...raw,
      nodes: [...concepts, ...extraConcepts],
      relations: [...relations, ...extraRelations],
    };
    const a = boundNeighborhood(large),
      b = boundNeighborhood({
        ...large,
        nodes: [...large.nodes].reverse(),
        relations: [...large.relations].reverse(),
      });
    expect(a).toEqual(b);
    expect(a.nodes).toHaveLength(30);
    expect(a.relations).toHaveLength(60);
    expect(a.truncated).toBe(true);
    expect(
      a.relations.every(
        (r) => a.nodes.some((n) => n.id === r.source) && a.nodes.some((n) => n.id === r.target),
      ),
    ).toBe(true);
  });
  it('名称和别名字面查找去重、精确名优先、不伪造文章数量', () => {
    expect(matchConcepts([...concepts, concepts[0]], 'Retrieval').map((c) => c.id)).toEqual([
      'retrieval',
    ]);
    expect(matchConcepts(concepts, '关键词检索')[0].id).toBe('keyword');
    expect(matchConcepts(concepts, '不存在')).toEqual([]);
    expect(concepts.find((c) => c.id === 'long')?.documentCount).toBeUndefined();
  });
  it('筛选仅限子图，空筛选保留中心、位置可复用', () => {
    const graph = boundNeighborhood(raw);
    expect(filteredGraph(graph, '不存在').nodes.map((n) => n.id)).toEqual(['retrieval']);
    expect(filteredGraph(graph, '不存在').relations).toEqual([]);
    const positions = initialPositions(graph.nodes, graph.center);
    expect(positions).toEqual(initialPositions(graph.nodes, graph.center));
    expect(filteredGraph(graph, '未分类').relations.every((r) => !r.type)).toBe(true);
  });
  it('同关系的重复片段合并角色，不将单端提及升级为关系证据', () => {
    const items = mergeEvidence(evidenceFor('r-check'), 'r-check');
    expect(items.filter((e) => e.source.documentId === 'retrieval')).toHaveLength(1);
    expect(items[0].roles).toEqual(['both', 'source']);
    expect(evidenceState(mergeEvidence(evidenceFor('r-mention'), 'r-mention'))).toBe('mentions');
    expect(evidenceState([])).toBe('none');
    expect(evidenceState(evidenceFor('r-deleted'))).toBe('invalid');
  });
  it('来源 ID 不符或缺少稳定身份时禁止用于跳转', () => {
    expect(() => mergeEvidence(evidenceFor('r-check'), 'r-second')).toThrow('不匹配');
    const e = evidenceFor('r-check')[0];
    expect(() =>
      mergeEvidence([{ ...e, source: { ...e.source, identity: '' } }], 'r-check'),
    ).toThrow();
  });
  it('部分来源失效不删除其他可用来源', () => {
    const items = evidenceFor('r-check');
    items[0].availability = 'removed';
    expect(evidenceState(items)).toBe('available');
    expect(mergeEvidence(items, 'r-check').some((e) => e.availability === 'removed')).toBe(true);
  });
  it('历史快照为空时保留独立失效来源，只合并同一片段的角色', () => {
    const item = evidenceFor('r-check')[0];
    const lost = {
      ...item,
      availability: 'removed' as const,
      source: { ...item.source, identity: '', version: '', hash: '', excerpt: '' },
    };
    const other = { ...lost, source: { ...lost.source, documentId: 'other' } };
    const merged = mergeEvidence([lost, { ...lost, roles: ['target'] }, other, item], 'r-check');
    expect(merged).toHaveLength(3);
    expect(merged[0].roles).toContain('target');
    expect(merged.filter((e) => e.availability === 'removed')).toHaveLength(2);
    expect(evidenceState(merged)).toBe('available');
  });
});

afterEach(() => vi.unstubAllGlobals());
it('存储不可用仍可在内存恢复当前探索状态', () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  });
  const state = {
    center: 'retrieval',
    filter: 'all',
    view: 'graph' as const,
    positions: { retrieval: { x: 500, y: 310 } },
    viewport: { x: 20, y: 30, zoom: 1.2 },
  };
  expect(() => rememberGraph('memory-only', state)).not.toThrow();
  expect(restoreGraph('memory-only', 'retrieval')).toEqual(state);
});
it('多次替换选中关系也保留最近10个中心的探索快照', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
  });
  const state = {
    center: 'retrieval',
    filter: 'all',
    view: 'graph' as const,
    positions: {},
    viewport: { x: 0, y: 0, zoom: 1 },
  };
  const keys = Array.from({ length: 10 }, (_, i) => `center-history-${i}`);
  keys.forEach((key, i) =>
    rememberGraph(key, { ...state, viewport: { x: i, y: 0, zoom: 1 } }, keys),
  );
  for (let i = 0; i < 40; i++) rememberGraph('selection-' + i, state, keys);
  keys.forEach((key, i) => expect(restoreGraph(key)?.viewport.x).toBe(i));
});
