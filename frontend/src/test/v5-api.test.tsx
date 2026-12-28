// @vitest-environment jsdom
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
vi.hoisted(() => {
  vi.stubEnv('VITE_DATA_MODE', '');
  vi.stubEnv('VITE_API_BASE_URL', 'https://v5-fixture.example.test/api');
});
import { appRoutes } from '../routes';
import { service, isDemo } from '../services';
import { mockService } from '../services/mock';
import { documents, sources } from '../services/fixtures';
import { concepts, relations, evidenceFor } from '../services/graph-fixtures';
import { v5Environment } from './v5-helpers';
import { saveReading } from '../lib/storage';
import { answerFixture } from '../../qa/v5-answer-fixture.mjs';

let noteResponse = '404';
let failDocuments = false;
let healthResponse: unknown = { status: 'ok' };
let chunkFailure: { code: string; message: string } | undefined;
let changedDocumentIdentity: string | undefined;
let unavailableEvidence = false;
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const network = vi.fn(async (input: string, options?: RequestInit) => {
  const url = new URL(input),
    path = url.pathname.replace(/^\/api/, '');
  if (/^\/notes(?:\/|$)/.test(path)) {
    if (noteResponse === 'never') return new Promise<Response>(() => {});
    return json({}, Number(noteResponse));
  }
  if (path === '/documents') {
    if (failDocuments) return json({}, 500);
    const ids = url.searchParams.get('ids')?.split(',');
    const items = documents.filter((d) => !ids || ids.includes(d.id));
    return json({ items, total: items.length });
  }
  const id = path.split('/')[2],
    document = documents.find((d) => d.id === id);
  if (path.endsWith('/concepts'))
    return json({
      identity: document?.identity,
      version: document?.version,
      items: concepts.slice(0, 3),
      total: 3,
    });
  if (path.startsWith('/documents/') && path.includes('/chunks/'))
    return chunkFailure
      ? json(chunkFailure, 409)
      : json(sources.find((s) => s.documentId === id) ?? sources[0]);
  if (path.startsWith('/documents/'))
    return json(
      changedDocumentIdentity ? { ...document, identity: changedDocumentIdentity } : document,
    );
  if (path === '/concepts')
    return json({ items: concepts.slice(0, 1), hasMore: false, empty: false });
  if (path.endsWith('/neighborhood'))
    return json({
      center: id,
      nodes: concepts,
      relations: relations.filter((r) => r.source === id || r.target === id),
      version: 'v2',
      truncated: false,
    });
  if (path.startsWith('/relations/'))
    return json({
      relationId: id,
      state: 'available',
      items: unavailableEvidence
        ? [
            {
              ...evidenceFor(id)[0],
              availability: 'removed',
              reason: '原始来源已移除，原表未保留历史原文',
              source: {
                ...evidenceFor(id)[0].source,
                identity: '',
                version: '',
                hash: '',
                excerpt: '',
                anchor: '',
                title: '历史来源不可用',
              },
            },
            ...evidenceFor(id),
          ]
        : evidenceFor(id),
      total: evidenceFor(id).length + (unavailableEvidence ? 1 : 0),
    });
  if (path.endsWith('/documents')) return json({ items: [], total: 0 });
  if (path === '/search' && options?.method === 'POST')
    return json([{ ...sources[0], summary: '检索摘要', rank: 1 }]);
  if (path === '/answers') return json(answerFixture(sources));
  if (path === '/health') return json(healthResponse);
  return json({}, 404);
});

it('API 问答使用预览共用 DTO，引用对应正确原文并保留问题和返回上下文', async () => {
  expect(isDemo).toBe(false);
  const user = userEvent.setup();
  const router = createMemoryRouter(appRoutes, { initialEntries: ['/search?mode=ask'] });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await user.type(screen.getByRole('textbox', { name: '输入你的问题' }), '如何核查检索结果？');
  await user.click(screen.getByRole('button', { name: '提问' }));
  await screen.findByText('原文可用于核查检索结果。');
  expect(screen.queryByText('回答数据格式异常，请重试。')).toBeNull();
  expect(screen.queryByText(/当前为演示回答/)).toBeNull();
  const request = network.mock.calls.find(([input]) =>
    new URL(input).pathname.endsWith('/answers'),
  )!;
  expect(JSON.parse(request[1]!.body as string)).toEqual({
    question: '如何核查检索结果？',
    top_k: 5,
  });
  await user.click(screen.getByRole('button', { name: '引用 1' }));
  const sourcePanel = await screen.findByRole('dialog', { name: '参考来源' });
  expect(sourcePanel.textContent).toContain(sources[0].title);
  expect(sourcePanel.textContent).toContain(sources[0].excerpt);
  await user.click(await screen.findByRole('button', { name: '打开全文' }));
  await screen.findByRole('heading', { name: documents[0].title, level: 1 });
  expect(router.state.location.state.source).toEqual(sources[0]);
  expect(document.querySelector('.located')?.id).toBe(sources[0].anchor);
  await user.click(screen.getByRole('button', { name: '关闭来源' }));
  await user.click(screen.getByRole('button', { name: '返回' }));
  await screen.findByText('原文可用于核查检索结果。');
  expect(router.state.location).toMatchObject({ pathname: '/search', search: '?mode=ask' });
  expect((screen.getByRole('textbox', { name: '输入你的问题' }) as HTMLTextAreaElement).value).toBe(
    '如何核查检索结果？',
  );
  expect(
    network.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/answers')),
  ).toHaveLength(1);
  assertNoNotesNetwork();
});
beforeEach(() => {
  v5Environment();
  failDocuments = false;
  healthResponse = { status: 'ok' };
  chunkFailure = undefined;
  changedDocumentIdentity = undefined;
  unavailableEvidence = false;
  network.mockClear();
  vi.stubGlobal('fetch', network);
  for (const method of ['notes', 'note', 'saveNote', 'deleteNote'] as const) {
    vi.spyOn(service, method);
    vi.spyOn(mockService, method).mockImplementation(() => {
      throw Error('API 不得回退 Mock 笔记');
    });
  }
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function assertNoNotesNetwork() {
  const notes = network.mock.calls.filter(([input]) =>
    /\/notes(?:[/?]|$)/.test(new URL(input).pathname),
  );
  // Both GET forms plus POST, PATCH and DELETE stay at zero.
  expect(notes).toEqual([]);
  for (const method of ['notes', 'note', 'saveNote', 'deleteNote'] as const) {
    expect(service[method]).not.toHaveBeenCalled();
    expect(mockService[method]).not.toHaveBeenCalled();
  }
}
it('API 失效历史证据独立展示，不能打开未核验全文，也不阻断其他可用来源', async () => {
  unavailableEvidence = true;
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ['/graph?center=retrieval&relation=r-check&view=list'],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByText('历史来源不可用');
  expect(screen.getByText('未保留历史原文，无法核查这条证据。')).toBeTruthy();
  expect(screen.getByText('原始来源已移除，原表未保留历史原文')).toBeTruthy();
  expect(screen.queryByRole('link', { name: '检查当前文档' })).toBeNull();
  expect(screen.queryByText('关系来源数据格式异常，请重试。')).toBeNull();
  expect(screen.getAllByRole('button', { name: '打开原文' }).length).toBeGreaterThan(0);
  assertNoNotesNetwork();
});
it('返回搜索时，路由顶层的归零滚动事件不能覆盖待恢复的位置', async () => {
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.mocked(window.scrollTo).mockImplementation(() => window.dispatchEvent(new Event('scroll')));
  sessionStorage.setItem(
    'neural-garden:v1:search',
    JSON.stringify({
      input: '返回位置',
      scroll: 2400,
      search: { query: '返回位置', items: [{ ...sources[0], rank: 1, summary: '摘要' }] },
    }),
  );
  const router = createMemoryRouter(appRoutes, { initialEntries: ['/search'] });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  await act(async () => {
    for (const [id, callback] of [...frames]) {
      frames.delete(id);
      callback(0);
    }
  });
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 2400);
  expect(network.mock.calls.some(([input]) => new URL(input).pathname.endsWith('/search'))).toBe(
    false,
  );
  assertNoNotesNetwork();
});
it.each([true, false])('空锚点唯一原文的定位仍以 API 片段核验为前提：%s', async (verified) => {
  if (!verified) chunkFailure = { code: 'chunk_changed', message: '原文片段已变化' };
  const snapshot = { ...sources[0], anchor: '' };
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [{ pathname: `/documents/${documents[0].id}`, state: { source: snapshot } }],
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByRole('heading', { name: documents[0].title, level: 1 });
  await waitFor(() => {
    if (verified) expect(document.querySelector('.located')?.id).toBe(sources[0].anchor);
    else
      expect(
        screen.getByText('引用片段暂时无法核查，已停止定位。你仍可查看保留的来源。'),
      ).toBeTruthy();
  });
  if (!verified) expect(document.querySelector('.located')).toBeNull();
  expect(router.state.location.state.source).toEqual(snapshot);
  assertNoNotesNetwork();
});
it('API 首页快捷搜索仅交接一次，原文往返保留结果，模式和视图切换不额外检索', async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter(appRoutes, { initialEntries: ['/'] });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByText('从知识库开始阅读');
  expect(network.mock.calls.some(([input]) => new URL(input).pathname.endsWith('/search'))).toBe(
    false,
  );
  expect(
    network.mock.calls.some(([input]) => /\/documents\/[^/?]+$/.test(new URL(input).pathname)),
  ).toBe(false);
  await user.type(screen.getByRole('textbox', { name: '首页关键词或问题' }), '原文核查');
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  await user.click(screen.getByRole('button', { name: '问知识库' }));
  expect(network.mock.calls.some(([input]) => new URL(input).pathname.endsWith('/answers'))).toBe(
    false,
  );
  await user.click(screen.getByRole('button', { name: '找资料' }));
  await user.click(screen.getByRole('button', { name: sources[0].title }));
  await screen.findByRole('heading', { name: documents[0].title, level: 1 });
  expect(document.querySelector('.located')?.id).toBe(sources[0].anchor);
  await user.click(screen.getByRole('button', { name: '返回' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(
    (screen.getByRole('textbox', { name: '输入关键词或问题' }) as HTMLTextAreaElement).value,
  ).toBe('原文核查');
  expect(
    network.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/search')),
  ).toHaveLength(1);
  assertNoNotesNetwork();
});

it('设置只在点击时检查连接，错误健康响应不可显示已连接，重试成功不涉及笔记', async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter(appRoutes, { initialEntries: ['/settings'] });
  render(<RouterProvider router={router} />);
  expect(network.mock.calls.some(([input]) => new URL(input).pathname.endsWith('/health'))).toBe(
    false,
  );
  healthResponse = {};
  await user.click(screen.getByRole('button', { name: '检查连接' }));
  await screen.findByText('连接检查数据格式异常，请重试。');
  expect(screen.queryByText('API 已连接')).toBeNull();
  healthResponse = { status: 'ok' };
  await user.click(screen.getByRole('button', { name: '检查连接' }));
  await screen.findByText('API 已连接');
  expect(
    network.mock.calls.filter(([input]) => new URL(input).pathname.endsWith('/health')),
  ).toHaveLength(2);
  assertNoNotesNetwork();
});

it.each(['identity', 'version'])(
  'API 来源 %s 冲突保留原引文，跳转时不绕过身份或定位保护',
  async (kind) => {
    const user = userEvent.setup();
    const router = createMemoryRouter(appRoutes, { initialEntries: ['/search'] });
    render(<RouterProvider router={router} />);
    await user.type(screen.getByRole('textbox', { name: '输入关键词或问题' }), '来源核查');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await screen.findByRole('heading', { name: '返回 1 个相关片段' });
    chunkFailure =
      kind === 'identity'
        ? { code: 'identity_mismatch', message: '来源身份已变化' }
        : { code: 'version_mismatch', message: '请重新核查资料版本' };
    if (kind === 'identity') changedDocumentIdentity = 'different-document-identity';
    await user.click(screen.getByRole('button', { name: '查看证据' }));
    const open = await screen.findByRole('button', {
      name: kind === 'identity' ? '查看当前文档' : '查看当前版本',
    });
    expect(screen.getByRole('dialog', { name: '参考来源' }).textContent).toContain(
      sources[0].excerpt,
    );
    expect(screen.queryByText(/笔记已在其他位置更新/)).toBeNull();
    await user.click(open);
    if (kind === 'identity') {
      await screen.findByRole('heading', { name: '来源已失效' });
      expect(document.querySelector('.markdown.article')).toBeNull();
    } else {
      await screen.findByRole('heading', { name: documents[0].title, level: 1 });
      expect(document.querySelector('.located')).toBeNull();
    }
    expect(router.state.location.state.source).toEqual({
      ...sources[0],
      rank: 1,
      summary: '检索摘要',
    });
    assertNoNotesNetwork();
  },
);
it.each(['404', '500', 'never'])(
  'API 笔记端点 %s：严格模式首页、阅读、重试、返回及旧路由均无五类笔记网络请求',
  async (failure) => {
    noteResponse = failure;
    expect(isDemo).toBe(false);
    saveReading({
      documentId: documents[0].id,
      identity: documents[0].identity,
      version: documents[0].version,
      title: documents[0].title,
      anchor: '',
      offset: 0,
      openedAt: 1,
    });
    const router = createMemoryRouter(appRoutes, {
      initialEntries: ['/notes/welcome-note?name=old#editor'],
    });
    const view = render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
    await screen.findByRole('button', { name: '知识检索' });
    expect(router.state.location).toMatchObject({ pathname: '/', search: '', hash: '' });
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('link', { name: '继续阅读' })[0]);
    await screen.findByRole('heading', { name: documents[0].title, level: 1 });
    assertNoNotesNetwork();
    await user.click(screen.getByRole('button', { name: '相关概念' }));
    await screen.findByRole('button', { name: /知识检索.*探索图谱/ });
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: '返回' }));
    await screen.findByRole('heading', { name: '我的知识空间', level: 1 });
    failDocuments = true;
    await act(() => router.navigate('/library'));
    await screen.findByText('请求失败，请稍后重试。');
    failDocuments = false;
    await user.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByRole('link', { name: new RegExp(documents[0].title) });
    await act(() => router.navigate('/graph?center=retrieval&relation=r-check'));
    await screen.findByRole('dialog', { name: '关系详情' });
    await user.click((await screen.findAllByRole('button', { name: '打开原文' }))[0]);
    await screen.findByRole('heading', { name: '语义检索与关键词检索', level: 1 });
    await user.click(screen.getByRole('button', { name: '返回图谱' }));
    await screen.findByRole('dialog', { name: '关系详情' });
    expect(router.state.location.search).toBe('?center=retrieval&relation=r-check');
    assertNoNotesNetwork();
    expect(network).toHaveBeenCalled();
    view.unmount();
    // A browser refresh starts from the resulting pure homepage URL.
    const refreshed = createMemoryRouter(appRoutes, { initialEntries: ['/'] });
    render(
      <StrictMode>
        <RouterProvider router={refreshed} />
      </StrictMode>,
    );
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: '继续阅读' }).length).toBeGreaterThan(0),
    );
    assertNoNotesNetwork();
  },
);
