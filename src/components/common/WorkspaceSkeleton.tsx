import { FlowBoardMark } from './FlowBoardMark';

/**
 * Context-aware structural skeleton matching FlowBoard's exact Sidebar + Topbar + Content geometry
 * to eliminate layout shift (CLS) and cut perceived startup wait time.
 */
export function WorkspaceSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading FlowBoard workspace"
      className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950"
    >
      {/* Sidebar Wireframe */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-slate-100/80 dark:bg-[#111110] border-r border-slate-200/80 dark:border-slate-800">
        <div className="h-14 px-3.5 flex items-center gap-2.5 border-b border-slate-200/80 dark:border-slate-800">
          <FlowBoardMark size={28} />
          <div className="space-y-1.5 flex-1">
            <div className="h-3.5 w-20 rounded fb-shimmer" />
            <div className="h-2.5 w-28 rounded fb-shimmer" />
          </div>
        </div>
        <div className="p-3 space-y-6 flex-1">
          <div className="space-y-2">
            <div className="h-3 w-16 rounded fb-shimmer mx-2" />
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 rounded-lg fb-shimmer" />
            ))}
          </div>
          <div className="space-y-2">
            <div className="h-3 w-14 rounded fb-shimmer mx-2" />
            {[1, 2].map((i) => (
              <div key={i} className="h-8 rounded-lg fb-shimmer" />
            ))}
          </div>
          <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-slate-800">
            <div className="h-3 w-16 rounded fb-shimmer mx-2" />
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 rounded-lg fb-shimmer" />
            ))}
          </div>
        </div>
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800">
          <div className="h-14 rounded-xl fb-shimmer" />
        </div>
      </aside>

      {/* Main Content Wireframe */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {/* Top indeterminate hairline loader */}
        <div className="absolute top-0 inset-x-0 h-[2px] overflow-hidden z-20">
          <div className="h-full w-1/2 bg-indigo-600 fb-topbar-loader" />
        </div>

        <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="lg:hidden">
              <FlowBoardMark size={24} />
            </div>
            <div className="h-4 w-32 rounded fb-shimmer" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-44 rounded-lg fb-shimmer hidden sm:block" />
            <div className="h-8 w-20 rounded-lg fb-shimmer" />
            <div className="h-8 w-8 rounded-lg fb-shimmer" />
          </div>
        </header>

        <div className="flex-1 overflow-hidden p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          <div className="flex items-end justify-between pb-5 border-b border-slate-200/80 dark:border-slate-800">
            <div className="space-y-2">
              <div className="h-3 w-20 rounded fb-shimmer" />
              <div className="h-8 w-56 rounded-lg fb-shimmer" />
            </div>
            <div className="flex gap-2">
              <div className="h-9 w-28 rounded-lg fb-shimmer hidden sm:block" />
              <div className="h-9 w-36 rounded-lg fb-shimmer" />
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="h-3 w-24 rounded fb-shimmer" />
                <div className="h-7 w-14 rounded-md fb-shimmer" />
                <div className="h-3 w-28 rounded fb-shimmer" />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="h-4 w-32 rounded fb-shimmer mb-4" />
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-14 rounded-lg fb-shimmer" />
              ))}
            </div>
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="h-4 w-36 rounded fb-shimmer mb-4" />
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-14 rounded-lg fb-shimmer" />
              ))}
            </div>
          </div>
        </div>

        {/* Subtle branded status indicator */}
        <div className="fixed bottom-5 right-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-[0_4px_16px_rgba(0,0,0,0.08)] text-xs text-slate-500 dark:text-slate-400">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" aria-hidden="true" />
          <span className="font-mono text-[11px]">Preparing workspace</span>
        </div>
      </div>
    </div>
  );
}
