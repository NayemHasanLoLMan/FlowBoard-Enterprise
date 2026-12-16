/**
 * Flat geometric Obsidian Precision mark for FlowBoard Enterprise:
 * two precision delivery plates + one Electric Cobalt signal index block.
 * No gradients, no glow, crisp from 16px to 64px.
 */
export function FlowBoardMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" className="fill-slate-900 dark:fill-white" />
      <rect x="7" y="8" width="11" height="16" rx="2" className="fill-slate-50 dark:fill-slate-950" />
      <rect x="20" y="8" width="5" height="10" rx="1.5" className="fill-indigo-500" />
      <rect x="20" y="20" width="5" height="4" rx="1.5" className="fill-slate-50/45 dark:fill-slate-950/45" />
    </svg>
  );
}
