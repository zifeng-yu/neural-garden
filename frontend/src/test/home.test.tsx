// @vitest-environment jsdom
// Retained V1–V4 feature tests explicitly opt in; product/default V5 tests never override it.
import { StrictMode } from 'react';
import { transferableAbortController } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { App } from '../App';
import { HomeRoute } from '../pages/Home';
import { SearchPage } from '../pages/Search';
import { ReaderPage } from '../pages/Reader';
import { LibraryPage } from '../pages/Library';
import { NotesPage } from '../pages/Notes';
import { service, setScenario } from '../services';
import { homeService } from '../services/home';
import { documents, initialNotes, sources } from '../services/fixtures';
import type { Reading } from '../types';
import { readings, saveReading } from '../lib/storage';
function app(path = '/', state?: unknown) {
  const router = createMemoryRouter(
    [
      {
        element: <App />,
        children: [
          { path: '/', element: <HomeRoute /> },
          { path: '/search', element: <SearchPage /> },
          { path: '/library', element: <LibraryPage /> },
          { path: '/documents/:id', element: <ReaderPage /> },
          { path: '/notes/:id', element: <NotesPage /> },
        ],
      },
    ],
    {
      initialEntries: [
        {
          pathname: path.split('?')[0],
          search: path.includes('?') ? '?' + path.split('?')[1] : '',
          state,
        },
      ],
    },
  );
  const view = render(<RouterProvider router={router} />);
  return { router, view };
}
const reading: Reading = {
  documentId: documents[0].id,
  identity: documents[0].identity,
  version: documents[0].version,
  title: documents[0].title,
  anchor: '',
  offset: 0,
  openedAt: 5,
};
vi.mock('../capabilities', () => ({ capabilities: Object.freeze({ notes: true }) }));

beforeEach(() => {
  const native = transferableAbortController();
  vi.stubGlobal('AbortController', native.constructor);
  vi.stubGlobal('AbortSignal', native.signal.constructor);
  const storage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (k: string) => map.delete(k),
    };
  };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  setScenario('normal');
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 0),
  );
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(service, 'documents').mockImplementation(async (o) => ({
    items: documents
      .filter((d) => !o.ids || o.ids.includes(d.id))
      .slice((o.page - 1) * o.pageSize, o.page * o.pageSize),
    total: o.ids ? o.ids.length : 25,
  }));
  vi.spyOn(service, 'notes').mockResolvedValue({ items: structuredClone(initialNotes), total: 1 });
  vi.spyOn(service, 'note').mockResolvedValue(structuredClone(initialNotes[0]));
  vi.spyOn(service, 'search').mockResolvedValue([{ ...sources[0], summary: '摘要', rank: 1 }]);
  vi.spyOn(service, 'answer').mockResolvedValue({
    status: 'ok',
    claims: [{ text: '演示回答', source_ids: [sources[0].id] }],
    sources: [sources[0]],
  });
  vi.spyOn(service.graph, 'documentConcepts').mockImplementation(
    async (_id, identity, version) => ({
      identity,
      version,
      items: [{ id: 'retrieval', name: '知识检索', aliases: [] }],
      total: 1,
    }),
  );
  vi.spyOn(service, 'document').mockImplementation(async (id) =>
    structuredClone(documents.find((d) => d.id === id)!),
  );
  vi.spyOn(service, 'chunk').mockImplementation(async (s) => structuredClone(s));
  vi.spyOn(service, 'asset').mockResolvedValue('/demo-cycle.svg');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('最近阅读保留身份失效的旧标题且没有全文链接，全部列表不会误标继续阅读', async () => {
  saveReading(reading);
  const replacement = {
    ...documents[0],
    identity: 'new-identity',
    title: '另一篇新资料',
    markdown: '# 另一篇新资料\n\n这是身份不同的资料。',
  };
  vi.mocked(service.documents).mockResolvedValue({ items: [replacement], total: 1 });
  const user = userEvent.setup();
  const { router } = app('/library?tab=recent');
  const row = await screen.findByRole('article', { name: `${reading.title}，资料暂不可用` });
  expect(within(row).queryByRole('link')).toBeNull();
  expect(row.textContent).toContain('原资料已失效');
  expect(screen.queryByText(replacement.title)).toBeNull();
  expect(readings()).toEqual([reading]);
  await user.click(screen.getByRole('button', { name: '卡片' }));
  expect(screen.getByRole('article', { name: `${reading.title}，资料暂不可用` })).toBeTruthy();
  expect(service.documents).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: '全部文档' }));
  const link = await screen.findByRole('link', { name: new RegExp(replacement.title) });
  expect(link.textContent).toContain('打开');
  expect(link.textContent).not.toContain('继续阅读');
  vi.mocked(service.document).mockResolvedValue(replacement);
  await user.click(link);
  await screen.findByRole('heading', { level: 1, name: replacement.title });
  expect(router.state.location.state.expectedReading).toBeUndefined();
  expect(document.querySelector('.article')).toBeTruthy();
});
it('最近阅读在列表核验后发生身份变化，进入阅读器仍阻止错误全文并保留记录', async () => {
  saveReading(reading);
  const user = userEvent.setup();
  const { router } = app('/library?tab=recent&page=1');
  const link = await screen.findByRole('link', { name: new RegExp(reading.title) });
  vi.mocked(service.document).mockResolvedValue({ ...documents[0], identity: 'reused-identity' });
  await user.click(link);
  await screen.findByRole('heading', { name: '来源已失效' });
  expect(router.state.location.state.expectedReading).toEqual(reading);
  expect(router.state.location.state.restoreReading).toEqual(reading);
  expect(router.state.location.state.from).toBe('/library?tab=recent&page=1');
  expect(document.querySelector('.article')).toBeNull();
  expect(readings()).toEqual([reading]);
});
it('最近阅读仅版本更新仍可继续，原记录传给阅读器且不恢复旧偏移', async () => {
  const old = { ...reading, offset: 800 };
  saveReading(old);
  const updated = { ...documents[0], version: 'updated-version' };
  vi.mocked(service.documents).mockResolvedValue({ items: [updated], total: 1 });
  vi.mocked(service.document).mockResolvedValue(updated);
  const user = userEvent.setup();
  const { router } = app('/library?tab=recent');
  const link = await screen.findByRole('link', { name: new RegExp(reading.title) });
  expect(link.textContent).toContain('文档已更新');
  expect(link.textContent).toContain('继续阅读');
  await user.click(link);
  await screen.findByText('文档已更新，已恢复可匹配的章节；原位置可能变化。');
  expect(router.state.location.state.expectedReading).toEqual(old);
  expect(document.querySelector('.article')).toBeTruthy();
  expect(window.scrollTo).not.toHaveBeenCalledWith(0, 800);
});
it('首页双击提交只交接一次，刷新重挂载不自动重发，问题不在URL', async () => {
  const user = userEvent.setup();
  const { router, view } = app();
  await user.type(screen.getByRole('textbox', { name: '首页关键词或问题' }), '只提交一次');
  await user.dblClick(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe('/search');
  expect(router.state.location.search).toBe('');
  const state = router.state.location.state;
  view.unmount();
  app('/search', state);
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
  expect(
    (screen.getByRole('textbox', { name: '输入关键词或问题' }) as HTMLTextAreaElement).value,
  ).toBe('只提交一次');
});
it('旧首页 ask 字段只保留草稿，新入口固定资料检索，两页草稿独立', async () => {
  sessionStorage.setItem(
    'neural-garden:v1:home',
    JSON.stringify({ draft: '旧首页问题', mode: 'ask', scroll: 0, concept: '' }),
  );
  const user = userEvent.setup();
  const { router } = app();
  const input = screen.getByRole('textbox', { name: '首页关键词或问题' });
  expect(input.tagName).toBe('INPUT');
  expect((input as HTMLInputElement).value).toBe('旧首页问题');
  expect(screen.queryByRole('button', { name: '问知识库' })).toBeNull();
  expect(service.answer).not.toHaveBeenCalled();
  await user.type(input, '{Enter}');
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
  expect(service.answer).not.toHaveBeenCalled();
  expect(router.state.location.search).toBe('');
  await user.clear(screen.getByRole('textbox', { name: '输入关键词或问题' }));
  await user.type(screen.getByRole('textbox', { name: '输入关键词或问题' }), '搜索页独立草稿');
  await act(() => router.navigate('/'));
  expect(
    (screen.getByRole('textbox', { name: '首页关键词或问题' }) as HTMLInputElement).value,
  ).toBe('旧首页问题');
  await act(() => router.navigate('/search'));
  expect(
    (screen.getByRole('textbox', { name: '输入关键词或问题' }) as HTMLTextAreaElement).value,
  ).toBe('搜索页独立草稿');
  expect(service.search).toHaveBeenCalledTimes(1);
});
it('升级前已发起的合法 ask 交接继续问答一次，重挂载不重放', async () => {
  const state = { homeSubmission: { id: 'v3-legacy-ask', query: '旧首页已提交', mode: 'ask' } };
  const { router, view } = app('/search?mode=ask', state);
  await screen.findByText('演示回答');
  expect(service.answer).toHaveBeenCalledTimes(1);
  expect(service.search).not.toHaveBeenCalled();
  const consumed = router.state.location.state;
  view.unmount();
  app('/search?mode=ask', consumed);
  await screen.findByText('演示回答');
  expect(service.answer).toHaveBeenCalledTimes(1);
});
it('快捷搜索粘贴多行可见转为空格，空白和超长内容不提交', async () => {
  const user = userEvent.setup();
  app();
  const input = screen.getByRole('textbox', { name: '首页关键词或问题' });
  await user.click(input);
  await user.paste('知识库\n检索\r\n证据');
  expect((input as HTMLInputElement).value).toBe('知识库 检索 证据');
  await user.clear(input);
  await user.type(input, '  ');
  await user.click(screen.getByRole('button', { name: '搜索' }));
  expect(screen.getByRole('alert').textContent).toContain('1～200');
  await user.clear(input);
  fireEvent.change(input, { target: { value: '长'.repeat(201) } });
  await user.click(screen.getByRole('button', { name: '搜索' }));
  expect((input as HTMLInputElement).value).toHaveLength(201);
  expect(service.search).not.toHaveBeenCalled();
  expect(service.answer).not.toHaveBeenCalled();
});
it('旧mode路径replace迁移，纯根路径显示首页', async () => {
  const { router } = app('/?mode=ask');
  await screen.findByRole('textbox', { name: '输入你的问题' });
  expect(router.state.location.pathname).toBe('/search');
  expect(router.state.historyAction).toBe('REPLACE');
  await act(() => router.navigate('/'));
  expect(screen.getByRole('heading', { name: '我的知识空间' })).toBeTruthy();
});
it('输入法确认不提交，普通Enter提交；未消费结果的刷新只给手动入口', async () => {
  const user = userEvent.setup();
  const { view } = app();
  const input = screen.getByRole('textbox', { name: '首页关键词或问题' });
  await user.type(input, '知识');
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(service.search).not.toHaveBeenCalled();
  view.unmount();
  app('/search', {
    homeSubmission: { id: 'already-consumed', query: '知识', mode: 'search', consumed: true },
  });
  await screen.findByText('这次提交已处理，输入已保留，可点击搜索或提问重新执行。');
  expect(service.search).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
});
it('首页不预取全文；无历史不伪造记录，独立笔记正常展示', async () => {
  app();
  await screen.findByRole('link', { name: initialNotes[0].title });
  expect(screen.getByText('从知识库开始阅读')).toBeTruthy();
  expect(service.document).not.toHaveBeenCalled();
  expect(service.graph.documentConcepts).not.toHaveBeenCalled();
  expect(screen.queryByText('知识库还是空的。')).toBeNull();
});
it('元数据失败保留记录，不推断空库；笔记失败不阻塞概念和搜索', async () => {
  localStorage.setItem('neural-garden:v1:reading', JSON.stringify([reading]));
  vi.spyOn(homeService, 'validate').mockRejectedValue(Error('offline'));
  vi.mocked(service.notes).mockRejectedValue(Error('笔记暂不可用'));
  app();
  await screen.findByText('阅读资料暂不可确认，记录仍已保留。');
  await screen.findByText('笔记暂不可用');
  expect(screen.getByRole('textbox', { name: '首页关键词或问题' })).toBeTruthy();
  expect(screen.getByText('暂不可确认，打开后重试')).toBeTruthy();
  expect(screen.queryByText('知识库还是空的。')).toBeNull();
});
it('概念部分失败保留成功项，点击标签不加载图谱；失效阅读可单独移除', async () => {
  const user = userEvent.setup();
  const second = {
    ...reading,
    documentId: documents[2].id,
    identity: documents[2].identity,
    version: documents[2].version,
    title: documents[2].title,
    openedAt: 4,
  };
  localStorage.setItem(
    'neural-garden:v1:reading',
    JSON.stringify([reading, second, { ...reading, identity: 'removed', openedAt: 3 }]),
  );
  vi.mocked(service.graph.documentConcepts).mockImplementation(async (id, identity, version) => {
    if (id === second.documentId) throw Error('one failed');
    return {
      identity,
      version,
      items: [{ id: 'retrieval', name: '知识检索', aliases: [] }],
      total: 1,
    };
  });
  app();
  await screen.findByText('部分资料暂未载入。');
  await user.click(await screen.findByRole('button', { name: '知识检索' }));
  expect(screen.getByRole('link', { name: '打开图谱' }).getAttribute('href')).toBe(
    '/graph?center=retrieval',
  );
  await user.click(screen.getByRole('button', { name: '移除记录' }));
  expect(
    JSON.parse(localStorage.getItem('neural-garden:v1:reading')!).some(
      (r: Reading) => r.identity === 'removed',
    ),
  ).toBe(false);
  expect(service.document).not.toHaveBeenCalled();
});
it('知识库卡片仅切视图，第二页、筛选和数据请求不变', async () => {
  const user = userEvent.setup();
  const { router } = app('/library?page=2');
  await screen.findByText('共 25 篇文档', { exact: false });
  const calls = vi.mocked(service.documents).mock.calls.length;
  await user.click(screen.getByRole('button', { name: '卡片' }));
  expect(router.state.location.search).toBe('?page=2');
  expect(document.querySelectorAll('.document-book-card')).toHaveLength(5);
  expect(service.documents).toHaveBeenCalledTimes(calls);
  await user.click(screen.getByRole('button', { name: '列表' }));
  expect(document.querySelectorAll('.document-row')).toHaveLength(5);
  expect(localStorage.getItem('neural-garden:v1:library-view')).toBe('"list"');
});

it('概念从完整本机历史选最近三篇有效版本，阅读区仍最多四篇', async () => {
  const validDocuments = documents.filter((d) => d.available).slice(0, 6);
  const history = validDocuments.map((d, i) => ({
    ...reading,
    documentId: d.id,
    identity: d.identity,
    title: d.title,
    version: i < 2 ? 'old-version' : d.version,
    openedAt: 100 - i,
  }));
  localStorage.setItem('neural-garden:v1:reading', JSON.stringify(history));
  app();
  await screen.findByRole('button', { name: '知识检索' });
  expect(vi.mocked(service.graph.documentConcepts).mock.calls.map((c) => c[0])).toEqual(
    validDocuments.slice(2, 5).map((d) => d.id),
  );
  expect(document.querySelectorAll('.reading-overview article')).toHaveLength(4);
});

it('首页模块迟到时不覆盖用户键盘操作后的位置', async () => {
  let resolveNotes!: (value: { items: typeof initialNotes; total: number }) => void;
  vi.mocked(service.notes).mockReturnValue(new Promise((resolve) => (resolveNotes = resolve)));
  sessionStorage.setItem(
    'neural-garden:v1:home',
    JSON.stringify({ draft: '', mode: 'search', scroll: 800, concept: '' }),
  );
  app();
  vi.mocked(window.scrollTo).mockClear();
  fireEvent.keyDown(screen.getByRole('textbox', { name: '首页关键词或问题' }), { key: 'a' });
  await act(async () => resolveNotes({ items: initialNotes, total: initialNotes.length }));
  await screen.findByRole('link', { name: initialNotes[0].title });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(window.scrollTo).not.toHaveBeenCalled();
});

it('React严格模式重挂载已消费提交不自动重发，并保留手动重试能力', async () => {
  const user = userEvent.setup();
  const router = createMemoryRouter(
    [{ element: <App />, children: [{ path: '/search', element: <SearchPage /> }] }],
    {
      initialEntries: [
        {
          pathname: '/search',
          state: { homeSubmission: { id: 'strict-submit', query: '严格模式交接', mode: 'search' } },
        },
      ],
    },
  );
  const view = render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
  const consumed = router.state.location.state;
  view.unmount();
  // Reload with a consumed handoff but no result cache: no automatic replay.
  sessionStorage.setItem(
    'neural-garden:v1:search',
    JSON.stringify({ input: '严格模式交接', scroll: 0 }),
  );
  app('/search', consumed);
  await screen.findByText('这次提交已处理，输入已保留，可点击搜索或提问重新执行。');
  expect(service.search).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(2);
});
it('首次使用场景使用独立草稿，切回保留旧草稿和笔记存储', async () => {
  const user = userEvent.setup();
  app();
  await user.type(screen.getByRole('textbox', { name: '首页关键词或问题' }), '保留原草稿');
  localStorage.setItem('neural-garden:v1:demo:notes', 'existing-notes');
  await act(async () => setScenario('home-new'));
  expect(
    (screen.getByRole('textbox', { name: '首页关键词或问题' }) as HTMLTextAreaElement).value,
  ).toBe('');
  await act(async () => setScenario('normal'));
  expect(
    (screen.getByRole('textbox', { name: '首页关键词或问题' }) as HTMLTextAreaElement).value,
  ).toBe('保留原草稿');
  expect(localStorage.getItem('neural-garden:v1:demo:notes')).toBe('existing-notes');
});

it('搜索所有状态都不读取或渲染最近阅读、笔记和宣传区，旧数据保留', async () => {
  localStorage.setItem('neural-garden:v1:reading', JSON.stringify([reading]));
  const read = vi.spyOn(localStorage, 'getItem');
  const user = userEvent.setup();
  app('/search');
  const assertQueryOnly = () => {
    expect(screen.queryByRole('region', { name: '继续阅读' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '继续阅读' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '最近笔记' })).toBeNull();
    expect(document.querySelector('.intro-grid,.page-kicker,.workspace-footer')).toBeNull();
    expect(read).not.toHaveBeenCalledWith('neural-garden:v1:reading');
  };
  expect(screen.getByRole('heading', { level: 1, name: '搜索与提问' })).toBeTruthy();
  assertQueryOnly();
  await user.click(screen.getByRole('button', { name: /如何构建个人知识库/ }));
  expect(service.search).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  assertQueryOnly();
  vi.mocked(service.search).mockImplementationOnce(() => new Promise(() => {}));
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('button', { name: '停止等待' });
  assertQueryOnly();
  await user.click(screen.getByRole('button', { name: '停止等待' }));
  vi.mocked(service.search).mockRejectedValueOnce(Error('网络失败'));
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByText('网络失败');
  assertQueryOnly();
  await user.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(JSON.parse(localStorage.getItem('neural-garden:v1:reading')!)).toEqual([reading]);
});

it('搜索保持双模式结果与所属查询，切换和新请求清除旧证据，关闭恢复焦点', async () => {
  const user = userEvent.setup();
  app('/search');
  const input = screen.getByRole('textbox', { name: '输入关键词或问题' });
  await user.type(input, '旧查询{Enter}');
  await screen.findByText('查找内容：旧查询');
  const evidence = screen.getByRole('button', { name: '查看证据' });
  await user.click(evidence);
  await screen.findByRole('dialog', { name: '参考来源' });
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(evidence);
  await user.clear(input);
  await user.type(input, '新草稿');
  expect(screen.getByText('查找内容：旧查询')).toBeTruthy();
  expect(service.search).toHaveBeenCalledTimes(1);
  await user.click(evidence);
  await user.click(screen.getByRole('button', { name: '问知识库' }));
  expect(screen.queryByRole('dialog', { name: '参考来源' })).toBeNull();
  expect(service.answer).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '提问' }));
  await screen.findByText('演示回答');
  await user.click(screen.getByRole('button', { name: '引用 1' }));
  await screen.findByRole('dialog', { name: '参考来源' });
  await user.click(screen.getByRole('button', { name: '提问' }));
  expect(screen.queryByRole('dialog', { name: '参考来源' })).toBeNull();
  await screen.findByText('演示回答');
  await user.click(screen.getByRole('button', { name: '找资料' }));
  expect(screen.getByText('查找内容：旧查询')).toBeTruthy();
  expect(service.search).toHaveBeenCalledTimes(1);
});

it('搜索多行与输入法规则保留，零结果和证据不足分别展示', async () => {
  const user = userEvent.setup();
  app('/search');
  const input = screen.getByRole('textbox', { name: '输入关键词或问题' });
  expect(input.tagName).toBe('TEXTAREA');
  expect(input.getAttribute('rows')).toBe('2');
  await user.type(input, '第一行{Shift>}{Enter}{/Shift}第二行');
  expect((input as HTMLTextAreaElement).value).toBe('第一行\n第二行');
  fireEvent.keyDown(input, { key: 'Enter', keyCode: 229, isComposing: true });
  expect(service.search).not.toHaveBeenCalled();
  vi.mocked(service.search).mockResolvedValueOnce([]);
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '没有找到相关资料' });
  vi.mocked(service.search).mockRejectedValueOnce(Error('连接中断'));
  await user.click(screen.getByRole('button', { name: '搜索' }));
  await screen.findByText('连接中断');
  expect(screen.queryByRole('heading', { name: '没有找到相关资料' })).toBeNull();
  vi.mocked(service.answer).mockResolvedValueOnce({
    status: 'insufficient_evidence',
    claims: [],
    sources: [sources[0]],
  });
  await user.click(screen.getByRole('button', { name: '问知识库' }));
  await user.click(screen.getByRole('button', { name: '提问' }));
  await screen.findByRole('heading', { name: '现有资料不足以回答这个问题' });
  expect(screen.getByRole('button', { name: /用这个问题找资料/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: new RegExp(sources[0].title) })).toBeTruthy();
});

it('首页阅读返回首页，搜索阅读返回独立搜索且保留查询结果', async () => {
  localStorage.setItem('neural-garden:v1:reading', JSON.stringify([reading]));
  const user = userEvent.setup();
  const { router } = app();
  await user.click(await screen.findByRole('link', { name: '继续阅读' }));
  await screen.findByRole('heading', { level: 1, name: documents[0].title });
  expect(router.state.location.state.from).toBe('/');
  await user.click(screen.getByRole('button', { name: '返回' }));
  await screen.findByRole('heading', { level: 1, name: '我的知识空间' });
  await user.type(screen.getByRole('textbox', { name: '首页关键词或问题' }), '原文核查{Enter}');
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  await user.click(screen.getByRole('button', { name: sources[0].title }));
  await screen.findByRole('heading', { level: 1, name: sources[0].title });
  expect(router.state.location.state.from).toBe('/search');
  await user.click(screen.getByRole('button', { name: '返回' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(screen.getByText('查找内容：原文核查')).toBeTruthy();
  expect(service.search).toHaveBeenCalledTimes(1);
});
