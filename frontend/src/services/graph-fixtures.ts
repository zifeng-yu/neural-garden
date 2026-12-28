import type { Concept, Relation, RelationEvidence } from '../graph-types';
import { documents, sourceFor } from './fixtures';
export const concepts: Concept[] = [
  { id: 'retrieval', name: '知识检索', aliases: ['信息检索', 'Retrieval'], documentCount: 15 },
  { id: 'semantic', name: '语义检索', aliases: ['向量检索', 'Semantic Search'], documentCount: 1 },
  { id: 'keyword', name: '关键词检索', aliases: ['关键词搜索', 'BM25'], documentCount: 1 },
  { id: 'evidence', name: '原文核查', aliases: ['证据核查', '引用'], documentCount: 2 },
  { id: 'garden', name: '个人知识库', aliases: ['知识空间'], documentCount: 2 },
  { id: 'notes', name: '阅读笔记', aliases: ['学习记录'], documentCount: 22 },
  { id: 'equality', name: '对象相等性', aliases: ['equals', 'HashSet'], documentCount: 1 },
  { id: 'isolated', name: '间隔复习', aliases: ['间隔重复'], documentCount: 0 },
  {
    id: 'long',
    name: '在长期阅读与实践中持续建立知识之间的联系并回顾自己的理解',
    aliases: ['长期知识连接'],
  },
];
export const relations: Relation[] = [
  {
    id: 'r-semantic',
    source: 'semantic',
    target: 'retrieval',
    description: '关注意思相近的表达',
    type: '检索方法',
    evidenceState: 'available',
  },
  {
    id: 'r-keyword',
    source: 'keyword',
    target: 'retrieval',
    description: '匹配实际出现的文字',
    type: '检索方法',
    evidenceState: 'available',
  },
  {
    id: 'r-check',
    source: 'retrieval',
    target: 'evidence',
    description: '返回的候选证据仍需核查原文',
    type: '阅读实践',
    evidenceState: 'available',
  },
  {
    id: 'r-keyword-complement',
    source: 'keyword',
    target: 'semantic',
    description: '两种方法各有适合的场景',
    type: '方法互补',
    evidenceState: 'available',
  },
  {
    id: 'r-mention',
    source: 'retrieval',
    target: 'garden',
    description: '在个人知识库中使用',
    type: '应用场景',
    evidenceState: 'mentions',
  },
  {
    id: 'r-reverse',
    source: 'evidence',
    target: 'retrieval',
    description: '核查后重新查找更合适的资料',
    type: '阅读实践',
    evidenceState: 'none',
  },
  {
    id: 'r-second',
    source: 'retrieval',
    target: 'evidence',
    description: '引用保留文档身份、内容版本与片段标识',
    type: '引用管理',
    evidenceState: 'available',
  },
  {
    id: 'r-notes',
    source: 'notes',
    target: 'garden',
    description: '让收集、检索、阅读与思考形成循环',
    type: '阅读实践',
    evidenceState: 'available',
  },
  {
    id: 'r-long',
    source: 'long',
    target: 'retrieval',
    description: '以资料查找开始新的阅读',
    evidenceState: 'none',
  },
  {
    id: 'r-unknown',
    source: 'notes',
    target: 'retrieval',
    description: '从笔记回到资料',
    type: '阅读实践',
    evidenceState: 'unknown',
  },
  {
    id: 'r-deleted',
    source: 'retrieval',
    target: 'equality',
    description: '精确术语可用来查找资料',
    type: '应用场景',
    evidenceState: 'invalid',
  },
];
export const extraConcepts: Concept[] = Array.from({ length: 42 }, (_, i) => ({
  id: `zz-extended-${String(i).padStart(2, '0')}`,
  name: `知识连接 ${String(i + 1).padStart(2, '0')}`,
  aliases: [],
}));
export const extraRelations: Relation[] = extraConcepts.flatMap((n, i) =>
  Array.from({ length: 3 }, (_, k) => ({
    id: `extended-r-${i}-${k}`,
    source: k === 1 ? n.id : 'retrieval',
    target: k === 1 ? 'retrieval' : n.id,
    description: ['用于整理阅读的线索', '回到检索继续查找', '保留不同的记录'][k],
    type: k === 2 ? undefined : '演示关联',
    evidenceState: 'none' as const,
  })),
);
export function evidenceFor(id: string): RelationEvidence[] {
  const item = (
    doc: string,
    section = 1,
    roles: RelationEvidence['roles'] = ['both'],
  ): RelationEvidence => ({
    relationId: id,
    source: sourceFor(doc, section),
    roles,
    availability: 'available',
  });
  if (['r-semantic', 'r-keyword', 'r-keyword-complement'].includes(id)) return [item('retrieval')];
  if (id === 'r-check')
    return [
      item('retrieval'),
      item('retrieval', 1, ['source']),
      item('knowledge-garden', 2),
      ...documents
        .filter((d) => d.id.startsWith('reading-'))
        .slice(0, 6)
        .map((d) => item(d.id, 1, ['source'])),
    ];
  if (id === 'r-second') return [item('retrieval', 2)];
  if (id === 'r-mention')
    return [item('knowledge-garden', 1, ['target']), item('retrieval', 1, ['source'])];
  if (id === 'r-notes') return [item('knowledge-garden', 1)];
  if (id === 'r-deleted')
    return [
      {
        ...item('java-collections'),
        source: { ...item('java-collections').source, identity: 'removed-demo-collections' },
        availability: 'removed',
        reason: '原来源已移除，保留的是引用时的快照。',
      },
    ];
  if (id === 'r-unknown') return [item('knowledge-garden', 1, ['source'])];
  return [];
}
export function conceptDocuments(id: string) {
  const ids =
    id === 'retrieval'
      ? [
          'retrieval',
          'knowledge-garden',
          ...documents
            .filter((d) => d.id.startsWith('reading-'))
            .slice(0, 13)
            .map((d) => d.id),
        ]
      : id === 'notes'
        ? [
            'knowledge-garden',
            ...documents.filter((d) => d.id.startsWith('reading-')).map((d) => d.id),
          ]
        : id === 'garden' || id === 'evidence'
          ? ['knowledge-garden', 'retrieval']
          : id === 'semantic' || id === 'keyword'
            ? ['retrieval']
            : id === 'equality'
              ? ['java-collections']
              : [];
  return ids.map((id) => {
    const d = documents.find((d) => d.id === id)!;
    const { markdown: _, ...doc } = d;
    return { ...doc, mention: sourceFor(id, id === 'knowledge-garden' ? 2 : 1) };
  });
}
