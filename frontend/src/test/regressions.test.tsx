// @vitest-environment jsdom
// Retained V1–V4 feature tests explicitly opt in; product/default V5 tests never override it.
import { transferableAbortController } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { App } from '../App';
import { ReaderPage } from '../pages/Reader';
import { NotesPage } from '../pages/Notes';
import { SearchPage } from '../pages/Search';
import { NoteEditor } from '../components/NoteEditor';
import { documents, largeListNotes, sources } from '../services/fixtures';
import { service, getScenario, setScenario, ServiceError } from '../services';
import { noteMatchesDocument } from '../lib/notes';
import type { Note, NoteInput, SearchResult } from '../types';

const garden = documents[0];
let records: Note[] = [];
vi.mock('../capabilities', () => ({ capabilities: Object.freeze({ notes: true }) }));

beforeEach(() => {
  // React Router uses Node's Request in jsdom; its signal must come from the same realm.
  const nativeController = transferableAbortController();
  vi.stubGlobal('AbortController', nativeController.constructor);
  vi.stubGlobal('AbortSignal', nativeController.signal.constructor);
  const storage = () => {
    const data = new Map<string, string>();
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, String(value)),
      removeItem: (key: string) => data.delete(key),
      clear: () => data.clear(),
    };
  };
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  setScenario('normal');
  records = structuredClone(largeListNotes);
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('1440'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
  vi.stubGlobal(
    'scrollTo',
    vi.fn((_x: number, y: number) => {
      Object.defineProperty(window, 'scrollY', { value: y, writable: true, configurable: true });
      window.dispatchEvent(new Event('scroll'));
    }),
  );
  Object.defineProperty(window, 'scrollY', { value: 0, writable: true, configurable: true });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    setTimeout(() => callback(performance.now()), 0),
  );
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(service, 'document').mockImplementation(async (id) =>
    structuredClone(documents.find((d) => d.id === id)!),
  );
  vi.spyOn(service, 'chunk').mockImplementation(async (s) => structuredClone(s));
  vi.spyOn(service, 'asset').mockResolvedValue('/demo-cycle.svg');
  vi.spyOn(service, 'notes').mockImplementation(async (name, page, source) => {
    const items = records.filter(
      (n) => n.title.includes(name) && (!source || noteMatchesDocument(n, source)),
    );
    return { items: structuredClone(items.slice((page - 1) * 20, page * 20)), total: items.length };
  });
  vi.spyOn(service, 'note').mockImplementation(async (id) =>
    structuredClone(records.find((n) => n.id === id)!),
  );
  vi.spyOn(service, 'saveNote').mockImplementation(async (input, id, version) => {
    const old = records.find((n) => n.id === id);
    const n: Note = {
      ...input,
      id: id ?? 'new-note',
      version: (version ?? 0) + 1,
      createdAt: old?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    records = [n, ...records.filter((x) => x.id !== n.id)];
    return structuredClone(n);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function workspace(path: string) {
  const router = createMemoryRouter(
    [
      {
        element: <App />,
        children: [
          { path: '/', element: <SearchPage /> },
          { path: '/documents/:id', element: <ReaderPage /> },
          { path: '/notes', element: <NotesPage /> },
          { path: '/notes/:id', element: <NotesPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}
function editor(initial?: Note, source = sources[0]) {
  const router = createMemoryRouter(
    [{ path: '*', element: <NoteEditor initial={initial} source={source} /> }],
    { initialEntries: ['/notes/example?page=2'] },
  );
  return render(<RouterProvider router={router} />);
}

describe('来源移除回归', () => {
  it('新建草稿继承阅读来源，已有无来源笔记不回填', () => {
    const view = editor();
    expect(screen.getByRole('button', { name: '移除关联' })).toBeTruthy();
    view.unmount();
    editor({ ...largeListNotes[0], source: undefined });
    expect(screen.queryByRole('button', { name: '移除关联' })).toBeNull();
    expect(screen.getByText('笔记已保存')).toBeTruthy();
  });
  it('移除、保存、关闭再打开不会恢复来源，后续保存也不写回', async () => {
    const user = userEvent.setup();
    const initial = structuredClone(largeListNotes[25]);
    const view = editor(initial);
    await user.click(screen.getByRole('button', { name: '移除关联' }));
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    await screen.findByText('笔记已保存');
    const saved = records.find((n) => n.id === initial.id)!;
    expect(saved.source).toBeUndefined();
    view.unmount();
    editor(saved);
    expect(screen.queryByRole('button', { name: '移除关联' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: '内容' }), '再次编辑');
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    await screen.findByText('笔记已保存');
    expect(vi.mocked(service.saveNote).mock.calls.at(-1)?.[0].source).toBeUndefined();
  });
  it('阅读侧栏移除关联后立即从本文列表移出，重开仍无来源', async () => {
    const user = userEvent.setup();
    workspace('/documents/knowledge-garden');
    await screen.findByRole('heading', { level: 1, name: garden.title });
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    const panel = await screen.findByRole('complementary', { name: '阅读笔记' });
    await user.click(await within(panel).findByRole('button', { name: largeListNotes[24].title }));
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: '标题' }) as HTMLInputElement).value).toBe(
        largeListNotes[24].title,
      ),
    );
    await user.click(within(panel).getByRole('button', { name: '移除关联' }));
    await user.click(within(panel).getByRole('button', { name: '保存笔记' }));
    await screen.findByText('笔记已保存');
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('本文笔记列表')).queryByRole('button', {
          name: largeListNotes[24].title,
        }),
      ).toBeNull(),
    );
    await user.click(within(panel).getByRole('button', { name: '关闭阅读笔记' }));
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    expect(screen.queryByRole('button', { name: '移除关联' })).toBeNull();
  });
});

describe('本文笔记分页与阅读空间', () => {
  it('先按稳定身份筛选，超过20条可翻页打开较早笔记；开关侧栏自动恢复导航', async () => {
    const user = userEvent.setup();
    workspace('/documents/knowledge-garden');
    await screen.findByRole('heading', { level: 1, name: garden.title });
    expect(document.querySelector('.app-shell')?.classList.contains('nav-collapsed')).toBe(false);
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    const panel = await screen.findByRole('complementary', { name: '阅读笔记' });
    await within(panel).findByRole('button', { name: largeListNotes[24].title });
    expect(service.notes).toHaveBeenCalledWith('', 1, {
      documentId: garden.id,
      identity: garden.identity,
    });
    expect(within(panel).queryByRole('button', { name: largeListNotes[0].title })).toBeNull();
    expect(document.querySelector('.app-shell')?.classList.contains('nav-collapsed')).toBe(true);
    await user.click(within(panel).getByRole('button', { name: '下一页' }));
    await within(panel).findByRole('button', { name: largeListNotes[54].title });
    expect(service.notes).toHaveBeenCalledWith('', 2, {
      documentId: garden.id,
      identity: garden.identity,
    });
    await user.click(within(panel).getByRole('button', { name: largeListNotes[54].title }));
    await waitFor(() =>
      expect((screen.getByRole('textbox', { name: '标题' }) as HTMLInputElement).value).toBe(
        largeListNotes[54].title,
      ),
    );
    await user.click(within(panel).getByRole('button', { name: '关闭阅读笔记' }));
    await waitFor(() =>
      expect(document.querySelector('.app-shell')?.classList.contains('nav-collapsed')).toBe(false),
    );
  });
});

describe('笔记列表返回上下文', () => {
  it('保留第二页、名称筛选、滚动位置，详情内自链接也不丢页码', async () => {
    const user = userEvent.setup();
    const router = workspace('/notes?page=1');
    await screen.findByRole('link', { name: new RegExp(largeListNotes[0].title) });
    await user.type(screen.getByRole('textbox', { name: '按笔记标题查找' }), '阅读札记');
    await user.click(screen.getByRole('button', { name: '查找' }));
    await user.click(screen.getByRole('button', { name: '下一页' }));
    const link = await screen.findByRole('link', { name: new RegExp(largeListNotes[20].title) });
    window.scrollTo(0, 640);
    await user.click(link);
    await screen.findByText('笔记已保存');
    expect(router.state.location.search).toBe('?page=2');
    await user.click(screen.getByRole('link', { name: '在我的笔记中查看 ↗' }));
    expect(router.state.location.search).toBe('?page=2');
    await user.click(screen.getByRole('link', { name: '← 返回笔记列表' }));
    await screen.findByRole('link', { name: new RegExp(largeListNotes[20].title) });
    expect(router.state.location.pathname).toBe('/notes');
    expect(router.state.location.search).toBe('?page=2');
    expect(
      (screen.getByRole('textbox', { name: '按笔记标题查找' }) as HTMLInputElement).value,
    ).toBe('阅读札记');
    await waitFor(() => expect(window.scrollY).toBe(640));
  });
});

describe('搜索标题与证据各自的行为', () => {
  it('查看证据停留结果页，点击标题进入正确原文片段', async () => {
    const result: SearchResult = { ...sources[0], summary: '相关摘要', rank: 1 };
    vi.spyOn(service, 'search').mockResolvedValue([result]);
    const user = userEvent.setup();
    const router = workspace('/');
    await user.type(screen.getByRole('textbox', { name: '输入关键词或问题' }), '个人知识库');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await screen.findByRole('heading', { name: '返回 1 个相关片段' });
    await user.click(screen.getByRole('button', { name: '查看证据' }));
    await screen.findByRole('complementary', { name: '参考来源' });
    expect(router.state.location.pathname).toBe('/');
    await user.click(screen.getByRole('button', { name: '关闭参考来源' }));
    const title = screen.getByRole('heading', { level: 3, name: garden.title });
    await user.click(within(title).getByRole('button'));
    await screen.findByRole('heading', { level: 1, name: garden.title });
    expect(router.state.location.pathname).toBe(`/documents/${garden.id}`);
    expect(router.state.location.state.source).toMatchObject({
      documentId: garden.id,
      chunkId: result.chunkId,
      version: result.version,
    });
    expect(document.querySelector('.located')?.id).toBe(result.anchor);
    expect(screen.queryByRole('dialog', { name: '参考来源' })).toBeNull();
  });
});

describe('来源身份保护', () => {
  it.each(['搜索证据', '笔记来源'])(
    '%s 的失效来源跳转仍携带原身份，不能打开复用 ID 的全文',
    async (entry) => {
      const user = userEvent.setup();
      const source = { ...sources[0], identity: 'old-identity' };
      vi.mocked(service.chunk).mockRejectedValue(new ServiceError('invalid-source', '来源已失效'));
      let router;
      if (entry === '搜索证据') {
        vi.spyOn(service, 'search').mockResolvedValue([{ ...source, summary: '摘要', rank: 1 }]);
        router = workspace('/');
        await user.type(screen.getByRole('textbox', { name: '输入关键词或问题' }), '知识库');
        await user.click(screen.getByRole('button', { name: '搜索' }));
        await user.click(await screen.findByRole('button', { name: '查看证据' }));
      } else {
        records[0].source = source;
        router = workspace(`/notes/${records[0].id}?page=2`);
        await user.click(await screen.findByText('核查关联来源'));
      }
      await user.click(await screen.findByRole('button', { name: '查看当前文档' }));
      await screen.findByRole('heading', { name: '来源已失效' });
      expect(router.state.location.state.source).toMatchObject(source);
      expect(router.state.location.state.from).toBe(
        entry === '搜索证据' ? '/' : `/notes/${records[0].id}?page=2`,
      );
      expect(document.querySelector('.article')).toBeNull();
      expect(screen.queryByRole('button', { name: '查看当前文档' })).toBeNull();
      await user.click(screen.getByRole('button', { name: '查看来源' }));
      expect(await screen.findByText(source.excerpt)).toBeTruthy();
    },
  );
  it('同一身份仅版本更新时可查看当前版本，保留快照且不定位旧片段', async () => {
    const user = userEvent.setup();
    vi.spyOn(service, 'search').mockResolvedValue([{ ...sources[0], summary: '摘要', rank: 1 }]);
    vi.mocked(service.chunk).mockImplementation(async (source) => ({
      ...source,
      version: 'new-version',
    }));
    vi.mocked(service.document).mockResolvedValue({ ...garden, version: 'new-version' });
    const router = workspace('/');
    await user.type(screen.getByRole('textbox', { name: '输入关键词或问题' }), '知识库');
    await user.click(screen.getByRole('button', { name: '搜索' }));
    await user.click(await screen.findByRole('button', { name: '查看证据' }));
    await user.click(await screen.findByRole('button', { name: '查看当前版本' }));
    await screen.findByText('文档已更新，原引用位置可能发生变化。');
    expect(router.state.location.state.source).toMatchObject(sources[0]);
    expect(document.querySelector('.article')).toBeTruthy();
    expect(document.querySelector('.located')).toBeNull();
  });
});

describe('保存失败后恢复场景的草稿保护', () => {
  it('已有笔记失败→恢复期间保持编辑器和草稿→重试成功，重新打开仍是新内容', async () => {
    const user = userEvent.setup();
    const save = vi.mocked(service.saveNote).getMockImplementation()!;
    vi.mocked(service.saveNote).mockImplementation((...args) =>
      getScenario() === 'save-failure'
        ? Promise.reject(new ServiceError('save', '保存失败，输入已保留，请重试。'))
        : save(...args),
    );
    workspace('/documents/knowledge-garden');
    await screen.findByRole('heading', { level: 1, name: garden.title });
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    const panel = await screen.findByRole('complementary', { name: '阅读笔记' });
    await user.click(await within(panel).findByRole('button', { name: largeListNotes[24].title }));
    await user.click(screen.getByRole('button', { name: '打开演示场景' }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: '选择演示场景' }),
      'save-failure',
    );
    const body = screen.getByRole('textbox', { name: '内容' });
    await user.clear(body);
    await user.type(body, '失败后仍需保留的修改');
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    await screen.findByText('保存失败，输入已保留，请重试。');
    let finish!: (value: typeof garden) => void;
    vi.mocked(service.document).mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    await user.click(screen.getByRole('button', { name: '恢复正常流程' }));
    await screen.findByText('正在刷新原文，笔记草稿已保留。');
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(body);
    expect((body as HTMLTextAreaElement).value).toBe('失败后仍需保留的修改');
    expect(screen.queryByText('笔记已保存')).toBeNull();
    expect((screen.getByRole('button', { name: '重试保存' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    await user.click(screen.getByRole('button', { name: '关闭阅读笔记' }));
    await screen.findByRole('dialog', { name: '笔记尚未保存' });
    await user.click(screen.getByRole('button', { name: '继续编辑' }));
    await act(async () => finish(structuredClone(garden)));
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(body);
    expect((body as HTMLTextAreaElement).value).toBe('失败后仍需保留的修改');
    await user.click(screen.getByRole('button', { name: '重试保存' }));
    await screen.findByText('笔记已保存');
    expect(records.find((n) => n.id === largeListNotes[24].id)?.body).toBe('失败后仍需保留的修改');
    await user.click(screen.getByRole('button', { name: '关闭阅读笔记' }));
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    await user.click(await screen.findByRole('button', { name: largeListNotes[24].title }));
    expect((screen.getByRole('textbox', { name: '内容' }) as HTMLTextAreaElement).value).toBe(
      '失败后仍需保留的修改',
    );
  });

  it('新建草稿的标题、内容和移除的来源在原文刷新失败及重试后仍保留', async () => {
    const user = userEvent.setup();
    workspace('/documents/knowledge-garden');
    await screen.findByRole('heading', { level: 1, name: garden.title });
    await user.click(screen.getByRole('button', { name: '写笔记' }));
    await user.type(screen.getByRole('textbox', { name: '标题' }), '尚未保存的草稿');
    await user.type(screen.getByRole('textbox', { name: '内容' }), '原文读取失败也不能丢失');
    await user.click(screen.getByRole('button', { name: '移除关联' }));
    const body = screen.getByRole('textbox', { name: '内容' });
    vi.mocked(service.document).mockRejectedValueOnce(Error('原文刷新失败'));
    await act(async () => setScenario('save-failure'));
    await screen.findByRole('heading', { name: '原文刷新失败' });
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(body);
    expect((body as HTMLTextAreaElement).value).toBe('原文读取失败也不能丢失');
    await user.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByRole('heading', { level: 1, name: garden.title });
    expect((screen.getByRole('textbox', { name: '标题' }) as HTMLInputElement).value).toBe(
      '尚未保存的草稿',
    );
    expect(screen.queryByRole('button', { name: '移除关联' })).toBeNull();
    expect(screen.getByText('有未保存的修改')).toBeTruthy();
  });
});

describe('笔记列表与详情请求隔离', () => {
  it('已有草稿在列表失败、反复重试、恢复和保存中保留，列表不重载详情', async () => {
    const user = userEvent.setup();
    const initial = records[24];
    const list = vi.mocked(service.notes).getMockImplementation()!;
    vi.mocked(service.notes).mockImplementation((...args) =>
      getScenario() === 'network' ? Promise.reject(Error('笔记列表网络失败')) : list(...args),
    );
    const router = workspace(`/notes/${initial.id}?page=2`);
    await screen.findByText('笔记已保存');
    const input = screen.getByRole('textbox', { name: '内容' });
    await user.clear(input);
    await user.type(input, '列表失败重试必须保留的草稿');
    await user.clear(screen.getByRole('textbox', { name: '标题' }));
    await user.type(screen.getByRole('textbox', { name: '标题' }), '列表重试回归');
    await user.click(screen.getByRole('button', { name: '移除关联' }));
    const calls = vi.mocked(service.note).mock.calls.length;
    await act(async () => setScenario('network'));
    const aside = screen.getByRole('complementary', { name: '笔记列表' });
    await within(aside).findByText('笔记列表网络失败');
    await user.click(within(aside).getByRole('button', { name: '重试' }));
    await within(aside).findByText('笔记列表网络失败');
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(input);
    expect((input as HTMLTextAreaElement).value).toBe('列表失败重试必须保留的草稿');
    expect(screen.getByText('有未保存的修改')).toBeTruthy();
    expect(service.note).toHaveBeenCalledTimes(calls);
    await user.click(screen.getByRole('link', { name: '知识库' }));
    await screen.findByRole('dialog', { name: '笔记尚未保存' });
    await user.click(screen.getByRole('button', { name: '继续编辑' }));
    expect(router.state.location.pathname).toBe(`/notes/${initial.id}`);
    await act(async () => setScenario('normal'));
    await within(aside).findByRole('link', { name: new RegExp(initial.title) });
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(input);
    expect(screen.queryByRole('button', { name: '移除关联' })).toBeNull();
    expect(service.note).toHaveBeenCalledTimes(calls);
    await user.click(screen.getByRole('button', { name: '保存笔记' }));
    await screen.findByText('笔记已保存');
    expect(screen.getByRole('textbox', { name: '内容' })).toBe(input);
    expect(records.find((n) => n.id === initial.id)).toMatchObject({
      title: '列表重试回归',
      body: '列表失败重试必须保留的草稿',
      source: undefined,
    });
    expect(service.note).toHaveBeenCalledTimes(calls);
    expect(screen.queryByText('核查关联来源')).toBeNull();
  });

  it('详情首次加载失败只重试详情，不重复加载列表', async () => {
    const user = userEvent.setup();
    vi.mocked(service.note).mockRejectedValueOnce(Error('详情暂不可用'));
    workspace(`/notes/${records[0].id}`);
    await screen.findByText('详情暂不可用');
    const listCalls = vi.mocked(service.notes).mock.calls.length;
    await user.click(screen.getByRole('button', { name: '重试' }));
    await screen.findByText('笔记已保存');
    expect(service.note).toHaveBeenCalledTimes(2);
    expect(service.notes).toHaveBeenCalledTimes(listCalls);
    expect((screen.getByRole('textbox', { name: '内容' }) as HTMLTextAreaElement).value).toBe(
      records[0].body,
    );
  });
});
