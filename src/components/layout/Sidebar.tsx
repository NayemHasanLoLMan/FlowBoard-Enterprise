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
  Crown,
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
import { useLocale } from '../../utils/i18n';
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
      className={`relative w-full h-9.5 flex items-center gap-2.5 px-3 rounded-xl text-[13.5px] transition-[background-color,border-color,color,transform,box-shadow] duration-200 ${
        active
          ? 'bg-white dark:bg-white/[0.08] text-slate-900 dark:text-slate-50 font-medium border border-slate-200/90 dark:border-white/12 shadow-[0_4px_14px_rgba(0,0,0,0.08)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.35)]'
          : restricted
          ? 'text-slate-400/50 dark:text-slate-600 cursor-not-allowed font-normal border border-transparent'
          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white/60 dark:hover:bg-white/[0.05] hover:translate-x-0.5 font-normal border border-transparent'
      }`}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-indigo-500 shadow-[0_0_10px_rgba(200,82,37,0.75)]"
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
        <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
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
          <div className="font-mono text-xs text-rose-600 dark:text-rose-400 truncate">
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
    setActiveTaskId,
    setFocusedEntityId,
    addToast,
    toggleTheme,
    logout,
    resetDemoData,
  } = useWorkspace();

  const { locale, setLocale, t } = useLocale();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => ({
    Planning: true,
    Delivery: currentUser?.role === 'dev',
    'Knowledge & operations': false,
  }));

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
        { id: 'overview', label: t('overview'), icon: LayoutDashboard },
        { id: 'timeline', label: t('timeline'), icon: CalendarRange },
        { id: 'sprints', label: t('sprints'), icon: Layers, badge: activeProject?.sprints.length || 0 },
        { id: 'board', label: t('board'), icon: Kanban, badge: openTaskCount },
        { id: 'requirements', label: t('requirements'), icon: ClipboardList, badge: activeProject?.requirements?.length || 0 },
      ],
    },
    {
      heading: 'Delivery',
      items: [
        { id: 'releases', label: t('releases'), icon: Rocket, badge: activeProject?.releases?.length || 0 },
        { id: 'reports', label: t('reports'), icon: BarChart3 },
        { id: 'issues', label: t('issues'), icon: AlertTriangle, badge: openIssueCount },
        { id: 'repo', label: t('repo'), icon: GitBranch, restricted: !perms.canViewRepo },
      ],
    },
    {
      heading: 'Knowledge & operations',
      items: [
        { id: 'docs', label: t('docs'), icon: FileText, badge: docsCount },
        { id: 'meetings', label: t('meetings'), icon: Video, badge: upcomingMeetingsCount },
        { id: 'resources', label: t('people'), icon: Users },
        { id: 'budget', label: t('budget'), icon: DollarSign, restricted: !perms.canViewBudget },
        { id: 'automations', label: t('automation'), icon: Zap, restricted: !perms.canManageAutomations },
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
        className={`fixed lg:static inset-y-0 left-0 z-50 flex flex-col fb-glass-sidebar border-r border-slate-200/80 dark:border-white/8 transition-[transform,width] duration-300 ${
          collapsed ? 'lg:w-16' : 'lg:w-64'
        } ${mobileOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className="h-16 px-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-white/8 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FlowBoardMark size={28} />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[15px] font-medium tracking-[-0.01em] text-slate-900 dark:text-slate-100 leading-tight truncate">
                  FlowBoard
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 truncate leading-tight">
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
            {!collapsed && <div className="px-2.5 text-xs font-medium text-slate-400 mb-2">{t('workspace')}</div>}
            <SidebarBtn
              icon={Sunrise}
              label={t('today')}
              active={navMode === 'today'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('today');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={Briefcase}
              label={t('portfolio')}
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
              label={t('calendar')}
              active={navMode === 'calendar'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('calendar');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={CheckSquare}
              label={t('myWork')}
              active={navMode === 'mywork'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('mywork');
                setMobileOpen(false);
              }}
            />
            <SidebarBtn
              icon={Shield}
              label={perms.canViewUsers ? t('teamAccess') : t('securityApi')}
              active={navMode === 'team'}
              collapsed={collapsed}
              onClick={() => {
                setNavMode('team');
                setMobileOpen(false);
              }}
            />
            {currentUser.isSuperAdmin && (
              <SidebarBtn
                icon={Crown}
                label={t('platformAdmin')}
                active={navMode === 'superadmin'}
                collapsed={collapsed}
                onClick={() => {
                  setNavMode('superadmin');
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
                    setActiveTaskId(null);
                    setFocusedEntityId(null);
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
                      className={`font-mono text-xs tabular-nums ${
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
                            <span className="font-mono text-xs tabular-nums text-slate-400">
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
                              setActiveTaskId(null);
                              setFocusedEntityId(null);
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
          <div className="px-3 py-3 border-t border-slate-200/80 dark:border-white/8 shrink-0">
            <div className="text-xs font-medium text-slate-400 mb-2">Quick actions</div>
            <div className="grid grid-cols-2 gap-2 text-xs font-medium">
              {perms.canEditTasks && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('task');
                    setMobileOpen(false);
                  }}
                  className="fb-btn-primary !h-9.5 !px-3 !text-xs !rounded-xl"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" /> Task
                </button>
              )}
              {perms.canManageRequirements && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('requirement');
                    setMobileOpen(false);
                  }}
                  className="fb-btn-glass !h-9.5 !px-3 !text-xs !rounded-xl"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.6} aria-hidden="true" /> Req
                </button>
              )}
              {perms.canEditDocs && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('document');
                    setMobileOpen(false);
                  }}
                  className="fb-btn-glass !h-9.5 !px-3 !text-xs !rounded-xl"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.6} aria-hidden="true" /> Upload
                </button>
              )}
              {perms.canManageMeetings && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickAction('meeting');
                    setMobileOpen(false);
                  }}
                  className="fb-btn-glass !h-9.5 !px-3 !text-xs !rounded-xl"
                >
                  <Video className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.6} aria-hidden="true" /> Meeting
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
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                    <span>{roleMeta.label}</span>
                    {currentUser.isSuperAdmin && (
                      <span className="font-mono text-xs text-amber-500">• Super Admin</span>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between font-mono text-xs text-slate-400">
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
              className="fb-btn-glass flex-1 !h-9.5 !px-2.5 !text-xs !rounded-xl"
            >
              {data.theme === 'dark' ? (
                <Sun className="w-4 h-4" strokeWidth={1.6} />
              ) : (
                <Moon className="w-4 h-4" strokeWidth={1.6} />
              )}
              {!collapsed && <span>{data.theme === 'dark' ? t('light') : t('dark')}</span>}
            </button>
            <button
              type="button"
              onClick={() => setLocale(locale === 'en' ? 'bn' : 'en')}
              aria-label={locale === 'en' ? 'Switch language to Bengali' : 'Switch language to English'}
              title="Switch language (EN / বাংলা)"
              className="fb-btn-glass !h-9.5 !px-2.5 !text-xs !rounded-xl font-mono font-semibold"
            >
              {locale === 'en' ? 'বাং' : 'EN'}
            </button>
            {data.allowDemoLogin && perms.canResetWorkspace && currentUser.isSuperAdmin && (
              <button
                type="button"
                onClick={resetDemoData}
                aria-label="Reset workspace data"
                title="Reset workspace"
                className="fb-btn-glass flex-1 !h-9.5 !px-2.5 !text-xs !rounded-xl"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.6} />
                {!collapsed && <span>Reset</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              title="Sign out"
              className="fb-btn-glass !h-9.5 !w-9.5 !p-0 !rounded-xl text-slate-400 hover:text-rose-500"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
