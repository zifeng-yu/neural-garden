// Determined at startup. Restoring a product capability requires a new release;
// URL parameters, browser storage, environment variables and demo scenes cannot enable it.
// Legacy component tests explicitly mock this module in their isolated test runtime.
export const capabilities: Readonly<{ notes: boolean }> = Object.freeze({ notes: false });
