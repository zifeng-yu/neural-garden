import type {
  Concept,
  EvidenceState,
  Neighborhood,
  Relation,
  RelationEvidence,
} from '../graph-types';
export const evidenceLabels: Record<EvidenceState, string> = {
  available: '有来源可核查',
  mentions: '仅有概念提及',
  none: '暂无关系来源',
  invalid: '来源已失效',
  unknown: '待核查',
};
export function relationTypeLabel(type?: string) {
  return type === 'document_internal'
    ? '文内关系'
    : type === 'cross_document'
      ? '跨文档关系'
      : type || '未分类';
}
export function compareConcepts(a: Concept, b: Concept) {
  return a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id);
}
export function matchConcepts(items: Concept[], query: string) {
  const q = query.trim().toLocaleLowerCase();
  return [...new Map(items.map((c) => [c.id, c])).values()]
    .filter((c) => [c.name, ...c.aliases].some((n) => n.toLocaleLowerCase().includes(q)))
    .sort(
      (a, b) =>
        Number(b.name.toLocaleLowerCase() === q) - Number(a.name.toLocaleLowerCase() === q) ||
        compareConcepts(a, b),
    );
}
export function boundNeighborhood(raw: Neighborhood): Neighborhood {
  const center = raw.nodes.find((n) => n.id === raw.center);
  if (!center) throw new Error('中心概念不可用，请重新查找。');
  const nodes = new Map(raw.nodes.map((n) => [n.id, n]));
  const connected = [
    ...new Map(
      raw.relations
        .filter(
          (r) =>
            r.source !== r.target &&
            (r.source === raw.center || r.target === raw.center) &&
            nodes.has(r.source) &&
            nodes.has(r.target),
        )
        .map((r) => [r.id, r]),
    ).values(),
  ];
  const neighborIds = new Set(
    connected.flatMap((r) => [r.source, r.target]).filter((id) => id !== raw.center),
  );
  const neighbors = [...neighborIds]
    .map((id) => nodes.get(id)!)
    .sort(compareConcepts)
    .slice(0, 29);
  const ids = new Set([raw.center, ...neighbors.map((n) => n.id)]);
  const relations = connected
    .filter((r) => ids.has(r.source) && ids.has(r.target))
    .sort(
      (a, b) =>
        a.source.localeCompare(b.source) ||
        a.target.localeCompare(b.target) ||
        (a.type ?? '').localeCompare(b.type ?? '') ||
        a.id.localeCompare(b.id),
    )
    .slice(0, 60);
  const endpoints = new Set(relations.flatMap((r) => [r.source, r.target]));
  return {
    ...raw,
    nodes: [center, ...neighbors.filter((n) => endpoints.has(n.id))],
    relations,
    truncated:
      raw.truncated || neighbors.length < neighborIds.size || relations.length < connected.length,
  };
}
export function filteredGraph(graph: Neighborhood, type: string) {
  const relations =
    type === 'all' ? graph.relations : graph.relations.filter((r) => (r.type || '未分类') === type);
  const ids = new Set([graph.center, ...relations.flatMap((r) => [r.source, r.target])]);
  return { ...graph, nodes: graph.nodes.filter((n) => ids.has(n.id)), relations };
}
export function mergeEvidence(items: RelationEvidence[], relationId: string) {
  const map = new Map<string, RelationEvidence>();
  for (const item of items) {
    if (
      item.relationId !== relationId ||
      !item.source.documentId ||
      !item.source.id ||
      !item.source.chunkId ||
      (item.availability === 'available' &&
        (!item.source.identity ||
          !item.source.version ||
          !item.source.hash ||
          !item.source.excerpt.trim()))
    )
      throw new Error('来源与当前关系不匹配，已停止打开。');
    const s = item.source,
      key =
        s.identity && s.version && s.hash
          ? JSON.stringify([s.identity, s.version, s.chunkId, s.hash])
          : JSON.stringify(['unavailable', s.id, s.documentId, s.chunkId]);
    const old = map.get(key);
    map.set(
      key,
      old
        ? {
            ...old,
            roles: [...new Set([...old.roles, ...item.roles])],
            availability: old.availability === 'available' ? item.availability : old.availability,
          }
        : structuredClone(item),
    );
  }
  return [...map.values()];
}
export function evidenceState(items: RelationEvidence[]): EvidenceState {
  if (!items.length) return 'none';
  if (items.some((e) => e.roles.includes('both') && e.availability === 'available'))
    return 'available';
  if (items.some((e) => e.availability !== 'available')) return 'invalid';
  return 'mentions';
}
export function initialPositions(nodes: Concept[], center: string) {
  const other = nodes.filter((n) => n.id !== center),
    positions: Record<string, { x: number; y: number }> = { [center]: { x: 500, y: 310 } };
  if (other.length > 12) {
    // Deterministic reading order, with a clear space reserved for the center.
    const slots = Array.from({ length: 36 }, (_, i) => ({
      column: i % 6,
      row: Math.floor(i / 6),
    })).filter((p) => !([2, 3].includes(p.column) && [2, 3].includes(p.row)));
    other.forEach((node, i) => {
      const slot = slots[i];
      positions[node.id] = { x: 90 + slot.column * 164, y: 60 + slot.row * 100 };
    });
    return positions;
  }
  other.forEach((n, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, other.length);
    const radius = other.length > 12 ? (i % 2 ? 240 : 155) : 210;
    positions[n.id] = {
      x: 500 + Math.cos(angle) * radius * 1.5,
      y: 310 + Math.sin(angle) * radius,
    };
  });
  return positions;
}
export function graphPath(center: string, relation?: string) {
  return '/graph?' + new URLSearchParams({ center, ...(relation ? { relation } : {}) });
}
export function relationGroups(relations: Relation[]) {
  const groups = new Map<string, Relation[]>();
  for (const r of relations) {
    const key = [r.source, r.target].sort().join('|');
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()];
}
