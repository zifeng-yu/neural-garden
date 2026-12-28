import { expect, it } from 'vitest';
import { answerFixture } from '../../qa/v5-answer-fixture.mjs';
import { adaptAnswer, sourceMatches } from './answerAdapter';
import { sources } from './fixtures';
import { citationMap } from '../lib/logic';

it('HTTP 预览夹具符合问答 DTO，引用映射及全文身份、版本、hash、位置完整保留', () => {
  const snapshot = structuredClone(sources);
  const dto = answerFixture(sources);
  expect(dto.status).toBe('answered');
  expect(dto.sources[0]).toMatchObject({
    source_id: sources[0].id,
    document_id: sources[0].documentId,
    chunk_id: sources[0].chunkId,
    content_hash: sources[0].hash,
    text: sources[0].excerpt,
    document_identity: sources[0].identity,
    document_version: sources[0].version,
    anchor: sources[0].anchor,
  });
  const answer = adaptAnswer(dto);
  expect(answer.sources[0]).toEqual(sources[0]);
  expect(sourceMatches(answer.sources[0], sources[0])).toBe(true);
  expect(citationMap(answer).valid).toBe(true);
  expect(citationMap(answer).map.get(answer.claims[0].source_ids[0])?.source).toEqual(sources[0]);
  expect(sources).toEqual(snapshot);
});

it('空预览证据返回接口约定的证据不足状态，不伪造回答或引用', () => {
  expect(adaptAnswer(answerFixture([]))).toEqual({
    status: 'insufficient_evidence',
    claims: [],
    sources: [],
  });
});
