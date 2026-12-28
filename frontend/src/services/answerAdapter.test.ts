import { describe, expect, it } from 'vitest';
import { adaptAnswer, sourceMatches } from './answerAdapter';
import { sources } from './fixtures';
import { citationMap } from '../lib/logic';
it('兼容现有 answered 与 source_id 字段，不按数组位置猜测', () => {
  const answer = adaptAnswer({
    status: 'answered',
    claims: [{ text: '原文支持', source_ids: ['S2'] }],
    sources: [
      {
        source_id: 'S2',
        document_id: 12,
        chunk_id: 31,
        content_hash: 'chunk-hash',
        text: '证据',
        title: '来源',
      },
    ],
  });
  expect(answer.status).toBe('ok');
  expect(citationMap(answer).map.get('S2')?.source.documentId).toBe('12');
  expect(answer.sources[0].identity).toBe('');
});
describe('来源核查', () => {
  it('完整对应时通过', () => expect(sourceMatches(sources[0], { ...sources[0] })).toBe(true));
  it('身份、文档、版本或片段变化时不提供错误定位', () => {
    for (const change of [
      { identity: 'other' },
      { documentId: 'other' },
      { version: 'new' },
      { hash: 'new' },
      { excerpt: '变化后的内容' },
      { chunkId: 'other' },
    ])
      expect(sourceMatches(sources[0], { ...sources[0], ...change })).toBe(false);
  });
  it('旧接口缺少版本时不伪造版本', () =>
    expect(sourceMatches({ ...sources[0], version: '' }, { ...sources[0], version: '' })).toBe(
      false,
    ));
});

it('证据核查不把本次回答编号当作片段稳定身份', () =>
  expect(sourceMatches(sources[0], { ...sources[0], id: 'another-answer-source' })).toBe(true));
