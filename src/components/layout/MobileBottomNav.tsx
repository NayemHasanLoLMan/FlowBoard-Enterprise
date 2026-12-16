import { Calendar, Kanban, Menu, Plus, Sunrise } from 'lucide-react';
import type { NavMode } from '../../types';

interface MobileBottomNavProps {
  navMode: NavMode;
  hasActiveProject: boolean;
  canCreateTask: boolean;
  onSelectToday: () => void;
  onSelectBoard: () => void;
  onCreateTask: () => void;
  onSelectCalendar: () => void;
  onOpenMenu: () => void;
}

/**
 * Native-feeling responsive bottom navigation for phones and compact tablets (< lg).
 * Keeps daily flow one thumb-tap away without cluttering mobile screens.
 */
export function MobileBottomNav({
  navMode,
  hasActiveProject,
  canCreateTask,
  onSelectToday,
  onSelectBoard,
  onCreateTask,
  onSelectCalendar,
  onOpenMenu,
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-15 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-2 flex items-center justify-around"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <button
        type="button"
        onClick={onSelectToday}
        className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 rounded-lg text-[11px] font-medium transition-colors active:scale-95 ${
          navMode === 'today' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        <Sunrise className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
        <span>Today</span>
      </button>

      <button
        type="button"
        onClick={onSelectBoard}
        disabled={!hasActiveProject}
        className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 rounded-lg text-[11px] font-medium transition-colors active:scale-95 disabled:opacity-40 ${
          navMode === 'project' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        <Kanban className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
        <span>Board</span>
      </button>

      {canCreateTask && (
        <button
          type="button"
          onClick={onCreateTask}
          aria-label="Create task"
          className="h-10 w-10 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white flex items-center justify-center shadow-[0_2px_8px_rgba(0,0,0,0.16)] transition-[background-color,transform]"
        >
          <Plus className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        onClick={onSelectCalendar}
        className={`flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 rounded-lg text-[11px] font-medium transition-colors active:scale-95 ${
          navMode === 'calendar' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        <Calendar className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
        <span>Calendar</span>
      </button>

      <button
        type="button"
        onClick={onOpenMenu}
        className="flex flex-col items-center justify-center gap-0.5 min-w-[56px] py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 transition-colors active:scale-95"
      >
        <Menu className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
        <span>More</span>
      </button>
    </nav>
  );
}
