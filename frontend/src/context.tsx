import { createContext, useContext } from 'react';
export interface Guard {
  dirty: boolean;
  save: () => Promise<boolean>;
  discard: () => void;
}
export const WorkspaceContext = createContext<{
  setGuard: (guard: Guard | null) => void;
  font: 16 | 18;
  setFont: (v: 16 | 18) => void;
  scenarioTick: number;
  guard?: Guard | null;
  setReaderPanelOpen: (open: boolean) => void;
}>({
  setGuard: () => {},
  font: 18,
  setFont: () => {},
  scenarioTick: 0,
  setReaderPanelOpen: () => {},
});
export const useWorkspace = () => useContext(WorkspaceContext);
