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

/** Authentic Jira color-coded issue type icon (Epic purple, Story green, Task blue, Bug red). */
export function IssueTypeIcon({ type, className = 'w-3.5 h-3.5' }: { type: TaskIssueType; className?: string }) {
  switch (type) {
    case 'epic':
      return (
        <span
          title="Epic"
          className="inline-flex items-center justify-center rounded-[3px] bg-[#8F7EE7] text-white p-0.5 shrink-0"
        >
          <Zap className={className} aria-hidden="true" />
        </span>
      );
    case 'story':
      return (
        <span
          title="Story"
          className="inline-flex items-center justify-center rounded-[3px] bg-[#22A06B] text-white p-0.5 shrink-0"
        >
          <Bookmark className={className} aria-hidden="true" />
        </span>
      );
    case 'bug':
      return (
        <span
          title="Bug"
          className="inline-flex items-center justify-center rounded-[3px] bg-[#E2483D] text-white p-0.5 shrink-0"
        >
          <Bug className={className} aria-hidden="true" />
        </span>
      );
    default:
      return (
        <span
          title="Task"
          className="inline-flex items-center justify-center rounded-[3px] bg-[#1D7AFC] text-white p-0.5 shrink-0"
        >
          <CheckSquare className={className} aria-hidden="true" />
        </span>
      );
  }
}

/** Authentic Jira directional priority arrow indicator. */
export function PriorityIcon({ priority, showLabel = false }: { priority: PriorityId; showLabel?: boolean }) {
  switch (priority) {
    case 'urgent':
      return (
        <span title="Urgent priority" className="inline-flex items-center gap-1 text-[#C9372C] dark:text-[#F87168] font-semibold">
          <ChevronsUp className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
          {showLabel && <span>Urgent</span>}
        </span>
      );
    case 'high':
      return (
        <span title="High priority" className="inline-flex items-center gap-1 text-[#E2483D] dark:text-[#F87168] font-semibold">
          <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
          {showLabel && <span>High</span>}
        </span>
      );
    case 'medium':
      return (
        <span title="Medium priority" className="inline-flex items-center gap-1 text-[#E56910] dark:text-[#F5CD47] font-semibold">
          <Equal className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
          {showLabel && <span>Medium</span>}
        </span>
      );
    default:
      return (
        <span title="Low priority" className="inline-flex items-center gap-1 text-[#0C66E4] dark:text-[#579DFF] font-semibold">
          <ArrowDown className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
          {showLabel && <span>Low</span>}
        </span>
      );
  }
}

/** Authentic Jira uppercase status lozenge colored by workflow category (TO DO grey, IN PROGRESS blue, DONE green). */
export function StatusLozenge({
  category,
  label,
}: {
  category: ColumnCategory;
  label: string;
}) {
  const styles =
    category === 'done'
      ? 'bg-[#DCFFF1] text-[#216E4E] dark:bg-[#1C3329] dark:text-[#4BCE97]'
      : category === 'in_progress' || category === 'review'
      ? 'bg-[#E9F2FF] text-[#0055CC] dark:bg-[#1C2B41] dark:text-[#579DFF]'
      : 'bg-[#DFE1E6] text-[#44546F] dark:bg-[#2C333A] dark:text-[#B6C2CF]';

  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded-[3px] text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${styles}`}>
      {label}
    </span>
  );
}
