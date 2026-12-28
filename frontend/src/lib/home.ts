import { unified } from 'unified';
import remarkParse from 'remark-parse';
import type { Concept } from '../graph-types';
import type { DocumentItem, Note } from '../types';
import type { ReadingEntry as HomeReading } from './readings';
export type { ReadingEntry as HomeReading } from './readings';
export { recentReadings } from './readings';
export interface HomeConcept {
  concept: Concept;
  articles: DocumentItem[];
}
export function chapterText(item: HomeReading) {
  if (item.status === 'invalid') return '资料暂不可用';
  if (item.status === 'unknown') return '暂不可确认，打开后重试';
  const { record, document } = item;
  if (document?.version === record.version && record.chapterLabel)
    return `上次停在「${record.chapterLabel}」`;
  return record.anchor || record.offset > 0 ? '已保存阅读位置' : '从开头阅读';
}
export function collectHomeConcepts(results: { document: DocumentItem; concepts: Concept[] }[]) {
  const items = new Map<string, HomeConcept>();
  for (const result of results)
    for (const concept of [...result.concepts].sort(
      (a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id),
    )) {
      const previous = items.get(concept.id);
      if (previous) {
        if (!previous.articles.some((d) => d.identity === result.document.identity))
          previous.articles.push(result.document);
      } else items.set(concept.id, { concept, articles: [result.document] });
    }
  return [...items.values()].slice(0, 6);
}
interface Node {
  type: string;
  value?: string;
  alt?: string;
  children?: Node[];
}
export function notePreview(markdown: string) {
  const tree = unified().use(remarkParse).parse(markdown) as Node;
  const text = (node: Node): string =>
    node.type === 'html'
      ? ''
      : node.type === 'image'
        ? (node.alt ?? '')
        : (node.value ??
          node.children
            ?.map(text)
            .join(
              ['root', 'paragraph', 'list', 'listItem', 'heading'].includes(node.type) ? ' ' : '',
            ) ??
          '');
  return text(tree).replace(/\s+/g, ' ').trim().slice(0, 80);
}
export function noteDateGroup(note: Note, now = new Date()) {
  const key = (d: Date) => [d.getFullYear(), d.getMonth(), d.getDate()].join('-');
  const updated = new Date(note.updatedAt),
    yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return key(updated) === key(now) ? '今天' : key(updated) === key(yesterday) ? '昨天' : '较早';
}
