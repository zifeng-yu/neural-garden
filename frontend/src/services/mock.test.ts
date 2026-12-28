import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { mockService, setScenario } from './mock';
import { documents, sources } from './fixtures';
const data = new Map<string, string>();
beforeEach(() => {
  vi.useFakeTimers();
  data.clear();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  setScenario('normal');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
async function finish<T>(promise: Promise<T>) {
  await vi.runAllTimersAsync();
  return promise;
}
it('ID 复用场景列表和全文身份一致，旧来源拒绝解析，恢复正常不修改原数据', async () => {
  setScenario('identity-reused');
  const document = await finish(mockService.document(documents[0].id));
  const list = await finish(
    mockService.documents({ name: '', sort: 'updated', page: 1, pageSize: 20, ids: [document.id] }),
  );
  expect(document.identity).not.toBe(documents[0].identity);
  expect(list.items[0]).toMatchObject({
    identity: document.identity,
    version: document.version,
    title: document.title,
  });
  const failure = expect(mockService.chunk(sources[0])).rejects.toMatchObject({
    code: 'invalid-source',
  });
  await vi.runAllTimersAsync();
  await failure;
  setScenario('normal');
  expect(await finish(mockService.document(documents[0].id))).toEqual(documents[0]);
});
describe('演示笔记持久化与并发', () => {
  it('确认完成前不出现持久化数据，完成后可重新读取', async () => {
    const promise = mockService.saveNote(
      { title: '测试', body: '自己的理解' },
      undefined,
      undefined,
      crypto.randomUUID(),
    );
    expect(data.size).toBe(0);
    const note = await finish(promise);
    expect(data.has('neural-garden:v1:demo:notes')).toBe(true);
    expect(await finish(mockService.note(note.id))).toEqual(note);
  });
  it('重复创建使用同一个幂等键只保存一条', async () => {
    const key = crypto.randomUUID();
    const first = mockService.saveNote(
      { title: '幂等测试', body: '内容' },
      undefined,
      undefined,
      key,
    );
    const second = mockService.saveNote(
      { title: '幂等测试', body: '内容' },
      undefined,
      undefined,
      key,
    );
    await vi.runAllTimersAsync();
    expect((await first).id).toBe((await second).id);
    const notes = await finish(mockService.notes('幂等测试', 1));
    expect(notes.total).toBe(1);
  });
  it('保存失败不写入，原始输入不被修改', async () => {
    setScenario('save-failure');
    const input = { title: '保留我的标题', body: '未保存的内容' };
    const promise = mockService.saveNote(input, undefined, undefined, crypto.randomUUID());
    const failure = expect(promise).rejects.toThrow('输入已保留');
    await vi.runAllTimersAsync();
    await failure;
    expect(data.size).toBe(0);
    expect(input).toEqual({ title: '保留我的标题', body: '未保存的内容' });
  });
  it('旧版本提交返回冲突，已保存版本保持不变', async () => {
    const original = await finish(
      mockService.saveNote(
        { title: '旧标题', body: '原内容' },
        undefined,
        undefined,
        crypto.randomUUID(),
      ),
    );
    const updated = await finish(
      mockService.saveNote(
        { title: '新标题', body: '另一个标签页' },
        original.id,
        original.version,
        crypto.randomUUID(),
      ),
    );
    const pending = mockService.saveNote(
      { title: '我的标题', body: '本地输入' },
      original.id,
      original.version,
      crypto.randomUUID(),
    );
    const check = expect(pending).rejects.toMatchObject({ code: 'conflict' });
    await vi.runAllTimersAsync();
    await check;
    expect(await finish(mockService.note(updated.id))).toEqual(updated);
  });
  it('删除失败时笔记保留', async () => {
    const n = await finish(
      mockService.saveNote(
        { title: '不可丢失', body: '内容' },
        undefined,
        undefined,
        crypto.randomUUID(),
      ),
    );
    setScenario('save-failure');
    const pending = mockService.deleteNote(n.id, n.version);
    const check = expect(pending).rejects.toThrow('笔记已保留');
    await vi.runAllTimersAsync();
    await check;
    expect(await finish(mockService.note(n.id))).toEqual(n);
  });
  it('存储不可用时不假报保存成功', async () => {
    setScenario('storage');
    const pending = mockService.saveNote(
      { title: '标题', body: '内容' },
      undefined,
      undefined,
      crypto.randomUUID(),
    );
    const check = expect(pending).rejects.toMatchObject({ code: 'storage' });
    await vi.runAllTimersAsync();
    await check;
  });
});

it('删除成功后不再返回原笔记', async () => {
  const note = await finish(
    mockService.saveNote(
      { title: '删除测试', body: '内容' },
      undefined,
      undefined,
      crypto.randomUUID(),
    ),
  );
  await finish(mockService.deleteNote(note.id, note.version));
  const promise = mockService.note(note.id);
  const check = expect(promise).rejects.toMatchObject({ code: 'not-found' });
  await vi.runAllTimersAsync();
  await check;
});

describe('大列表与文档笔记筛选回归', () => {
  it('相关笔记位于全量第二页以后，也能作为本文第一页返回', async () => {
    setScenario('many-notes');
    const first = await finish(mockService.notes('', 1));
    expect(first.items.every((n) => n.source?.documentId === 'java-collections')).toBe(true);
    const filter = { documentId: 'knowledge-garden', identity: 'demo-doc-garden' };
    const related = await finish(mockService.notes('', 1, filter));
    expect(related.total).toBe(31);
    expect(related.items).toHaveLength(20);
    expect(related.items[0].id).toBe('bulk-note-25');
    const older = await finish(mockService.notes('', 2, filter));
    expect(older.items).toHaveLength(11);
    expect(older.items.at(-1)?.id).toBe('bulk-note-55');
  });
  it('文档 ID 重用不混入旧身份笔记', async () => {
    setScenario('many-notes');
    expect(
      (
        await finish(
          mockService.notes('', 1, { documentId: 'knowledge-garden', identity: 'other' }),
        )
      ).total,
    ).toBe(0);
  });
  it('大列表独立持久化，不覆盖已有正常演示笔记', async () => {
    const normal = await finish(
      mockService.saveNote(
        { title: '原有演示笔记', body: '需要保留' },
        undefined,
        undefined,
        crypto.randomUUID(),
      ),
    );
    setScenario('many-notes');
    await finish(
      mockService.saveNote(
        { title: '大列表演示', body: '独立保存' },
        undefined,
        undefined,
        crypto.randomUUID(),
      ),
    );
    expect(data.has('neural-garden:v1:demo:notes:many')).toBe(true);
    setScenario('normal');
    expect((await finish(mockService.note(normal.id))).title).toBe('原有演示笔记');
    expect((await finish(mockService.notes('大列表演示', 1))).total).toBe(0);
  });
});
it('新用户场景的新增阅读与笔记可继续使用，切回正常场景保留旧数据', async () => {
  const { readings, saveReading } = await import('../lib/storage');
  const old = {
    documentId: 'old',
    identity: 'stable-old',
    version: 'v1',
    title: '原有阅读',
    anchor: '',
    offset: 0,
    openedAt: 1,
  };
  saveReading(old);
  const note = await finish(
    mockService.saveNote(
      { title: '原有笔记', body: '保留' },
      undefined,
      undefined,
      crypto.randomUUID(),
    ),
  );
  setScenario('home-new');
  expect(readings()).toEqual([]);
  expect((await finish(mockService.notes('', 1))).total).toBe(0);
  saveReading({ ...old, documentId: 'new', identity: 'stable-new' });
  await finish(
    mockService.saveNote(
      { title: '新用户的第一条笔记', body: '内容' },
      undefined,
      undefined,
      crypto.randomUUID(),
    ),
  );
  expect(readings()[0].identity).toBe('stable-new');
  expect((await finish(mockService.notes('', 1))).total).toBe(1);
  setScenario('normal');
  expect(readings()).toEqual([old]);
  expect((await finish(mockService.note(note.id))).title).toBe('原有笔记');
  expect((await finish(mockService.notes('新用户的第一条笔记', 1))).total).toBe(0);
});
it('版本变化场景的列表、全文和来源核查使用同一当前版本', async () => {
  const { sources } = await import('./fixtures');
  setScenario('graph-source-changed');
  const list = await finish(
    mockService.documents({ name: '', sort: 'updated', page: 1, pageSize: 20 }),
  );
  const doc = await finish(mockService.document(sources[0].documentId));
  const source = await finish(mockService.chunk(sources[0]));
  expect(list.items.find((d) => d.id === doc.id)?.version).toBe(doc.version);
  expect(source.version).toBe(doc.version);
  expect(source.version).not.toBe(sources[0].version);
});
