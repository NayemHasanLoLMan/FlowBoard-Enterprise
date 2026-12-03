import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  DollarSign,
  FileText,
  GitBranch,
  Kanban,
  LayoutDashboard,
  Loader2,
  Lock,
  Users,
  Video,
  Zap,
} from 'lucide-react';
import { ROLES } from './constants/rbac';
import { TimerProvider, useTimer } from './context/TimerContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';
import { api } from './services/api';
import type { BoardSubView, ProjectTabId } from './types';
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
    toasts,
    addToast,
    dismissToast,
    confirmDialog,
    setConfirmDialog,
    applyWorkspace,
    openTaskInProject,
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

  const activeFinancials = useMemo(
    () => (activeProject ? getProjectFinancials(activeProject, data.users) : null),
    [activeProject, data.users]
  );

  const runAction = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Operation failed', 'error');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          Connecting to FlowBoard Enterprise...
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthScreen />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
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

  const openTaskByKey = (taskKey: string) => {
    if (!activeProject) return;
    const found = activeProject.tasks.find((t) => t.key === taskKey);
    if (found) setActiveTaskId(found.id);
    else addToast(`Task ${taskKey} not found`, 'info');
  };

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
            setNewTaskDefaultCol(activeProject.columns[1]?.id || activeProject.columns[0]?.id || null);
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
                  type="button"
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
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.restricted && <Lock className="w-3 h-3 opacity-70" aria-hidden="true" />}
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
              perms={perms}
              onSelectProject={(id) => {
                setActiveProjectId(id);
                setNavMode('project');
                setProjectTab('overview');
              }}
              onToast={addToast}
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
              projects={accessibleProjects}
              currentUserId={currentUser.id}
              canManage={perms.canManageUsers}
              onUpdateUser={async (userId, patch) => {
                await runAction(async () => {
                  const res = await api.updateUser(userId, patch);
                  applyWorkspace(res.workspace);
                  addToast('User permissions updated', 'success');
                });
              }}
              onInviteUser={async (payload) => {
                await runAction(async () => {
                  const res = await api.createUser(payload);
                  applyWorkspace(res.workspace);
                  addToast(`Invited ${res.user.name}`, 'success');
                });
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
                    void runAction(async () => {
                      const res = await api.updateSprintStatus(activeProject.id, sprintId, status);
                      applyWorkspace(res.workspace);
                      addToast(`Sprint marked ${status}`, 'success');
                    });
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
                  onMoveTask={(taskId, targetColId, position) => {
                    void runAction(async () => {
                      const res = await api.moveTask(activeProject.id, taskId, targetColId, position);
                      applyWorkspace(res.workspace);
                      if (res.triggered.length > 0) {
                        addToast(`Automation ran: ${res.triggered[0]}`, 'info');
                      }
                    });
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
                      addToast(
                        `${col.name}: ${!col.wipStrict ? 'Strict WIP enabled' : 'Soft WIP enabled'}`,
                        'info'
                      );
                    });
                  }}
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
                  key={activeProject.id}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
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
                  key={activeProject.id}
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onCreateMeeting={async (payload) => {
                    await runAction(async () => {
                      const res = await api.createMeeting(activeProject.id, payload);
                      applyWorkspace(res.workspace);
                      addToast('Meeting saved', 'success');
                    });
                  }}
                  onAddActionItem={async (meetingId, text, assigneeId) => {
                    await runAction(async () => {
                      const res = await api.addMeetingActionItem(activeProject.id, meetingId, { text, assigneeId });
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
                  onTriggerBuild={async () => {
                    await runAction(async () => {
                      const res = await api.triggerBuild(activeProject.id);
                      applyWorkspace(res.workspace);
                      addToast('CI/CD build & staging deploy completed!', 'success');
                    });
                  }}
                  onAddPR={async (title, branch, linkedTask) => {
                    await runAction(async () => {
                      const res = await api.createPR(activeProject.id, { title, branch, linkedTask });
                      applyWorkspace(res.workspace);
                      addToast('Pull Request opened', 'success');
                    });
                  }}
                  onMergePR={async (prId) => {
                    await runAction(async () => {
                      const res = await api.mergePR(activeProject.id, prId);
                      applyWorkspace(res.workspace);
                      addToast('Pull Request merged & commit recorded', 'success');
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
                />
              )}
            </>
          )}
        </main>
      </div>

      {activeTaskId && activeProject && (
        <TaskDetailDrawer
          key={activeTaskId}
          project={activeProject}
          task={activeProject.tasks.find((t) => t.id === activeTaskId)}
          users={data.users}
          currentUser={currentUser}
          perms={perms}
          onClose={() => setActiveTaskId(null)}
          onUpdateTask={async (taskId, patch) => {
            await runAction(async () => {
              const res = await api.updateTask(activeProject.id, taskId, patch);
              applyWorkspace(res.workspace);
              if (res.triggered.length > 0) {
                addToast(`Automation ran: ${res.triggered[0]}`, 'info');
              }
            });
          }}
          onDeleteTask={(taskId) => {
            setConfirmDialog({
              title: 'Delete Task?',
              message: 'This task and its time logs will be permanently deleted.',
              confirmLabel: 'Delete Task',
              variant: 'danger',
              onConfirm: () => {
                void runAction(async () => {
                  cancelTimerIfTask(taskId);
                  const res = await api.deleteTask(activeProject.id, taskId);
                  applyWorkspace(res.workspace);
                  setActiveTaskId(null);
                  addToast('Task deleted', 'info');
                });
              },
            });
          }}
          onAddComment={async (taskId, text) => {
            await runAction(async () => {
              const res = await api.addComment(activeProject.id, taskId, text);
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
      )}

      {showNewTaskModal && activeProject && (
        <NewTaskModal
          project={activeProject}
          users={data.users}
          defaultCol={newTaskDefaultCol}
          onClose={() => setShowNewTaskModal(false)}
          onCreate={(taskData) => {
            void runAction(async () => {
              const res = await api.createTask(activeProject.id, taskData);
              applyWorkspace(res.workspace);
              setShowNewTaskModal(false);
              addToast(`Created ${res.task.key}`, 'success');
              if (res.triggered.length > 0) {
                addToast(`Automation ran: ${res.triggered[0]}`, 'info');
              }
            });
          }}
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

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
      <ConfirmDialog dialog={confirmDialog} onClose={() => setConfirmDialog(null)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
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
