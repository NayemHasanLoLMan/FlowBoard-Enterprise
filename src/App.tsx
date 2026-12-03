import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  DollarSign,
  FileText,
  GitBranch,
  Kanban,
  LayoutDashboard,
  Lock,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { ROLES } from './constants/rbac';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { createDefaultColumns } from './data/seed';
import type { BoardSubView, ProjectTabId } from './types';
import {
  applyBudgetAutomations,
  applyIssueAutomations,
  applyTaskMoveAutomations,
} from './utils/automations';
import { relDate } from './utils/dates';
import { getProjectFinancials } from './utils/financials';
import { CommandPalette } from './components/common/CommandPalette';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastStack } from './components/common/ToastStack';
import { TaskDetailDrawer } from './components/drawer/TaskDetailDrawer';
import { AuthScreen } from './components/layout/AuthScreen';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import {
  NewExpenseModal,
  NewIssueModal,
  NewProjectModal,
  NewRuleModal,
  NewTaskModal,
} from './components/modals/Modals';
import { ProjectAutomationsTab } from './components/project/ProjectAutomationsTab';
import { ProjectBoardTab } from './components/project/ProjectBoardTab';
import { ProjectBudgetTab } from './components/project/ProjectBudgetTab';
import { ProjectDocsTab } from './components/project/ProjectDocsTab';
import { ProjectIssuesTab } from './components/project/ProjectIssuesTab';
import { ProjectMeetingsTab } from './components/project/ProjectMeetingsTab';
import { ProjectOverviewTab } from './components/project/ProjectOverviewTab';
import { ProjectRepoTab } from './components/project/ProjectRepoTab';
import { ProjectResourcesTab } from './components/project/ProjectResourcesTab';
import { ProjectTimelineTab } from './components/project/ProjectTimelineTab';
import { MyWorkView } from './components/views/MyWorkView';
import { PortfolioDashboard } from './components/views/PortfolioDashboard';
import { TeamPermissionsView } from './components/views/TeamPermissionsView';

function WorkspaceApp() {
  const {
    data,
    setData,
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
    activeTimer,
    startTimer,
    stopTimer,
    toasts,
    addToast,
    confirmDialog,
    setConfirmDialog,
    logAudit,
    updateProject,
    openTaskInProject,
  } = useWorkspace();

  const [boardSubView, setBoardSubView] = useState<BoardSubView>('kanban');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');

  const [showNewTaskModal, setShowNewTaskModal] = useState(false);
  const [newTaskDefaultCol, setNewTaskDefaultCol] = useState<string | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showNewIssueModal, setShowNewIssueModal] = useState(false);
  const [showNewExpenseModal, setShowNewExpenseModal] = useState(false);
  const [showNewRuleModal, setShowNewRuleModal] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!currentUser) {
    return (
      <>
        <AuthScreen />
        <ToastStack toasts={toasts} />
      </>
    );
  }

  const projectTabs: {
    id: ProjectTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    restricted?: boolean;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'board', label: 'Board & Tasks', icon: Kanban },
    { id: 'timeline', label: 'Timeline', icon: Calendar },
    { id: 'issues', label: 'Issues & Risks', icon: AlertTriangle },
    { id: 'docs', label: 'Docs', icon: FileText },
    { id: 'resources', label: 'Resources', icon: Users },
    { id: 'budget', label: 'Budget', icon: DollarSign, restricted: !perms.canViewBudget },
    { id: 'meetings', label: 'Meetings', icon: Video },
    { id: 'repo', label: 'Repository', icon: GitBranch, restricted: !perms.canViewRepo },
    { id: 'automations', label: 'Automations', icon: Zap, restricted: !perms.canManageAutomations },
  ];

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans">
      <Sidebar
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        mobileOpen={mobileMenuOpen}
        setMobileOpen={setMobileMenuOpen}
        onNewProject={() => setShowNewProjectModal(true)}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        <Topbar
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOpenCommandPalette={() => setCmdOpen(true)}
          onNewTask={() => {
            if (!activeProject) return;
            setNewTaskDefaultCol(activeProject.columns[1]?.id || activeProject.columns[0]?.id);
            setShowNewTaskModal(true);
          }}
        />

        {navMode === 'project' && activeProject && (
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center gap-1 overflow-x-auto shrink-0">
            {projectTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = projectTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (tab.restricted) {
                      addToast(`${tab.label} is restricted for ${ROLES[currentUser.role].label}`, 'error');
                      return;
                    }
                    setProjectTab(tab.id);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-3 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                    isActive
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                      : tab.restricted
                      ? 'border-transparent text-slate-300 dark:text-slate-600 cursor-not-allowed'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.restricted && <Lock className="w-3 h-3 opacity-70" />}
                </button>
              );
            })}
          </div>
        )}

        <main className="flex-1 overflow-auto">
          {navMode === 'portfolio' && (
            <PortfolioDashboard
              projects={accessibleProjects}
              users={data.users}
              auditLog={data.auditLog}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                setNavMode('project');
                setProjectTab('overview');
              }}
            />
          )}

          {navMode === 'mywork' && (
            <MyWorkView
              projects={accessibleProjects}
              currentUser={currentUser}
              onOpenTask={openTaskInProject}
            />
          )}

          {navMode === 'team' && perms.canViewUsers && (
            <TeamPermissionsView
              users={data.users}
              projects={data.projects}
              canManage={perms.canManageUsers}
              onUpdateUserRole={(userId, newRole) => {
                setData((prev) => ({
                  ...prev,
                  users: prev.users.map((u) => (u.id === userId ? { ...u, role: newRole } : u)),
                }));
                logAudit(
                  'changed user role',
                  `${data.users.find((u) => u.id === userId)?.name} → ${ROLES[newRole].label}`
                );
                addToast('User role updated', 'success');
              }}
              onToggleUserProject={(userId, projectId) => {
                setData((prev) => ({
                  ...prev,
                  users: prev.users.map((u) => {
                    if (u.id !== userId) return u;
                    const has = (u.projectIds || []).includes(projectId);
                    return {
                      ...u,
                      projectIds: has
                        ? u.projectIds.filter((id) => id !== projectId)
                        : [...(u.projectIds || []), projectId],
                    };
                  }),
                }));
                addToast('Project access updated', 'success');
              }}
            />
          )}

          {navMode === 'project' && activeProject && (
            <>
              {projectTab === 'overview' && (
                <ProjectOverviewTab
                  project={activeProject}
                  financials={getProjectFinancials(activeProject, data.users)}
                  perms={perms}
                  onToggleMilestone={(mId) => {
                    if (!perms.canEditTasks) return addToast('Read-only for Viewer role', 'error');
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      milestones: p.milestones.map((m) => (m.id === mId ? { ...m, completed: !m.completed } : m)),
                    }));
                  }}
                  onAddMilestone={(title, dueDate) => {
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      milestones: [...p.milestones, { id: `m-${Date.now()}`, title, dueDate, completed: false }],
                    }));
                    addToast('Milestone added', 'success');
                  }}
                  onUpdateHealth={(health) => {
                    updateProject(activeProject.id, (p) => ({ ...p, health }));
                    logAudit('updated project health', `${activeProject.name} → ${health}`, activeProject.name);
                    addToast('Project health updated', 'success');
                  }}
                />
              )}

              {projectTab === 'board' && (
                <ProjectBoardTab
                  project={activeProject}
                  users={data.users}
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
                  onMoveTask={(taskId, targetColId) => {
                    if (!perms.canDragTasks) return addToast('Drag-and-drop is locked for Viewer role', 'error');
                    const task = activeProject.tasks.find((t) => t.id === taskId);
                    const targetCol = activeProject.columns.find((c) => c.id === targetColId);
                    if (!task || task.columnId === targetColId) return;
                    const outcome = applyTaskMoveAutomations(activeProject, taskId, targetColId);
                    updateProject(activeProject.id, () => outcome.project);
                    addToast(`Moved ${task.key} to ${targetCol?.name}`, 'success');
                    if (outcome.triggered.length > 0) {
                      logAudit('triggered automation', outcome.triggered.join(', '), activeProject.name);
                      addToast(`Automation ran: ${outcome.triggered[0]}`, 'info');
                    }
                  }}
                />
              )}

              {projectTab === 'timeline' && (
                <ProjectTimelineTab
                  project={activeProject}
                  users={data.users}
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
                    if (!perms.canManageIssues) return addToast('Restricted for Viewer role', 'error');
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      issues: p.issues.map((i) => (i.id === issId ? { ...i, status } : i)),
                    }));
                    addToast(`Issue status updated to ${status}`, 'success');
                  }}
                />
              )}

              {projectTab === 'docs' && (
                <ProjectDocsTab
                  project={activeProject}
                  users={data.users}
                  currentUser={currentUser}
                  perms={perms}
                  onSaveDoc={(doc) => {
                    updateProject(activeProject.id, (p) => {
                      const exists = p.docs.some((d) => d.id === doc.id);
                      return {
                        ...p,
                        docs: exists ? p.docs.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...p.docs],
                      };
                    });
                    logAudit('published doc', `${doc.title} (${doc.version})`, activeProject.name);
                    addToast(`Saved "${doc.title}"`, 'success');
                  }}
                  onDeleteDoc={(docId) => {
                    setConfirmDialog({
                      title: 'Delete Document?',
                      message: 'This document will be permanently removed from the knowledge base.',
                      confirmLabel: 'Delete',
                      onConfirm: () => {
                        updateProject(activeProject.id, (p) => ({
                          ...p,
                          docs: p.docs.filter((d) => d.id !== docId),
                        }));
                        addToast('Document deleted', 'info');
                      },
                    });
                  }}
                />
              )}

              {projectTab === 'resources' && (
                <ProjectResourcesTab project={activeProject} users={data.users} />
              )}

              {projectTab === 'budget' && perms.canViewBudget && (
                <ProjectBudgetTab
                  project={activeProject}
                  users={data.users}
                  financials={getProjectFinancials(activeProject, data.users)}
                  perms={perms}
                  onAddExpense={() => setShowNewExpenseModal(true)}
                  onExpenseDecision={(expId, status) => {
                    if (!perms.canApproveBudget) return addToast('Only Admin or PM can approve expenses', 'error');
                    const updated: typeof activeProject = {
                      ...activeProject,
                      expenses: activeProject.expenses.map((e) => (e.id === expId ? { ...e, status } : e)),
                    };
                    const outcome = status === 'Approved' ? applyBudgetAutomations(updated, data.users) : { project: updated, triggered: [] };
                    updateProject(activeProject.id, () => outcome.project);
                    const target = activeProject.expenses.find((e) => e.id === expId)?.title || expId;
                    logAudit(`${status.toLowerCase()} expense`, target, activeProject.name);
                    addToast(`Expense ${status}`, status === 'Approved' ? 'success' : 'info');
                    if (outcome.triggered.length > 0) {
                      logAudit('triggered automation', outcome.triggered[0], activeProject.name);
                      addToast(`Automation ran: ${outcome.triggered[0]}`, 'info');
                    }
                  }}
                />
              )}

              {projectTab === 'meetings' && (
                <ProjectMeetingsTab
                  project={activeProject}
                  perms={perms}
                  onConvertActionItem={(meetingId, actionItem) => {
                    if (!perms.canConvertActionItems) return addToast('Restricted for Viewer role', 'error');
                    const newKey = `${activeProject.key}-${activeProject.nextSeq}`;
                    const todoCol = activeProject.columns[1]?.id || activeProject.columns[0]?.id;
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      nextSeq: p.nextSeq + 1,
                      tasks: [
                        {
                          id: `t-${Date.now()}`,
                          key: newKey,
                          columnId: todoCol,
                          title: actionItem.text,
                          description: 'Converted from meeting action item.',
                          priority: 'medium',
                          assigneeId: actionItem.assigneeId || currentUser.id,
                          startDate: relDate(0),
                          dueDate: relDate(5),
                          storyPoints: 3,
                          tags: ['Meeting'],
                          blockedBy: [],
                          subtasks: [],
                          timeLogs: [],
                          comments: [],
                        },
                        ...p.tasks,
                      ],
                      meetings: p.meetings.map((m) =>
                        m.id === meetingId
                          ? {
                              ...m,
                              actionItems: m.actionItems.map((ai) =>
                                ai.id === actionItem.id ? { ...ai, converted: true } : ai
                              ),
                            }
                          : m
                      ),
                    }));
                    addToast(`Action item converted to ${newKey}`, 'success');
                  }}
                />
              )}

              {projectTab === 'repo' && perms.canViewRepo && (
                <ProjectRepoTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onTriggerBuild={() => {
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      repo: { ...p.repo, ciStatus: 'Running', lastBuildTime: 'Just now' },
                    }));
                    addToast('CI/CD pipeline triggered...', 'info');
                    setTimeout(() => {
                      updateProject(activeProject.id, (p) => ({
                        ...p,
                        repo: { ...p.repo, ciStatus: 'Passing', lastBuildTime: 'Just now' },
                      }));
                      addToast('CI/CD build passed!', 'success');
                    }, 1800);
                  }}
                  onAddPR={(title, branch, linkedTask) => {
                    const nextNum = (activeProject.repo.prs[0]?.number || 100) + 1;
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      repo: {
                        ...p.repo,
                        prs: [
                          {
                            id: `pr-${Date.now()}`,
                            number: nextNum,
                            title,
                            authorId: currentUser.id,
                            branch,
                            status: 'Open',
                            linkedTask,
                          },
                          ...p.repo.prs,
                        ],
                      },
                    }));
                    addToast(`Opened PR #${nextNum}`, 'success');
                  }}
                  onMergePR={(prId) => {
                    const pr = activeProject.repo.prs.find((x) => x.id === prId);
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      repo: {
                        ...p.repo,
                        prs: p.repo.prs.map((x) => (x.id === prId ? { ...x, status: 'Merged' } : x)),
                      },
                    }));
                    if (pr) {
                      logAudit(`merged PR #${pr.number}`, pr.title, activeProject.name);
                      addToast(`Merged PR #${pr.number}`, 'success');
                    }
                  }}
                />
              )}

              {projectTab === 'automations' && perms.canManageAutomations && (
                <ProjectAutomationsTab
                  project={activeProject}
                  onToggleRule={(ruleId) => {
                    updateProject(activeProject.id, (p) => ({
                      ...p,
                      automations: p.automations.map((a) => (a.id === ruleId ? { ...a, enabled: !a.enabled } : a)),
                    }));
                    addToast('Automation rule updated', 'success');
                  }}
                  onNewRule={() => setShowNewRuleModal(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {activeTaskId && activeProject && (
        <TaskDetailDrawer
          project={activeProject}
          task={activeProject.tasks.find((t) => t.id === activeTaskId)}
          users={data.users}
          currentUser={currentUser}
          perms={perms}
          activeTimer={activeTimer}
          onStartTimer={(t) => startTimer(activeProject.id, t)}
          onStopTimer={stopTimer}
          onClose={() => setActiveTaskId(null)}
          onUpdateTask={(updated) => {
            updateProject(activeProject.id, (p) => ({
              ...p,
              tasks: p.tasks.map((t) => (t.id === updated.id ? updated : t)),
            }));
          }}
          onDeleteTask={(taskId) => {
            setConfirmDialog({
              title: 'Delete Task?',
              message: 'This action cannot be undone.',
              confirmLabel: 'Delete Task',
              onConfirm: () => {
                updateProject(activeProject.id, (p) => ({
                  ...p,
                  tasks: p.tasks.filter((t) => t.id !== taskId),
                }));
                setActiveTaskId(null);
                addToast('Task deleted', 'info');
              },
            });
          }}
          addToast={addToast}
        />
      )}

      {showNewTaskModal && activeProject && (
        <NewTaskModal
          project={activeProject}
          users={data.users}
          defaultCol={newTaskDefaultCol}
          onClose={() => setShowNewTaskModal(false)}
          onCreate={(taskData) => {
            const key = `${activeProject.key}-${activeProject.nextSeq}`;
            updateProject(activeProject.id, (p) => ({
              ...p,
              nextSeq: p.nextSeq + 1,
              tasks: [
                { id: `t-${Date.now()}`, key, ...taskData, blockedBy: [], subtasks: [], timeLogs: [], comments: [] },
                ...p.tasks,
              ],
            }));
            setShowNewTaskModal(false);
            addToast(`Created ${key}`, 'success');
          }}
        />
      )}

      {showNewProjectModal && (
        <NewProjectModal
          onClose={() => setShowNewProjectModal(false)}
          onCreate={({ name, key, color, totalBudget, charter }) => {
            const id = `p-${Date.now()}`;
            const newProj = {
              id,
              name,
              key,
              color,
              health: 'on-track' as const,
              charter,
              totalBudget,
              nextSeq: 101,
              columns: createDefaultColumns(id),
              milestones: [],
              tasks: [],
              issues: [],
              docs: [],
              expenses: [],
              meetings: [],
              repo: {
                name: `flowboard-corp/${key.toLowerCase()}`,
                branch: 'main',
                cloneUrl: `git@github.com:flowboard-corp/${key.toLowerCase()}.git`,
                ciStatus: 'Passing' as const,
                lastBuildTime: 'Never',
                prs: [],
                commits: [],
                deployments: [],
              },
              automations: [],
            };
            setData((prev) => ({
              ...prev,
              projects: [...prev.projects, newProj],
              users: prev.users.map((u) =>
                u.id === currentUser.id ? { ...u, projectIds: [...(u.projectIds || []), id] } : u
              ),
            }));
            setActiveProjectId(id);
            setNavMode('project');
            setProjectTab('overview');
            setShowNewProjectModal(false);
            logAudit('created project', name, name);
            addToast(`Created project "${name}"`, 'success');
          }}
        />
      )}

      {showNewIssueModal && activeProject && (
        <NewIssueModal
          users={data.users}
          tasks={activeProject.tasks}
          onClose={() => setShowNewIssueModal(false)}
          onCreate={(iss) => {
            const prefix = iss.type === 'Risk' ? 'RSK' : 'ISS';
            const num = 100 + activeProject.issues.length + 1;
            const newIssue = { id: `iss-${Date.now()}`, key: `${prefix}-${num}`, status: 'Open' as const, ...iss };
            const withIssue = { ...activeProject, issues: [newIssue, ...activeProject.issues] };
            const outcome = applyIssueAutomations(withIssue, newIssue);
            updateProject(activeProject.id, () => outcome.project);
            setShowNewIssueModal(false);
            addToast(`Logged ${newIssue.key}`, 'success');
            if (outcome.triggered.length > 0) {
              logAudit('escalated critical issue', newIssue.key, activeProject.name);
              addToast(`Automation ran: ${outcome.triggered[0]}`, 'info');
            }
          }}
        />
      )}

      {showNewExpenseModal && activeProject && (
        <NewExpenseModal
          onClose={() => setShowNewExpenseModal(false)}
          onCreate={(exp) => {
            const status = perms.canApproveBudget ? ('Approved' as const) : ('Pending' as const);
            const updated = {
              ...activeProject,
              expenses: [
                { id: `exp-${Date.now()}`, date: relDate(0), submittedBy: currentUser.id, status, ...exp },
                ...activeProject.expenses,
              ],
            };
            const outcome = status === 'Approved' ? applyBudgetAutomations(updated, data.users) : { project: updated, triggered: [] };
            updateProject(activeProject.id, () => outcome.project);
            setShowNewExpenseModal(false);
            addToast('Expense logged', 'success');
            if (outcome.triggered.length > 0) {
              logAudit('triggered automation', outcome.triggered[0], activeProject.name);
              addToast(`Automation ran: ${outcome.triggered[0]}`, 'info');
            }
          }}
        />
      )}

      {showNewRuleModal && activeProject && (
        <NewRuleModal
          onClose={() => setShowNewRuleModal(false)}
          onCreate={(rule) => {
            updateProject(activeProject.id, (p) => ({
              ...p,
              automations: [{ id: `aut-${Date.now()}`, enabled: true, runs: 0, ...rule }, ...p.automations],
            }));
            setShowNewRuleModal(false);
            addToast('Automation rule created', 'success');
          }}
        />
      )}

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <ToastStack toasts={toasts} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceProvider>
        <WorkspaceApp />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}
