import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

// Vitest uses explicitly imported hooks, so Testing Library cannot discover its
// usual global beforeAll/afterAll hooks. Establish the same act contract here.
const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
beforeAll(() => {
  if (typeof document !== 'undefined') globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
afterAll(() => {
  if (previous === undefined) delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  else globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
});

// Keep React diagnostics visible, and make regressions fail rather than pass
// with warnings. Store matches separately because suites restore their mocks.
let actWarnings: string[];
let restoreConsole: (() => void)[];
beforeEach(() => {
  actWarnings = [];
  restoreConsole = [];
  if (typeof document === 'undefined') return;
  for (const level of ['error', 'warn'] as const) {
    const original = console[level];
    const spy = vi.spyOn(console, level).mockImplementation((...args) => {
      const message = args.filter((value) => typeof value === 'string').join(' ');
      if (
        /not configured to support act|not wrapped in act|called act\(|overlapping act\(\)/i.test(
          message,
        )
      )
        actWarnings.push(message);
      original.apply(console, args);
    });
    restoreConsole.push(() => spy.mockRestore());
  }
});
afterEach(() => {
  restoreConsole.forEach((restore) => restore());
  expect(actWarnings, 'React act warnings must be fixed, not suppressed').toEqual([]);
});
