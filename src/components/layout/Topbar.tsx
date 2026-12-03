import { Menu, Moon, Plus, Search, Shield, Sun } from 'lucide-react';
import { HEALTH_META, ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';

interface TopbarProps {
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onNewTask: () => void;
}

export function Topbar({ onOpenMobileMenu, onOpenCommandPalette, onNewTask }: TopbarProps) {
  const { data, currentUser, perms, navMode, activeProject, toggleTheme } = useWorkspace();

  if (!currentUser) return null;

  return (
    <header className="h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 z-20">
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Menu className="w-5 h-5" />
        </button>
        {navMode === 'portfolio' && <h1 className="text-base font-bold truncate">Executive Portfolio Dashboard</h1>}
        {navMode === 'mywork' && <h1 className="text-base font-bold truncate">My Work & Weekly Timesheets</h1>}
        {navMode === 'team' && <h1 className="text-base font-bold truncate">Team Directory & RBAC Permissions</h1>}
        {navMode === 'project' && activeProject && (
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeProject.color }} />
            <h1 className="text-base font-bold truncate">{activeProject.name}</h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                HEALTH_META[activeProject.health]?.badge
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[activeProject.health]?.dot}`} />
              {HEALTH_META[activeProject.health]?.label}
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onOpenCommandPalette}
          className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs text-slate-500 bg-slate-100/80 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 border border-slate-200/70 dark:border-slate-700 transition-colors"
        >
          <Search className="w-3.5 h-3.5" />
          <span>Search...</span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            Ctrl K
          </kbd>
        </button>

        <span
          className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
            ROLES[currentUser.role].badge
          }`}
        >
          <Shield className="w-3 h-3" />
          {ROLES[currentUser.role].label}
        </span>

        {navMode === 'project' && activeProject && perms.canEditTasks && (
          <button
            onClick={onNewTask}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Task</span>
          </button>
        )}

        <button
          onClick={toggleTheme}
          title="Toggle Theme"
          aria-label="Toggle Theme"
          className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {data.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
}
