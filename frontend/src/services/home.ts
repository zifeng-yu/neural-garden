import { service, isDemo, getScenario } from './index';
import { demoHomeReadings } from './home-fixtures';
import { readStore, readings, writeStore, removeReading } from '../lib/storage';
import { collectHomeConcepts, recentReadings, type HomeReading } from '../lib/home';
import type { Reading } from '../types';
import { readingService } from './readings';
export const homeService = {
  clearDemoRecords() {
    const seed = isDemo ? demoHomeReadings(getScenario()) : undefined;
    return (
      !seed ||
      writeStore(
        `demo:home:removed:${getScenario()}`,
        seed.map((r) => r.identity),
        true,
      )
    );
  },
  records() {
    const seed = isDemo ? demoHomeReadings(getScenario()) : undefined;
    const removed = readStore<string[]>(`demo:home:removed:${getScenario()}`, [], true);
    // Keep the local history for concept selection; only the reading UI is limited to four.
    return recentReadings(
      seed ? seed.filter((r) => !removed.includes(r.identity)) : readings(),
      20,
    );
  },
  remove(record: Reading) {
    const seed = isDemo ? demoHomeReadings(getScenario()) : undefined;
    return seed
      ? writeStore(
          `demo:home:removed:${getScenario()}`,
          [...readStore<string[]>(`demo:home:removed:${getScenario()}`, [], true), record.identity],
          true,
        )
      : removeReading(record.identity);
  },
  validate: readingService.validate,
  async concepts(records: HomeReading[], signal?: AbortSignal) {
    const documents = records
      .filter((r) => r.status === 'valid' && r.document?.version === r.record.version)
      .slice(0, 3)
      .map((r) => r.document!);
    const results = await Promise.allSettled(
      documents.map(async (document) => {
        const data = await service.graph.documentConcepts(
          document.id,
          document.identity,
          document.version,
          '',
          1,
          signal,
        );
        if (data.identity !== document.identity || data.version !== document.version)
          throw new Error('版本已变化');
        return { document, concepts: data.items.slice(0, 20) };
      }),
    );
    return {
      items: collectHomeConcepts(
        results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
      ),
      failed: results.filter((r) => r.status === 'rejected').length,
      total: results.length,
    };
  },
};
