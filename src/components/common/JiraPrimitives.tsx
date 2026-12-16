import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Bug,
  CheckSquare,
  ChevronsUp,
  Equal,
  Zap,
} from 'lucide-react';
import type { ColumnCategory, PriorityId, TaskIssueType } from '../../types';

/** Precision issue type badge matched to the Obsidian Precision palette. */
export function IssueTypeIcon({ type, className = 'w-3.5 h-3.5' }: { type: TaskIssueType; className?: string }) {
  switch (type) {
    case 'epic':
      return (
        <span
          title="Epic"
          className="inline-flex items-center justify-center rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 p-0.5 shrink-0"
        >
          <Zap className={className} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    case 'story':
      return (
        <span
          title="Story"
          className="inline-flex items-center justify-center rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 p-0.5 shrink-0"
        >
          <Bookmark className={className} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    case 'bug':
      return (
        <span
          title="Bug"
          className="inline-flex items-center justify-center rounded-md bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25 p-0.5 shrink-0"
        >
          <Bug className={className} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span
          title="Task"
          className="inline-flex items-center justify-center rounded-md bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300/60 dark:border-slate-700 p-0.5 shrink-0"
        >
          <CheckSquare className={className} strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
  }
}

/** Directional priority indicator aligned with semantic signal tokens. */
export function PriorityIcon({ priority, showLabel = false }: { priority: PriorityId; showLabel?: boolean }) {
  switch (priority) {
    case 'urgent':
      return (
        <span title="Urgent priority" className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
          <ChevronsUp className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
          {showLabel && <span>Urgent</span>}
        </span>
      );
    case 'high':
      return (
        <span title="High priority" className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
          <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
          {showLabel && <span>High</span>}
        </span>
      );
    case 'medium':
      return (
        <span title="Medium priority" className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
          <Equal className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
          {showLabel && <span>Medium</span>}
        </span>
      );
    default:
      return (
        <span title="Low priority" className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500 font-medium">
          <ArrowDown className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
          {showLabel && <span>Low</span>}
        </span>
      );
  }
}

/** Quiet workflow status pill with subtle indicator dot. */
export function StatusLozenge({
  category,
  label,
}: {
  category: ColumnCategory;
  label: string;
}) {
  const styles =
    category === 'done'
      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
      : category === 'in_progress' || category === 'review'
      ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/25'
      : 'bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700';

  const dot =
    category === 'done'
      ? 'bg-emerald-500'
      : category === 'in_progress' || category === 'review'
      ? 'bg-indigo-500'
      : 'bg-slate-400';

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${styles}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
