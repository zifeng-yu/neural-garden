import { afterEach, expect, it, vi } from 'vitest';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});
it('API 请求失败会明确失败，不静默回退 Mock', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  const fetch = vi.fn().mockRejectedValue(new TypeError('offline'));
  vi.stubGlobal('fetch', fetch);
  const { service, isDemo } = await import('./index');
  expect(isDemo).toBe(false);
  await expect(service.search('问题')).rejects.toMatchObject({ code: 'network' });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe('https://api.example.test/search');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ query: '问题', top_k: 5 });
});
it('真实问答适配旧接口 source_id，不伪造缺少的文档版本', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  const fetch = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        status: 'answered',
        claims: [{ text: '证据支持的回答', source_ids: ['S8'] }],
        sources: [
          {
            source_id: 'S8',
            document_id: 2,
            chunk_id: 8,
            content_hash: 'chunk-hash',
            text: '原文',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  const answer = await service.answer('问题');
  expect(answer.sources[0]).toMatchObject({ id: 'S8', documentId: '2', version: '' });
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ question: '问题', top_k: 5 });
});
it('保存带幂等键和编辑版本，409 不会被吞掉', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 409 }));
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  await expect(
    service.saveNote({ title: '笔记', body: '内容' }, 'note-1', 3, 'request-1'),
  ).rejects.toMatchObject({ code: 'conflict' });
  expect(fetch.mock.calls[0][1].headers).toMatchObject({
    'If-Match': '3',
    'Idempotency-Key': 'request-1',
  });
  expect(fetch).toHaveBeenCalledOnce();
});
it('本文笔记请求同时传递文档 ID、稳定身份和分页条件', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
  const fetch = vi
    .fn()
    .mockResolvedValue(new Response(JSON.stringify({ items: [], total: 0 }), { status: 200 }));
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  await service.notes('', 2, { documentId: 'garden', identity: 'stable/garden' });
  const url = new URL(fetch.mock.calls[0][0]);
  expect(url.pathname).toBe('/notes');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    page: '2',
    page_size: '20',
    document_id: 'garden',
    document_identity: 'stable/garden',
  });
});
it('图谱资源 404 明确显示不可用，不误判网络或回退演示关系', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  const fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  const { service } = await import('./index');
  await expect(service.graph.neighborhood('retrieval')).rejects.toMatchObject({
    code: 'not-found',
    message: '内容已不可用',
  });
  expect(fetch).toHaveBeenCalledOnce();
});
it('图谱 API 来源属于其他关系时拒绝用于导航', async () => {
  vi.stubEnv('VITE_DATA_MODE', 'api');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ relationId: 'other', items: [], total: 0, state: 'none' }), {
        status: 200,
      }),
    ),
  );
  const { service } = await import('./index');
  await expect(service.graph.evidence('chosen', 1)).rejects.toThrow('不匹配');
});
