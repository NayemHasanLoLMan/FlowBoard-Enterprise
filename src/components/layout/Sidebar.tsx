import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Briefcase,
  Calendar,
  CalendarRange,
  CheckSquare,
  ChevronDown,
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
import { FlowBoardMark } from '../common/FlowBoardMark';

export type QuickActionKind = 'task' | 'requirement' | 'document' | 'meeting';

interface SidebarBtnProps {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  active: boolean;
  collapsed: boolean;
  badge?: string | number;
  restricted?: boolean;
  onClick: () => void;
  onPrefetch?: () => void;
}

function SidebarBtn({
  icon: Icon,
  label,
  active,
  collapsed,
  badge,
  restricted,
  onClick,
  onPrefetch,
}: SidebarBtnProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      aria-label={label}
      title={collapsed ? label : undefined}
      className={`relative w-full h-8.5 flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] transition-colors ${
        active
          ? 'bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-50 font-medium border border-slate-200/90 dark:border-slate-700/80 shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
          : restricted
          ? 'text-slate-400/50 dark:text-slate-600 cursor-not-allowed font-normal border border-transparent'
          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 font-normal border border-transparent'
      }`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-indigo-600 dark:bg-indigo-400"
        />
      )}
      <Icon
        className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500'}`}
        strokeWidth={1.5}
        aria-hidden="true"
      />
      {!collapsed && <span className="truncate flex-1 text-left">{label}</span>}
      {!collapsed && restricted && <Lock className="w-3.5 h-3.5 shrink-0 text-slate-400" strokeWidth={1.5} aria-hidden="true" />}
      {!collapsed && !restricted && badge !== undefined && badge !== 0 && (
        <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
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
    <div className="mx-3 mt-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-2">
      <div className="min-w-0">
        {!collapsed && (
          <div className="font-mono text-[11px] text-rose-600 dark:text-rose-400 truncate">
            Tracking {activeTimer.taskKey}
          </div>
        )}
        <div className="text-xs font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
          {formatTimer(activeTimer.elapsedSec)}
        </div>
      </div>
      <button
        type="button"
        onClick={() => void stopTimer()}
        aria-label={`Stop timer for ${activeTimer.taskKey}`}
        title="Stop and log time"
        className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white shrink-0 transition-colors"
      >
        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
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
  onPrefetchTab?: (tab: ProjectTabId) => void;
}

export function Sidebar({
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
  onNewProject,
  onQuickAction,
  onPrefetchTab,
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

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    Planning: true,
    Delivery: false,
    'Knowledge & operations': false,
  });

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
      icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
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
        { id: 'issues', label: 'Issues & risks', icon: AlertTriangle, badge: openIssueCount },
        { id: 'repo', label: 'Code', icon: GitBranch, restricted: !perms.canViewRepo },
      ],
    },
    {
      heading: 'Knowledge & operations',
      items: [
        { id: 'docs', label: 'Pages & files', icon: FileText, badge: docsCount },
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
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] z-40 lg:hidden fb-modal-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Workspace navigation"
        className={`fixed lg:static inset-y-0 left-0 z-50 flex flex-col bg-slate-100/90 dark:bg-[#0D0E12] border-r border-slate-200/90 dark:border-slate-800/90 transition-[transform,width] duration-200 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FlowBoardMark size={28} />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[15px] font-medium tracking-[-0.01em] text-slate-900 dark:text-slate-100 leading-tight truncate">
                  FlowBoard
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                  {data.organizationName}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden lg:flex p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500 transition-colors"
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
            ) : (
              <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
            )}
          </button>
        </div>

        {/* Isolated Timer Banner */}
        <ActiveTimerBanner collapsed={collapsed} />

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {/* Workspace Level */}
          <div className="space-y-1">
            {!collapsed && <div className="px-2.5 text-xs font-medium text-slate-400 mb-2">Workspace</div>}
            <SidebarBtn
              icon={Sunrise}
              label="Today"
              active={navMode === 'today'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('today');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={Briefcase}
              label="Portfolio"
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
              label="My work & time"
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
                label="Team & access"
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
            <div className="px-2.5 flex items-center justify-between mb-2">
              {!collapsed && (
                <span className="text-xs font-medium text-slate-400">
                  Projects <span className="font-mono tabular-nums ml-1">{accessibleProjects.length}</span>
                </span>
              )}
              {perms.canCreateProject && (
                <button
                  type="button"
                  onClick={onNewProject}
                  aria-label="Create new project"
                  title="New project"
                  className="p-1 rounded-md hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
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
                  className={`w-full h-8.5 flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] transition-colors ${
                    isSelected && navMode === 'project'
                      ? 'bg-slate-900 text-slate-50 dark:bg-slate-100 dark:text-slate-950 font-medium'
                      : isSelected
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-medium border border-slate-200/80 dark:border-slate-700/80'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} aria-hidden="true" />
                  {!collapsed && <span className="truncate flex-1 text-left">{p.name}</span>}
                  {!collapsed && (
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        isSelected && navMode === 'project'
                          ? 'text-slate-300 dark:text-slate-600'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {p.key}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Project Workspace Vertical Menu (Progressive Disclosure) */}
          {activeProject && (
            <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-slate-800">
              {projectGroups.map((grp) => {
                const grpHasActive = navMode === 'project' && grp.items.some((item) => item.id === projectTab);
                const isOpen = collapsed || Boolean(openGroups[grp.heading]) || grpHasActive;
                return (
                  <div key={grp.heading} className="space-y-1">
                    {!collapsed && (
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpenGroups((prev) => ({ ...prev, [grp.heading]: !prev[grp.heading] }))
                        }
                        className="w-full px-2.5 py-1 flex items-center justify-between text-xs font-medium text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md transition-colors"
                      >
                        <span>{grp.heading}</span>
                        <span className="inline-flex items-center gap-1.5">
                          {!isOpen && (
                            <span className="font-mono text-[10px] tabular-nums text-slate-400">
                              {grp.items.length}
                            </span>
                          )}
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform duration-200 ${
                              isOpen ? 'rotate-0' : '-rotate-90'
                            }`}
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                        </span>
                      </button>
                    )}
                    <div className="fb-collapse" data-open={isOpen}>
                      <div className="fb-collapse-inner space-y-1">
                        {grp.items.map((item) => (
                          <SidebarBtn
                            key={item.id}
                            icon={item.icon}
                            label={item.label}
                            badge={item.badge}
                            restricted={item.restricted}
                            active={navMode === 'project' && projectTab === item.id}
                            collapsed={collapsed}
                            onPrefetch={!item.restricted && onPrefetchTab ? () => onPrefetchTab(item.id) : undefined}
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
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        {/* Quick Actions */}
        {!collapsed && hasAnyQuickAction && (
          <div className="px-3 py-3 border-t border-slate-200/80 dark:border-slate-800 shrink-0">
            <div className="text-xs font-medium text-slate-400 mb-2">Quick actions</div>
            <div className="grid grid-cols-2 gap-1.5 text-xs font-medium">
              {perms.canEditTasks && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('task');
                    setMobileOpen(false);
                  }}
                  className="h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white transition-[background-color,transform]"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" /> Task
                </button>
              )}
              {perms.canManageRequirements && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('requirement');
                    setMobileOpen(false);
                  }}
                  className="h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} aria-hidden="true" /> Req
                </button>
              )}
              {perms.canEditDocs && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('document');
                    setMobileOpen(false);
                  }}
                  className="h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} aria-hidden="true" /> Upload
                </button>
              )}
              {perms.canManageMeetings && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('meeting');
                    setMobileOpen(false);
                  }}
                  className="h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Video className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.5} aria-hidden="true" /> Meeting
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom User Controls */}
        <div className="p-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
          {!collapsed && (
            <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-full ${currentUser.color} text-white text-xs font-medium flex items-center justify-center shrink-0`}
                >
                  {currentUser.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">{currentUser.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{roleMeta.label}</div>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between font-mono text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5 tabular-nums">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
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
              title="Toggle theme"
              className="flex-1 h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 transition-colors"
            >
              {data.theme === 'dark' ? (
                <Sun className="w-3.5 h-3.5" strokeWidth={1.5} />
              ) : (
                <Moon className="w-3.5 h-3.5" strokeWidth={1.5} />
              )}
              {!collapsed && <span>{data.theme === 'dark' ? 'Light' : 'Dark'}</span>}
            </button>
            {perms.canResetWorkspace && (
              <button
                type="button"
                onClick={resetDemoData}
                aria-label="Reset workspace data"
                title="Reset workspace"
                className="flex-1 h-8 flex items-center justify-center gap-1.5 px-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                {!collapsed && <span>Reset</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              title="Sign out"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-slate-200/80 dark:border-slate-800 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
