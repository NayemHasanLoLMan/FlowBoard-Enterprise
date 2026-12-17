import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  ClipboardList,
  DollarSign,
  FileText,
  GitBranch,
  Kanban,
  Layers,
  LayoutDashboard,
  Lock,
  Rocket,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { ROLES } from './constants/rbac';
import { TimerProvider, useTimer } from './context/TimerContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { api, ApiError } from './services/api';
import type { BoardSubView, ProjectTabId } from './types';
import { getProjectFinancials } from './utils/financials';
import { relDate } from './utils/dates';
import { CommandPalette } from './components/common/CommandPalette';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastStack } from './components/common/ToastStack';
import { ViewSkeleton } from './components/common/UIPrimitives';
import { WorkspaceSkeleton } from './components/common/WorkspaceSkeleton';
import { AuthScreen } from './components/layout/AuthScreen';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import { Sidebar, type QuickActionKind } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { ImportCsvModal } from './components/modals/ImportCsvModal';
import { ShortcutsModal } from './components/modals/ShortcutsModal';
import {
  NewExpenseModal,
  NewIssueModal,
  NewProjectModal,
  NewRuleModal,
  NewTaskModal,
} from './components/modals/Modals';
import { PortfolioDashboard } from './components/views/PortfolioDashboard';
import { TodayHomeView } from './components/views/TodayHomeView';

const loadProductOverviewPage = () => import('./components/views/ProductOverviewPage');
const ProductOverviewPage = lazy(() => loadProductOverviewPage().then((m) => ({ default: m.ProductOverviewPage })));

const loadTaskDetailDrawer = () => import('./components/drawer/TaskDetailDrawer');
const loadCopilotDrawer = () => import('./components/drawer/CopilotDrawer');
const loadProjectAutomationsTab = () => import('./components/project/ProjectAutomationsTab');
const loadProjectBoardTab = () => import('./components/project/ProjectBoardTab');
const loadProjectBudgetTab = () => import('./components/project/ProjectBudgetTab');
const loadProjectDocsTab = () => import('./components/project/ProjectDocsTab');
const loadProjectIssuesTab = () => import('./components/project/ProjectIssuesTab');
const loadProjectMeetingsTab = () => import('./components/project/ProjectMeetingsTab');
const loadProjectOverviewTab = () => import('./components/project/ProjectOverviewTab');
const loadProjectReleasesTab = () => import('./components/project/ProjectReleasesTab');
const loadProjectRepoTab = () => import('./components/project/ProjectRepoTab');
const loadProjectReportsTab = () => import('./components/project/ProjectReportsTab');
const loadProjectRequirementsTab = () => import('./components/project/ProjectRequirementsTab');
const loadProjectResourcesTab = () => import('./components/project/ProjectResourcesTab');
const loadProjectSprintsTab = () => import('./components/project/ProjectSprintsTab');
const loadProjectTimelineTab = () => import('./components/project/ProjectTimelineTab');
const loadCalendarView = () => import('./components/views/CalendarView');
const loadMyWorkView = () => import('./components/views/MyWorkView');
const loadTeamPermissionsView = () => import('./components/views/TeamPermissionsView');
const loadSuperAdminView = () => import('./components/views/SuperAdminView');
const loadClientPortalView = () => import('./components/views/ClientPortalView');

const TaskDetailDrawer = lazy(() => loadTaskDetailDrawer().then((m) => ({ default: m.TaskDetailDrawer })));
const CopilotDrawer = lazy(() => loadCopilotDrawer().then((m) => ({ default: m.CopilotDrawer })));
const ClientPortalView = lazy(() => loadClientPortalView().then((m) => ({ default: m.ClientPortalView })));
const ProjectAutomationsTab = lazy(() => loadProjectAutomationsTab().then((m) => ({ default: m.ProjectAutomationsTab })));
const ProjectBoardTab = lazy(() => loadProjectBoardTab().then((m) => ({ default: m.ProjectBoardTab })));
const ProjectBudgetTab = lazy(() => loadProjectBudgetTab().then((m) => ({ default: m.ProjectBudgetTab })));
const ProjectDocsTab = lazy(() => loadProjectDocsTab().then((m) => ({ default: m.ProjectDocsTab })));
const ProjectIssuesTab = lazy(() => loadProjectIssuesTab().then((m) => ({ default: m.ProjectIssuesTab })));
const ProjectMeetingsTab = lazy(() => loadProjectMeetingsTab().then((m) => ({ default: m.ProjectMeetingsTab })));
const ProjectOverviewTab = lazy(() => loadProjectOverviewTab().then((m) => ({ default: m.ProjectOverviewTab })));
const ProjectReleasesTab = lazy(() => loadProjectReleasesTab().then((m) => ({ default: m.ProjectReleasesTab })));
const ProjectRepoTab = lazy(() => loadProjectRepoTab().then((m) => ({ default: m.ProjectRepoTab })));
const ProjectReportsTab = lazy(() => loadProjectReportsTab().then((m) => ({ default: m.ProjectReportsTab })));
const ProjectRequirementsTab = lazy(() => loadProjectRequirementsTab().then((m) => ({ default: m.ProjectRequirementsTab })));
const ProjectResourcesTab = lazy(() => loadProjectResourcesTab().then((m) => ({ default: m.ProjectResourcesTab })));
const ProjectSprintsTab = lazy(() => loadProjectSprintsTab().then((m) => ({ default: m.ProjectSprintsTab })));
const ProjectTimelineTab = lazy(() => loadProjectTimelineTab().then((m) => ({ default: m.ProjectTimelineTab })));
const CalendarView = lazy(() => loadCalendarView().then((m) => ({ default: m.CalendarView })));
const MyWorkView = lazy(() => loadMyWorkView().then((m) => ({ default: m.MyWorkView })));
const TeamPermissionsView = lazy(() => loadTeamPermissionsView().then((m) => ({ default: m.TeamPermissionsView })));
const SuperAdminView = lazy(() => loadSuperAdminView().then((m) => ({ default: m.SuperAdminView })));

const TAB_LOADERS: Record<ProjectTabId, () => Promise<unknown>> = {
  overview: loadProjectOverviewTab,
  requirements: loadProjectRequirementsTab,
  sprints: loadProjectSprintsTab,
  board: loadProjectBoardTab,
  timeline: loadProjectTimelineTab,
  releases: loadProjectReleasesTab,
  reports: loadProjectReportsTab,
  issues: loadProjectIssuesTab,
  docs: loadProjectDocsTab,
  resources: loadProjectResourcesTab,
  budget: loadProjectBudgetTab,
  meetings: loadProjectMeetingsTab,
  repo: loadProjectRepoTab,
  automations: loadProjectAutomationsTab,
};

type SubNavGroup = 'planning' | 'delivery' | 'operations';

interface TabDef {
  id: ProjectTabId;
  group: SubNavGroup;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  restricted?: boolean;
}

const GROUP_LABELS: Record<SubNavGroup, string> = {
  planning: 'Planning',
  delivery: 'Delivery',
  operations: 'Knowledge & ops',
};

function WorkspaceApp() {
  const {
    data,
    loading,
    currentUser,
    perms,
    accessibleProjects,
    activeProject,
    navMode,
    setNavMode,
    setActiveProjectId,
    projectTab,
    setProjectTab,
    activeTaskId,
    setActiveTaskId,
    focusedEntityId,
    setFocusedEntityId,
    toasts,
    addToast,
    dismissToast,
    confirmDialog,
    setConfirmDialog,
    applyWorkspace,
    openTaskInProject,
    navigateToProjectTab,
    toggleTheme,
    allowDemoLogin,
    allowPublicRegistration,
    demoUsers,
    demoLogin,
  } = useWorkspace();

  const { cancelTimerIfTask } = useTimer();

  const [boardSubView, setBoardSubView] = useState<BoardSubView>('kanban');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [filterProjectId, setFilterProjectId] = useState<string | undefined>(activeProject?.id);
  if (activeProject?.id !== filterProjectId) {
    setFilterProjectId(activeProject?.id);
    setSearchQuery('');
    setPriorityFilter('all');
    setAssigneeFilter('all');
  }

  const [showNewTaskModal, setShowNewTaskModal] = useState(false);
  const [newTaskDefaultCol, setNewTaskDefaultCol] = useState<string | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showNewIssueModal, setShowNewIssueModal] = useState(false);
  const [showNewExpenseModal, setShowNewExpenseModal] = useState(false);
  const [showNewRuleModal, setShowNewRuleModal] = useState(false);
  const [showImportCsvModal, setShowImportCsvModal] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [showCopilot, setShowCopilot] = useState(false);
  const [unauthView, setUnauthView] = useState<'overview' | 'auth'>(() => {
    if (typeof window === 'undefined') return 'overview';
    const params = new URLSearchParams(window.location.search);
    if (params.get('invite') || params.get('auth')) return 'auth';
    return 'overview';
  });
  const [authInitialMode, setAuthInitialMode] = useState<'login' | 'register' | 'invite'>(() => {
    if (typeof window === 'undefined') return 'login';
    const params = new URLSearchParams(window.location.search);
    if (params.get('invite')) return 'invite';
    if (params.get('auth') === 'register') return 'register';
    return 'login';
  });
  const [pendingOps, setPendingOps] = useState(0);
  const [wasAuthed, setWasAuthed] = useState(Boolean(currentUser));
  const isAuthed = Boolean(currentUser);
  if (wasAuthed !== isAuthed) {
    setWasAuthed(isAuthed);
    if (!isAuthed) {
      setUnauthView('overview');
      setAuthInitialMode('login');
      setShowCopilot(false);
      setShowNewTaskModal(false);
      setShowNewProjectModal(false);
      setShowNewIssueModal(false);
      setShowNewExpenseModal(false);
      setShowNewRuleModal(false);
      setShowImportCsvModal(false);
      setShowShortcutsModal(false);
      setCmdOpen(false);
      setMobileMenuOpen(false);
    }
  }

  useEffect(() => {
    if (isAuthed) return;
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('invite')) {
        setAuthInitialMode('invite');
        setUnauthView('auth');
      } else if (params.get('auth') === 'register') {
        setAuthInitialMode('register');
        setUnauthView('auth');
      } else if (params.get('auth')) {
        setAuthInitialMode('login');
        setUnauthView('auth');
      } else {
        setUnauthView('overview');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isAuthed]);

  const anyModalOpen =
    cmdOpen ||
    Boolean(activeTaskId) ||
    showCopilot ||
    showNewTaskModal ||
    showNewProjectModal ||
    showNewIssueModal ||
    showNewExpenseModal ||
    showNewRuleModal ||
    showImportCsvModal ||
    showShortcutsModal ||
    Boolean(confirmDialog);

  useEffect(() => {
    if (!isAuthed) return;
    let gPrefix = false;
    let gTimer: ReturnType<typeof setTimeout> | null = null;
    const clearG = () => {
      gPrefix = false;
      if (gTimer) {
        clearTimeout(gTimer);
        gTimer = null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || anyModalOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsModal(true);
        return;
      }
      if (gPrefix) {
        clearG();
        if (key === 't') {
          e.preventDefault();
          setNavMode('today');
        } else if (key === 'c') {
          e.preventDefault();
          setNavMode('calendar');
        } else if (key === 'p') {
          e.preventDefault();
          setNavMode('portfolio');
        } else if (key === 'm') {
          e.preventDefault();
          setNavMode('mywork');
        } else if (key === 'b' && activeProject) {
          e.preventDefault();
          setNavMode('project');
          setProjectTab('board');
        } else if (key === 's' && activeProject) {
          e.preventDefault();
          setNavMode('project');
          setProjectTab('sprints');
        }
        return;
      }
      if (key === 'g') {
        gPrefix = true;
        gTimer = setTimeout(clearG, 900);
        return;
      }
      if (key === 'c' && activeProject && perms.canEditTasks) {
        e.preventDefault();
        setNewTaskDefaultCol(activeProject.columns[1]?.id || activeProject.columns[0]?.id || null);
        setShowNewTaskModal(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearG();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAuthed, anyModalOpen, activeProject, perms.canEditTasks, setNavMode, setProjectTab]);

  const activeFinancials = useMemo(
    () => (activeProject ? getProjectFinancials(activeProject, data.users) : null),
    [activeProject, data.users]
  );

  const runAction = async (fn: () => Promise<void>): Promise<boolean> => {
    setPendingOps((n) => n + 1);
    try {
      await fn();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OPTIMISTIC_LOCK_CONFLICT' && err.workspace) {
        applyWorkspace(err.workspace);
        addToast('Project was updated by someone else — refreshed to latest version. Please retry.', 'error');
        return false;
      }
      addToast(err instanceof Error ? err.message : 'Operation failed', 'error');
      return false;
    } finally {
      setPendingOps((n) => Math.max(0, n - 1));
    }
  };

  const updateTaskWithGuardrails = async (
    projectId: string,
    taskId: string,
    patch: Record<string, unknown>,
    showTriggeredToast = false
  ): Promise<boolean> => {
    const execUpdate = async (overrideGuardrails = false) => {
      try {
        const res = await api.updateTask(projectId, taskId, overrideGuardrails ? { ...patch, overrideGuardrails: true } : patch);
        applyWorkspace(res.workspace);
        if (showTriggeredToast && res.triggered.length > 0) {
          addToast(`Automation ran: ${res.triggered[0]}`, 'info');
        }
      } catch (err) {
        if (err instanceof ApiError && err.code === 'WORKFLOW_GUARDRAIL' && err.data?.canOverride) {
          const violations = Array.isArray(err.data.violations) ? (err.data.violations as string[]) : [err.message];
          setConfirmDialog({
            title: 'Workflow Guardrail Blocked Transition',
            message: `${violations.join(' ')} Override this guardrail and log an audit entry?`,
            confirmLabel: 'Override & Update',
            variant: 'danger',
            onConfirm: () => {
              void runAction(() => execUpdate(true));
            },
          });
          return;
        }
        throw err;
      }
    };
    return runAction(() => execUpdate(Boolean(patch.overrideGuardrails)));
  };

  const prefetchTab = useCallback((tab: ProjectTabId) => {
    void TAB_LOADERS[tab]?.();
  }, []);

  if (loading) {
    return <WorkspaceSkeleton />;
  }

  if (!currentUser) {
    return (
      <>
        {unauthView === 'overview' ? (
          <Suspense fallback={<WorkspaceSkeleton />}>
            <ProductOverviewPage
              theme={data.theme}
              onToggleTheme={toggleTheme}
              allowDemoLogin={allowDemoLogin}
              allowPublicRegistration={allowPublicRegistration}
              demoUsers={demoUsers}
              onDemoLogin={demoLogin}
              onOpenAuth={(mode) => {
                setAuthInitialMode(mode);
                setUnauthView('auth');
                const nextUrl = `/?auth=${mode}`;
                if (window.location.pathname + window.location.search !== nextUrl) {
                  window.history.pushState(null, '', nextUrl);
                }
              }}
            />
          </Suspense>
        ) : (
          <AuthScreen
            key={authInitialMode}
            initialMode={authInitialMode}
            onBackToOverview={() => {
              setUnauthView('overview');
              if (window.location.pathname !== '/' || window.location.search) {
                window.history.pushState(null, '', '/');
              }
            }}
          />
        )}
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const allTabs: TabDef[] = [
    { id: 'overview', group: 'planning', label: 'Summary', icon: LayoutDashboard },
    { id: 'timeline', group: 'planning', label: 'Timeline', icon: Calendar },
    { id: 'sprints', group: 'planning', label: 'Backlog', icon: Layers },
    { id: 'board', group: 'planning', label: 'Board', icon: Kanban },
    { id: 'requirements', group: 'planning', label: 'Requirements', icon: ClipboardList },
    { id: 'releases', group: 'delivery', label: 'Releases', icon: Rocket },
    { id: 'reports', group: 'delivery', label: 'Reports', icon: BarChart3 },
    { id: 'issues', group: 'delivery', label: 'Issues & risks', icon: AlertTriangle },
    { id: 'repo', group: 'delivery', label: 'Code', icon: GitBranch, restricted: !perms.canViewRepo },
    { id: 'docs', group: 'operations', label: 'Pages & files', icon: FileText },
    { id: 'meetings', group: 'operations', label: 'Meetings', icon: Video },
    { id: 'resources', group: 'operations', label: 'People', icon: Users },
    { id: 'budget', group: 'operations', label: 'Budget', icon: DollarSign, restricted: !perms.canViewBudget },
    { id: 'automations', group: 'operations', label: 'Automation', icon: Zap, restricted: !perms.canManageAutomations },
  ];

  const currentTabDef = allTabs.find((t) => t.id === projectTab) || allTabs[0];
  const activeGroup: SubNavGroup = currentTabDef.group;
  const subTabs = allTabs.filter((t) => t.group === activeGroup);

  const openTaskByKey = (taskKey: string) => {
    if (!activeProject) return;
    const found = activeProject.tasks.find((t) => t.key === taskKey);
    if (found) setActiveTaskId(found.id);
    else addToast(`Task ${taskKey} not found`, 'info');
  };

  const handleQuickAction = (action: QuickActionKind) => {
    if (!activeProject) return;
    if (action === 'task') {
      setNewTaskDefaultCol(activeProject.columns[1]?.id || activeProject.columns[0]?.id || null);
      setShowNewTaskModal(true);
      return;
    }
    if (action === 'requirement') {
      navigateToProjectTab(activeProject.id, 'requirements', '__new__');
      return;
    }
    if (action === 'document') {
      navigateToProjectTab(activeProject.id, 'docs', '__files__');
      return;
    }
    if (action === 'meeting') {
      navigateToProjectTab(activeProject.id, 'meetings', '__new__');
    }
  };

  const handleSprintUpdate = async (
    sprintId: string,
    patch: Parameters<typeof api.updateSprint>[2]
  ) => {
    if (!activeProject) return;
    setPendingOps((n) => n + 1);
    try {
      const res = await api.updateSprint(activeProject.id, sprintId, patch);
      applyWorkspace(res.workspace);
      addToast('Sprint updated', 'success');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACTIVE_SPRINT_EXISTS') {
        setConfirmDialog({
          title: 'Close Currently Active Sprint?',
          message: `${err.message}`,
          confirmLabel: 'Close Previous & Start',
          variant: 'primary',
          onConfirm: () => {
            void runAction(async () => {
              const res = await api.updateSprint(activeProject.id, sprintId, {
                ...patch,
                closeOtherActive: true,
              });
              applyWorkspace(res.workspace);
              addToast('Active sprint switched', 'success');
            });
          },
        });
        return;
      }
      if (err instanceof ApiError && err.code === 'OPTIMISTIC_LOCK_CONFLICT' && err.workspace) {
        applyWorkspace(err.workspace);
        addToast('Project was updated by someone else — refreshed to latest version.', 'error');
        return;
      }
      addToast(err instanceof Error ? err.message : 'Failed to update sprint', 'error');
    } finally {
      setPendingOps((n) => Math.max(0, n - 1));
    }
  };

  return (
    <div className="h-screen w-full flex overflow-hidden fb-ambient-shell text-slate-900 dark:text-slate-100 font-sans">
      <Sidebar
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        setMobileOpen={setMobileMenuOpen}
        onNewProject={() => setShowNewProjectModal(true)}
        onQuickAction={handleQuickAction}
        onPrefetchTab={prefetchTab}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setCmdOpen(true)}
          onNewTask={() => handleQuickAction('task')}
          onOpenCopilot={() => setShowCopilot(true)}
          isBusy={pendingOps > 0}
        />

        {/* Compact Project Sub-Nav: shown on mobile or when sidebar is collapsed (Sidebar owns desktop project nav) */}
        {navMode === 'project' && activeProject && (
          <div
            className={`${
              sidebarCollapsed ? 'flex' : 'flex lg:hidden'
            } bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 py-2 flex-wrap items-center justify-between gap-2 shrink-0`}
          >
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1">
              {(['planning', 'delivery', 'operations'] as const).map((grp) => {
                const isGrp = activeGroup === grp;
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => {
                      const firstAvailable = allTabs.find((t) => t.group === grp && !t.restricted);
                      if (firstAvailable) {
                        setFocusedEntityId(null);
                        setProjectTab(firstAvailable.id);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      isGrp
                        ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {GROUP_LABELS[grp]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto">
              {subTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = projectTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      if (tab.restricted) {
                        addToast(`${tab.label} is restricted for ${ROLES[currentUser.role].label}`, 'error');
                        return;
                      }
                      setFocusedEntityId(null);
                      setProjectTab(tab.id);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : tab.restricted
                        ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                    {tab.restricted && <Lock className="w-3 h-3 opacity-70" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <main className="flex-1 overflow-auto pb-16 lg:pb-0">
          <div
            key={`${navMode}-${activeProject?.id || ''}-${navMode === 'project' ? projectTab : ''}`}
            className="fb-view-enter min-h-full"
          >
          <Suspense fallback={<ViewSkeleton variant={navMode === 'project' && projectTab === 'board' ? 'board' : 'cards'} />}>
          {navMode === 'today' && (
            <TodayHomeView
              projects={accessibleProjects}
              currentUser={currentUser}
              perms={perms}
              notifications={data.notifications}
              onOpenTask={openTaskInProject}
              onNavigateProjectTab={navigateToProjectTab}
              onOpenCalendar={() => setNavMode('calendar')}
              onCreateTask={activeProject && perms.canEditTasks ? () => handleQuickAction('task') : undefined}
              onOpenTeam={() => setNavMode('team')}
              canCreateTask={Boolean(activeProject && perms.canEditTasks)}
              canManageUsers={perms.canManageUsers}
              onMarkNotificationRead={(notifId) => {
                void runAction(async () => {
                  const res = await api.markNotificationRead(notifId);
                  applyWorkspace(res.workspace);
                });
              }}
              onRunReminders={async () => {
                await runAction(async () => {
                  const res = await api.runReminders();
                  applyWorkspace(res.workspace);
                  addToast(
                    res.created > 0
                      ? `Generated ${res.created} new deadline/meeting reminder(s)`
                      : 'All due reminders are up to date',
                    'info'
                  );
                });
              }}
            />
          )}

          {navMode === 'calendar' && (
            <CalendarView
              projects={accessibleProjects}
              users={data.users}
              onOpenTask={openTaskInProject}
              onNavigateProjectTab={navigateToProjectTab}
            />
          )}

          {navMode === 'portfolio' && (
            <PortfolioDashboard
              projects={accessibleProjects}
              users={data.users}
              auditLog={data.auditLog}
              perms={perms}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                setNavMode('project');
                setProjectTab('overview');
              }}
              onToast={addToast}
            />
          )}

          {navMode === 'superadmin' && currentUser.isSuperAdmin && (
            <SuperAdminView
              currentUserId={currentUser.id}
              onToast={addToast}
              onConfirm={setConfirmDialog}
            />
          )}

          {navMode === 'mywork' && (
            <MyWorkView projects={accessibleProjects} currentUser={currentUser} onOpenTask={openTaskInProject} />
          )}

          {navMode === 'team' && (
            <TeamPermissionsView
              users={data.users}
              projects={accessibleProjects}
              currentUserId={currentUser.id}
              currentUser={currentUser}
              canViewDirectory={perms.canViewUsers}
              canManage={perms.canManageUsers}
              onWorkspaceUpdated={applyWorkspace}
              onUpdateUser={async (userId, patch) => {
                await runAction(async () => {
                  const res = await api.updateUser(userId, patch);
                  applyWorkspace(res.workspace);
                  addToast('User permissions updated', 'success');
                });
              }}
              onInviteUser={async (payload) => {
                let result: { inviteToken?: string; user?: typeof currentUser } | undefined;
                await runAction(async () => {
                  const res = await api.createUser(payload);
                  applyWorkspace(res.workspace);
                  result = { inviteToken: res.inviteToken, user: res.user };
                  addToast(
                    res.inviteToken
                      ? `Invite link ready for ${res.user.name} — copy & share below`
                      : `Created ${res.user.name}`,
                    'success'
                  );
                });
                return result;
              }}
              onDeleteUser={async (userId) => {
                setConfirmDialog({
                  title: 'Remove Team Member?',
                  message: 'This revokes all sessions and deletes the account from the workspace.',
                  confirmLabel: 'Remove User',
                  variant: 'danger',
                  onConfirm: () => {
                    void runAction(async () => {
                      const res = await api.deleteUser(userId);
                      applyWorkspace(res.workspace);
                      addToast('User removed', 'info');
                    });
                  },
                });
              }}
              onToast={addToast}
            />
          )}

          {navMode === 'project' && !activeProject && (
            <div className="p-12 text-center text-sm text-slate-500">
              No projects are currently assigned to your account.
            </div>
          )}

          {navMode === 'project' && activeProject && activeFinancials && (
            <>
              {projectTab === 'overview' && (
                <ProjectOverviewTab
                  project={activeProject}
                  users={data.users}
                  auditLog={data.auditLog}
                  financials={activeFinancials}
                  perms={perms}
                  onToggleMilestone={(mId, completed) => {
                    void runAction(async () => {
                      const res = await api.updateMilestone(activeProject.id, mId, { completed });
                      applyWorkspace(res.workspace);
                    });
                  }}
                  onAddMilestone={(title, dueDate) => {
                    void runAction(async () => {
                      const res = await api.createMilestone(activeProject.id, { title, dueDate });
                      applyWorkspace(res.workspace);
                      addToast('Milestone added', 'success');
                    });
                  }}
                  onDeleteMilestone={(mId) => {
                    void runAction(async () => {
                      const res = await api.deleteMilestone(activeProject.id, mId);
                      applyWorkspace(res.workspace);
                      addToast('Milestone removed', 'info');
                    });
                  }}
                  onUpdateHealth={(health) => {
                    void runAction(async () => {
                      const res = await api.updateProject(activeProject.id, { health });
                      applyWorkspace(res.workspace);
                      addToast('Project health updated', 'success');
                    });
                  }}
                  onCreateSprint={(payload) => {
                    void runAction(async () => {
                      const res = await api.createSprint(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Created ${payload.name}`, 'success');
                    });
                  }}
                  onUpdateSprintStatus={(sprintId, status) => {
                    void handleSprintUpdate(sprintId, { status });
                  }}
                  onCreateDeliverable={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createDeliverable(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Added deliverable "${res.deliverable.name}"`, 'success');
                    });
                  }}
                  onUpdateDeliverable={async (delId, patch) => {
                    await runAction(async () => {
                      const res = await api.updateDeliverable(activeProject.id, delId, patch);
                      applyWorkspace(res.workspace);
                      addToast(`Deliverable marked ${res.deliverable.status.replace('_', ' ')}`, 'success');
                    });
                  }}
                  onDeleteDeliverable={(delId) => {
                    void runAction(async () => {
                      const res = await api.deleteDeliverable(activeProject.id, delId);
                      applyWorkspace(res.workspace);
                      addToast('Deliverable removed', 'info');
                    });
                  }}
                  onUpdatePortal={async (patch) => {
                    await runAction(async () => {
                      const res = await api.updateClientPortal(activeProject.id, patch);
                      applyWorkspace(res.workspace);
                      addToast(
                        patch.rotateToken
                          ? 'Client Portal link rotated (old link revoked)'
                          : patch.enabled !== undefined
                          ? `Client Portal ${res.portal.enabled ? 'enabled' : 'disabled'}`
                          : 'Client Portal settings saved',
                        'success'
                      );
                    });
                  }}
                  onTriageIntake={async (intakeId, decision) => {
                    await runAction(async () => {
                      const res = await api.triageIntake(activeProject.id, intakeId, decision);
                      applyWorkspace(res.workspace);
                      addToast(
                        decision === 'accept' && res.task
                          ? `Accepted into board as ${res.task.key}`
                          : 'Intake request declined',
                        decision === 'accept' ? 'success' : 'info'
                      );
                    });
                  }}
                  onCreateObjective={async (payload) =>
                    runAction(async () => {
                      const res = await api.createObjective(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Added OKR "${res.objective.title}"`, 'success');
                    })
                  }
                  onUpdateObjective={async (objId, patch) => {
                    await runAction(async () => {
                      const res = await api.updateObjective(activeProject.id, objId, patch);
                      applyWorkspace(res.workspace);
                    });
                  }}
                  onDeleteObjective={(objId) => {
                    void runAction(async () => {
                      const res = await api.deleteObjective(activeProject.id, objId);
                      applyWorkspace(res.workspace);
                      addToast('Objective removed', 'info');
                    });
                  }}
                  onNavigateTab={(tab, entityId) => navigateToProjectTab(activeProject.id, tab, entityId)}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                  onQuickAction={handleQuickAction}
                />
              )}

              {projectTab === 'requirements' && (
                <ProjectRequirementsTab
                  key={`${activeProject.id}-${focusedEntityId || ''}`}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  focusedId={focusedEntityId}
                  onCreateRequirement={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createRequirement(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Created ${res.requirement.key}`, 'success');
                    });
                  }}
                  onUpdateRequirement={async (reqId, patch) => {
                    await runAction(async () => {
                      const res = await api.updateRequirement(activeProject.id, reqId, patch);
                      applyWorkspace(res.workspace);
                    });
                  }}
                  onCreateTaskFromReq={async (reqId) => {
                    await runAction(async () => {
                      const res = await api.createTaskFromRequirement(activeProject.id, reqId);
                      applyWorkspace(res.workspace);
                      addToast(`Created linked task ${res.task.key}`, 'success');
                    });
                  }}
                  onDeleteRequirement={(reqId) => {
                    setConfirmDialog({
                      title: 'Delete Requirement?',
                      message: 'This specification will be permanently removed from the register.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteRequirement(activeProject.id, reqId);
                          applyWorkspace(res.workspace);
                          addToast('Requirement deleted', 'info');
                        });
                      },
                    });
                  }}
                  onCreateChangeRequest={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createChangeRequest(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Logged Change Request ${res.changeRequest.key} (${res.changeRequest.impact.riskLevel} risk)`, 'success');
                    });
                  }}
                  onUpdateChangeRequest={async (crId, status) => {
                    await runAction(async () => {
                      const res = await api.updateChangeRequest(activeProject.id, crId, status);
                      applyWorkspace(res.workspace);
                      addToast(`${res.changeRequest.key} marked ${status}`, 'success');
                    });
                  }}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                />
              )}

              {projectTab === 'sprints' && (
                <ProjectSprintsTab
                  key={activeProject.id}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onCreateSprint={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createSprint(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Created ${payload.name}`, 'success');
                    });
                  }}
                  onUpdateSprint={handleSprintUpdate}
                  onDeleteSprint={async (sprintId) => {
                    await runAction(async () => {
                      const res = await api.deleteSprint(activeProject.id, sprintId);
                      applyWorkspace(res.workspace);
                      addToast('Empty sprint deleted', 'info');
                    });
                  }}
                  onAssignTaskSprint={async (taskId, sprintId) => {
                    await runAction(async () => {
                      const res = await api.updateTask(activeProject.id, taskId, { sprintId });
                      applyWorkspace(res.workspace);
                    });
                  }}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                />
              )}

              {projectTab === 'board' && (
                <ProjectBoardTab
                  key={activeProject.id}
                  project={activeProject}
                  users={data.users}
                  currentUserId={currentUser.id}
                  perms={perms}
                  boardSubView={boardSubView}
                  setBoardSubView={setBoardSubView}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                  priorityFilter={priorityFilter}
                  setPriorityFilter={setPriorityFilter}
                  assigneeFilter={assigneeFilter}
                  setAssigneeFilter={setAssigneeFilter}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                  onNewTask={(colId) => {
                    setNewTaskDefaultCol(colId);
                    setShowNewTaskModal(true);
                  }}
                  onQuickCreateTask={async ({ title, assigneeId, dueDate, columnId, sprintId }) => {
                    await runAction(async () => {
                      const startDate = relDate(0) <= dueDate ? relDate(0) : dueDate;
                      const res = await api.createTask(activeProject.id, {
                        title,
                        description: '',
                        columnId,
                        sprintId,
                        priority: 'medium',
                        assigneeId,
                        startDate,
                        dueDate,
                        storyPoints: 3,
                        tags: [],
                      });
                      applyWorkspace(res.workspace);
                      addToast(`Created ${res.task.key}`, 'success');
                    });
                  }}
                  onMoveTask={(taskId, targetColId, position) => {
                    const prevTask = activeProject.tasks.find((t) => t.id === taskId);
                    const prevColId = prevTask?.columnId;
                    const prevPos = prevTask?.position;
                    const targetColName = activeProject.columns.find((c) => c.id === targetColId)?.name || 'column';
                    const projectId = activeProject.id;
                    const execMove = async (overrideGuardrails = false) => {
                      try {
                        const res = await api.moveTask(projectId, taskId, targetColId, position, overrideGuardrails);
                        applyWorkspace(res.workspace);
                        if (res.triggered.length > 0) {
                          addToast(`Automation ran: ${res.triggered[0]}`, 'info');
                        } else if (prevTask && prevColId && prevColId !== targetColId) {
                          addToast(`Moved ${prevTask.key} to ${targetColName}`, 'info', {
                            label: 'Undo',
                            onClick: () => {
                              void runAction(async () => {
                                const undoRes = await api.moveTask(projectId, taskId, prevColId, prevPos, true);
                                applyWorkspace(undoRes.workspace);
                                addToast(`Restored ${prevTask.key}`, 'success');
                              });
                            },
                          });
                        }
                      } catch (err) {
                        if (err instanceof ApiError && err.code === 'WORKFLOW_GUARDRAIL' && err.data?.canOverride) {
                          const violations = Array.isArray(err.data.violations) ? (err.data.violations as string[]) : [err.message];
                          setConfirmDialog({
                            title: 'Workflow Guardrail Blocked Move',
                            message: `${violations.join(' ')} Override this guardrail and log an audit entry?`,
                            confirmLabel: 'Override & Move',
                            variant: 'danger',
                            onConfirm: () => {
                              void runAction(() => execMove(true));
                            },
                          });
                          return;
                        }
                        throw err;
                      }
                    };
                    void runAction(() => execMove(false));
                  }}
                  onBulkAction={(taskIds, action, value) => {
                    const exec = () => {
                      void runAction(async () => {
                        const res = await api.bulkTasks(activeProject.id, { taskIds, action, value });
                        applyWorkspace(res.workspace);
                        addToast(`Updated ${taskIds.length} task(s)`, 'success');
                      });
                    };
                    if (action === 'delete') {
                      setConfirmDialog({
                        title: `Delete ${taskIds.length} Selected Task(s)?`,
                        message: 'This action cannot be undone.',
                        confirmLabel: 'Delete Tasks',
                        variant: 'danger',
                        onConfirm: exec,
                      });
                    } else {
                      exec();
                    }
                  }}
                  onToggleStrictWip={(col) => {
                    void runAction(async () => {
                      const res = await api.updateColumn(activeProject.id, col.id, { wipStrict: !col.wipStrict });
                      applyWorkspace(res.workspace);
                      addToast(`${col.name}: ${!col.wipStrict ? 'Strict WIP enabled' : 'Soft WIP enabled'}`, 'info');
                    });
                  }}
                  onUpdateTask={async (taskId, patch) => {
                    await updateTaskWithGuardrails(activeProject.id, taskId, patch, false);
                  }}
                  onCreateColumn={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createColumn(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Added column "${payload.name}"`, 'success');
                    });
                  }}
                  onDeleteColumn={(colId) => {
                    void runAction(async () => {
                      const res = await api.deleteColumn(activeProject.id, colId);
                      applyWorkspace(res.workspace);
                      addToast('Column removed', 'info');
                    });
                  }}
                  onSaveView={(view) => {
                    void runAction(async () => {
                      const res = await api.createSavedView(activeProject.id, view);
                      applyWorkspace(res.workspace);
                      addToast(`Saved view "${view.name}"`, 'success');
                    });
                  }}
                  onDeleteView={(viewId) => {
                    void runAction(async () => {
                      const res = await api.deleteSavedView(activeProject.id, viewId);
                      applyWorkspace(res.workspace);
                    });
                  }}
                  onOpenImportCsv={() => setShowImportCsvModal(true)}
                />
              )}

              {projectTab === 'timeline' && (
                <ProjectTimelineTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                  onRescheduleTask={(taskId, startDate, dueDate) => {
                    void runAction(async () => {
                      const res = await api.updateTask(activeProject.id, taskId, { startDate, dueDate });
                      applyWorkspace(res.workspace);
                    });
                  }}
                />
              )}

              {projectTab === 'releases' && (
                <ProjectReleasesTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onCreateRelease={async (payload) =>
                    runAction(async () => {
                      const res = await api.createRelease(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Created release ${res.release.name}`, 'success');
                    })
                  }
                  onUpdateRelease={async (releaseId, patch) => {
                    const execUpdate = async (force = false) => {
                      try {
                        const res = await api.updateRelease(activeProject.id, releaseId, force ? { ...patch, force: true } : patch);
                        applyWorkspace(res.workspace);
                        addToast(`Updated release ${res.release.name}`, 'success');
                      } catch (err) {
                        if (err instanceof ApiError && err.code === 'RELEASE_GATE_BLOCKED' && err.data?.canOverride) {
                          setConfirmDialog({
                            title: 'Release-Readiness Gate Failed',
                            message: `${err.message}. Force-ship this release anyway and record an audit override?`,
                            confirmLabel: 'Force Release',
                            variant: 'danger',
                            onConfirm: () => {
                              void runAction(() => execUpdate(true));
                            },
                          });
                          return;
                        }
                        throw err;
                      }
                    };
                    await runAction(() => execUpdate(Boolean(patch.force)));
                  }}
                  onDeleteRelease={(releaseId) => {
                    setConfirmDialog({
                      title: 'Delete Release Version?',
                      message: 'Issues linked to this Fix Version will keep their data with Fix Version cleared.',
                      confirmLabel: 'Delete Release',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteRelease(activeProject.id, releaseId);
                          applyWorkspace(res.workspace);
                          addToast('Release deleted', 'info');
                        });
                      },
                    });
                  }}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                  onToast={addToast}
                />
              )}

              {projectTab === 'reports' && (
                <ProjectReportsTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                />
              )}

              {projectTab === 'issues' && (
                <ProjectIssuesTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onNewIssue={() => setShowNewIssueModal(true)}
                  onUpdateStatus={(issId, status) => {
                    void runAction(async () => {
                      const res = await api.updateIssue(activeProject.id, issId, { status });
                      applyWorkspace(res.workspace);
                      addToast(`Issue status updated to ${status}`, 'success');
                    });
                  }}
                  onDeleteIssue={(issId) => {
                    setConfirmDialog({
                      title: 'Delete Issue / Risk?',
                      message: 'This item will be permanently removed.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteIssue(activeProject.id, issId);
                          applyWorkspace(res.workspace);
                          addToast('Issue deleted', 'info');
                        });
                      },
                    });
                  }}
                  onOpenTaskByKey={openTaskByKey}
                />
              )}

              {projectTab === 'docs' && (
                <ProjectDocsTab
                  key={`${activeProject.id}-${focusedEntityId || ''}`}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  focusedId={focusedEntityId}
                  onCreateDoc={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createDoc(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Published "${res.doc.title}"`, 'success');
                    });
                  }}
                  onUpdateDoc={async (docId, payload) => {
                    await runAction(async () => {
                      const res = await api.updateDoc(activeProject.id, docId, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Saved "${res.doc.title}" (${res.doc.version})`, 'success');
                    });
                  }}
                  onRestoreVersion={async (docId, version) => {
                    await runAction(async () => {
                      const res = await api.restoreDocVersion(activeProject.id, docId, version);
                      applyWorkspace(res.workspace);
                      addToast(`Restored version ${version}`, 'success');
                    });
                  }}
                  onDeleteDoc={(docId) => {
                    setConfirmDialog({
                      title: 'Delete Document?',
                      message: 'This document and its version history will be permanently removed.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteDoc(activeProject.id, docId);
                          applyWorkspace(res.workspace);
                          addToast('Document deleted', 'info');
                        });
                      },
                    });
                  }}
                  onUploadProjectFile={async (payload) => {
                    await runAction(async () => {
                      const res = await api.uploadProjectFile(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast(`Uploaded ${res.file.filename} (v${res.file.version})`, 'success');
                    });
                  }}
                  onUpdateProjectFile={async (fileId, patch) => {
                    await runAction(async () => {
                      const res = await api.updateProjectFile(activeProject.id, fileId, patch);
                      applyWorkspace(res.workspace);
                      addToast(`Document status: ${(res.file.status || 'draft').replace('_', ' ')}`, 'success');
                    });
                  }}
                  onDeleteProjectFile={(fileId) => {
                    setConfirmDialog({
                      title: 'Delete Project File?',
                      message: 'This file will be permanently removed from the project vault.',
                      confirmLabel: 'Delete File',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteProjectFile(activeProject.id, fileId);
                          applyWorkspace(res.workspace);
                          addToast('File deleted', 'info');
                        });
                      },
                    });
                  }}
                />
              )}

              {projectTab === 'resources' && (
                <ProjectResourcesTab
                  project={activeProject}
                  allProjects={accessibleProjects}
                  users={data.users}
                  perms={perms}
                  onUpdateTimeLogStatus={(taskId, logId, status) => {
                    void runAction(async () => {
                      const res = await api.updateTimeLogStatus(activeProject.id, taskId, logId, status);
                      applyWorkspace(res.workspace);
                      addToast(`Timesheet entry ${status}`, 'success');
                    });
                  }}
                />
              )}

              {projectTab === 'budget' && perms.canViewBudget && (
                <ProjectBudgetTab
                  project={activeProject}
                  users={data.users}
                  currentUserId={currentUser.id}
                  financials={activeFinancials}
                  perms={perms}
                  onAddExpense={() => setShowNewExpenseModal(true)}
                  onExpenseDecision={(expId, status) => {
                    void runAction(async () => {
                      const res = await api.decideExpense(activeProject.id, expId, status);
                      applyWorkspace(res.workspace);
                      addToast(`Expense ${status}`, status === 'Approved' ? 'success' : 'info');
                      if (res.triggered.length > 0) {
                        addToast(`Automation ran: ${res.triggered[0]}`, 'info');
                      }
                    });
                  }}
                  onToast={addToast}
                />
              )}

              {projectTab === 'meetings' && (
                <ProjectMeetingsTab
                  key={`${activeProject.id}-${focusedEntityId || ''}`}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  focusedId={focusedEntityId}
                  onCreateMeeting={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createMeeting(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast('Meeting scheduled & attendees notified', 'success');
                    });
                  }}
                  onDeleteMeeting={(meetingId) => {
                    setConfirmDialog({
                      title: 'Delete Meeting?',
                      message: 'This meeting record and its action items will be permanently removed.',
                      confirmLabel: 'Delete',
                      variant: 'danger',
                      onConfirm: () => {
                        void runAction(async () => {
                          const res = await api.deleteMeeting(activeProject.id, meetingId);
                          applyWorkspace(res.workspace);
                          addToast('Meeting deleted', 'info');
                        });
                      },
                    });
                  }}
                  onUploadRecording={async (meetingId, file) => {
                    await runAction(async () => {
                      const res = await api.uploadMeetingRecording(activeProject.id, meetingId, file);
                      applyWorkspace(res.workspace);
                      addToast(`Recording "${file.name}" attached`, 'success');
                    });
                  }}
                  onAddActionItem={async (meetingId, text, assigneeId, linkedRequirementId) => {
                    await runAction(async () => {
                      const res = await api.addMeetingActionItem(activeProject.id, meetingId, {
                        text,
                        assigneeId,
                        linkedRequirementId,
                      });
                      applyWorkspace(res.workspace);
                      addToast('Action item added', 'success');
                    });
                  }}
                  onConvertActionItem={(meetingId, actionItem) => {
                    void runAction(async () => {
                      const res = await api.convertActionItem(activeProject.id, meetingId, actionItem.id);
                      applyWorkspace(res.workspace);
                      addToast(`Converted to ${res.task.key}`, 'success');
                    });
                  }}
                  onOpenTask={(taskId) => setActiveTaskId(taskId)}
                />
              )}

              {projectTab === 'repo' && perms.canViewRepo && (
                <ProjectRepoTab
                  key={activeProject.id}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onConfigureRepo={async (payload) => {
                    await runAction(async () => {
                      const res = await api.configureRepo(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast('Repository webhook configuration saved', 'success');
                    });
                  }}
                  onAddPR={async (title, branch, linkedTask) => {
                    await runAction(async () => {
                      const res = await api.createPR(activeProject.id, { title, branch, linkedTask });
                      applyWorkspace(res.workspace);
                      addToast('Pull Request tracked', 'success');
                    });
                  }}
                  onMergePR={async (prId) => {
                    await runAction(async () => {
                      const res = await api.mergePR(activeProject.id, prId);
                      applyWorkspace(res.workspace);
                      addToast('Pull Request marked merged', 'success');
                      if (res.triggered.length > 0) {
                        addToast(`Automation ran: ${res.triggered[0]}`, 'info');
                      }
                    });
                  }}
                  onOpenTaskByKey={openTaskByKey}
                  onToast={addToast}
                />
              )}

              {projectTab === 'automations' && perms.canManageAutomations && (
                <ProjectAutomationsTab
                  project={activeProject}
                  perms={perms}
                  onToggleRule={(ruleId, enabled) => {
                    void runAction(async () => {
                      const res = await api.toggleAutomation(activeProject.id, ruleId, enabled);
                      applyWorkspace(res.workspace);
                      addToast('Automation rule updated', 'success');
                    });
                  }}
                  onDeleteRule={(ruleId) => {
                    void runAction(async () => {
                      const res = await api.deleteAutomation(activeProject.id, ruleId);
                      applyWorkspace(res.workspace);
                      addToast('Automation rule deleted', 'info');
                    });
                  }}
                  onNewRule={() => setShowNewRuleModal(true)}
                  onUpdateGuardrails={async (workflowRules) => {
                    await runAction(async () => {
                      const res = await api.updateProject(activeProject.id, { workflowRules });
                      applyWorkspace(res.workspace);
                      addToast('Workflow transition guardrails saved', 'success');
                    });
                  }}
                />
              )}
            </>
          )}
          </Suspense>
          </div>
        </main>
      </div>

      <MobileBottomNav
        navMode={navMode}
        hasActiveProject={Boolean(activeProject)}
        canCreateTask={Boolean(activeProject && perms.canEditTasks)}
        onSelectToday={() => setNavMode('today')}
        onSelectBoard={() => {
          if (activeProject) {
            setNavMode('project');
            setProjectTab('board');
          }
        }}
        onCreateTask={() => handleQuickAction('task')}
        onSelectCalendar={() => setNavMode('calendar')}
        onOpenMenu={() => setMobileMenuOpen(true)}
      />

      {activeTaskId && activeProject && (
        <Suspense fallback={null}>
        <TaskDetailDrawer
          key={activeTaskId}
          project={activeProject}
          task={activeProject.tasks.find((t) => t.id === activeTaskId)}
          users={data.users}
          currentUser={currentUser}
          perms={perms}
          onClose={() => setActiveTaskId(null)}
          onUpdateTask={async (taskId, patch) => {
            await updateTaskWithGuardrails(activeProject.id, taskId, patch, true);
          }}
          onDeleteTask={(taskId) => {
            const snapshot = activeProject.tasks.find((t) => t.id === taskId);
            const projectId = activeProject.id;
            setConfirmDialog({
              title: 'Delete Task?',
              message: 'You can undo right after deleting via the toast bar.',
              confirmLabel: 'Delete Task',
              variant: 'danger',
              onConfirm: () => {
                void runAction(async () => {
                  cancelTimerIfTask(taskId);
                  const res = await api.deleteTask(projectId, taskId);
                  applyWorkspace(res.workspace);
                  setActiveTaskId(null);
                  addToast(
                    snapshot ? `Deleted ${snapshot.key}` : 'Task deleted',
                    'info',
                    snapshot
                      ? {
                          label: 'Undo',
                          onClick: () => {
                            void runAction(async () => {
                              const restored = await api.createTask(projectId, {
                                title: snapshot.title,
                                description: snapshot.description,
                                columnId: snapshot.columnId,
                                issueType: snapshot.issueType,
                                epicId: snapshot.epicId,
                                sprintId: snapshot.sprintId,
                                requirementId: snapshot.requirementId,
                                fixVersionId: snapshot.fixVersionId,
                                priority: snapshot.priority,
                                assigneeId: snapshot.assigneeId,
                                startDate: snapshot.startDate,
                                dueDate: snapshot.dueDate,
                                storyPoints: snapshot.storyPoints,
                                tags: snapshot.tags,
                              });
                              applyWorkspace(restored.workspace);
                              addToast(`Restored "${snapshot.title}" as ${restored.task.key}`, 'success');
                            });
                          },
                        }
                      : undefined
                  );
                });
              },
            });
          }}
          onCloneTask={async (taskId) => {
            await runAction(async () => {
              const res = await api.cloneTask(activeProject.id, taskId);
              applyWorkspace(res.workspace);
              setActiveTaskId(res.task.id);
              addToast(`Cloned into ${res.task.key}`, 'success');
            });
          }}
          onOpenTaskByKey={openTaskByKey}
          onAddComment={async (taskId, text) => {
            await runAction(async () => {
              const res = await api.addComment(activeProject.id, taskId, text);
              applyWorkspace(res.workspace);
            });
          }}
          onToggleCommentReaction={async (taskId, commentId, emoji) => {
            await runAction(async () => {
              const res = await api.toggleCommentReaction(activeProject.id, taskId, commentId, emoji);
              applyWorkspace(res.workspace);
            });
          }}
          onLogManualTime={async (taskId, hours, note, billable) => {
            await runAction(async () => {
              const res = await api.addTimeLog(activeProject.id, taskId, { hours, note, billable });
              applyWorkspace(res.workspace);
              addToast(`Logged ${hours}h`, 'success');
              if (res.triggered.length > 0) {
                addToast(`Automation ran: ${res.triggered[0]}`, 'info');
              }
            });
          }}
          onUploadAttachment={async (taskId, file) => {
            await runAction(async () => {
              const res = await api.uploadAttachment(activeProject.id, taskId, file);
              applyWorkspace(res.workspace);
              addToast(`Uploaded ${file.name}`, 'success');
            });
          }}
          addToast={addToast}
        />
        </Suspense>
      )}

      {showNewTaskModal && activeProject && (
        <NewTaskModal
          project={activeProject}
          users={data.users}
          defaultCol={newTaskDefaultCol}
          onClose={() => setShowNewTaskModal(false)}
          onSaveTemplate={async (tpl) => {
            await runAction(async () => {
              const res = await api.createTaskTemplate(activeProject.id, tpl);
              applyWorkspace(res.workspace);
              addToast(`Saved template "${res.template.name}"`, 'success');
            });
          }}
          onCreate={(taskData) =>
            runAction(async () => {
              const res = await api.createTask(activeProject.id, taskData);
              applyWorkspace(res.workspace);
              setShowNewTaskModal(false);
              addToast(`Created ${res.task.key}`, 'success');
              if (res.triggered.length > 0) {
                addToast(`Automation ran: ${res.triggered[0]}`, 'info');
              }
            })
          }
        />
      )}

      {showNewProjectModal && (
        <NewProjectModal
          existingKeys={accessibleProjects.map((p) => p.key)}
          onClose={() => setShowNewProjectModal(false)}
          onCreate={(payload) => {
            void runAction(async () => {
              const res = await api.createProject(payload);
              applyWorkspace(res.workspace);
              setActiveProjectId(res.project.id);
              setNavMode('project');
              setProjectTab('overview');
              setShowNewProjectModal(false);
              addToast(`Created project "${res.project.name}"`, 'success');
            });
          }}
        />
      )}

      {showNewIssueModal && activeProject && (
        <NewIssueModal
          users={data.users}
          tasks={activeProject.tasks}
          onClose={() => setShowNewIssueModal(false)}
          onCreate={(iss) => {
            void runAction(async () => {
              const res = await api.createIssue(activeProject.id, iss);
              applyWorkspace(res.workspace);
              setShowNewIssueModal(false);
              addToast(`Logged ${res.issue.key}`, 'success');
              if (res.triggered.length > 0) {
                addToast(`Automation ran: ${res.triggered[0]}`, 'info');
              }
            });
          }}
        />
      )}

      {showNewExpenseModal && activeProject && (
        <NewExpenseModal
          currency={activeProject.currency || 'USD'}
          onClose={() => setShowNewExpenseModal(false)}
          onCreate={(exp) => {
            void runAction(async () => {
              const res = await api.createExpense(activeProject.id, exp);
              applyWorkspace(res.workspace);
              setShowNewExpenseModal(false);
              addToast('Expense submitted for approval', 'success');
            });
          }}
        />
      )}

      {showNewRuleModal && activeProject && (
        <NewRuleModal
          users={data.users}
          onClose={() => setShowNewRuleModal(false)}
          onCreate={(rule) => {
            void runAction(async () => {
              const res = await api.createAutomation(activeProject.id, rule);
              applyWorkspace(res.workspace);
              setShowNewRuleModal(false);
              addToast('Automation rule created', 'success');
            });
          }}
        />
      )}

      {showImportCsvModal && activeProject && (
        <ImportCsvModal
          project={activeProject}
          onClose={() => setShowImportCsvModal(false)}
          onImport={async (tasks) =>
            runAction(async () => {
              const res = await api.importTasks(activeProject.id, tasks);
              applyWorkspace(res.workspace);
              addToast(`Imported ${res.importedCount} task(s) into ${activeProject.name}`, 'success');
            })
          }
        />
      )}

      {showShortcutsModal && <ShortcutsModal onClose={() => setShowShortcutsModal(false)} />}

      {showCopilot && activeProject && (
        <Suspense fallback={null}>
          <CopilotDrawer
            key={activeProject.id}
            project={activeProject}
            perms={perms}
            onClose={() => setShowCopilot(false)}
            onApplySprintPlan={async (taskIds, sprintId) => {
              await runAction(async () => {
                const res = await api.bulkTasks(activeProject.id, { taskIds, action: 'sprint', value: sprintId });
                applyWorkspace(res.workspace);
                addToast(`Assigned ${taskIds.length} task(s) to active sprint`, 'success');
              });
            }}
            onImportProposedTasks={async (tasks) => {
              await runAction(async () => {
                const res = await api.importTasks(activeProject.id, tasks);
                applyWorkspace(res.workspace);
                addToast(`Imported ${res.importedCount} Copilot task(s)`, 'success');
              });
            }}
            onAppendCriteria={async (reqId, criteria) => {
              const targetReq = (activeProject.requirements || []).find((r) => r.id === reqId);
              if (!targetReq) return;
              await runAction(async () => {
                const merged = [
                  ...targetReq.acceptanceCriteria,
                  ...criteria.map((text, idx) => ({ id: `ac-ai-${Date.now()}-${idx}`, text, verified: false })),
                ];
                const res = await api.updateRequirement(activeProject.id, reqId, { acceptanceCriteria: merged });
                applyWorkspace(res.workspace);
                addToast(`Appended ${criteria.length} acceptance criteria to ${targetReq.key}`, 'success');
              });
            }}
            onToast={addToast}
          />
        </Suspense>
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  const portalToken =
    typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('portal') || '').trim() : '';

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest<HTMLElement>('.fb-spotlight');
      if (!card) return;
      const rect = card.getBoundingClientRect();
      card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
      card.style.setProperty('--my', `${e.clientY - rect.top}px`);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  if (portalToken) {
    return (
      <ErrorBoundary>
        <Suspense fallback={<WorkspaceSkeleton />}>
          <ClientPortalView key={portalToken} token={portalToken} />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <TimerProvider>
          <WorkspaceApp />
        </TimerProvider>
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
