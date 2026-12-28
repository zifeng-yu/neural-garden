// @vitest-environment jsdom
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { appRoutes } from '../routes';
import { capabilities } from '../capabilities';
import { service, setScenario } from '../services';
import { documents, sources } from '../services/fixtures';
import { concepts } from '../services/graph-fixtures';
import { availableScenarios } from '../services/scenarios';
import { readings, saveReading } from '../lib/storage';
import { v5Environment } from './v5-helpers';
import type { Reading } from '../types';

const reading: Reading = {
  documentId: documents[0].id,
  identity: documents[0].identity,
  version: documents[0].version,
  title: documents[0].title,
  anchor: '',
  offset: 0,
  openedAt: 1,
};
function workspace(path = '/', state?: unknown) {
  const router = createMemoryRouter(appRoutes, {
    initialEntries: [
      {
        pathname: path.split(/[?#]/)[0],
        search: path.includes('?') ? '?' + path.split('?')[1].split('#')[0] : '',
        hash: path.includes('#') ? '#' + path.split('#')[1] : '',
        state,
      },
    ],
  });
  const view = render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  return { router, view };
}
function expectNoNotes() {
  for (const method of [service.notes, service.note, service.saveNote, service.deleteNote])
    expect(method).not.toHaveBeenCalled();
  expect(document.querySelector('a[href^="/notes"]')).toBeNull();
  expect(screen.queryByRole('heading', { name: '最近笔记' })).toBeNull();
  expect(screen.queryByRole('button', { name: /写笔记|保存笔记|新建笔记/ })).toBeNull();
  expect(screen.queryByLabelText('本文笔记列表')).toBeNull();
  expect(document.querySelector('#note-body')).toBeNull();
}
beforeEach(() => {
  v5Environment();
  setScenario('normal');
  for (const method of ['notes', 'note', 'saveNote', 'deleteNote'] as const)
    vi.spyOn(service, method).mockImplementation(() => {
      throw Error('V5 不得调用笔记服务');
    });
  vi.spyOn(service, 'documents').mockImplementation(async (o) => ({
    items: documents.filter((d) => !o.ids || o.ids.includes(d.id)).slice(0, o.pageSize),
    total: documents.length,
  }));
  vi.spyOn(service, 'document').mockImplementation(async (id) =>
    structuredClone(documents.find((d) => d.id === id)!),
  );
  vi.spyOn(service, 'chunk').mockImplementation(async (source) => structuredClone(source));
  vi.spyOn(service, 'asset').mockResolvedValue('/demo-cycle.svg');
  vi.spyOn(service, 'search').mockResolvedValue([{ ...sources[0], summary: '摘要', rank: 1 }]);
  vi.spyOn(service, 'answer').mockResolvedValue({
    status: 'ok',
    claims: [{ text: '回答', source_ids: [sources[0].id] }],
    sources: [sources[0]],
  });
  vi.spyOn(service.graph, 'documentConcepts').mockImplementation(
    async (_id, identity, version) => ({
      identity,
      version,
      items: concepts.slice(0, 3),
      total: 3,
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  '/notes',
  '/notes/new',
  '/notes/welcome-note',
  '/notes/missing',
  '/notes/deeper/path?name=old&page=3#editor',
])('旧地址 %s 在业务挂载前 replace 回纯首页，一次提示且无笔记调用', async (path) => {
  const { router, view } = workspace(path);
  await screen.findByRole('heading', { name: '我的知识空间', level: 1 });
  await waitFor(() => expect(router.state.location.state).toBeNull());
  expect(router.state.location).toMatchObject({ pathname: '/', search: '', hash: '' });
  expect(router.state.historyAction).toBe('REPLACE');
  expect(screen.getAllByText('此功能在当前版本暂未开放')).toHaveLength(1);
  expectNoNotes();
  view.unmount();
  await act(async () => {
    workspace('/');
  });
  expect(screen.queryByText('此功能在当前版本暂未开放')).toBeNull();
  expectNoNotes();
});

it('后退及前进遇到旧笔记地址仍拦截，不出现重定向循环', async () => {
  const router = createMemoryRouter(appRoutes, {
    initialEntries: ['/notes/new?draft=x#body', '/library'],
    initialIndex: 1,
  });
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  await screen.findByRole('heading', { name: '知识库', level: 1 });
  await act(() => router.navigate(-1));
  await screen.findByRole('heading', { name: '我的知识空间', level: 1 });
  expect(router.state.location.pathname).toBe('/');
  await act(() => router.navigate(1));
  await screen.findByRole('heading', { name: '知识库', level: 1 });
  await act(() => router.navigate(-1));
  await screen.findByRole('heading', { name: '我的知识空间', level: 1 });
  expect(screen.queryByText('此功能在当前版本暂未开放')).toBeNull();
  expectNoNotes();
});

it('集中配置不可由 URL、偏好或场景开启；桌面及移动导航和设置无笔记操作', async () => {
  expect(capabilities.notes).toBe(false);
  expect(Object.isFrozen(capabilities)).toBe(true);
  localStorage.setItem('neural-garden:capabilities', '{"notes":true}');
  const user = userEvent.setup();
  const { router } = workspace('/?notes=true');
  await user.click(screen.getByRole('button', { name: '打开导航' }));
  expect(document.querySelectorAll('nav[aria-label="主导航"]')).toHaveLength(2);
  expectNoNotes();
  await user.click(screen.getByRole('button', { name: '关闭工作空间' }));
  await user.click(screen.getByRole('button', { name: '打开演示场景' }));
  expect(availableScenarios.map(([id]) => id)).not.toEqual(
    expect.arrayContaining([
      'save-failure',
      'conflict',
      'many-notes',
      'home-notes',
      'home-notes-failure',
    ]),
  );
  expect(
    screen.queryByRole('option', { name: /独立笔记|笔记保存|笔记编辑|只有笔记|笔记加载/ }),
  ).toBeNull();
  await user.click(screen.getByRole('button', { name: '关闭场景切换' }));
  await act(() => router.navigate('/settings'));
  expect(screen.getByText('原文阅读的默认字号。')).toBeTruthy();
  expectNoNotes();
});

it('设置字号立即改变预览和原文，与工具栏同步，重新挂载后恢复已保存的16px', async () => {
  const user = userEvent.setup();
  const { router, view } = workspace('/settings');
  await user.click(screen.getByRole('button', { name: '16px' }));
  const preview = screen.getByRole('group', { name: '原文阅读字号预览' });
  expect(preview.querySelector('p')?.style.fontSize).toBe('16px');
  expect(screen.getByRole('button', { name: '16px' }).getAttribute('aria-pressed')).toBe('true');
  expect(localStorage.getItem('neural-garden:v1:font')).toBe('16');
  await act(async () => {
    await router.navigate('/documents/knowledge-garden');
  });
  await screen.findByRole('heading', { name: reading.title, level: 1 });
  expect((document.querySelector('.article') as HTMLElement).style.fontSize).toBe('16px');
  await user.click(screen.getByRole('button', { name: '字号 16，切换到 18' }));
  expect((document.querySelector('.article') as HTMLElement).style.fontSize).toBe('18px');
  await act(async () => {
    await router.navigate('/settings');
  });
  expect(
    screen.getByRole('group', { name: '原文阅读字号预览' }).querySelector('p')?.style.fontSize,
  ).toBe('18px');
  await user.click(screen.getByRole('button', { name: '16px' }));
  view.unmount();
  await act(async () => {
    workspace('/documents/knowledge-garden');
  });
  await screen.findByRole('heading', { name: reading.title, level: 1 });
  expect((document.querySelector('.article') as HTMLElement).style.fontSize).toBe('16px');
  expectNoNotes();
});

it('字号偏好保存失败时仍即时生效并明确提示', async () => {
  const user = userEvent.setup();
  workspace('/settings');
  vi.mocked(localStorage.setItem).mockImplementation(() => {
    throw Error('storage unavailable');
  });
  await user.click(screen.getByRole('button', { name: '16px' }));
  expect(
    screen.getByRole('group', { name: '原文阅读字号预览' }).querySelector('p')?.style.fontSize,
  ).toBe('16px');
  expect(screen.getByText('当前环境无法保存字号偏好，本次设置仍已生效。')).toBeTruthy();
  expect(localStorage.getItem('neural-garden:v1:font')).toBeNull();
  expectNoNotes();
});

it('旧笔记、快照、草稿、幂等记录原样保留；首页没有读取及初始化依赖', async () => {
  const keys = [
    'demo:notes',
    'demo:notes:many',
    'demo:notes:home-long',
    'note-drafts',
    'demo:note-requests',
  ];
  const snapshot = JSON.stringify({
    title: '已有数据',
    body: '原正文',
    source: sources[0],
    version: 3,
  });
  keys.forEach((key) => localStorage.setItem('neural-garden:v1:' + key, snapshot));
  sessionStorage.setItem(
    'neural-garden:v1:home',
    JSON.stringify({ draft: '保留查询', scroll: 420, concept: '' }),
  );
  saveReading(reading);
  workspace();
  await screen.findByRole('button', { name: '知识检索' });
  await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 420));
  expect(
    (screen.getByRole('textbox', { name: '首页关键词或问题' }) as HTMLInputElement).value,
  ).toBe('保留查询');
  keys.forEach((key) => expect(localStorage.getItem('neural-garden:v1:' + key)).toBe(snapshot));
  expect(readings()).toEqual([reading]);
  expectNoNotes();
});

it.each(['404', '500', 'never'])(
  '笔记服务 %s 时首页、阅读器、重试、场景切换及返回均不依赖笔记',
  async (failure) => {
    vi.mocked(service.notes).mockImplementation(() =>
      failure === 'never' ? new Promise(() => {}) : Promise.reject(Error(failure)),
    );
    saveReading(reading);
    const user = userEvent.setup();
    const { router } = workspace();
    await screen.findByRole('button', { name: '知识检索' });
    await user.click(screen.getAllByRole('link', { name: '继续阅读' })[0]);
    await screen.findByRole('heading', { name: reading.title, level: 1 });
    expectNoNotes();
    vi.mocked(service.document).mockRejectedValueOnce(Error('原文读取失败'));
    await act(async () => setScenario('updated'));
    await screen.findByText('原文读取失败');
    await user.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByRole('heading', { name: reading.title, level: 1 });
    await user.click(screen.getByRole('button', { name: '返回' }));
    await screen.findByRole('heading', { name: '我的知识空间', level: 1 });
    expect(router.state.location.pathname).toBe('/');
    expectNoNotes();
  },
);

it('旧笔记面板状态被忽略；来源抽屉 Esc 恢复焦点，相关概念与查找可用', async () => {
  const user = userEvent.setup();
  workspace('/documents/knowledge-garden', {
    panel: 'note',
    showNote: true,
    noteId: 'welcome-note',
    source: sources[0],
  });
  await screen.findByRole('heading', { name: reading.title, level: 1 });
  expect(document.querySelector('.reader-page.has-panel')).toBeNull();
  const trigger = screen.getByRole('button', { name: '查看来源' });
  await user.click(trigger);
  await screen.findByRole('dialog', { name: '来源' });
  await user.keyboard('{Escape}');
  expect(document.activeElement).toBe(trigger);
  await user.click(screen.getByRole('button', { name: '相关概念' }));
  await screen.findByRole('dialog', { name: '相关概念' });
  await screen.findByRole('button', { name: /知识检索.*探索图谱/ });
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: '文内查找' }));
  await user.type(screen.getByRole('textbox', { name: '文内查找文字' }), '知识');
  await waitFor(() => expect(document.querySelector('mark')).toBeTruthy());
  expectNoNotes();
});

it('默认路径保留首页单次交接、问答引用和原文返回', async () => {
  const user = userEvent.setup();
  workspace();
  await user.type(screen.getByRole('textbox', { name: '首页关键词或问题' }), '知识检索');
  await user.dblClick(screen.getByRole('button', { name: '搜索' }));
  await screen.findByRole('heading', { name: '返回 1 个相关片段' });
  expect(service.search).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: '问知识库' }));
  await user.click(screen.getByRole('button', { name: '提问' }));
  await screen.findByText('回答');
  await user.click(screen.getByRole('button', { name: /引用 1/ }));
  await screen.findByRole('dialog', { name: '参考来源' });
  await user.click(screen.getByRole('button', { name: '打开全文' }));
  await screen.findByRole('heading', { name: reading.title, level: 1 });
  expect(document.querySelector('.located')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: '关闭来源' }));
  await user.click(screen.getByRole('button', { name: '返回' }));
  await screen.findByText('回答');
  expectNoNotes();
});

it('仅有历史笔记时按无阅读记录引导；空库可刷新，元数据错误不会误报为空库', async () => {
  localStorage.setItem('neural-garden:v1:demo:notes', '[{"title":"仅有的历史笔记"}]');
  const user = userEvent.setup();
  workspace();
  await screen.findByRole('heading', { name: '从知识库开始阅读' });
  expect(screen.queryByText('仅有的历史笔记')).toBeNull();
  await user.click(screen.getByRole('button', { name: '打开演示场景' }));
  vi.mocked(service.documents).mockResolvedValue({ items: [], total: 0 });
  await user.selectOptions(screen.getByRole('combobox', { name: '选择演示场景' }), 'home-empty');
  await user.click(await screen.findByRole('button', { name: '刷新知识库' }));
  vi.mocked(service.documents).mockRejectedValue(Error('断网'));
  await act(async () => setScenario('network'));
  await screen.findByText('资料列表暂未载入，请重试。');
  expect(
    screen.queryByText('知识库还是空的。通过已有导入流程添加资料后，就可以开始检索和阅读。'),
  ).toBeNull();
  vi.mocked(service.documents).mockResolvedValue({ items: documents, total: documents.length });
  await user.click(screen.getByRole('button', { name: '重试资料列表' }));
  await waitFor(() => expect(screen.queryByText('资料列表暂未载入，请重试。')).toBeNull());
  expectNoNotes();
});

it('概念失败独立重试，不影响阅读和快捷搜索，不渲染笔记失败或占位', async () => {
  saveReading(reading);
  vi.mocked(service.graph.documentConcepts).mockRejectedValue(Error('概念失败'));
  const user = userEvent.setup();
  workspace();
  await screen.findByText('最近资料的概念暂未载入。');
  expect(screen.getByRole('link', { name: '继续阅读' })).toBeTruthy();
  expect(screen.getByRole('textbox', { name: '首页关键词或问题' })).toBeTruthy();
  vi.mocked(service.graph.documentConcepts).mockResolvedValue({
    identity: reading.identity,
    version: reading.version,
    items: concepts.slice(0, 1),
    total: 1,
  });
  await user.click(screen.getByRole('button', { name: '重试概念' }));
  await screen.findByRole('button', { name: '知识检索' });
  expectNoNotes();
});

it.each(['identity', 'version'])('默认阅读器保留 %s 变化保护，不读取笔记', async (change) => {
  const value = {
    ...documents[0],
    ...(change === 'identity' ? { identity: 'reused-id-identity' } : { version: 'new-version' }),
  };
  vi.mocked(service.document).mockResolvedValue(value);
  vi.mocked(service.chunk).mockResolvedValue({
    ...sources[0],
    identity: value.identity,
    version: value.version,
  });
  workspace('/documents/knowledge-garden', { source: sources[0], panel: 'note' });
  if (change === 'identity') {
    await screen.findByRole('heading', { name: '来源已失效' });
    expect(document.querySelector('.article')).toBeNull();
    expect(screen.queryByRole('button', { name: '查看当前文档' })).toBeNull();
  } else {
    await screen.findByText('文档已更新，原引用位置可能发生变化。');
    expect(document.querySelector('.article')).toBeTruthy();
    expect(document.querySelector('.located')).toBeNull();
  }
  expectNoNotes();
});
