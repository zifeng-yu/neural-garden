import type { DocumentItem, Document, Page, SearchResult, Source } from '../types';
import type {
  Concept,
  ConceptDocument,
  DocumentConceptPage,
  EvidencePage,
  Neighborhood,
  Relation,
  RelationEvidence,
  GraphOverview,
  GroupConceptPage,
  ConceptGroup,
} from '../graph-types';
import { ServiceError } from './errors';

type Guard<T> = (value: unknown) => value is T;
type RecordValue = Record<string, unknown>;
const object = (v: unknown): v is RecordValue => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string';
const id = (v: unknown): v is string => string(v) && !!v.trim();
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const optional = <T>(v: unknown, guard: Guard<T>) => v === undefined || guard(v);
const array = <T>(v: unknown, guard: Guard<T>): v is T[] => Array.isArray(v) && v.every(guard);
const unique = <T>(items: T[], key: (item: T) => string) =>
  new Set(items.map(key)).size === items.length;
const timestamp = (v: unknown): v is string =>
  string(v) &&
  /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(v) &&
  Number.isFinite(Date.parse(v));
const states = ['available', 'mentions', 'none', 'invalid', 'unknown'];

// Pydantic optional response fields may be omitted or serialized as null.
// Normalize only known optional fields; missing required source identities and
// versions must still fail validation on usable sources.
const nullableOptionalFields = new Set([
  'fileName',
  'documentCount',
  'type',
  'totalNodes',
  'totalRelations',
  'mention',
  'reason',
  'truncated',
]);
function normalizeOptionals(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeOptionals);
  if (!object(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, v]) => !(v === null && nullableOptionalFields.has(key)))
      .map(([key, v]) => [key, normalizeOptionals(v)]),
  );
}

export function parse<T>(value: unknown, guard: Guard<T>, label: string): T {
  const normalized = normalizeOptionals(value);
  if (!guard(normalized))
    throw new ServiceError('invalid-response', `${label}数据格式异常，请重试。`);
  return normalized;
}

export const documentItem: Guard<DocumentItem> = (v): v is DocumentItem =>
  object(v) &&
  id(v.id) &&
  id(v.identity) &&
  id(v.version) &&
  string(v.title) &&
  optional(v.fileName, string) &&
  timestamp(v.updatedAt) &&
  typeof v.available === 'boolean';

export const documentBody: Guard<Document> = (v): v is Document =>
  documentItem(v) &&
  object(v) &&
  string(v.markdown) &&
  optional(
    v.assets,
    (a): a is { id: string; path: string }[] =>
      array(a, (x): x is { id: string; path: string } => object(x) && id(x.id) && id(x.path)) &&
      unique(a, (x) => x.id) &&
      unique(a, (x) => x.path),
  );

const sourceSnapshot: Guard<Source> = (v): v is Source =>
  object(v) &&
  ['id', 'documentId', 'chunkId'].every((k) => id(v[k])) &&
  ['identity', 'version', 'hash', 'title', 'excerpt', 'anchor'].every((k) => string(v[k])) &&
  optional(v.fileName, string);
export const source: Guard<Source> = (v): v is Source =>
  sourceSnapshot(v) && !!v.identity.trim() && !!v.version.trim() && !!v.hash.trim();

export const searchResults: Guard<SearchResult[]> = (v): v is SearchResult[] =>
  array(
    v,
    (x): x is SearchResult =>
      source(x) && object(x) && string(x.summary) && count(x.rank) && x.rank > 0,
  ) &&
  v.length <= 5 &&
  unique(v, (x) => x.id) &&
  unique(v, (x) => String(x.rank));

export function pageOf<T>(guard: Guard<T>): Guard<Page<T>> {
  return (v): v is Page<T> =>
    object(v) && array(v.items, guard) && count(v.total) && v.total >= v.items.length;
}

export const documentPage: Guard<Page<DocumentItem>> = (v): v is Page<DocumentItem> =>
  pageOf(documentItem)(v) && unique(v.items, (x) => x.id);

export const concept: Guard<Concept> = (v): v is Concept =>
  object(v) &&
  id(v.id) &&
  id(v.name) &&
  array(v.aliases, string) &&
  optional(v.documentCount, count);

export const conceptSearch: Guard<{ items: Concept[]; hasMore: boolean; empty: boolean }> = (
  v,
): v is { items: Concept[]; hasMore: boolean; empty: boolean } =>
  object(v) &&
  array(v.items, concept) &&
  unique(v.items, (x) => x.id) &&
  typeof v.hasMore === 'boolean' &&
  typeof v.empty === 'boolean' &&
  (!v.empty || (v.items.length === 0 && !v.hasMore));

const group: Guard<ConceptGroup> = (v): v is ConceptGroup =>
  object(v) &&
  id(v.id) &&
  id(v.name) &&
  count(v.conceptCount) &&
  count(v.relationCount) &&
  count(v.documentCount) &&
  typeof v.isolated === 'boolean' &&
  array(v.representatives, concept) &&
  v.representatives.length <= 3 &&
  unique(v.representatives, (c) => c.id) &&
  v.conceptCount >= v.representatives.length;

export const graphOverview: Guard<GraphOverview> = (v): v is GraphOverview =>
  pageOf(group)(v) &&
  object(v) &&
  id(v.version) &&
  v.items.length <= 12 &&
  unique(v.items, (g) => g.id) &&
  count(v.conceptCount) &&
  count(v.relationCount) &&
  count(v.documentCount) &&
  count(v.isolatedCount) &&
  v.isolatedCount <= v.conceptCount;

export const groupConcepts: Guard<GroupConceptPage> = (v): v is GroupConceptPage =>
  pageOf(concept)(v) &&
  v.items.length <= 20 &&
  object(v) &&
  id(v.groupId) &&
  id(v.name) &&
  id(v.version) &&
  count(v.conceptCount) &&
  count(v.relationCount) &&
  count(v.documentCount) &&
  v.total <= v.conceptCount &&
  unique(v.items, (c) => c.id);

const relation: Guard<Relation> = (v): v is Relation =>
  object(v) &&
  ['id', 'source', 'target'].every((k) => id(v[k])) &&
  string(v.description) &&
  optional(v.type, string) &&
  string(v.evidenceState) &&
  states.includes(v.evidenceState);

export const neighborhood: Guard<Neighborhood> = (v): v is Neighborhood =>
  object(v) &&
  id(v.center) &&
  id(v.version) &&
  typeof v.truncated === 'boolean' &&
  array(v.nodes, concept) &&
  array(v.relations, relation) &&
  unique(v.nodes, (x) => x.id) &&
  unique(v.relations, (x) => x.id) &&
  optional(v.totalNodes, count) &&
  optional(v.totalRelations, count);

export function parseNeighborhood(value: unknown, center: string) {
  const data = parse(value, neighborhood, '图谱');
  const ids = new Set(data.nodes.map((n) => n.id));
  if (data.center !== center || !ids.has(center))
    throw new ServiceError('invalid-response', '中心概念与请求不匹配，请重新查找。');
  if (
    data.relations.some(
      (r) =>
        !ids.has(r.source) ||
        !ids.has(r.target) ||
        r.source === r.target ||
        (r.source !== center && r.target !== center),
    )
  )
    throw new ServiceError('invalid-response', '图谱关系端点不匹配，已停止展示。');
  return data;
}

const conceptDocument: Guard<ConceptDocument> = (v): v is ConceptDocument =>
  documentItem(v) && object(v) && optional(v.mention, source);
export function parseConceptDocuments(value: unknown): Page<ConceptDocument> {
  const data = parse(value, pageOf(conceptDocument), '相关文章');
  if (
    !unique(data.items, (x) => x.identity) ||
    data.items.some(
      (d) =>
        d.mention &&
        (d.mention.documentId !== d.id ||
          d.mention.identity !== d.identity ||
          d.mention.version !== d.version),
    )
  )
    throw new ServiceError('invalid-source', '文章提及来源与文档不匹配，已停止打开。');
  return data;
}

const evidence: Guard<RelationEvidence> = (v): v is RelationEvidence =>
  object(v) &&
  id(v.relationId) &&
  sourceSnapshot(v.source) &&
  array(
    v.roles,
    (r): r is RelationEvidence['roles'][number] =>
      string(r) && ['both', 'source', 'target'].includes(r),
  ) &&
  v.roles.length > 0 &&
  string(v.availability) &&
  ['available', 'removed', 'changed'].includes(v.availability) &&
  (v.availability !== 'available' || (source(v.source) && !!v.source.excerpt.trim())) &&
  optional(v.reason, string) &&
  optional(v.truncated, (x): x is boolean => typeof x === 'boolean');
const evidencePage: Guard<EvidencePage> = (v): v is EvidencePage =>
  pageOf(evidence)(v) &&
  object(v) &&
  id(v.relationId) &&
  string(v.state) &&
  states.includes(v.state);
export function parseEvidence(value: unknown, relationId: string) {
  const data = parse(value, evidencePage, '关系证据');
  if (data.relationId !== relationId || data.items.some((e) => e.relationId !== relationId))
    throw new ServiceError('invalid-source', '来源与当前关系不匹配，已停止打开。');
  const snapshots = new Map<string, Source>();
  for (const { source: s } of data.items) {
    const key =
      s.identity && s.version && s.hash
        ? JSON.stringify([s.identity, s.version, s.chunkId, s.hash])
        : JSON.stringify(['unavailable', s.id, s.documentId, s.chunkId]);
    const previous = snapshots.get(key);
    if (
      previous &&
      (previous.documentId !== s.documentId ||
        previous.excerpt !== s.excerpt ||
        previous.anchor !== s.anchor)
    )
      throw new ServiceError('invalid-source', '同一片段的证据内容不一致，已停止打开。');
    snapshots.set(key, s);
  }
  return data;
}

export const documentConcepts: Guard<DocumentConceptPage> = (v): v is DocumentConceptPage =>
  pageOf(concept)(v) &&
  object(v) &&
  id(v.identity) &&
  id(v.version) &&
  unique(v.items, (x) => x.id);

export const health: Guard<{ status: 'ok' }> = (v): v is { status: 'ok' } =>
  object(v) && v.status === 'ok';
