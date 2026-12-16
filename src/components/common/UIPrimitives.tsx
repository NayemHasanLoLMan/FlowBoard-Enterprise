import React from 'react';

interface PageHeaderProps {
  kicker?: string;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

/** Unified commercial workspace page header with crisp typographic hierarchy. */
export function PageHeader({ kicker, title, subtitle, badge, actions }: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800/90">
      <div className="min-w-0">
        {kicker && <p className="font-mono text-[11px] text-slate-400 mb-1">{kicker}</p>}
        <div className="flex items-center gap-2.5 flex-wrap">
          <h2 className="font-display text-2xl sm:text-[26px] font-semibold tracking-[-0.025em] text-slate-900 dark:text-slate-50 leading-tight">
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

/** Animated sliding segmented control (Linear/Apple-style gliding pill indicator). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative grid p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 ${
        fullWidth ? 'w-full' : 'inline-grid'
      }`}
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition-transform duration-200"
        style={{
          width: `calc((100% - 8px) / ${count})`,
          transform: `translateX(${activeIdx * 100}%)`,
        }}
      />
      {options.map((opt) => {
        const Icon = opt.icon;
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors rounded-md ${
              size === 'md' ? 'h-8 px-3 text-xs' : 'h-7 px-2.5 text-xs'
            } ${
              active
                ? 'text-slate-900 dark:text-slate-50'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {Icon && <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} aria-hidden="true" />}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export type EmptyStateIllustration =
  | 'tasks'
  | 'sprints'
  | 'meetings'
  | 'docs'
  | 'reports'
  | 'releases'
  | 'calendar'
  | 'general';

function SpotIllustration({ kind }: { kind: EmptyStateIllustration }) {
  return (
    <svg width="88" height="64" viewBox="0 0 88 64" fill="none" aria-hidden="true" className="mx-auto mb-3">
      <rect
        x="8"
        y="8"
        width="72"
        height="48"
        rx="10"
        className="fill-slate-100 dark:fill-slate-900 stroke-slate-300/80 dark:stroke-slate-700"
        strokeWidth="1.2"
      />
      {kind === 'tasks' || kind === 'general' ? (
        <>
          <rect x="18" y="20" width="12" height="12" rx="3" className="fill-indigo-500/20 stroke-indigo-500" strokeWidth="1.2" />
          <path d="M21 26L23.5 28.5L27.5 23.5" className="stroke-indigo-500" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="36" y="22" width="32" height="4" rx="2" className="fill-slate-300 dark:fill-slate-700" />
          <rect x="36" y="29" width="20" height="3" rx="1.5" className="fill-slate-200 dark:fill-slate-800" />
          <rect x="18" y="39" width="50" height="4" rx="2" className="fill-slate-200 dark:fill-slate-800" />
        </>
      ) : kind === 'sprints' || kind === 'reports' ? (
        <>
          <path d="M18 44L32 34L46 38L66 20" className="stroke-indigo-500" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="66" cy="20" r="3.5" className="fill-indigo-500" />
          <line x1="18" y1="46" x2="70" y2="46" className="stroke-slate-300 dark:stroke-slate-700" strokeWidth="1.2" />
        </>
      ) : kind === 'meetings' || kind === 'calendar' ? (
        <>
          <rect x="18" y="18" width="52" height="8" rx="3" className="fill-slate-200 dark:fill-slate-800" />
          <rect x="18" y="31" width="14" height="14" rx="3" className="fill-indigo-500/20 stroke-indigo-500" strokeWidth="1.2" />
          <rect x="37" y="31" width="14" height="14" rx="3" className="fill-slate-200 dark:fill-slate-800" />
          <rect x="56" y="31" width="14" height="14" rx="3" className="fill-slate-200 dark:fill-slate-800" />
        </>
      ) : (
        <>
          <rect x="20" y="19" width="28" height="4" rx="2" className="fill-indigo-500/75" />
          <rect x="20" y="28" width="46" height="3.5" rx="1.75" className="fill-slate-300 dark:fill-slate-700" />
          <rect x="20" y="36" width="38" height="3.5" rx="1.75" className="fill-slate-200 dark:fill-slate-800" />
          <rect x="20" y="44" width="24" height="3.5" rx="1.75" className="fill-slate-200 dark:fill-slate-800" />
        </>
      )}
    </svg>
  );
}

interface EmptyStateProps {
  illustration?: EmptyStateIllustration;
  title: string;
  description: string;
  action?: React.ReactNode;
  compact?: boolean;
}

/** Crafted architectural empty state with bespoke SVG illustration and optional CTA. */
export function EmptyState({
  illustration = 'general',
  title,
  description,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={`fb-dot-grid rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 text-center ${
        compact ? 'py-7 px-4' : 'py-12 px-6'
      }`}
    >
      <SpotIllustration kind={illustration} />
      <h4 className="text-sm font-medium text-slate-900 dark:text-slate-100">{title}</h4>
      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

/** Structural zero-CLS skeleton shown during lazy tab loads. */
export function ViewSkeleton({ variant = 'cards' }: { variant?: 'cards' | 'board' | 'table' }) {
  if (variant === 'board') {
    return (
      <div className="p-6 space-y-5" role="status" aria-label="Loading board">
        <div className="flex items-center justify-between gap-3">
          <div className="h-9 w-64 rounded-lg fb-shimmer" />
          <div className="h-9 w-40 rounded-lg fb-shimmer" />
        </div>
        <div className="flex gap-4 overflow-hidden">
          {[0, 1, 2, 3].map((col) => (
            <div
              key={col}
              className="w-72 shrink-0 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/60 p-3 space-y-3"
            >
              <div className="h-4 w-24 rounded fb-shimmer" />
              {[0, 1, 2].map((card) => (
                <div
                  key={card}
                  className="h-24 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 space-y-2"
                >
                  <div className="h-3.5 w-4/5 rounded fb-shimmer" />
                  <div className="h-3 w-1/2 rounded fb-shimmer" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6" role="status" aria-label="Loading view">
      <div className="pb-5 border-b border-slate-200/80 dark:border-slate-800 flex items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-3 w-24 rounded fb-shimmer" />
          <div className="h-7 w-56 rounded-md fb-shimmer" />
        </div>
        <div className="h-9 w-36 rounded-lg fb-shimmer" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
          >
            <div className="h-3 w-24 rounded fb-shimmer" />
            <div className="h-7 w-16 rounded-md fb-shimmer" />
          </div>
        ))}
      </div>
      <div className="h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-5 space-y-3">
        <div className="h-4 w-40 rounded fb-shimmer" />
        <div className="h-12 w-full rounded-lg fb-shimmer" />
        <div className="h-12 w-full rounded-lg fb-shimmer" />
        <div className="h-12 w-full rounded-lg fb-shimmer" />
      </div>
    </div>
  );
}
