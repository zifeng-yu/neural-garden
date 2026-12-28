import { unified } from 'unified';
import remarkParse from 'remark-parse';
import type { Answer, Document, Reading, Source } from '../types';
export function citationMap(answer: Answer) {
  const map = new Map(answer.sources.map((s, i) => [s.id, { source: s, number: i + 1 }]));
  return {
    map,
    valid:
      map.size === answer.sources.length &&
      answer.claims.every((c) => c.source_ids.every((id) => map.has(id))),
  };
}
export class RequestGate {
  private serial = 0;
  next() {
    return ++this.serial;
  }
  cancel() {
    ++this.serial;
  }
  current(id: number) {
    return id === this.serial;
  }
}
export function headingId(text: string, index: number) {
  return `section-${index}-${text.trim().replace(/[^\p{L}\p{N}]+/gu, '-')}`;
}
interface ParsedNode {
  type: string;
  depth?: number;
  value?: string;
  children?: ParsedNode[];
  position?: { start: { offset?: number } };
}
const parser = unified().use(remarkParse);
export function headings(markdown: string) {
  const tree = parser.parse(markdown) as ParsedNode;
  const result: { level: number; text: string; id: string; offset?: number }[] = [];
  const nodeText = (node: ParsedNode): string =>
    node.type === 'html' ? '' : (node.value ?? node.children?.map(nodeText).join('') ?? '');
  const visit = (node: ParsedNode) => {
    if (node.type === 'heading') {
      const text = nodeText(node);
      result.push({
        level: node.depth ?? 1,
        text,
        id: headingId(text, result.length),
        offset: node.position?.start.offset,
      });
    } else node.children?.forEach(visit);
  };
  visit(tree);
  return result;
}

// Published historical chunks may have no heading anchor. Whitespace folding
// mirrors splitting, but never removes punctuation or guesses semantic matches.
// Only a unique occurrence in the same document version can locate a chapter.
function excerptChapter(markdown: string, excerpt: string) {
  const needle = excerpt.trim().replace(/\s+/gu, ' ');
  if (!needle) return undefined;
  const tokens = [...markdown.matchAll(/\S+/gu)];
  const normalized = tokens.map((t) => t[0]).join(' ');
  const start = normalized.indexOf(needle);
  if (start < 0 || normalized.indexOf(needle, start + 1) >= 0) return undefined;
  let index = 0;
  let offset: number | undefined;
  for (const token of tokens) {
    if (index + token[0].length > start) {
      offset = token.index + start - index;
      break;
    }
    index += token[0].length + 1;
  }
  if (offset === undefined) return undefined;
  return headings(markdown)
    .filter((h) => h.offset !== undefined && h.offset <= offset)
    .at(-1)?.id;
}
export function readingTarget(
  doc: Document,
  source?: Source,
  reading?: Reading,
): { anchor: string; offset: number; notice?: string; highlight: boolean } {
  if (source && source.identity !== doc.identity)
    return {
      anchor: '',
      offset: 0,
      highlight: false,
      notice: '来源已失效，无法确认这篇文档与原来源相同。',
    };
  if (source && source.version !== doc.version)
    return {
      anchor: '',
      offset: 0,
      highlight: false,
      notice: '文档已更新，原引用位置可能发生变化。',
    };
  if (source?.chunkId) {
    const anchor = source.anchor || excerptChapter(doc.markdown, source.excerpt) || '';
    const exists = headings(doc.markdown).some((h) => h.id === anchor);
    return {
      anchor: exists ? anchor : '',
      offset: 0,
      highlight: exists,
      notice: exists
        ? undefined
        : source.anchor
          ? '原文片段位置已失效，仍可在来源中核查。'
          : '无法唯一确认片段位置，仍可在来源中核查。',
    };
  }
  if (reading?.identity === doc.identity) {
    const exists = headings(doc.markdown).some((h) => h.id === reading.anchor);
    return {
      anchor: exists ? reading.anchor : '',
      offset: reading.version === doc.version && (exists || !reading.anchor) ? reading.offset : 0,
      highlight: false,
      notice:
        reading.version !== doc.version
          ? '文档已更新，已恢复可匹配的章节；原位置可能变化。'
          : undefined,
    };
  }
  return { anchor: '', offset: 0, highlight: false };
}
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
export function canSave(status: SaveStatus, dirty: boolean) {
  return dirty && status !== 'saving' && status !== 'conflict';
}
export function validateNote(title: string, body: string) {
  if (!title.trim() || title.trim().length > 100) return '标题需为 1～100 个字符';
  if (!body.trim() || body.trim().length > 10000) return '内容需为 1～10000 个字符';
  return '';
}

export function shouldSubmitKey(event: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
  keyCode?: number;
}) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
}

export function displayTitle(value: { title?: string; fileName?: string }) {
  return value.title?.trim() || value.fileName?.split(/[\\/]/).at(-1) || '未命名文档';
}
