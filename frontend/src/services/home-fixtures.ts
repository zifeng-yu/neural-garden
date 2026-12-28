import type { Note, Reading, Scenario } from '../types';
import { documents } from './fixtures';
export const homeScenarios: Scenario[] = [
  'home-common',
  'home-new',
  'home-empty',
  'home-notes',
  'home-invalid',
  'home-partial',
  'home-concepts-failure',
  'home-notes-failure',
  'home-long',
];
export function demoHomeReadings(scenario: Scenario): Reading[] | undefined {
  if (scenario === 'home-new') return undefined;
  if (['home-notes', 'home-empty'].includes(scenario)) return [];
  if (!homeScenarios.includes(scenario)) return undefined;
  return ['knowledge-garden', 'retrieval', 'java-collections', 'reading-1'].map((id, i) => {
    const d = documents.find((d) => d.id === id)!;
    return {
      documentId: id,
      identity: scenario === 'home-invalid' && i === 0 ? 'removed-home-identity' : d.identity,
      version: d.version,
      title: d.title,
      anchor: '',
      offset: 0,
      openedAt: Date.now() - i * 3600000,
    };
  });
}
export const longHomeNotes: Note[] = [
  {
    id: 'home-long-note',
    title:
      '没有来源也值得保留的想法：在长期阅读与实践中慢慢整理自己的知识连接，给尚未想明白的问题留一点时间',
    body: '## 把问题留给下一次阅读\n\n**记录**自己的理解，而不是复制资料。\n\n![示例图片](https://example.invalid/never-loaded.png)',
    version: 1,
    createdAt: '2026-10-15T10:00:00Z',
    updatedAt: '2026-10-16T10:00:00Z',
  },
];
export const longDocumentTitle =
  '从收集到理解：建立可以持续生长的个人知识库与跨领域阅读实践 / NotesOnUnderstandingAndConnectingIdeasAcrossDifferentDomainsAndLifelongReading.md';
