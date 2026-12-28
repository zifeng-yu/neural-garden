import type { GraphService, Neighborhood, RelationEvidence } from '../graph-types';
import type { Scenario } from '../types';
import {
  concepts,
  relations,
  extraConcepts,
  extraRelations,
  evidenceFor,
  conceptDocuments,
} from './graph-fixtures';
import {
  boundNeighborhood,
  compareConcepts,
  evidenceState,
  matchConcepts,
  mergeEvidence,
} from '../lib/graph';
import { documents } from './fixtures';
function pause(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('停止等待', 'AbortError'));
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException('停止等待', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
export function createMockGraph(scenario: () => Scenario): GraphService {
  async function wait(signal?: AbortSignal, detail = false) {
    const s = scenario();
    await pause(
      s === 'graph-slow' ? 12000 : s === 'graph-timeout' ? 35000 : detail ? 280 : 380,
      signal,
    );
    if (
      ['network', 'server', 'graph-failure'].includes(s) ||
      (detail && s === 'graph-detail-failure')
    )
      throw new Error(detail ? '详情加载失败，请重试。' : '图谱暂时无法连接，请重试。');
  }
  const allConcepts = () =>
    scenario() === 'graph-large' ? [...concepts, ...extraConcepts] : concepts;
  function allEvidence(id: string) {
    let list = evidenceFor(id);
    if (scenario() === 'graph-invalid-source' && list.length)
      list = [{ ...list[0], relationId: 'other-relation' }, ...list.slice(1)];
    if (scenario() === 'graph-source-changed')
      list = list.map((e, i) =>
        i === 0
          ? { ...e, availability: 'changed', reason: '文档版本已变化，不能按旧位置定位。' }
          : e,
      );
    return mergeEvidence(list, id);
  }
  return {
    async overview(page, signal) {
      await wait(signal);
      const nodes = scenario() === 'graph-empty' ? [] : allConcepts();
      const items = nodes.length
        ? [
            {
              id: 'demo-group',
              name: '知识检索 · 语义检索 · 原文核查',
              conceptCount: nodes.length,
              relationCount: relations.length,
              documentCount: 15,
              isolated: false,
              representatives: nodes.slice(0, 3),
            },
          ]
        : [];
      return structuredClone({
        items: items.slice((page - 1) * 8, page * 8),
        total: items.length,
        conceptCount: nodes.length,
        relationCount: nodes.length ? relations.length : 0,
        documentCount: nodes.length ? 15 : 0,
        isolatedCount: 0,
        version: 'demo-overview-v1',
      });
    },
    async groupConcepts(id, name, page, signal) {
      await wait(signal);
      if (id !== 'demo-group') throw new Error('概念群已变化，请返回全局预览。');
      const items = matchConcepts(allConcepts(), name);
      return structuredClone({
        groupId: id,
        name: '知识检索 · 语义检索 · 原文核查',
        items: items.slice((page - 1) * 20, page * 20),
        total: items.length,
        conceptCount: allConcepts().length,
        relationCount: relations.length,
        documentCount: 15,
        version: 'demo-overview-v1',
      });
    },
    async concepts(query, signal) {
      await wait(signal);
      const items = scenario() === 'graph-empty' ? [] : matchConcepts(allConcepts(), query);
      return {
        items: structuredClone(items.slice(0, 10)),
        hasMore: items.length > 10,
        empty: scenario() === 'graph-empty',
      };
    },
    async neighborhood(id, signal) {
      await wait(signal);
      const nodes = allConcepts();
      if (!nodes.some((c) => c.id === id) || scenario() === 'graph-removed')
        throw new Error('中心概念已不可用，请重新查找。');
      let edges = scenario() === 'graph-large' ? [...relations, ...extraRelations] : relations;
      edges = edges.filter((r) => r.source === id || r.target === id);
      if (scenario() === 'graph-invalid-edge')
        edges = [
          ...edges,
          {
            id: 'broken',
            source: id,
            target: 'missing-node',
            description: '端点缺失',
            evidenceState: 'unknown',
          },
        ];
      if (scenario() === 'graph-relation-removed') edges = edges.filter((r) => r.id !== 'r-check');
      if (scenario() === 'graph-source-changed')
        edges = edges.map((r) => (r.id === 'r-semantic' ? { ...r, evidenceState: 'invalid' } : r));
      const raw: Neighborhood = {
        center: id,
        nodes: structuredClone(nodes),
        relations: structuredClone(edges),
        version:
          'demo-graph-v2' +
          (scenario() === 'graph-large'
            ? '-large'
            : scenario() === 'graph-relation-removed'
              ? '-removed'
              : scenario() === 'graph-source-changed'
                ? '-changed'
                : ''),
        truncated: false,
        totalNodes: new Set([id, ...edges.flatMap((r) => [r.source, r.target])]).size,
        totalRelations: edges.filter((r) => r.source !== r.target).length,
      };
      return boundNeighborhood(raw);
    },
    async conceptDocuments(id, page, signal) {
      await wait(signal, true);
      const docs = [...new Map(conceptDocuments(id).map((d) => [d.identity, d])).values()];
      return structuredClone({ items: docs.slice((page - 1) * 10, page * 10), total: docs.length });
    },
    async evidence(id, page, signal) {
      await wait(signal, true);
      if (!relations.some((r) => r.id === id) && !id.startsWith('extended-r-'))
        throw new Error('关系已不可用。');
      const all = allEvidence(id);
      return structuredClone({
        relationId: id,
        state: evidenceState(all),
        items: all.slice((page - 1) * 5, page * 5),
        total: all.length,
      });
    },
    async documentConcepts(id, identity, version, name, page, signal) {
      await wait(signal, true);
      if (
        scenario() === 'home-concepts-failure' ||
        (scenario() === 'home-partial' && id === 'retrieval')
      )
        throw new Error('这篇资料的概念暂未载入。');
      const d = documents.find((d) => d.id === id);
      if (!d || d.identity !== identity) throw new Error('文章身份已变化，无法读取相关概念。');
      let ids =
        id === 'knowledge-garden'
          ? ['garden', 'retrieval', 'evidence', 'notes', 'long']
          : id === 'retrieval'
            ? ['retrieval', 'semantic', 'keyword', 'evidence']
            : id === 'java-collections'
              ? ['equality']
              : id.startsWith('reading-')
                ? ['notes', 'retrieval']
                : [];
      let items = allConcepts().filter((c) => ids.includes(c.id));
      if (scenario() === 'graph-large' && id === 'knowledge-garden')
        items = [...items, ...extraConcepts];
      if (scenario() === 'graph-empty') items = [];
      items = items
        .filter((c) => c.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()))
        .sort(compareConcepts);
      return {
        identity,
        version,
        items: structuredClone(items.slice((page - 1) * 20, page * 20)),
        total: items.length,
      };
    },
  };
}
