// @vitest-environment jsdom
// Retained V1–V4 feature tests explicitly opt in; product/default V5 tests never override it.
import { transferableAbortController } from 'node:util';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { useGraphRead } from '../lib/useGraphRead';
import { App } from '../App';
import { GraphPage } from '../pages/Graph';
import { GraphCanvas } from '../components/GraphCanvas';
import { ReaderPage } from '../pages/Reader';
import { service } from '../services';
import {
  concepts,
  relations,
  extraConcepts,
  extraRelations,
  evidenceFor,
} from '../services/graph-fixtures';
import { documents } from '../services/fixtures';
import { boundNeighborhood, mergeEvidence, initialPositions, relationGroups } from '../lib/graph';
import type { Neighborhood } from '../graph-types';
function graph(center = 'retrieval'): Neighborhood {
  return boundNeighborhood({ center, nodes: concepts, relations, version: 'v2', truncated: false });
}
function app(path = '/graph?center=retrieval') {
  const router = createMemoryRouter(
    [
      {
        element: <App />,
        children: [
          { path: '/graph', element: <GraphPage /> },
          { path: '/documents/:id', element: <ReaderPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
vi.mock('../capabilities', () => ({ capabilities: Object.freeze({ notes: true }) }));

beforeEach(() => {
  const native = transferableAbortController();
  vi.stubGlobal('AbortController', native.constructor);
  vi.stubGlobal('AbortSignal', native.signal.constructor);
  const storage = () => {
    const data = new Map<string, string>([['neural-garden:v1:graph-session', '[]']]);
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => data.set(k, v),
      removeItem: (k: string) => data.delete(k),
    };
  };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('1440'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 0),
  );
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  vi.spyOn(service.graph, 'neighborhood').mockImplementation(async (id) => graph(id));
  vi.spyOn(service.graph, 'concepts').mockResolvedValue({
    items: [concepts[0]],
    hasMore: false,
    empty: false,
  });
  vi.spyOn(service.graph, 'overview').mockResolvedValue({
    items: [
      {
        id: 'demo-group',
        name: '知识检索 · 语义检索 · 原文核查',
        conceptCount: concepts.length,
        relationCount: relations.length,
        documentCount: 15,
        isolated: false,
        representatives: concepts.slice(0, 3),
      },
    ],
    total: 1,
    conceptCount: concepts.length,
    relationCount: relations.length,
    documentCount: 15,
    isolatedCount: 0,
    version: 'v2',
  });
  vi.spyOn(service.graph, 'groupConcepts').mockImplementation(async (id, name, page) => {
    const items = concepts.filter(
      (c) => !name || c.name.includes(name) || c.aliases.some((a) => a.includes(name)),
    );
    return {
      groupId: id,
      name: '知识检索 · 语义检索 · 原文核查',
      items: items.slice((page - 1) * 20, page * 20),
      total: items.length,
      conceptCount: concepts.length,
      relationCount: relations.length,
      documentCount: 15,
      version: 'v2',
    };
  });
  vi.spyOn(service.graph, 'conceptDocuments').mockResolvedValue({ items: [], total: 0 });
  vi.spyOn(service.graph, 'evidence').mockImplementation(async (id) => ({
    relationId: id,
    state: 'available',
    items: mergeEvidence(evidenceFor(id), id).slice(0, 5),
    total: 8,
  }));
  vi.spyOn(service.graph, 'documentConcepts').mockResolvedValue({
    identity: documents[0].identity,
    version: documents[0].version,
    items: concepts.slice(0, 3),
    total: 3,
  });
  vi.spyOn(service, 'document').mockImplementation(async (id) =>
    structuredClone(documents.find((d) => d.id === id)!),
  );
  vi.spyOn(service, 'chunk').mockImplementation(async (s) => structuredClone(s));
  vi.spyOn(service, 'asset').mockResolvedValue('/demo-cycle.svg');
  vi.spyOn(service, 'notes').mockResolvedValue({ items: [], total: 0 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('初始展示分组预览，不请求全库连线；候选需显式选择', async () => {
  const user = userEvent.setup();
  const router = app('/graph');
  await screen.findByRole('heading', { name: '知识的连接，分组看更清楚' });
  expect(service.graph.overview).toHaveBeenCalledWith(1, expect.anything());
  expect(service.graph.neighborhood).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '查找' }));
  expect(screen.getByText('请输入 1～100 个字符的概念名称或别名。')).toBeTruthy();
  await user.type(screen.getByRole('textbox', { name: '查找概念或别名' }), 'Retrieval{Enter}');
  const choice = await screen.findByRole('button', { name: /知识检索.*关联文章/ });
  expect(service.graph.neighborhood).not.toHaveBeenCalled();
  await user.click(choice);
  await screen.findByText('中心：知识检索');
  expect(router.state.location.search).toBe('?center=retrieval');
});
it('全局分组可以筛选概念、进入局部，再返回全局和原概念群', async () => {
  const user = userEvent.setup();
  const router = app('/graph?view=overview');
  await user.click(await screen.findByRole('button', { name: '查看这个概念群' }));
  await screen.findByRole('region', { name: '概念群浏览' });
  expect(router.state.location.search).toContain('group=demo-group');
  await user.type(screen.getByRole('textbox', { name: '在此概念群中查找' }), '向量');
  await user.click(screen.getByRole('button', { name: '筛选' }));
  const concept = await screen.findByRole('button', { name: /语义检索.*篇文章/ });
  expect(service.graph.groupConcepts).toHaveBeenLastCalledWith(
    'demo-group',
    '向量',
    1,
    expect.anything(),
  );
  await user.click(concept);
  await screen.findByText('中心：语义检索');
  await user.click(screen.getByRole('button', { name: '全局预览' }));
  await screen.findByRole('heading', { name: '知识的连接，分组看更清楚' });
  expect(screen.queryByLabelText('一跳概念图，完整键盘操作请使用关系列表')).toBeNull();
  await act(() => router.navigate(-2));
  await screen.findByRole('button', { name: /语义检索.*篇文章/ });
  expect(
    (screen.getByRole('textbox', { name: '在此概念群中查找' }) as HTMLInputElement).value,
  ).toBe('向量');
});
it('全局预览失败可重试；概念群失效仍可返回全局', async () => {
  const user = userEvent.setup();
  vi.mocked(service.graph.overview).mockRejectedValueOnce(Error('预览暂不可用'));
  const router = app('/graph?view=overview');
  await screen.findByText('预览暂不可用');
  await user.click(screen.getByRole('button', { name: '重试' }));
  await screen.findByRole('button', { name: '查看这个概念群' });
  vi.mocked(service.graph.groupConcepts).mockRejectedValueOnce(Error('概念群已变化'));
  await act(() => router.navigate('/graph?view=overview&group=removed'));
  await screen.findByText('概念群已变化');
  await user.click(screen.getByRole('button', { name: '返回全局预览' }));
  await screen.findByRole('heading', { name: '知识的连接，分组看更清楚' });
});
it('选择节点不切换中心，显式切换后上一中心恢复筛选、视图和画布', async () => {
  const user = userEvent.setup();
  const router = app();
  await screen.findByText('中心：知识检索');
  await user.selectOptions(screen.getByRole('combobox', { name: '关系类型' }), '检索方法');
  await user.click(screen.getByRole('button', { name: '放大图谱' }));
  await user.click(screen.getByRole('button', { name: '语义检索' }));
  const panel = await screen.findByRole('complementary', { name: '概念详情' });
  expect(router.state.location.search).toBe('?center=retrieval');
  await user.click(within(panel).getByRole('button', { name: '以此为中心' }));
  await screen.findByText('中心：语义检索');
  await user.click(await screen.findByRole('button', { name: '上一中心' }));
  await screen.findByText('中心：知识检索');
  expect((screen.getByRole('combobox', { name: '关系类型' }) as HTMLSelectElement).value).toBe(
    '检索方法',
  );
  expect(screen.getByText('120%')).toBeTruthy();
});
it('迟到中心不会覆盖新选择，失败保留旧图和路由', async () => {
  const user = userEvent.setup();
  let finish: (v: Neighborhood) => void = () => {};
  vi.mocked(service.graph.neighborhood).mockImplementation((id) =>
    id === 'semantic'
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : id === 'garden'
        ? Promise.reject(new Error('加载失败'))
        : Promise.resolve(graph(id)),
  );
  const router = app();
  await screen.findByText('中心：知识检索');
  await act(() => router.navigate('/graph?center=semantic'));
  await act(() => router.navigate('/graph?center=keyword'));
  await screen.findByText('中心：关键词检索');
  await act(async () => finish(graph('semantic')));
  expect(screen.queryByText('中心：语义检索')).toBeNull();
  await act(() => router.navigate('/graph?center=garden'));
  await screen.findByText('加载失败');
  expect(screen.getByText('中心：关键词检索')).toBeTruthy();
  expect(router.state.location.search).toBe('?center=keyword');
});
it('具体关系证据与阅读上下文对应，返回恢复选中关系', async () => {
  const user = userEvent.setup();
  const router = app('/graph?center=retrieval&relation=r-check');
  const panel = await screen.findByRole('complementary', { name: '关系详情' });
  await within(panel).findAllByRole('button', { name: '打开原文' });
  await user.click(screen.getByRole('button', { name: '放大图谱' }));
  await user.selectOptions(screen.getByRole('combobox', { name: '关系类型' }), '阅读实践');
  await user.click(within(panel).getAllByRole('button', { name: '打开原文' })[0]);
  await screen.findByRole('heading', { level: 1, name: '语义检索与关键词检索' });
  expect(router.state.location.state.source.documentId).toBe('retrieval');
  expect(router.state.location.state.graphReturn.state.selected.id).toBe('r-check');
  expect(screen.getByRole('button', { name: '返回图谱' })).toBeTruthy();
  await act(() => router.navigate(-1));
  await screen.findByRole('complementary', { name: '关系详情' });
  expect(screen.getByText('120%')).toBeTruthy();
  expect((screen.getByRole('combobox', { name: '关系类型' }) as HTMLSelectElement).value).toBe(
    '阅读实践',
  );
  expect(router.state.location.search).toBe('?center=retrieval&relation=r-check');
});
it('关系深链接不属于子图时保留中心，清除错误选中', async () => {
  const router = app('/graph?center=retrieval&relation=other');
  await screen.findByText('这条关系已不可用，已保留当前中心。');
  expect(router.state.location.search).toBe('?center=retrieval');
  expect(screen.queryByRole('complementary', { name: '关系详情' })).toBeNull();
});
it('图谱证据身份不符时不能打开复用 ID 的全文，返回仍恢复具体关系', async () => {
  const user = userEvent.setup();
  vi.mocked(service.document).mockImplementation(async (id) => ({
    ...documents.find((d) => d.id === id)!,
    identity: 'replacement-identity',
  }));
  const router = app('/graph?center=retrieval&relation=r-check');
  const panel = await screen.findByRole('complementary', { name: '关系详情' });
  await user.click((await within(panel).findAllByRole('button', { name: '打开原文' }))[0]);
  await screen.findByRole('heading', { name: '来源已失效' });
  expect(document.querySelector('.article')).toBeNull();
  expect(router.state.location.state.source.identity).not.toBe('replacement-identity');
  expect(router.state.location.state.graphReturn.state.selected.id).toBe('r-check');
  await user.click(screen.getByRole('button', { name: '返回图谱' }));
  await screen.findByRole('complementary', { name: '关系详情' });
  expect(router.state.location.search).toBe('?center=retrieval&relation=r-check');
});
it('笔记未保存切到概念面板受保护，继续编辑保留输入，放弃后可进图谱', async () => {
  const user = userEvent.setup();
  const router = app('/documents/knowledge-garden');
  await screen.findByRole('heading', { level: 1, name: documents[0].title });
  await user.click(screen.getByRole('button', { name: '写笔记' }));
  await user.type(screen.getByRole('textbox', { name: '内容' }), '不能丢失的本地输入');
  await user.click(screen.getByRole('button', { name: '相关概念' }));
  const confirm = await screen.findByRole('dialog', { name: '笔记尚未保存' });
  await user.click(within(confirm).getByRole('button', { name: '继续编辑' }));
  expect((screen.getByRole('textbox', { name: '内容' }) as HTMLTextAreaElement).value).toBe(
    '不能丢失的本地输入',
  );
  await user.click(screen.getByRole('button', { name: '相关概念' }));
  await user.click(screen.getByRole('button', { name: '放弃修改' }));
  const panel = await screen.findByRole('complementary', { name: '相关概念' });
  await user.click(await within(panel).findByRole('button', { name: /知识检索.*探索图谱/ }));
  await screen.findByText('中心：知识检索');
  expect(router.state.location.state.articleOrigin.identity).toBe(documents[0].identity);
  expect(screen.getByRole('link', { name: '← 返回原文章' })).toBeTruthy();
});

it('详情迟到响应不覆盖新选中，10秒提示、30秒停止不影响旧数据', async () => {
  let oldResolve: (v: string) => void = () => {};
  const load = vi.fn((key: string) =>
    key === 'old'
      ? new Promise<string>((r) => {
          oldResolve = r;
        })
      : Promise.resolve('新的详情'),
  );
  const { result, rerender } = renderHook(({ key }) => useGraphRead(() => load(key), key), {
    initialProps: { key: 'old' },
  });
  rerender({ key: 'new' });
  await waitFor(() => expect(result.current.data).toBe('新的详情'));
  await act(async () => oldResolve('旧的详情'));
  expect(result.current.data).toBe('新的详情');
  vi.useFakeTimers();
  rerender({ key: 'old' });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10000);
  });
  expect(result.current.slow).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20000);
  });
  expect(result.current.error).toContain('30 秒');
  expect(result.current.loading).toBe(false);
  await act(async () => oldResolve('过期结果'));
  expect(result.current.data).toBeUndefined();
  vi.useRealTimers();
});

it('显式中心链接优先于旧会话的中心', async () => {
  sessionStorage.setItem(
    'neural-garden:v1:graph-session',
    JSON.stringify([
      {
        key: 'old',
        value: {
          center: 'semantic',
          view: 'list',
          filter: 'all',
          positions: {},
          viewport: { x: 0, y: 0, zoom: 1 },
        },
      },
    ]),
  );
  const router = app('/graph?center=retrieval');
  await screen.findByText('中心：知识检索');
  expect(router.state.location.search).toBe('?center=retrieval');
  expect(service.graph.neighborhood).toHaveBeenCalledWith('retrieval', expect.anything());
});
it('加载新中心时重新选择当前中心，会取消旧请求并保留当前图', async () => {
  const user = userEvent.setup();
  let finish: (value: Neighborhood) => void = () => {};
  vi.mocked(service.graph.neighborhood).mockImplementation((id) =>
    id === 'semantic'
      ? new Promise((r) => {
          finish = r;
        })
      : Promise.resolve(graph(id)),
  );
  const router = app();
  await screen.findByText('中心：知识检索');
  await act(() => router.navigate('/graph?center=semantic'));
  await user.type(screen.getByRole('textbox', { name: '查找概念或别名' }), '知识检索{Enter}');
  await user.click(await screen.findByRole('button', { name: /知识检索.*关联文章/ }));
  await act(async () => finish(graph('semantic')));
  expect(router.state.location.search).toBe('?center=retrieval');
  expect(screen.getByText('中心：知识检索')).toBeTruthy();
  expect(screen.queryByText('中心：语义检索')).toBeNull();
});

it('密集图隐藏常驻标签仍可通过键盘选择完整多关系，不改变数据和方向', async () => {
  const user = userEvent.setup();
  const data = boundNeighborhood({
    center: 'retrieval',
    nodes: [...concepts, ...extraConcepts],
    relations: [...relations, ...extraRelations],
    version: 'dense',
    truncated: false,
  });
  const group = relationGroups(data.relations).find((g) => g.length > 1)!;
  const onGroup = vi.fn();
  const state = {
    center: data.center,
    graphVersion: data.version,
    filter: 'all',
    view: 'graph' as const,
    positions: initialPositions(data.nodes, data.center),
    viewport: { x: 0, y: 0, zoom: 1 },
  };
  const props = {
    graph: data,
    state,
    onGroup,
    onChange: vi.fn(),
    onConcept: vi.fn(),
    onClear: vi.fn(),
  };
  const view = render(<GraphCanvas {...props} />);
  const target = screen.getAllByRole('button', { name: `${group.length} 条关系，点击选择` })[0];
  act(() => target.focus());
  await user.keyboard('{Enter}');
  expect(onGroup).toHaveBeenCalledWith(group);
  view.rerender(
    <GraphCanvas
      {...props}
      state={{ ...state, selected: { kind: 'relation', id: group[0].id } }}
    />,
  );
  expect(document.querySelectorAll('.graph-edge.label-selected')).toHaveLength(1);
  expect(data.nodes).toHaveLength(30);
  expect(data.relations).toHaveLength(60);
  expect(document.querySelectorAll('.edge-label')).toHaveLength(
    relationGroups(data.relations).length,
  );
});
