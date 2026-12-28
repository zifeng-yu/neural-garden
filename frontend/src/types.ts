import type { GraphService } from './graph-types';
export type Scenario =
  | 'normal'
  | 'zero'
  | 'insufficient'
  | 'network'
  | 'server'
  | 'timeout'
  | 'slow'
  | 'missing'
  | 'invalid'
  | 'identity-reused'
  | 'updated'
  | 'save-failure'
  | 'conflict'
  | 'empty'
  | 'storage'
  | 'many-notes'
  | 'graph-large'
  | 'graph-empty'
  | 'graph-slow'
  | 'graph-timeout'
  | 'graph-failure'
  | 'graph-detail-failure'
  | 'graph-invalid-edge'
  | 'graph-invalid-source'
  | 'graph-source-changed'
  | 'graph-removed'
  | 'graph-relation-removed'
  | 'graph-render-failure'
  | 'home-common'
  | 'home-new'
  | 'home-empty'
  | 'home-notes'
  | 'home-invalid'
  | 'home-partial'
  | 'home-concepts-failure'
  | 'home-notes-failure'
  | 'home-long';
// Home scenarios use isolated demonstration records; existing browser history is retained.
export interface DocumentItem {
  fileName?: string;
  id: string;
  identity: string;
  title: string;
  updatedAt: string;
  version: string;
  available: boolean;
}
export interface Document extends DocumentItem {
  markdown: string;
  assets?: { id: string; path: string }[];
}
export interface Source {
  fileName?: string;
  id: string;
  documentId: string;
  identity: string;
  version: string;
  chunkId: string;
  hash: string;
  title: string;
  excerpt: string;
  anchor: string;
}
export interface SearchResult extends Source {
  summary: string;
  rank: number;
}
export interface Answer {
  status: 'ok' | 'insufficient_evidence';
  claims: { text: string; source_ids: string[] }[];
  sources: Source[];
}
export interface Page<T> {
  items: T[];
  total: number;
}
export interface Note {
  id: string;
  title: string;
  body: string;
  source?: Source;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export type NoteInput = Pick<Note, 'title' | 'body' | 'source'>;
export interface Reading {
  chapterLabel?: string;
  documentId: string;
  identity: string;
  version: string;
  title: string;
  anchor: string;
  offset: number;
  openedAt: number;
}
export interface QueryOptions {
  name: string;
  sort: 'updated' | 'name';
  page: number;
  pageSize: number;
  ids?: string[];
}
export interface NoteSourceFilter {
  documentId: string;
  identity: string;
}
export interface GardenService {
  graph: GraphService;
  search(query: string, signal?: AbortSignal): Promise<SearchResult[]>;
  answer(question: string, signal?: AbortSignal): Promise<Answer>;
  documents(options: QueryOptions): Promise<Page<DocumentItem>>;
  document(id: string): Promise<Document>;
  chunk(source: Source): Promise<Source>;
  asset(documentId: string, assetId: string): Promise<string>;
  notes(name: string, page: number, source?: NoteSourceFilter): Promise<Page<Note>>;
  note(id: string): Promise<Note>;
  saveNote(
    input: NoteInput,
    id: string | undefined,
    version: number | undefined,
    key: string,
  ): Promise<Note>;
  deleteNote(id: string, version: number): Promise<void>;
  health(): Promise<void>;
}
