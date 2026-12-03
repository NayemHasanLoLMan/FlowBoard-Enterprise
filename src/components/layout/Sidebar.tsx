import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { HEALTH_META, ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { formatTimer } from '../../utils/dates';

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  mobileOpen: boolean;
  setMobileOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onNewProject: () => void;
}

function SidebarBtn({
  active,
  collapsed,
  icon: Icon,
  label,
  onClick,
}: {
  active: boolean;
  collapsed: boolean;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
        active
          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}

export function Sidebar({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  onNewProject,
}: SidebarProps) {
  const {
    data,
    currentUser,
    perms,
    accessibleProjects,
    activeProject,
    navMode,
    setNavMode,
    setActiveProjectId,
    activeTimer,
    stopTimer,
    quickLogin,
    resetDemoData,
    logout,
  } = useWorkspace();

  if (!currentUser) return null;

  return (
    <>
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-30 lg:hidden"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 flex flex-col transition-all duration-200 shrink-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${collapsed ? 'lg:w-16 w-64' : 'w-64'}`}
      >
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <FolderKanban className="w-4 h-4" />
            </div>
            {!collapsed && (
              <div className="truncate">
                <span className="font-bold text-sm tracking-tight block leading-none">FlowBoard</span>
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                  Enterprise
                </span>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <button onClick={() => setMobileOpen(false)} aria-label="Close navigation" className="lg:hidden p-1.5 text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        {activeTimer && (
          <div className="mx-2.5 mt-3 p-2.5 rounded-xl bg-indigo-600 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-indigo-200 font-semibold">
                  Tracking {activeTimer.taskKey}
                </p>
                {!collapsed && <p className="text-sm font-mono font-bold">{formatTimer(activeTimer.elapsedSec)}</p>}
              </div>
              <button
                onClick={stopTimer}
                title="Stop & Log Time"
                className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 transition-colors shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto py-4 px-2.5 space-y-6">
          <div>
            {!collapsed && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Workspace
              </p>
            )}
            <nav className="space-y-1">
              <SidebarBtn
                active={navMode === 'portfolio'}
                collapsed={collapsed}
                icon={LayoutDashboard}
                label="Overall Portfolio"
                onClick={() => {
                  setNavMode('portfolio');
                  setMobileOpen(false);
                }}
              />
              <SidebarBtn
                active={navMode === 'mywork'}
                collapsed={collapsed}
                icon={CheckSquare}
                label="My Work & Time"
                onClick={() => {
                  setNavMode('mywork');
                  setMobileOpen(false);
                }}
              />
              {perms.canViewUsers && (
                <SidebarBtn
                  active={navMode === 'team'}
                  collapsed={collapsed}
                  icon={Shield}
                  label="Team & Permissions"
                  onClick={() => {
                    setNavMode('team');
                    setMobileOpen(false);
                  }}
                />
              )}
            </nav>
          </div>

          <div>
            <div className="flex items-center justify-between px-2.5 mb-1.5">
              {!collapsed && (
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Projects ({accessibleProjects.length})
                </p>
              )}
              {!collapsed && perms.canCreateProject && (
                <button
                  onClick={onNewProject}
                  title="New Project"
                  className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="space-y-1">
              {accessibleProjects.map((p) => {
                const isActive = navMode === 'project' && activeProject?.id === p.id;
                const hMeta = HEALTH_META[p.health] || HEALTH_META['on-track'];
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      setActiveProjectId(p.id);
                      setNavMode('project');
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                      {!collapsed && <span className="truncate">{p.name}</span>}
                    </div>
                    {!collapsed && <span title={hMeta.label} className={`w-2 h-2 rounded-full shrink-0 ${hMeta.dot}`} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
          {!collapsed && (
            <div className="px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-1.5">
                <span
                  className={`w-7 h-7 rounded-full ${currentUser.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0`}
                >
                  {currentUser.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">{currentUser.name}</p>
                  <p className="text-[10px] text-slate-400 truncate">{ROLES[currentUser.role].label}</p>
                </div>
              </div>
              <select
                value={currentUser.id}
                onChange={(e) => quickLogin(e.target.value)}
                aria-label="Quick switch role"
                className="w-full text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 outline-none cursor-pointer"
              >
                {data.users.slice(0, 4).map((u) => (
                  <option key={u.id} value={u.id}>
                    Switch: {u.name} ({u.role.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button
              onClick={resetDemoData}
              title="Reset Demo Data"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {!collapsed && <span>Reset</span>}
            </button>
            <button
              onClick={logout}
              title="Sign Out"
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              {!collapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
