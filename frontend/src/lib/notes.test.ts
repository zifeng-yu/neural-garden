import { describe, expect, it } from 'vitest';
import {
  initialNoteSource,
  noteMatchesDocument,
  noteDetailPath,
  notesListPath,
  notesListScroll,
  notesPage,
} from './notes';
import { initialNotes, sources } from '../services/fixtures';
describe('笔记来源与路由约定', () => {
  it('空关联与新建默认来源是两种状态', () => {
    expect(initialNoteSource(undefined, sources[0])).toBe(sources[0]);
    expect(
      initialNoteSource({ ...initialNotes[0], source: undefined }, sources[0]),
    ).toBeUndefined();
  });
  it('文档 ID 相同、稳定身份不同也不能归入本文笔记', () => {
    const filter = { documentId: initialNotes[0].source!.documentId, identity: 'reused-document' };
    expect(noteMatchesDocument(initialNotes[0], filter)).toBe(false);
  });
  it('页码只接受正整数，详情和返回路径保留它', () => {
    expect(notesPage('?page=2')).toBe(2);
    for (const value of ['-1', '1.5', 'Infinity', 'bad'])
      expect(notesPage('?page=' + value)).toBe(1);
    expect(noteDetailPath('note-1', 2)).toBe('/notes/note-1?page=2');
    expect(notesListPath(2)).toBe('/notes?page=2');
  });
  it('滚动位置只恢复同页同筛选的上下文', () => {
    const context = { page: 2, name: '阅读', scroll: 700 };
    expect(notesListScroll(context, 2, '阅读')).toBe(700);
    expect(notesListScroll(context, 1, '阅读')).toBe(0);
    expect(notesListScroll(context, 2, '别的筛选')).toBe(0);
  });
});
