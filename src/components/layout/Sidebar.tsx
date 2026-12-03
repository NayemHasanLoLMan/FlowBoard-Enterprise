import React, { useEffect } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  Calendar,
  CalendarRange,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  DollarSign,
  FileText,
  GitBranch,
  Kanban,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  Plus,
  Rocket,
  RotateCcw,
  Shield,
  Square,
  Sun,
  Sunrise,
  Upload,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { useTimer } from '../../context/TimerContext';
import { useWorkspace } from '../../context/WorkspaceContext';
import type { ProjectTabId } from '../../types';
import { formatTimer } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';

export type QuickActionKind = 'task' | 'requirement' | 'document' | 'meeting';

interface SidebarBtnProps {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active: boolean;
  collapsed: boolean;
  badge?: string | number;
  restricted?: boolean;
  onClick: () => void;
}

function SidebarBtn({ icon: Icon, label, active, collapsed, badge, restricted, onClick }: SidebarBtnProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={collapsed ? label : undefined}
      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
        active
          ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
          : restricted
          ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
      {!collapsed && <span className="truncate flex-1 text-left">{label}</span>}
      {!collapsed && restricted && <Lock className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />}
      {!collapsed && !restricted && badge !== undefined && badge !== 0 && (
        <span
          className={`text-[10px] font-mono px-1.5 py-0.2 rounded-md shrink-0 ${
            active
              ? 'bg-indigo-100 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-200'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}

function ActiveTimerBanner({ collapsed }: { collapsed: boolean }) {
  const { activeTimer, stopTimer } = useTimer();
  if (!activeTimer) return null;

  return (
    <div className="mx-2 mt-3 p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-2">
      <div className="min-w-0">
        {!collapsed && (
          <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 truncate">
            Tracking {activeTimer.taskKey}
          </div>
        )}
        <div className="text-xs font-mono font-bold text-rose-700 dark:text-rose-300">
          {formatTimer(activeTimer.elapsedSec)}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void stopTimer()}
        aria-label={`Stop timer for ${activeTimer.taskKey}`}
        title="Stop & Log Time"
        className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white shrink-0"
      >
        <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
      </button>
    </div>
  );
}

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  mobileOpen: boolean;
  setMobileOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onNewProject: () => void;
  onQuickAction: (action: QuickActionKind) => void;
}

export function Sidebar({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  onNewProject,
  onQuickAction,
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
    projectTab,
    setProjectTab,
    addToast,
    toggleTheme,
    logout,
    resetDemoData,
  } = useWorkspace();

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, setMobileOpen]);

  if (!currentUser) return null;

  const onlineCount = data.onlineUserIds?.length || 1;
  const roleMeta = ROLES[currentUser.role];

  const openTaskCount = activeProject
    ? activeProject.tasks.filter((t) => !isDoneColumnId(activeProject, t.columnId)).length
    : 0;
  const openIssueCount = activeProject
    ? activeProject.issues.filter((i) => i.status !== 'Resolved').length
    : 0;
  const docsCount = activeProject ? activeProject.docs.length + (activeProject.files?.length || 0) : 0;
  const upcomingMeetingsCount = activeProject
    ? activeProject.meetings.filter((m) => m.status === 'Upcoming').length
    : 0;

  const projectGroups: Array<{
    heading: string;
    items: Array<{
      id: ProjectTabId;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: string | number;
      restricted?: boolean;
    }>;
  }> = [
    {
      heading: 'Planning',
      items: [
        { id: 'overview', label: 'Summary', icon: LayoutDashboard },
        { id: 'timeline', label: 'Timeline', icon: CalendarRange },
        { id: 'sprints', label: 'Backlog', icon: Layers, badge: activeProject?.sprints.length || 0 },
        { id: 'board', label: 'Board', icon: Kanban, badge: openTaskCount },
        { id: 'requirements', label: 'Requirements', icon: ClipboardList, badge: activeProject?.requirements?.length || 0 },
      ],
    },
    {
      heading: 'Delivery',
      items: [
        { id: 'releases', label: 'Releases', icon: Rocket, badge: activeProject?.releases?.length || 0 },
        { id: 'reports', label: 'Reports', icon: BarChart3 },
        { id: 'issues', label: 'Issues & Risks', icon: AlertTriangle, badge: openIssueCount },
        { id: 'repo', label: 'Code', icon: GitBranch, restricted: !perms.canViewRepo },
      ],
    },
    {
      heading: 'Knowledge & Ops',
      items: [
        { id: 'docs', label: 'Pages & Files', icon: FileText, badge: docsCount },
        { id: 'meetings', label: 'Meetings', icon: Video, badge: upcomingMeetingsCount },
        { id: 'resources', label: 'People', icon: Users },
        { id: 'budget', label: 'Budget', icon: DollarSign, restricted: !perms.canViewBudget },
        { id: 'automations', label: 'Automation', icon: Zap, restricted: !perms.canManageAutomations },
      ],
    },
  ];

  const hasAnyQuickAction =
    Boolean(activeProject) &&
    (perms.canEditTasks || perms.canManageRequirements || perms.canEditDocs || perms.canManageMeetings);

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Workspace navigation"
        className={`fixed lg:static inset-y-0 left-0 z-50 flex flex-col bg-[#F7F8F9] dark:bg-[#1D2125] border-r border-slate-200 dark:border-slate-700 transition-all duration-200 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center shrink-0 shadow-sm">
              <Layers className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight truncate">FlowBoard</div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 truncate">
                  {data.organizationName}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Isolated Timer Banner */}
        <ActiveTimerBanner collapsed={collapsed} />

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-5">
          {/* Workspace Level */}
          <div className="space-y-0.5">
            {!collapsed && (
              <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Workspace
              </div>
            )}
            <SidebarBtn
              icon={Sunrise}
              label="My Dashboard"
              active={navMode === 'today'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('today');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={Briefcase}
              label="All Projects"
              active={navMode === 'portfolio'}
              collapsed={collapsed}
              badge={accessibleProjects.length}
              onClick={() => {
                setNavMode('portfolio');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={Calendar}
              label="Calendar"
              active={navMode === 'calendar'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('calendar');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={CheckSquare}
              label="My Work & Time"
              active={navMode === 'mywork'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('mywork');
                setMobileOpen(false);
              }}
            />
            {perms.canViewUsers && (
              <SidebarBtn
                icon={Shield}
                label="My Team & RBAC"
                active={navMode === 'team'}
                collapsed={collapsed}
                onClick={() => {
                  setNavMode('team');
                  setMobileOpen(false);
                }}
              />
            )}
          </div>

          {/* Project Switcher */}
          <div className="space-y-1">
            <div className="px-2 flex items-center justify-between mb-1">
              {!collapsed && (
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Projects ({accessibleProjects.length})
                </span>
              )}
              {perms.canCreateProject && (
                <button
                  type="button"
                  onClick={onNewProject}
                  aria-label="Create new project"
                  title="New Project"
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-indigo-600"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {accessibleProjects.map((p) => {
              const isSelected = activeProject?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-label={`Open project ${p.name}`}
                  title={collapsed ? p.name : undefined}
                  onClick={() => {
                    setActiveProjectId(p.id);
                    setNavMode('project');
                    setProjectTab('overview');
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
                    isSelected && navMode === 'project'
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold shadow-xs'
                      : isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} aria-hidden="true" />
                  {!collapsed && <span className="truncate flex-1 text-left">{p.name}</span>}
                  {!collapsed && (
                    <span
                      className={`text-[10px] font-mono ${
                        isSelected && navMode === 'project' ? 'text-slate-300 dark:text-slate-600' : 'text-slate-400'
                      }`}
                    >
                      {p.key}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Project Workspace Vertical Menu (Jira Planning / Delivery / Knowledge) */}
          {activeProject && (
            <div className="space-y-3 pt-2.5 border-t border-slate-200 dark:border-slate-700">
              {!collapsed && (
                <div className="px-2 flex items-center gap-2.5">
                  <div
                    className="w-7 h-7 rounded-[4px] text-white text-[11px] font-bold flex items-center justify-center shrink-0 shadow-xs"
                    style={{ backgroundColor: activeProject.color }}
                  >
                    {activeProject.key.slice(0, 2)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {activeProject.name}
                    </div>
                    <div className="text-[10px] text-slate-400">Software project</div>
                  </div>
                </div>
              )}
              {projectGroups.map((grp) => (
                <div key={grp.heading} className="space-y-0.5">
                  {!collapsed && (
                    <div className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      {grp.heading}
                    </div>
                  )}
                  {grp.items.map((item) => (
                    <SidebarBtn
                      key={item.id}
                      icon={item.icon}
                      label={item.label}
                      badge={item.badge}
                      restricted={item.restricted}
                      active={navMode === 'project' && projectTab === item.id}
                      collapsed={collapsed}
                      onClick={() => {
                        if (item.restricted) {
                          addToast(`${item.label} is restricted for ${roleMeta.label}`, 'error');
                          return;
                        }
                        setNavMode('project');
                        setProjectTab(item.id);
                        setMobileOpen(false);
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          )}
        </nav>

        {/* Always-Accessible Quick Actions (Page 12) */}
        {!collapsed && hasAnyQuickAction && (
          <div className="px-3 py-2.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 shrink-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
              Quick Actions
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold">
              {perms.canEditTasks && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('task');
                    setMobileOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" /> Task
                </button>
              )}
              {perms.canManageRequirements && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('requirement');
                    setMobileOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <ClipboardList className="w-3 h-3 text-indigo-500" aria-hidden="true" /> Req
                </button>
              )}
              {perms.canEditDocs && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('document');
                    setMobileOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Upload className="w-3 h-3 text-indigo-500" aria-hidden="true" /> Upload
                </button>
              )}
              {perms.canManageMeetings && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('meeting');
                    setMobileOpen(false);
                  }}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Video className="w-3 h-3 text-indigo-500" aria-hidden="true" /> Meeting
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom User Controls (Zero client-side role escalation!) */}
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5 shrink-0">
          {!collapsed && (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70">
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-full ${currentUser.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>
                  {currentUser.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{currentUser.name}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {roleMeta.label}
                  </div>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[10px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  {onlineCount} online
                </span>
                <span className="truncate max-w-[120px]">{currentUser.email}</span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void toggleTheme()}
              aria-label={data.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title="Toggle Dark/Light Theme"
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              {data.theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {!collapsed && <span>{data.theme === 'dark' ? 'Light' : 'Dark'}</span>}
            </button>
            {perms.canResetWorkspace && (
              <button
                type="button"
                onClick={resetDemoData}
                aria-label="Reset workspace data"
                title="Reset Workspace Database"
                className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {!collapsed && <span>Reset</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              title="Sign Out"
              className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-slate-200 dark:border-slate-700"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
