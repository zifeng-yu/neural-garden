import type { DocumentItem, Page, Reading, Source } from './types';
export interface Concept {
  id: string;
  name: string;
  aliases: string[];
  documentCount?: number;
}
export interface ConceptGroup {
  id: string;
  name: string;
  conceptCount: number;
  relationCount: number;
  documentCount: number;
  isolated: boolean;
  representatives: Concept[];
}
export interface GraphOverview extends Page<ConceptGroup> {
  conceptCount: number;
  relationCount: number;
  documentCount: number;
  isolatedCount: number;
  version: string;
}
export interface GroupConceptPage extends Page<Concept> {
  groupId: string;
  name: string;
  conceptCount: number;
  relationCount: number;
  documentCount: number;
  version: string;
}
export type EvidenceState = 'available' | 'mentions' | 'none' | 'invalid' | 'unknown';
export interface Relation {
  id: string;
  source: string;
  target: string;
  description: string;
  type?: string;
  evidenceState: EvidenceState;
}
export interface Neighborhood {
  center: string;
  nodes: Concept[];
  relations: Relation[];
  version: string;
  truncated: boolean;
  totalNodes?: number;
  totalRelations?: number;
}
export interface ConceptDocument extends DocumentItem {
  mention?: Source;
}
export type EvidenceRole = 'both' | 'source' | 'target';
export interface RelationEvidence {
  relationId: string;
  source: Source;
  roles: EvidenceRole[];
  availability: 'available' | 'removed' | 'changed';
  reason?: string;
  truncated?: boolean;
}
export interface EvidencePage extends Page<RelationEvidence> {
  relationId: string;
  state: EvidenceState;
}
export interface DocumentConceptPage extends Page<Concept> {
  identity: string;
  version: string;
}
export interface GraphService {
  overview(page: number, signal?: AbortSignal): Promise<GraphOverview>;
  groupConcepts(
    id: string,
    name: string,
    page: number,
    signal?: AbortSignal,
  ): Promise<GroupConceptPage>;
  concepts(
    query: string,
    signal?: AbortSignal,
  ): Promise<{ items: Concept[]; hasMore: boolean; empty: boolean }>;
  neighborhood(id: string, signal?: AbortSignal): Promise<Neighborhood>;
  conceptDocuments(id: string, page: number, signal?: AbortSignal): Promise<Page<ConceptDocument>>;
  evidence(id: string, page: number, signal?: AbortSignal): Promise<EvidencePage>;
  documentConcepts(
    id: string,
    identity: string,
    version: string,
    name: string,
    page: number,
    signal?: AbortSignal,
  ): Promise<DocumentConceptPage>;
}
export interface ArticleOrigin {
  path: string;
  title: string;
  identity: string;
  version: string;
  reading?: Reading;
}
export interface GraphExploreState {
  graphVersion?: string;
  center: string;
  selected?: { kind: 'concept' | 'relation'; id: string };
  filter: string;
  view: 'graph' | 'list';
  positions: Record<string, { x: number; y: number }>;
  viewport: { x: number; y: number; zoom: number };
  origin?: ArticleOrigin;
}
export interface GraphReturn {
  historyIndex?: number;
  path: string;
  state: GraphExploreState;
  routeState?: unknown;
}
