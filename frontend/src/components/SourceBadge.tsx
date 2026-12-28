import { AlertCircle, FileSearch, Quote, HelpCircle } from 'lucide-react';
import type { EvidenceState } from '../graph-types';
import { evidenceLabels } from '../lib/graph';
export function SourceBadge({ state, label }: { state: EvidenceState; label?: string }) {
  const Icon =
    state === 'available'
      ? FileSearch
      : state === 'mentions'
        ? Quote
        : state === 'invalid'
          ? AlertCircle
          : HelpCircle;
  return (
    <span className={`source-state-badge state-${state}`}>
      <Icon size={14} />
      {label ?? evidenceLabels[state]}
    </span>
  );
}
