import type { GardenService, Scenario, Note, NoteInput, Document } from '../types';
import { documents, sources, initialNotes, largeListNotes, sourceFor } from './fixtures';
import { noteMatchesDocument } from '../lib/notes';
import { readStore, writeStore, setReadingNamespace } from '../lib/storage';
import { createMockGraph } from './graph-mock';
import { longHomeNotes, longDocumentTitle } from './home-fixtures';
import { availableScenarios } from './scenarios';
import { ServiceError } from './errors';
export { ServiceError } from './errors';
function initialScenario(): Scenario {
  if (!import.meta.env.DEV || import.meta.env.VITE_DATA_MODE === 'api') return 'normal';
  try {
    const value = JSON.parse(
      sessionStorage.getItem('neural-garden:v1:demo:scenario') ?? '"normal"',
    );
    return availableScenarios.some(([id]) => id === value) ? value : 'normal';
  } catch {
    return 'normal';
  }
}
let scenario: Scenario = initialScenario();
setReadingNamespace(scenario === 'home-new' ? 'demo:home:new-reading' : 'reading');
export const getScenario = () => scenario;
export function setScenario(value: Scenario) {
  scenario = value;
  if (import.meta.env.DEV && typeof sessionStorage !== 'undefined')
    writeStore('demo:scenario', value, true);
  setReadingNamespace(value === 'home-new' ? 'demo:home:new-reading' : 'reading');
  window.dispatchEvent(new Event('garden-scenario'));
}
const clone = <T>(v: T): T => structuredClone(v);
const pause = (ms = 350, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Stopped', 'AbortError'));
    const done = () => {
      signal?.removeEventListener('abort', stop);
      resolve();
    };
    const timer = setTimeout(done, ms);
    const stop = () => {
      clearTimeout(timer);
      reject(new DOMException('Stopped', 'AbortError'));
    };
    signal?.addEventListener('abort', stop, { once: true });
  });
async function wait(signal?: AbortSignal) {
  const current = scenario;
  await pause(current === 'slow' ? 12000 : current === 'timeout' ? 62000 : 450, signal);
  if (current === 'timeout') throw new ServiceError('timeout', '请求超时，请重试。');
  if (current === 'network') throw new ServiceError('network', '网络连接失败，请检查连接后重试。');
  if (current === 'server') throw new ServiceError('server', '服务执行失败，请稍后重试。');
}
let memory = clone(initialNotes);
let largeMemory = clone(largeListNotes);
let homeMemory = clone(longHomeNotes);
let newHomeMemory: Note[] = [];
const notesKey = () =>
  scenario === 'home-new'
    ? 'demo:notes:home-new'
    : scenario === 'home-long'
      ? 'demo:notes:home-long'
      : scenario === 'many-notes'
        ? 'demo:notes:many'
        : 'demo:notes';
function allNotes() {
  return readStore<Note[]>(
    notesKey(),
    scenario === 'home-new'
      ? newHomeMemory
      : scenario === 'home-long'
        ? homeMemory
        : scenario === 'many-notes'
          ? largeMemory
          : memory,
  );
}
function persist(notes: Note[]) {
  if (scenario === 'storage' || !writeStore(notesKey(), notes))
    throw new ServiceError('storage', '浏览器无法保存演示笔记，请允许本机存储后重试。');
  if (scenario === 'home-new') newHomeMemory = notes;
  else if (scenario === 'home-long') homeMemory = notes;
  else if (scenario === 'many-notes') largeMemory = notes;
  else memory = notes;
}
const completed = new Map<string, Note>();
function currentDocument(document: Document): Document {
  const value = {
    ...document,
    title:
      scenario === 'home-long' && document.id === 'knowledge-garden'
        ? longDocumentTitle
        : document.title,
    available: scenario === 'missing' ? false : document.available,
    version:
      scenario === 'updated' || scenario === 'graph-source-changed'
        ? document.version + '-new'
        : document.version,
  };
  return scenario === 'identity-reused' && document.id === 'knowledge-garden'
    ? {
        ...value,
        identity: 'demo-reused-garden',
        version: 'replacement-v1',
        title: '编号复用后的另一篇资料（演示）',
        markdown:
          '# 编号复用后的另一篇资料（演示）\n\n这是一篇身份不同的新资料，不能用来代替旧引用或旧阅读记录。',
      }
    : value;
}
export const mockService: GardenService = {
  graph: createMockGraph(getScenario),
  async search(query, signal) {
    const current = scenario;
    await wait(signal);
    if (current === 'zero') return [];
    let items =
      query.toLowerCase().includes('java') || query.includes('HashSet')
        ? [sources[2]]
        : [sources[0], sources[1], sourceFor('knowledge-garden', 1)];
    if (current === 'missing') items = [sourceFor('archived', 0)];
    if (current === 'invalid') items = [{ ...sources[0], identity: 'removed-document' }];
    return clone(
      items.map((s, i) => ({
        ...s,
        summary:
          s.documentId === 'java-collections'
            ? '介绍 HashSet 中 hashCode 和 equals 的作用，以及自定义对象的注意事项。'
            : '围绕资料的查找、证据核查与阅读记录，建立可持续的知识学习过程。',
        rank: i + 1,
      })),
    );
  },
  async answer(question, signal) {
    const current = scenario;
    await wait(signal);
    const selected = question.includes('HashSet') ? [sources[2]] : [sources[1], sources[0]];
    const list = clone(selected);
    if (current === 'invalid') list[0].identity = 'removed-document';
    return {
      status: current === 'insufficient' ? 'insufficient_evidence' : 'ok',
      claims:
        current === 'insufficient'
          ? []
          : [
              {
                text: question.includes('HashSet')
                  ? sources[2].excerpt
                  : '检索可以从关键词或语义出发，但返回的结果仍需要回到原文进行核查。',
                source_ids: [list[0].id],
              },
              ...(question.includes('HashSet')
                ? []
                : [
                    {
                      text: '回答中的引用应能回到明确的文档版本和段落，以便核查原文。',
                      source_ids: [list[1].id],
                    },
                  ]),
            ],
      sources: list,
    };
  },
  async documents(options) {
    await wait();
    let items =
      scenario === 'empty' || scenario === 'home-empty'
        ? []
        : documents
            .map(currentDocument)
            .filter(
              (d) =>
                d.title.toLowerCase().includes(options.name.toLowerCase()) &&
                (!options.ids || options.ids.includes(d.id)),
            );
    items = [...items].sort((a, b) =>
      options.ids
        ? options.ids.indexOf(a.id) - options.ids.indexOf(b.id)
        : options.sort === 'name'
          ? a.title.localeCompare(b.title, 'zh-CN')
          : b.updatedAt.localeCompare(a.updatedAt),
    );
    return clone({
      items: items
        .slice((options.page - 1) * options.pageSize, options.page * options.pageSize)
        .map(({ markdown: _, ...d }) => d),
      total: items.length,
    });
  },
  async document(id) {
    await wait();
    const d = documents.find((d) => d.id === id);
    if (!d) throw new ServiceError('not-found', '这篇文档已不可用');
    return clone(currentDocument(d));
  },
  async chunk(source) {
    await wait();
    const d = documents.find((d) => d.id === source.documentId);
    if (scenario === 'invalid' || !d || currentDocument(d).identity !== source.identity)
      throw new ServiceError('invalid-source', '来源已失效');
    const version = currentDocument(d).version;
    if (!source.chunkId) return clone({ ...source, version });
    const match = sourceFor(d.id, Number(source.chunkId.replace('chunk-', '')));
    if (match.hash !== source.hash || match.excerpt !== source.excerpt)
      throw new ServiceError('invalid-source', '来源已失效');
    return clone({ ...source, version });
  },
  async asset(documentId, assetId) {
    await pause(100);
    const d = documents.find((d) => d.id === documentId);
    if (d?.assets?.some((a) => a.id === assetId) && assetId === 'cycle') return '/demo-cycle.svg';
    throw new ServiceError('not-found', '附件暂不可用');
  },
  async notes(name, page, source) {
    await wait();
    if (scenario === 'home-notes-failure')
      throw new ServiceError('network', '最近笔记暂时无法载入，请重试。');
    const items = allNotes()
      .filter(
        (n) =>
          n.title.toLowerCase().includes(name.toLowerCase()) &&
          (!source || noteMatchesDocument(n, source)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return clone({ items: items.slice((page - 1) * 20, page * 20), total: items.length });
  },
  async note(id) {
    await wait();
    const n = allNotes().find((n) => n.id === id);
    if (!n) throw new ServiceError('not-found', '这条笔记已不可用');
    return clone(n);
  },
  async saveNote(input: NoteInput, id, version, key) {
    await pause(650);
    if (scenario === 'save-failure')
      throw new ServiceError('save', '保存失败，输入已保留，请重试。');
    if (completed.has(key)) return clone(completed.get(key)!);
    const notes = allNotes();
    const old = notes.find((n) => n.id === id);
    if ((scenario === 'conflict' && !!id) || (id && old?.version !== version))
      throw new ServiceError(
        'conflict',
        '这条笔记已有其他版本。本地输入已保留，请先加载已保存版本。',
      );
    const now = new Date().toISOString();
    const note: Note = {
      ...input,
      title: input.title.trim(),
      body: input.body.trim(),
      id: id ?? crypto.randomUUID(),
      version: (old?.version ?? 0) + 1,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    persist([note, ...notes.filter((n) => n.id !== note.id)]);
    completed.set(key, note);
    return clone(note);
  },
  async deleteNote(id, version) {
    await wait();
    if (scenario === 'save-failure') throw new ServiceError('delete', '删除失败，笔记已保留。');
    const notes = allNotes();
    if (notes.find((n) => n.id === id)?.version !== version)
      throw new ServiceError('conflict', '笔记已更新，请刷新后再删除。');
    persist(notes.filter((n) => n.id !== id));
  },
  async health() {
    await wait();
  },
};
