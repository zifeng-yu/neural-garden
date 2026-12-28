import { describe, it, expect } from 'vitest';
import {
  citationMap,
  RequestGate,
  headings,
  readingTarget,
  canSave,
  validateNote,
  shouldSubmitKey,
  displayTitle,
} from './logic';
import { documents, sources } from '../services/fixtures';
import type { Reading } from '../types';
describe('引用映射', () => {
  it('使用 source_id 而非 claims 或 sources 的数组位置', () => {
    const answer = {
      status: 'ok' as const,
      claims: [{ text: '回答', source_ids: [sources[1].id, sources[0].id] }],
      sources: [sources[0], sources[1]],
    };
    const result = citationMap(answer);
    expect(result.valid).toBe(true);
    expect(result.map.get(answer.claims[0].source_ids[0])?.source.documentId).toBe('retrieval');
    expect(result.map.get(sources[1].id)?.number).toBe(2);
  });
  it('拒绝缺失及重复的来源 ID', () => {
    expect(
      citationMap({ status: 'ok', claims: [{ text: '', source_ids: ['missing'] }], sources }).valid,
    ).toBe(false);
    expect(citationMap({ status: 'ok', claims: [], sources: [sources[0], sources[0]] }).valid).toBe(
      false,
    );
  });
  it('每个演示片段都能对应到正确的全文与唯一锚点', () => {
    for (const s of sources) {
      const d = documents.find((d) => d.id === s.documentId)!;
      expect(d.identity).toBe(s.identity);
      expect(d.version).toBe(s.version);
      expect(d.markdown).toContain(s.excerpt);
      expect(headings(d.markdown).find((h) => h.id === s.anchor)).toBeTruthy();
    }
  });
});
describe('请求生命周期', () => {
  it('新请求完成后，迟到的旧响应不能覆盖它', async () => {
    const gate = new RequestGate();
    let result = '';
    let resolveOld!: (value: string) => void;
    const old = gate.next();
    const pending = new Promise<string>((resolve) => (resolveOld = resolve)).then((v) => {
      if (gate.current(old)) result = v;
    });
    const next = gate.next();
    if (gate.current(next)) result = '新结果';
    resolveOld('旧结果');
    await pending;
    expect(result).toBe('新结果');
  });
  it('停止等待会使当前响应过期', () => {
    const gate = new RequestGate();
    const id = gate.next();
    gate.cancel();
    expect(gate.current(id)).toBe(false);
  });
});
describe('阅读位置', () => {
  const doc = documents[0],
    source = sources[0];
  const reading: Reading = {
    documentId: doc.id,
    identity: doc.identity,
    version: doc.version,
    title: doc.title,
    anchor: headings(doc.markdown)[1].id,
    offset: 150,
    openedAt: 0,
  };
  it('引用定位优先于上次阅读位置', () => {
    expect(readingTarget(doc, source, reading)).toEqual({
      anchor: source.anchor,
      offset: 0,
      highlight: true,
      notice: undefined,
    });
  });
  it('同版本普通打开恢复章节内偏移', () => {
    expect(readingTarget(doc, undefined, reading)).toMatchObject({
      anchor: reading.anchor,
      offset: 150,
    });
  });
  it('过期引用只提示，不把阅读位置作为第二次跳转', () => {
    expect(readingTarget({ ...doc, version: 'v2' }, source, reading)).toMatchObject({
      anchor: '',
      offset: 0,
      highlight: false,
    });
    expect(readingTarget({ ...doc, version: 'v2' }, source).notice).toContain('文档已更新');
  });
  it('ID 被复用时不定位无关内容', () => {
    expect(readingTarget({ ...doc, identity: 'other' }, source, reading)).toMatchObject({
      anchor: '',
      highlight: false,
    });
    expect(readingTarget({ ...doc, identity: 'other' }, source).notice).toContain('来源已失效');
  });
  it('新版阅读记录只恢复仍匹配的章节，不恢复旧偏移', () => {
    expect(readingTarget({ ...doc, version: 'v2' }, undefined, reading)).toMatchObject({
      anchor: reading.anchor,
      offset: 0,
    });
    expect(
      readingTarget({ ...doc, version: 'v2' }, undefined, { ...reading, anchor: 'gone' }),
    ).toMatchObject({ anchor: '', offset: 0 });
  });
  it('重复标题锚点不同，代码块内标题不是目录', () => {
    const items = headings('# 文档\n## 重复\n## 重复\n```md\n# 不是目录\n```');
    expect(items).toHaveLength(3);
    expect(new Set(items.map((h) => h.id)).size).toBe(3);
  });
  it('空锚点在同一版本全文中唯一匹配原文，处理折叠空白及重复章节名', () => {
    const markdown = '# 文档😀\n\n## 重复\n\n第一处内容。\n\n## 重复\n\n唯一的证据\n跨行保留。';
    const current = { ...doc, markdown };
    const snapshot = { ...source, anchor: '', excerpt: '## 重复 唯一的证据 跨行保留。' };
    expect(readingTarget(current, snapshot, reading)).toEqual({
      anchor: headings(markdown)[2].id,
      offset: 0,
      highlight: true,
      notice: undefined,
    });
    expect(snapshot.anchor).toBe('');
  });
  it('原文匹配有歧义、缺失或没有章节时停止定位，不套用阅读位置', () => {
    for (const markdown of [
      '# 文档\n## 第一\n重复 的文字\n## 第二\n重复\n的文字',
      '# 文档\n不包含目标片段',
      '重复 的文字',
    ]) {
      expect(
        readingTarget(
          { ...doc, markdown },
          { ...source, anchor: '', excerpt: '重复 的文字' },
          reading,
        ),
      ).toMatchObject({
        anchor: '',
        offset: 0,
        highlight: false,
        notice: '无法唯一确认片段位置，仍可在来源中核查。',
      });
    }
  });
  it('匹配全文不能绕过版本或身份，非空过期锚点也不猜测替换', () => {
    const snapshot = { ...source, anchor: '' };
    for (const change of [{ identity: 'another' }, { version: 'another' }])
      expect(readingTarget({ ...doc, ...change }, snapshot, reading)).toMatchObject({
        anchor: '',
        offset: 0,
        highlight: false,
      });
    expect(readingTarget(doc, { ...source, anchor: 'stale-anchor' }, reading)).toMatchObject({
      anchor: '',
      offset: 0,
      highlight: false,
    });
  });
});
describe('笔记提交规则', () => {
  it('保存中、冲突及未修改的笔记不能重复提交', () => {
    expect(canSave('saving', true)).toBe(false);
    expect(canSave('conflict', true)).toBe(false);
    expect(canSave('saved', false)).toBe(false);
    expect(canSave('error', true)).toBe(true);
  });
  it('验证长度并去除首尾空白', () => {
    expect(validateNote('  ', '内容')).toBeTruthy();
    expect(validateNote('标题', ' ')).toBeTruthy();
    expect(validateNote('标题', 'a'.repeat(10001))).toBeTruthy();
    expect(validateNote('标题', '有效内容')).toBe('');
  });
});

it('Enter 提交但中文输入法确认与 Shift+Enter 不提交', () => {
  const event = { key: 'Enter', shiftKey: false, isComposing: false };
  expect(shouldSubmitKey(event)).toBe(true);
  expect(shouldSubmitKey({ ...event, isComposing: true })).toBe(false);
  expect(shouldSubmitKey({ ...event, keyCode: 229 })).toBe(false);
  expect(shouldSubmitKey({ ...event, shiftKey: true })).toBe(false);
});

it('标题缺失时使用文件名', () => {
  expect(displayTitle({ title: ' ', fileName: 'folder/article.md' })).toBe('article.md');
  expect(displayTitle({ title: '有效标题', fileName: 'other.md' })).toBe('有效标题');
});
