import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { documents, sources } from './fixtures';
import { concepts, relations, evidenceFor } from './graph-fixtures';
import * as contract from './contracts';
import { adaptAnswer } from './answerAdapter';
import { answerFixture } from '../../qa/v5-answer-fixture.mjs';

const doc = documents[0],
  s = sources[0];
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const respond = (data: unknown, status = 200) => {
  const fetch = vi.fn().mockImplementation(async () => json(data, status));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

it('全局预览和群内分页通过真实 API 适配，保留动态 ID 和筛选编码', async () => {
  const groupId = '概念群/a ?#';
  const group = {
    id: groupId,
    name: '检索 · 阅读',
    conceptCount: 1,
    relationCount: 0,
    documentCount: 1,
    isolated: true,
    representatives: [concepts[0]],
  };
  const fetch = vi.fn().mockImplementation(async (input: string) => {
    const path = new URL(input).pathname;
    return json(
      path.endsWith('/overview')
        ? {
            items: [group],
            total: 9,
            conceptCount: 15,
            relationCount: 8,
            documentCount: 2,
            isolatedCount: 1,
            version: 'overview-v1',
          }
        : {
            groupId,
            name: group.name,
            items: [concepts[0]],
            total: 1,
            conceptCount: 1,
            relationCount: 0,
            documentCount: 1,
            version: 'overview-v1',
          },
    );
  });
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  expect((await service.graph.overview(2)).items).toEqual([group]);
  expect((await service.graph.groupConcepts(groupId, '别名 & /', 3)).items).toHaveLength(1);
  const [overview, detail] = fetch.mock.calls.map(([input]) => new URL(input));
  expect(overview.pathname).toBe('/api/graph/overview');
  expect(Object.fromEntries(overview.searchParams)).toEqual({ page: '2', page_size: '8' });
  expect(detail.pathname).toBe('/api/graph/groups/' + encodeURIComponent(groupId) + '/concepts');
  expect(Object.fromEntries(detail.searchParams)).toEqual({
    name: '别名 & /',
    page: '3',
    page_size: '20',
  });
});

it('概念群 ID 不匹配或全局预览返回过量分组时拒绝展示', async () => {
  const { service } = await import('./index');
  respond({
    groupId: 'other',
    name: '其他群',
    items: [],
    total: 0,
    conceptCount: 0,
    relationCount: 0,
    documentCount: 0,
    version: 'v1',
  });
  await expect(service.graph.groupConcepts('chosen', '', 1)).rejects.toThrow('不匹配');
  respond({
    items: Array.from({ length: 13 }, (_, i) => ({
      id: String(i),
      name: '概念群',
      conceptCount: 0,
      relationCount: 0,
      documentCount: 0,
      isolated: false,
      representatives: [],
    })),
    total: 13,
    conceptCount: 0,
    relationCount: 0,
    documentCount: 0,
    isolatedCount: 0,
    version: 'v1',
  });
  await expect(service.graph.overview(1)).rejects.toThrow('数据格式异常');
});
beforeEach(() => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  vi.stubEnv('VITE_API_BASE_URL', 'https://contract.example.test/api///');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it('默认接入 API；只有显式 mock 才启用演示数据', async () => {
  vi.stubEnv('VITE_DATA_MODE', '');
  expect((await import('./index')).isDemo).toBe(false);
  vi.resetModules();
  vi.stubEnv('VITE_DATA_MODE', 'mock');
  expect((await import('./index')).isDemo).toBe(true);
});

it('12 类契约请求保留编码、参数、分页和来源快照，附件生成二进制 URL', async () => {
  const id = '资料/a ?#',
    chunkId = '片段/a ?#',
    conceptId = '概念/a ?#',
    relationId = '关系/a ?#';
  const source = { ...s, documentId: id, chunkId };
  const document = { ...doc, id, assets: [{ id: '图/a ?#', path: './figure.png' }] };
  const c = { ...concepts[0], id: conceptId };
  const r = { ...relations[0], id: relationId, source: conceptId, target: concepts[1].id };
  const routes: Record<string, unknown> = {
    '/health': { status: 'ok' },
    '/search': [{ ...source, summary: '摘要', rank: 1 }],
    '/answers': answerFixture(sources),
    '/documents': { items: [document], total: 23 },
    [`/documents/${encodeURIComponent(id)}`]: document,
    [`/documents/${encodeURIComponent(id)}/chunks/${encodeURIComponent(chunkId)}`]: {
      ...source,
      id: 'independent-source-id',
    },
    '/concepts': { items: [c], hasMore: false, empty: false },
    [`/concepts/${encodeURIComponent(conceptId)}/neighborhood`]: {
      center: conceptId,
      nodes: [c, concepts[1]],
      relations: [r],
      version: 'graph-v1',
      truncated: false,
    },
    [`/concepts/${encodeURIComponent(conceptId)}/documents`]: {
      items: [{ ...document, mention: source }],
      total: 1,
    },
    [`/relations/${encodeURIComponent(relationId)}/evidence`]: {
      relationId,
      state: 'available',
      total: 1,
      items: [{ relationId, source, roles: ['both'], availability: 'available' }],
    },
    [`/documents/${encodeURIComponent(id)}/concepts`]: {
      identity: doc.identity,
      version: doc.version,
      items: [c],
      total: 1,
    },
  };
  const fetch = vi.fn(async (input: string) => {
    const path = new URL(input).pathname.replace(/^\/api/, '');
    expect(routes).toHaveProperty(path);
    return json(routes[path]);
  });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal('window', { location: { origin: 'https://frontend.example.test' } });
  const { service } = await import('./index');
  await service.health();
  await service.search('字面查询 & /');
  const answer = await service.answer('问题');
  expect(answer.sources[0]).toEqual(sources[0]);
  await service.documents({
    name: '名称 & /',
    sort: 'name',
    page: 2,
    pageSize: 20,
    ids: [id, '另一个'],
  });
  await expect(service.document(id)).resolves.toMatchObject(document);
  await expect(service.chunk(source)).resolves.toMatchObject({
    ...source,
    id: 'independent-source-id',
  });
  await service.graph.concepts('别名 & /');
  await service.graph.neighborhood(conceptId);
  await service.graph.conceptDocuments(conceptId, 2);
  await service.graph.evidence(relationId, 3);
  await service.graph.documentConcepts(id, doc.identity, doc.version, '名称 & /', 2);
  const asset = await service.asset(id, '图/a ?#');
  expect(asset).toBe(
    `https://contract.example.test/api/documents/${encodeURIComponent(id)}/assets/${encodeURIComponent('图/a ?#')}`,
  );
  expect(fetch).toHaveBeenCalledTimes(11);
  const urls = fetch.mock.calls.map(([input]) => new URL(input));
  expect(
    urls.every((u) => !u.pathname.includes('/api/api') && !u.pathname.includes('/notes')),
  ).toBe(true);
  const queryFor = (path: string) =>
    Object.fromEntries(urls.find((u) => u.pathname === '/api' + path)!.searchParams);
  expect(queryFor('/documents')).toEqual({
    name: '名称 & /',
    sort: 'name',
    page: '2',
    page_size: '20',
    ids: `${id},另一个`,
  });
  expect(
    queryFor(`/documents/${encodeURIComponent(id)}/chunks/${encodeURIComponent(chunkId)}`),
  ).toEqual({ identity: s.identity, version: s.version, hash: s.hash });
  expect(queryFor(`/concepts/${encodeURIComponent(conceptId)}/documents`)).toEqual({
    page: '2',
    page_size: '10',
  });
  expect(queryFor(`/relations/${encodeURIComponent(relationId)}/evidence`)).toEqual({
    page: '3',
    page_size: '5',
  });
  expect(queryFor(`/documents/${encodeURIComponent(id)}/concepts`)).toEqual({
    identity: s.identity,
    version: s.version,
    name: '名称 & /',
    page: '2',
    page_size: '20',
  });
  expect(queryFor('/concepts')).toEqual({ query: '别名 & /', limit: '10' });
});

it.each([
  ['文档列表', { items: [{ ...doc, identity: null }], total: 1 }, contract.documentPage],
  ['列表总数', { items: [doc], total: 0 }, contract.documentPage],
  ['时间缺时区', { ...doc, updatedAt: '2026-10-19T10:00:00' }, contract.documentItem],
  ['全文正文', { ...doc, markdown: null }, contract.documentBody],
  [
    '重复附件路径',
    {
      ...doc,
      assets: [
        { id: 'a', path: './a' },
        { id: 'b', path: './a' },
      ],
    },
    contract.documentBody,
  ],
  ['原文身份', { ...s, identity: '' }, contract.source],
  ['检索排名', [{ ...s, summary: '', rank: '1' }], contract.searchResults],
  [
    '重复来源',
    [
      { ...s, summary: '', rank: 1 },
      { ...s, summary: '', rank: 2 },
    ],
    contract.searchResults,
  ],
  [
    '概念别名',
    { items: [{ ...concepts[0], aliases: null }], empty: false, hasMore: false },
    contract.conceptSearch,
  ],
  ['概念空库含候选', { items: [concepts[0]], empty: true, hasMore: false }, contract.conceptSearch],
  [
    '概念页数',
    { identity: s.identity, version: s.version, items: concepts.slice(0, 1), total: -1 },
    contract.documentConcepts,
  ],
  ['健康状态', { status: 'down' }, contract.health],
] as const)('拒绝无效契约：%s', (_name, data, guard) => {
  expect(() => contract.parse(data, guard as (v: unknown) => v is unknown, '接口')).toThrow(
    '数据格式异常',
  );
});

it('正常空列表、无全文、未知锚点和证据不足仍是有效返回', async () => {
  expect(contract.documentBody({ ...doc, available: false, markdown: '' })).toBe(true);
  expect(contract.source({ ...s, anchor: '' })).toBe(true);
  expect(contract.conceptSearch({ items: [], hasMore: false, empty: false })).toBe(true);
  expect(contract.documentPage({ items: [], total: 0 })).toBe(true);
  respond({ status: 'insufficient_evidence', claims: [], sources: [] });
  const { service } = await import('./index');
  expect((await service.answer('问题')).status).toBe('insufficient_evidence');
});

it('兼容可选字段的 null，不改写 DTO，也不放宽必填身份与图谱截断标记', () => {
  const dto = { items: [{ ...concepts[0], documentCount: null }], empty: false, hasMore: false };
  expect(
    contract.parse(dto, contract.conceptSearch, '概念').items[0].documentCount,
  ).toBeUndefined();
  expect(dto.items[0].documentCount).toBeNull();
  expect(
    contract.parse({ ...doc, fileName: null }, contract.documentItem, '资料').fileName,
  ).toBeUndefined();
  expect(
    contract.parseConceptDocuments({ items: [{ ...doc, mention: null }], total: 1 }).items[0]
      .mention,
  ).toBeUndefined();
  expect(() => contract.parse({ ...s, identity: null }, contract.source, '来源')).toThrow(
    '格式异常',
  );
  expect(() =>
    contract.parseNeighborhood(
      {
        center: concepts[0].id,
        nodes: [concepts[0]],
        relations: [],
        version: 'v1',
        truncated: null,
      },
      concepts[0].id,
    ),
  ).toThrow('格式异常');
});

it('不可用历史证据允许空快照；仍核验关系归属，不放宽可用证据', () => {
  const item = evidenceFor('r-check')[0];
  const unavailable = {
    ...item,
    availability: 'removed',
    reason: '原始来源已移除，原表未保留历史原文',
    source: { ...item.source, identity: '', version: '', hash: '', excerpt: '', anchor: '' },
  };
  const page = { relationId: 'r-check', state: 'invalid', items: [unavailable], total: 1 };
  expect(contract.parseEvidence(page, 'r-check').items[0]).toMatchObject(unavailable);
  expect(() => contract.parseEvidence(page, 'other')).toThrow('不匹配');
  expect(() =>
    contract.parseEvidence(
      { ...page, items: [{ ...unavailable, availability: 'available' }] },
      'r-check',
    ),
  ).toThrow('格式异常');
  expect(() =>
    contract.parseEvidence(
      { ...page, items: [{ ...item, source: { ...item.source, excerpt: '' } }] },
      'r-check',
    ),
  ).toThrow('格式异常');
});

it('内存图未同步单独提示，保留原始诊断且不回退演示数据', async () => {
  const message = '资料已更新，请重启 API 加载最新图谱';
  const fetch = respond({ code: 'graph_outdated', message, requestId: 'graph-9' }, 409);
  const { service } = await import('./index');
  await expect(
    service.graph.documentConcepts(doc.id, doc.identity, doc.version, '', 1),
  ).rejects.toMatchObject({
    code: 'graph-outdated',
    message: '资料已更新，图谱尚未同步，请稍后重试。',
    details: {
      status: 409,
      backendCode: 'graph_outdated',
      backendMessage: message,
      requestId: 'graph-9',
    },
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('一跳图拒绝错误中心、重复关系 ID、缺失端点和跨邻居关系', () => {
  const nodes = concepts.slice(0, 3);
  const graph = { center: nodes[0].id, nodes, relations: [], version: 'v1', truncated: false };
  expect(() => contract.parseNeighborhood(graph, 'wrong')).toThrow('不匹配');
  const relation = { ...relations[0], source: nodes[0].id, target: nodes[1].id };
  expect(() =>
    contract.parseNeighborhood({ ...graph, relations: [relation, relation] }, graph.center),
  ).toThrow('格式异常');
  for (const r of [
    { ...relation, target: 'missing' },
    { ...relation, source: nodes[1].id, target: nodes[2].id },
  ])
    expect(() => contract.parseNeighborhood({ ...graph, relations: [r] }, graph.center)).toThrow(
      '端点不匹配',
    );
});

it('关系证据核对每条归属、角色和重复片段快照；提及核对文档身份', () => {
  const item = evidenceFor('r-check')[0];
  const page = { relationId: 'r-check', state: 'available', items: [item], total: 1 };
  expect(() =>
    contract.parseEvidence({ ...page, items: [{ ...item, relationId: 'other' }] }, 'r-check'),
  ).toThrow('不匹配');
  expect(() =>
    contract.parseEvidence({ ...page, items: [{ ...item, roles: ['reviewed'] }] }, 'r-check'),
  ).toThrow('格式异常');
  expect(() =>
    contract.parseEvidence(
      {
        ...page,
        total: 2,
        items: [item, { ...item, source: { ...item.source, excerpt: '不同原文' } }],
      },
      'r-check',
    ),
  ).toThrow('内容不一致');
  expect(() =>
    contract.parseConceptDocuments({
      items: [{ ...doc, mention: { ...s, identity: 'other' } }],
      total: 1,
    }),
  ).toThrow('不匹配');
});

it.each([
  { code: 'identity_changed', message: '来源身份发生变化', expected: 'invalid-source' },
  { code: 'version_changed', message: '资料已更新', expected: 'version-changed' },
  { code: 'chunk_changed', message: '原文片段已变化，请重新检索', expected: 'invalid-source' },
  { code: 'source_conflict', message: '请重新核查来源', expected: 'conflict' },
])(
  '结构化 409 区分 $code 并保留后端诊断，页面不显示笔记冲突',
  async ({ code, message, expected }) => {
    respond({ code, message, requestId: 'request-9' }, 409);
    const { service } = await import('./index');
    await expect(service.chunk(s)).rejects.toMatchObject({
      code: expected,
      message,
      details: { status: 409, backendCode: code, requestId: 'request-9' },
    });
  },
);

it('HTML 代理错误、非法 JSON、空健康响应不会被当成成功', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 502 }))
    .mockResolvedValueOnce(new Response('<html>SPA fallback</html>', { status: 200 }))
    .mockResolvedValueOnce(json({}))
    .mockResolvedValueOnce(json({ status: 'ok' }));
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  await expect(service.health()).rejects.toMatchObject({ code: 'server' });
  await expect(service.health()).rejects.toMatchObject({ code: 'invalid-response' });
  await expect(service.health()).rejects.toMatchObject({ code: 'invalid-response' });
  await expect(service.health()).resolves.toBeUndefined();
});

it('正文与片段 200 响应也必须核验请求归属，不能把新版本覆盖证据', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(json({ ...doc, id: 'other' }))
    .mockResolvedValueOnce(json({ ...s, identity: 'other' }))
    .mockResolvedValueOnce(json({ ...s, version: 'new' }))
    .mockResolvedValueOnce(json({ ...s, excerpt: '替换的原文' }));
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  await expect(service.document(doc.id)).rejects.toMatchObject({ code: 'invalid-source' });
  await expect(service.chunk(s)).rejects.toMatchObject({ code: 'invalid-source' });
  await expect(service.chunk(s)).rejects.toMatchObject({ code: 'version-changed' });
  await expect(service.chunk(s)).rejects.toMatchObject({ code: 'invalid-source' });
  expect(s).toEqual(sources[0]);
});

it('问答扩展字段类型、引用去重与归属均检查；不把对象或 null 转成 ID', () => {
  const dto = answerFixture(sources);
  for (const field of [
    'document_id',
    'chunk_id',
    'document_identity',
    'document_version',
    'anchor',
  ]) {
    expect(() => adaptAnswer({ ...dto, sources: [{ ...dto.sources[0], [field]: null }] })).toThrow(
      '格式异常',
    );
  }
  expect(() =>
    adaptAnswer({ ...dto, claims: [{ text: '回答', source_ids: ['missing'] }] }),
  ).toThrow('引用无法对应');
  expect(() => adaptAnswer({ ...dto, sources: [dto.sources[0], dto.sources[0]] })).toThrow(
    '引用无法对应',
  );
});

it.each([
  ['一般请求', 60000],
  ['图谱请求', 30000],
] as const)('%s 即使有外部信号也按 %i 毫秒超时，且清理定时器', async (_kind, ms) => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
        }),
    ),
  );
  const { service } = await import('./index');
  const controller = new AbortController();
  const result =
    ms === 60000
      ? service.search('问题', controller.signal)
      : service.graph.neighborhood('retrieval', controller.signal);
  const assertion = expect(result).rejects.toMatchObject({ code: 'timeout' });
  await vi.advanceTimersByTimeAsync(ms);
  await assertion;
  expect(controller.signal.aborted).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('停止等待传递 AbortError，不转换网络错误，且不留下超时计时器', async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true });
        }),
    ),
  );
  const { service } = await import('./index');
  const controller = new AbortController();
  const result = service.search('问题', controller.signal);
  const assertion = expect(result).rejects.toMatchObject({ name: 'AbortError' });
  controller.abort();
  await assertion;
  expect(vi.getTimerCount()).toBe(0);
});

it('已经取消的请求不发出网络调用，响应正文读取也受超时保护', async () => {
  vi.useFakeTimers();
  const fetch = respond({ status: 'ok' });
  const { service } = await import('./index');
  const controller = new AbortController();
  controller.abort();
  await expect(service.search('问题', controller.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockImplementation(async (_url: string, options: RequestInit) => ({
    ok: true,
    status: 200,
    json: () =>
      new Promise((_resolve, reject) =>
        options.signal?.addEventListener('abort', () => reject(options.signal?.reason), {
          once: true,
        }),
      ),
  }));
  const result = service.health();
  const assertion = expect(result).rejects.toMatchObject({ code: 'timeout' });
  await vi.advanceTimersByTimeAsync(60000);
  await assertion;
  expect(vi.getTimerCount()).toBe(0);
});
