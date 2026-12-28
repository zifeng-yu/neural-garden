import type { Note, NoteSourceFilter, Source } from '../types';

// Only new drafts inherit the reader's source. An existing note may deliberately have none.
export function initialNoteSource(initial: Note | undefined, source?: Source) {
  return initial ? initial.source : source;
}

export function noteMatchesDocument(note: Note, filter: NoteSourceFilter) {
  return note.source?.documentId === filter.documentId && note.source.identity === filter.identity;
}

export function notesPage(search: string) {
  const value = Number(new URLSearchParams(search).get('page'));
  return Number.isSafeInteger(value) && value > 0 ? value : 1;
}

export function notesListPath(page: number) {
  return `/notes?page=${page}`;
}

export function noteDetailPath(id: string, page: number) {
  return `/notes/${encodeURIComponent(id)}?page=${page}`;
}

export interface NotesListContext {
  page: number;
  name: string;
  scroll: number;
}
export function notesListScroll(context: NotesListContext | undefined, page: number, name: string) {
  return context?.page === page && context.name === name ? Math.max(0, context.scroll) : 0;
}
