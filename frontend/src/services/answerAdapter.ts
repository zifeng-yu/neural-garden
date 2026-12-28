import type { Answer, Source } from '../types';
import { citationMap } from '../lib/logic';
import { ServiceError } from './errors';
/** The existing /answers wire format. Extended fields are required before reliable full-text navigation. */
export interface AnswerDto {
  status: 'answered' | 'insufficient_evidence';
  claims: { text: string; source_ids: string[] }[];
  sources: {
    source_id: string;
    document_id: string | number;
    chunk_id: string | number;
    content_hash: string;
    text: string;
    title?: string;
    document_identity?: string;
    document_version?: string;
    anchor?: string;
  }[];
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function wireId(value: unknown) {
  return (
    (typeof value === 'string' && !!value.trim()) ||
    (typeof value === 'number' && Number.isSafeInteger(value))
  );
}
function isAnswer(dto: unknown): dto is AnswerDto {
  return (
    record(dto) &&
    Array.isArray(dto.claims) &&
    Array.isArray(dto.sources) &&
    ['answered', 'insufficient_evidence'].includes(String(dto.status)) &&
    dto.claims.every(
      (c: unknown) =>
        record(c) &&
        typeof c.text === 'string' &&
        Array.isArray(c.source_ids) &&
        c.source_ids.every((id: unknown) => typeof id === 'string' && !!id.trim()),
    ) &&
    dto.sources.every(
      (s: unknown) =>
        record(s) &&
        typeof s.source_id === 'string' &&
        !!s.source_id.trim() &&
        typeof s.text === 'string' &&
        wireId(s.document_id) &&
        wireId(s.chunk_id) &&
        typeof s.content_hash === 'string' &&
        !!s.content_hash.trim() &&
        ['title', 'document_identity', 'document_version', 'anchor'].every(
          (k) => s[k] === undefined || typeof s[k] === 'string',
        ),
    )
  );
}
export function adaptAnswer(dto: unknown): Answer {
  if (!isAnswer(dto)) throw new ServiceError('invalid-response', '回答数据格式异常，请重试。');
  const answer: Answer = {
    status: dto.status === 'answered' ? 'ok' : 'insufficient_evidence',
    claims: dto.claims,
    sources: dto.sources.map((s) => ({
      id: s.source_id,
      documentId: String(s.document_id),
      chunkId: String(s.chunk_id),
      hash: s.content_hash,
      excerpt: s.text,
      title: s.title || `文档 ${s.document_id}`,
      identity: s.document_identity ?? '',
      version: s.document_version ?? '',
      anchor: s.anchor ?? '',
    })),
  };
  if (
    !citationMap(answer).valid ||
    (answer.status === 'ok' &&
      (!answer.claims.length || answer.claims.some((c) => !c.text.trim() || !c.source_ids.length)))
  )
    throw new ServiceError('invalid-response', '回答引用无法对应原文，请重试。');
  return answer;
}
export function sourceMatches(expected: Source, actual: Source): boolean {
  return (
    !!expected.identity &&
    !!expected.version &&
    expected.documentId === actual.documentId &&
    expected.identity === actual.identity &&
    expected.version === actual.version &&
    expected.chunkId === actual.chunkId &&
    expected.hash === actual.hash &&
    expected.excerpt === actual.excerpt
  );
}
