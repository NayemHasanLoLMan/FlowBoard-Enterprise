import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getPermissions, ROLES, SCHEMA_VERSION, SESSION_USER_KEY, STORAGE_KEY } from '../constants/rbac';
import { getInitialData } from '../data/seed';
import type {
  ActiveTimer,
  ConfirmDialogState,
  NavMode,
  Permissions,
  Project,
  ProjectTabId,
  Task,
  ToastItem,
  User,
  WorkspaceData,
} from '../types';
import { relDate } from '../utils/dates';

function loadWorkspaceData(): WorkspaceData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getInitialData();
    const parsed = JSON.parse(raw) as WorkspaceData;
    if (parsed && parsed.schemaVersion === SCHEMA_VERSION && Array.isArray(parsed.projects) && Array.isArray(parsed.users)) {
      return parsed;
    }
  } catch {
    // Fallback to clean seed if storage is unavailable or corrupted
  }
  return getInitialData();
}

function loadSessionUserId(): string | null {
  try {
    return sessionStorage.getItem(SESSION_USER_KEY);
  } catch {
    return null;
  }
}

interface WorkspaceContextValue {
  data: WorkspaceData;
  setData: React.Dispatch<React.SetStateAction<WorkspaceData>>;
  currentUser: User | null;
  perms: Permissions;
  accessibleProjects: Project[];
  activeProject: Project | undefined;
  navMode: NavMode;
  setNavMode: React.Dispatch<React.SetStateAction<NavMode>>;
  activeProjectId: string;
  setActiveProjectId: React.Dispatch<React.SetStateAction<string>>;
  projectTab: ProjectTabId;
  setProjectTab: React.Dispatch<React.SetStateAction<ProjectTabId>>;
  activeTaskId: string | null;
  setActiveTaskId: React.Dispatch<React.SetStateAction<string | null>>;
  activeTimer: ActiveTimer | null;
  startTimer: (projectId: string, task: Task) => void;
  stopTimer: () => void;
  toasts: ToastItem[];
  addToast: (message: string, type?: ToastItem['type']) => void;
  confirmDialog: ConfirmDialogState | null;
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>;
  logAudit: (action: string, target: string, project?: string) => void;
  updateProject: (projectId: string, updater: (p: Project) => Project) => void;
  toggleTheme: () => void;
  loginByEmail: (email: string) => boolean;
  quickLogin: (userId: string) => void;
  logout: () => void;
  resetDemoData: () => void;
  openTaskInProject: (projectId: string, taskId: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<WorkspaceData>(loadWorkspaceData);
  const [currentUserId, setCurrentUserId] = useState<string | null>(loadSessionUserId);
  const [navMode, setNavMode] = useState<NavMode>('portfolio');
  const [activeProjectId, setActiveProjectId] = useState<string>('p1');
  const [projectTab, setProjectTab] = useState<ProjectTabId>('overview');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [activeTimer, setActiveTimer] = useState<ActiveTimer | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors in restricted browsing modes
    }
  }, [data]);

  useEffect(() => {
    try {
      if (currentUserId) sessionStorage.setItem(SESSION_USER_KEY, currentUserId);
      else sessionStorage.removeItem(SESSION_USER_KEY);
    } catch {
      // Ignore storage errors
    }
  }, [currentUserId]);

  useEffect(() => {
    const root = document.documentElement;
    if (data.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [data.theme]);

  const timerRunning = Boolean(activeTimer);
  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setActiveTimer((prev) => (prev ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : null));
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  const currentUser = useMemo(
    () => data.users.find((u) => u.id === currentUserId) ?? null,
    [data.users, currentUserId]
  );

  const perms = useMemo(
    () => getPermissions(currentUser?.role ?? 'viewer'),
    [currentUser?.role]
  );

  const accessibleProjects = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') return data.projects;
    return data.projects.filter((p) => (currentUser.projectIds || []).includes(p.id));
  }, [data.projects, currentUser]);

  const activeProject = useMemo(
    () => accessibleProjects.find((p) => p.id === activeProjectId) ?? accessibleProjects[0],
    [accessibleProjects, activeProjectId]
  );

  const addToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const logAudit = useCallback(
    (action: string, target: string, project = 'Workspace') => {
      if (!currentUser) return;
      setData((prev) => ({
        ...prev,
        auditLog: [
          {
            id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            userId: currentUser.id,
            action,
            target,
            project,
            time: 'Just now',
          },
          ...prev.auditLog.slice(0, 49),
        ],
      }));
    },
    [currentUser]
  );

  const updateProject = useCallback((projectId: string, updater: (p: Project) => Project) => {
    setData((prev) => ({
      ...prev,
      projects: prev.projects.map((p) => (p.id === projectId ? updater(p) : p)),
    }));
  }, []);

  const stopTimer = useCallback(() => {
    if (!activeTimer || !currentUser) return;
    const loggedHours = Math.max(0.25, Number((activeTimer.elapsedSec / 3600).toFixed(2)));
    updateProject(activeTimer.projectId, (p) => ({
      ...p,
      tasks: p.tasks.map((t) =>
        t.id === activeTimer.taskId
          ? {
              ...t,
              timeLogs: [
                ...(t.timeLogs || []),
                {
                  id: `tl-${Date.now()}`,
                  userId: currentUser.id,
                  hours: loggedHours,
                  date: relDate(0),
                  note: 'Tracked via live timer',
                },
              ],
            }
          : t
      ),
    }));
    addToast(`Logged ${loggedHours}h to ${activeTimer.taskKey}`, 'success');
    setActiveTimer(null);
  }, [activeTimer, currentUser, updateProject, addToast]);

  const startTimer = useCallback(
    (projectId: string, task: Task) => {
      if (!perms.canLogTime) {
        addToast('Permission restricted for Viewer role', 'error');
        return;
      }
      if (activeTimer) stopTimer();
      setActiveTimer({
        projectId,
        taskId: task.id,
        taskKey: task.key,
        startedAt: Date.now(),
        elapsedSec: 0,
      });
      addToast(`Timer started for ${task.key}`, 'success');
    },
    [perms.canLogTime, activeTimer, stopTimer, addToast]
  );

  const toggleTheme = useCallback(() => {
    setData((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const loginByEmail = useCallback(
    (email: string): boolean => {
      const found = data.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      if (!found) {
        addToast('User not found. Try one of the demo accounts below.', 'error');
        return false;
      }
      setCurrentUserId(found.id);
      setNavMode('portfolio');
      addToast(`Signed in as ${found.name} (${ROLES[found.role].label})`, 'success');
      return true;
    },
    [data.users, addToast]
  );

  const quickLogin = useCallback(
    (userId: string) => {
      const user = data.users.find((u) => u.id === userId);
      if (!user) return;
      setCurrentUserId(user.id);
      setActiveTaskId(null);
      if (user.role === 'viewer' && (projectTab === 'budget' || projectTab === 'repo' || projectTab === 'automations')) {
        setProjectTab('overview');
      }
      if (user.role === 'viewer' && navMode === 'team') {
        setNavMode('portfolio');
      }
      addToast(`Switched to ${user.name} (${ROLES[user.role].label})`, 'success');
    },
    [data.users, projectTab, navMode, addToast]
  );

  const logout = useCallback(() => {
    setActiveTimer(null);
    setActiveTaskId(null);
    setCurrentUserId(null);
  }, []);

  const resetDemoData = useCallback(() => {
    setConfirmDialog({
      title: 'Reset Enterprise Demo Data?',
      message: 'This will restore all default projects, users, budgets, tasks, docs, and recordings.',
      confirmLabel: 'Reset Workspace',
      onConfirm: () => {
        const theme = data.theme;
        const fresh = getInitialData();
        fresh.theme = theme;
        setData(fresh);
        setActiveTimer(null);
        setActiveTaskId(null);
        addToast('Workspace reset to demo defaults', 'success');
      },
    });
  }, [data.theme, addToast]);

  const openTaskInProject = useCallback((projectId: string, taskId: string) => {
    setActiveProjectId(projectId);
    setNavMode('project');
    setProjectTab('board');
    setActiveTaskId(taskId);
  }, []);

  const value: WorkspaceContextValue = {
    data,
    setData,
    currentUser,
    perms,
    accessibleProjects,
    activeProject,
    navMode,
    setNavMode,
    activeProjectId,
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
    toggleTheme,
    loginByEmail,
    quickLogin,
    logout,
    resetDemoData,
    openTaskInProject,
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
