import type { GardenService, Note, Page } from '../types';
import { displayTitle } from '../lib/logic';
import { adaptAnswer, sourceMatches } from './answerAdapter';
import { mockService } from './mock';
import { ServiceError, responseError } from './errors';
import * as contract from './contracts';
import { boundNeighborhood, mergeEvidence } from '../lib/graph';
export { getScenario, setScenario } from './mock';
export { ServiceError } from './errors';
// API is the V5 integration default. Demo mode must be explicitly selected.
export const isDemo = import.meta.env.VITE_DATA_MODE === 'mock';
const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
function graphRequest(path: string, signal?: AbortSignal) {
  return request<unknown>(path, { signal }, 30000);
}
async function request<T = unknown>(
  path: string,
  options: RequestInit = {},
  timeout = 60000,
): Promise<T> {
  const controller = new AbortController();
  const caller = options.signal;
  const abort = () => controller.abort(caller?.reason);
  if (caller?.aborted) abort();
  else caller?.addEventListener('abort', abort, { once: true });
  // Always enforce a deadline, including when a caller supplies its own signal.
  // Keep it active while reading the response body as well as awaiting headers.
  const timer = setTimeout(
    () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
    timeout,
  );
  try {
    controller.signal.throwIfAborted();
    const res = await fetch(base + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
      signal: controller.signal,
    });
    if (!res.ok) {
      let body: unknown;
      try {
        body = await res.json();
      } catch {
        /* Proxy and legacy errors may not be JSON. */
      }
      throw responseError(res.status, body, /^\/notes(?:\/|\?|$)/.test(path));
    }
    if (res.status === 204) return undefined as T;
    try {
      return await res.json();
    } catch (error) {
      if (controller.signal.aborted) throw error;
      if (error instanceof SyntaxError)
        throw new ServiceError('invalid-response', '返回数据格式异常，请重试。');
      throw error;
    }
  } catch (error) {
    if (controller.signal.aborted) {
      if (controller.signal.reason?.name === 'TimeoutError')
        throw new ServiceError('timeout', '请求超时，请重试。');
      throw controller.signal.reason;
    }
    if (error instanceof ServiceError) throw error;
    if (error instanceof Error && error.name === 'AbortError') throw error;
    if (error instanceof Error && error.name === 'TimeoutError')
      throw new ServiceError('timeout', '请求超时，请重试。');
    throw new ServiceError('network', 'API 连接失败，请检查连接后重试。');
  } finally {
    clearTimeout(timer);
    caller?.removeEventListener('abort', abort);
  }
}
async function fetchDocument(id: string) {
  const doc = contract.parse(
    await request(`/documents/${encodeURIComponent(id)}`),
    contract.documentBody,
    '文档',
  );
  if (doc.id !== id) throw new ServiceError('invalid-source', '返回文档与请求不匹配，已停止打开。');
  return doc;
}
const apiService: GardenService = {
  graph: {
    overview: async (page, signal) =>
      contract.parse(
        await graphRequest(
          '/graph/overview?' + new URLSearchParams({ page: String(page), page_size: '8' }),
          signal,
        ),
        contract.graphOverview,
        '全局预览',
      ),
    groupConcepts: async (id, name, page, signal) => {
      const data = contract.parse(
        await graphRequest(
          `/graph/groups/${encodeURIComponent(id)}/concepts?` +
            new URLSearchParams({ name, page: String(page), page_size: '20' }),
          signal,
        ),
        contract.groupConcepts,
        '概念群',
      );
      if (data.groupId !== id)
        throw new ServiceError('invalid-response', '返回概念群与请求不匹配，请返回全局预览。');
      return data;
    },
    concepts: async (query, signal) =>
      contract.parse(
        await graphRequest('/concepts?' + new URLSearchParams({ query, limit: '10' }), signal),
        contract.conceptSearch,
        '概念',
      ),
    neighborhood: async (id, signal) =>
      boundNeighborhood(
        contract.parseNeighborhood(
          await graphRequest(`/concepts/${encodeURIComponent(id)}/neighborhood`, signal),
          id,
        ),
      ),
    conceptDocuments: async (id, page, signal) =>
      contract.parseConceptDocuments(
        await graphRequest(
          `/concepts/${encodeURIComponent(id)}/documents?` +
            new URLSearchParams({ page: String(page), page_size: '10' }),
          signal,
        ),
      ),
    evidence: async (id, page, signal) => {
      const data = contract.parseEvidence(
        await graphRequest(
          `/relations/${encodeURIComponent(id)}/evidence?` +
            new URLSearchParams({ page: String(page), page_size: '5' }),
          signal,
        ),
        id,
      );
      return { ...data, items: mergeEvidence(data.items, id) };
    },
    documentConcepts: async (id, identity, version, name, page, signal) => {
      const data = contract.parse(
        await graphRequest(
          `/documents/${encodeURIComponent(id)}/concepts?` +
            new URLSearchParams({ identity, version, name, page: String(page), page_size: '20' }),
          signal,
        ),
        contract.documentConcepts,
        '相关概念',
      );
      if (data.identity !== identity)
        throw new ServiceError('invalid-source', '文章身份已变化，请重新打开文章后查看相关概念。');
      if (data.version !== version)
        throw new ServiceError('version-changed', '文章版本已变化，请重新打开文章后查看相关概念。');
      return data;
    },
  },
  search: async (query, signal) =>
    contract.parse(
      await request('/search', {
        method: 'POST',
        body: JSON.stringify({ query, top_k: 5 }),
        signal,
      }),
      contract.searchResults,
      '检索结果',
    ),
  answer: async (question, signal) =>
    adaptAnswer(
      await request('/answers', {
        method: 'POST',
        body: JSON.stringify({ question, top_k: 5 }),
        signal,
      }),
    ),
  documents: async (o) =>
    contract.parse(
      await request(
        '/documents?' +
          new URLSearchParams({
            name: o.name,
            sort: o.sort,
            page: String(o.page),
            page_size: String(o.pageSize),
            ...(o.ids ? { ids: o.ids.join(',') } : {}),
          }),
      ),
      contract.documentPage,
      '文档列表',
    ),
  document: fetchDocument,
  chunk: async (s) => {
    if (!s.chunkId) {
      const doc = await fetchDocument(s.documentId);
      if (doc.identity !== s.identity) throw new ServiceError('invalid-source', '来源已失效');
      return { ...s, version: doc.version };
    }
    const actual = contract.parse(
      await request(
        `/documents/${encodeURIComponent(s.documentId)}/chunks/${encodeURIComponent(s.chunkId)}?` +
          new URLSearchParams({ identity: s.identity, version: s.version, hash: s.hash }),
      ),
      contract.source,
      '原文片段',
    );
    if (
      actual.documentId !== s.documentId ||
      actual.identity !== s.identity ||
      actual.chunkId !== s.chunkId
    )
      throw new ServiceError('invalid-source', '来源身份或片段归属已变化，无法确认原文。');
    if (actual.version !== s.version)
      throw new ServiceError('version-changed', '文档已更新，原引用位置可能发生变化。');
    if (!sourceMatches(s, actual))
      throw new ServiceError('invalid-source', '引用片段与原证据不匹配，已停止定位。');
    return actual;
  },
  asset: async (id, asset) => {
    const path = base + `/documents/${encodeURIComponent(id)}/assets/${encodeURIComponent(asset)}`;
    const url = new URL(path, window.location.origin);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new ServiceError('asset', '附件地址不可用');
    return url.href;
  },
  notes: (name, page, source) =>
    request<Page<Note>>(
      '/notes?' +
        new URLSearchParams({
          name,
          page: String(page),
          page_size: '20',
          ...(source ? { document_id: source.documentId, document_identity: source.identity } : {}),
        }),
    ),
  note: (id) => request<Note>(`/notes/${encodeURIComponent(id)}`),
  saveNote: (input, id, version, key) =>
    request<Note>(id ? `/notes/${encodeURIComponent(id)}` : '/notes', {
      method: id ? 'PATCH' : 'POST',
      headers: {
        'Idempotency-Key': key,
        ...(version !== undefined ? { 'If-Match': String(version) } : {}),
      },
      body: JSON.stringify(input),
    }),
  deleteNote: (id, version) =>
    request<void>(`/notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'If-Match': String(version) },
    }),
  health: async () => {
    contract.parse(await request('/health'), contract.health, '连接检查');
  },
};
const selected = isDemo ? mockService : apiService;
export const service: GardenService = {
  ...selected,
  search: async (query, signal) =>
    (await selected.search(query, signal)).map((s) => ({ ...s, title: displayTitle(s) })),
  answer: async (question, signal) => {
    const result = await selected.answer(question, signal);
    return { ...result, sources: result.sources.map((s) => ({ ...s, title: displayTitle(s) })) };
  },
  documents: async (options) => {
    const result = await selected.documents(options);
    return { ...result, items: result.items.map((d) => ({ ...d, title: displayTitle(d) })) };
  },
  document: async (id) => {
    const doc = await selected.document(id);
    return { ...doc, title: displayTitle(doc) };
  },
};
