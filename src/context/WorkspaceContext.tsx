import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getPermissions, ROLES, SCHEMA_VERSION } from '../constants/rbac';
import { api, ApiError, clearProjectRevisions, syncProjectRevisions, type DemoUserPreview } from '../services/api';
import type {
  ConfirmDialogState,
  NavMode,
  Permissions,
  Project,
  ProjectTabId,
  ToastItem,
  User,
  WorkspaceData,
} from '../types';

const THEME_STORAGE_KEY = 'fb_theme_v2';

function getStoredTheme(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage access errors
  }
  return 'dark';
}

const EMPTY_WORKSPACE: WorkspaceData = {
  schemaVersion: SCHEMA_VERSION,
  organizationName: 'FlowBoard Enterprise',
  theme: 'dark',
  users: [],
  auditLog: [],
  notifications: [],
  projects: [],
  onlineUserIds: [],
  allowDemoLogin: false,
};

const VALID_TABS = new Set<ProjectTabId>([
  'overview',
  'requirements',
  'sprints',
  'board',
  'timeline',
  'releases',
  'reports',
  'issues',
  'docs',
  'resources',
  'budget',
  'meetings',
  'repo',
  'automations',
]);

function parseUrlRoute(): {
  navMode: NavMode;
  projectId?: string;
  projectTab?: ProjectTabId;
  taskId?: string | null;
} {
  const p = window.location.pathname;
  if (p === '/today') return { navMode: 'today' };
  if (p === '/portfolio') return { navMode: 'portfolio' };
  if (p === '/calendar') return { navMode: 'calendar' };
  if (p === '/my-work') return { navMode: 'mywork' };
  if (p === '/team') return { navMode: 'team' };
  if (p === '/super-admin') return { navMode: 'superadmin' };
  const taskMatch = /^\/projects\/([^/]+)\/tasks\/([^/]+)$/.exec(p);
  if (taskMatch) {
    return { navMode: 'project', projectId: decodeURIComponent(taskMatch[1]), projectTab: 'board', taskId: decodeURIComponent(taskMatch[2]) };
  }
  const projMatch = /^\/projects\/([^/]+)(?:\/([^/]+))?$/.exec(p);
  if (projMatch) {
    const tabCandidate = projMatch[2] as ProjectTabId | undefined;
    return {
      navMode: 'project',
      projectId: decodeURIComponent(projMatch[1]),
      projectTab: tabCandidate && VALID_TABS.has(tabCandidate) ? tabCandidate : 'overview',
      taskId: null,
    };
  }
  return { navMode: 'today' };
}

interface WorkspaceContextValue {
  data: WorkspaceData;
  loading: boolean;
  wsConnected: boolean;
  currentUser: User | null;
  perms: Permissions;
  userMap: Map<string, User>;
  accessibleProjects: Project[];
  activeProject: Project | undefined;
  allowDemoLogin: boolean;
  allowPublicRegistration: boolean;
  demoUsers: DemoUserPreview[];
  navMode: NavMode;
  setNavMode: React.Dispatch<React.SetStateAction<NavMode>>;
  activeProjectId: string;
  setActiveProjectId: React.Dispatch<React.SetStateAction<string>>;
  projectTab: ProjectTabId;
  setProjectTab: React.Dispatch<React.SetStateAction<ProjectTabId>>;
  activeTaskId: string | null;
  setActiveTaskId: React.Dispatch<React.SetStateAction<string | null>>;
  focusedEntityId: string | null;
  setFocusedEntityId: React.Dispatch<React.SetStateAction<string | null>>;
  toasts: ToastItem[];
  addToast: (
    message: string,
    type?: ToastItem['type'],
    action?: { label: string; onClick: () => void }
  ) => void;
  dismissToast: (id: string) => void;
  confirmDialog: ConfirmDialogState | null;
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>;
  applyWorkspace: (ws: WorkspaceData) => void;
  refreshWorkspace: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: boolean; requiresTotp?: boolean; challengeToken?: string }>;
  verify2fa: (challengeToken: string, code: string) => Promise<boolean>;
  register: (payload: { name: string; email: string; password: string; title?: string; orgName?: string }) => Promise<boolean>;
  acceptInvite: (token: string, password: string) => Promise<{ ok: boolean; requiresTotp?: boolean; challengeToken?: string }>;
  demoLogin: (userId: string) => Promise<void>;
  logout: () => Promise<void>;
  resetDemoData: () => void;
  openTaskInProject: (projectId: string, taskId: string) => void;
  navigateToProjectTab: (projectId: string, tab: ProjectTabId, entityId?: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const initialRoute = useMemo(() => parseUrlRoute(), []);
  const [data, setData] = useState<WorkspaceData>(() => ({
    ...EMPTY_WORKSPACE,
    theme: typeof window !== 'undefined' ? getStoredTheme() : 'dark',
  }));
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [allowDemoLogin, setAllowDemoLogin] = useState(false);
  const [allowPublicRegistration, setAllowPublicRegistration] = useState(false);
  const [wsEnabled, setWsEnabled] = useState(false);
  const [demoUsers, setDemoUsers] = useState<DemoUserPreview[]>([]);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const applySeqRef = useRef(0);

  const [navMode, setNavMode] = useState<NavMode>(initialRoute.navMode);
  const [activeProjectId, setActiveProjectId] = useState<string>(initialRoute.projectId || 'p1');
  const [projectTab, setProjectTab] = useState<ProjectTabId>(initialRoute.projectTab || 'overview');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(initialRoute.taskId ?? null);
  const [focusedEntityId, setFocusedEntityId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    (message: string, type: ToastItem['type'] = 'info', action?: { label: string; onClick: () => void }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [
        ...prev.slice(-4),
        { id, message, type, actionLabel: action?.label, onAction: action?.onClick },
      ]);
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, action ? 6500 : 4000);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
    };
  }, []);

  const applyWorkspace = useCallback((ws: WorkspaceData) => {
    applySeqRef.current += 1;
    syncProjectRevisions(ws);
    setData({ ...ws, theme: getStoredTheme() });
    setCurrentUser((prev) => {
      if (!prev) return null;
      const nextUser = ws.users.find((u) => u.id === prev.id) ?? prev;
      if (
        nextUser.notificationPrefs?.browserPush &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        const seen = seenNotifIdsRef.current;
        if (seen.size > 0) {
          for (const n of ws.notifications) {
            if (!n.read && !seen.has(n.id)) {
              try {
                new Notification(n.title, { body: n.body });
              } catch {
                // ignore browser notification errors
              }
            }
          }
        }
        for (const n of ws.notifications) seen.add(n.id);
      }
      return nextUser;
    });
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const seq = applySeqRef.current;
    try {
      const ws = await api.getWorkspace();
      if (applySeqRef.current !== seq) return;
      applyWorkspace(ws);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearProjectRevisions();
        seenNotifIdsRef.current.clear();
        setActiveTaskId(null);
        setFocusedEntityId(null);
        setConfirmDialog(null);
        setCurrentUser(null);
        setData({ ...EMPTY_WORKSPACE, theme: getStoredTheme() });
      }
      // Ignore transient refresh failures
    }
  }, [applyWorkspace]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [configRes, meRes] = await Promise.allSettled([api.getAuthConfig(), api.me()]);
        if (!active) return;
        if (configRes.status === 'fulfilled') {
          setAllowDemoLogin(configRes.value.allowDemoLogin);
          setAllowPublicRegistration(Boolean(configRes.value.allowPublicRegistration));
          setWsEnabled(Boolean(configRes.value.wsEnabled));
          setDemoUsers(configRes.value.demoUsers);
        }
        if (meRes.status === 'fulfilled') {
          setCurrentUser(meRes.value.user);
          syncProjectRevisions(meRes.value.workspace);
          seenNotifIdsRef.current = new Set(meRes.value.workspace.notifications.map((n) => n.id));
          setData({ ...meRes.value.workspace, theme: getStoredTheme() });
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (data.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [data.theme]);

  const currentUserId = currentUser?.id ?? null;

  useEffect(() => {
    if (!currentUserId) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let consecutiveFailures = 0;

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const startQuietPolling = () => {
      if (pollTimer || closed) return;
      pollTimer = setInterval(() => {
        if (document.visibilityState === 'visible') {
          void refreshWorkspace();
        }
      }, 15_000);
    };

    if (!wsEnabled) {
      startQuietPolling();
      return () => {
        closed = true;
        document.removeEventListener('visibilitychange', onVisibility);
        if (pollTimer) clearInterval(pollTimer);
      };
    }

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let opened = false;
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      ws.onopen = () => {
        opened = true;
        consecutiveFailures = 0;
        setWsConnected(true);
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (closed) return;
        if (!opened) {
          consecutiveFailures += 1;
          if (consecutiveFailures >= 2) {
            startQuietPolling();
            return;
          }
        }
        retryTimer = setTimeout(connect, 3000);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; onlineUserIds?: string[]; actorId?: string };
          if (msg.type === 'presence' && Array.isArray(msg.onlineUserIds)) {
            setData((prev) => ({ ...prev, onlineUserIds: msg.onlineUserIds }));
          } else if (msg.type === 'workspace_updated') {
            if (Array.isArray(msg.onlineUserIds)) {
              setData((prev) => ({ ...prev, onlineUserIds: msg.onlineUserIds }));
            }
            if (msg.actorId !== currentUserId) {
              void refreshWorkspace();
            }
          }
        } catch {
          // ignore malformed WS frames
        }
      };
    };

    connect();
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (ws) ws.close();
    };
  }, [currentUserId, wsEnabled, refreshWorkspace]);

  const perms = useMemo(() => getPermissions(currentUser?.role ?? 'viewer'), [currentUser?.role]);

  const safeNavMode: NavMode =
    navMode === 'superadmin' && !currentUser?.isSuperAdmin ? 'today' : navMode;
  const safeProjectTab: ProjectTabId =
    (projectTab === 'budget' && !perms.canViewBudget) ||
    (projectTab === 'repo' && !perms.canViewRepo) ||
    (projectTab === 'automations' && !perms.canManageAutomations)
      ? 'overview'
      : projectTab;

  const effectiveWsConnected = Boolean(currentUserId) && wsConnected;

  useEffect(() => {
    if (!currentUserId) return;
    let nextPath = '/today';
    if (safeNavMode === 'portfolio') nextPath = '/portfolio';
    else if (safeNavMode === 'calendar') nextPath = '/calendar';
    else if (safeNavMode === 'mywork') nextPath = '/my-work';
    else if (safeNavMode === 'team') nextPath = '/team';
    else if (safeNavMode === 'superadmin') nextPath = '/super-admin';
    else if (safeNavMode === 'project' && activeProjectId) {
      nextPath = activeTaskId
        ? `/projects/${encodeURIComponent(activeProjectId)}/tasks/${encodeURIComponent(activeTaskId)}`
        : `/projects/${encodeURIComponent(activeProjectId)}/${safeProjectTab}`;
    }
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  }, [currentUserId, safeNavMode, activeProjectId, safeProjectTab, activeTaskId]);

  useEffect(() => {
    const onPopState = () => {
      const r = parseUrlRoute();
      setNavMode(r.navMode);
      if (r.projectId) setActiveProjectId(r.projectId);
      if (r.projectTab) setProjectTab(r.projectTab);
      setActiveTaskId(r.taskId ?? null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const userMap = useMemo(() => new Map(data.users.map((u) => [u.id, u])), [data.users]);
  const accessibleProjects = useMemo(() => data.projects, [data.projects]);
  const activeProject = useMemo(
    () => accessibleProjects.find((p) => p.id === activeProjectId) ?? accessibleProjects[0],
    [accessibleProjects, activeProjectId]
  );

  const toggleTheme = useCallback(async () => {
    const nextTheme = data.theme === 'dark' ? 'light' : 'dark';
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // ignore storage errors
    }
    setData((prev) => ({ ...prev, theme: nextTheme }));
    if (!currentUser) return;
    try {
      await api.setTheme(nextTheme);
    } catch {
      // ignore offline
    }
  }, [data.theme, currentUser]);

  const login = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; requiresTotp?: boolean; challengeToken?: string }> => {
      try {
        const res = await api.login(email, password);
        if ('requiresTotp' in res) {
          return { ok: false, requiresTotp: true, challengeToken: res.challengeToken };
        }
        setCurrentUser(res.user);
        setData({ ...res.workspace, theme: getStoredTheme() });
        setNavMode('today');
        addToast(`Signed in as ${res.user.name} (${ROLES[res.user.role].label})`, 'success');
        return { ok: true };
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Sign-in failed', 'error');
        return { ok: false };
      }
    },
    [addToast]
  );

  const verify2fa = useCallback(
    async (challengeToken: string, code: string): Promise<boolean> => {
      try {
        const res = await api.verify2fa(challengeToken, code);
        setCurrentUser(res.user);
        setData({ ...res.workspace, theme: getStoredTheme() });
        setNavMode('today');
        addToast(`Verified 2FA — signed in as ${res.user.name}`, 'success');
        return true;
      } catch (err) {
        addToast(err instanceof Error ? err.message : '2FA verification failed', 'error');
        return false;
      }
    },
    [addToast]
  );

  const register = useCallback(
    async (payload: { name: string; email: string; password: string; title?: string; orgName?: string }): Promise<boolean> => {
      try {
        const res = await api.register(payload);
        setCurrentUser(res.user);
        setData({ ...res.workspace, theme: getStoredTheme() });
        setNavMode('today');
        addToast(`Workspace "${res.workspace.organizationName}" created. Welcome, ${res.user.name}`, 'success');
        return true;
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Registration failed', 'error');
        return false;
      }
    },
    [addToast]
  );

  const acceptInvite = useCallback(
    async (token: string, password: string): Promise<{ ok: boolean; requiresTotp?: boolean; challengeToken?: string }> => {
      try {
        const res = await api.acceptInvite(token, password);
        if ('requiresTotp' in res) {
          return { ok: false, requiresTotp: true, challengeToken: res.challengeToken };
        }
        applySeqRef.current += 1;
        setCurrentUser(res.user);
        setData({ ...res.workspace, theme: getStoredTheme() });
        setNavMode('today');
        addToast(`Invitation accepted. Welcome, ${res.user.name}`, 'success');
        return { ok: true };
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Invite activation failed', 'error');
        return { ok: false };
      }
    },
    [addToast]
  );

  const demoLogin = useCallback(
    async (userId: string) => {
      try {
        const res = await api.demoLogin(userId);
        setCurrentUser(res.user);
        setData({ ...res.workspace, theme: getStoredTheme() });
        setActiveTaskId(null);
        setNavMode('today');
        addToast(`Signed in as ${res.user.name} (${ROLES[res.user.role].label})`, 'success');
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Demo login unavailable', 'error');
      }
    },
    [addToast]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    clearProjectRevisions();
    seenNotifIdsRef.current.clear();
    applySeqRef.current += 1;
    for (const t of toastTimersRef.current.values()) clearTimeout(t);
    toastTimersRef.current.clear();
    setToasts([]);
    setConfirmDialog(null);
    setFocusedEntityId(null);
    setActiveTaskId(null);
    setNavMode('today');
    setProjectTab('overview');
    setCurrentUser(null);
    setData({ ...EMPTY_WORKSPACE, theme: getStoredTheme() });
    window.history.replaceState(null, '', '/');
    try {
      const cfg = await api.getAuthConfig();
      setAllowDemoLogin(cfg.allowDemoLogin);
      setAllowPublicRegistration(Boolean(cfg.allowPublicRegistration));
      setDemoUsers(cfg.demoUsers);
    } catch {
      // ignore transient config refresh failures
    }
  }, []);

  const resetDemoData = useCallback(() => {
    if (!perms.canResetWorkspace || !currentUser?.isSuperAdmin) {
      addToast('Only Platform Super Admins can reset workspace data', 'error');
      return;
    }
    setConfirmDialog({
      title: 'Reset Enterprise Workspace Data?',
      message: 'This will restore all default projects, requirements, users, budgets, tasks, docs, and audit trails in the database.',
      confirmLabel: 'Reset Workspace',
      variant: 'danger',
      onConfirm: () => {
        void (async () => {
          try {
            clearProjectRevisions();
            const res = await api.resetWorkspace();
            applySeqRef.current += 1;
            setActiveTaskId(null);
            setFocusedEntityId(null);
            if ('requiresLogin' in res) {
              seenNotifIdsRef.current.clear();
              setCurrentUser(null);
              setData({ ...EMPTY_WORKSPACE, theme: getStoredTheme() });
              window.history.replaceState(null, '', '/');
              addToast('Workspace reset to defaults. Please sign in again.', 'info');
              return;
            }
            syncProjectRevisions(res.workspace);
            setCurrentUser(res.user);
            setData({ ...res.workspace, theme: getStoredTheme() });
            addToast('Workspace database reset to defaults', 'success');
          } catch (err) {
            addToast(err instanceof Error ? err.message : 'Failed to reset workspace', 'error');
          }
        })();
      },
    });
  }, [perms.canResetWorkspace, currentUser?.isSuperAdmin, addToast]);

  const openTaskInProject = useCallback((projectId: string, taskId: string) => {
    setActiveProjectId(projectId);
    setNavMode('project');
    setProjectTab('board');
    setActiveTaskId(taskId);
  }, []);

  const navigateToProjectTab = useCallback((projectId: string, tab: ProjectTabId, entityId?: string) => {
    setActiveProjectId(projectId);
    setNavMode('project');
    setProjectTab(tab);
    setActiveTaskId(null);
    setFocusedEntityId(entityId ?? null);
  }, []);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      data,
      loading,
      wsConnected: effectiveWsConnected,
      currentUser,
      perms,
      userMap,
      accessibleProjects,
      activeProject,
      allowDemoLogin,
      allowPublicRegistration,
      demoUsers,
      navMode: safeNavMode,
      setNavMode,
      activeProjectId,
      setActiveProjectId,
      projectTab: safeProjectTab,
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
      refreshWorkspace,
      toggleTheme,
      login,
      verify2fa,
      register,
      acceptInvite,
      demoLogin,
      logout,
      resetDemoData,
      openTaskInProject,
      navigateToProjectTab,
    }),
    [
      data,
      loading,
      effectiveWsConnected,
      currentUser,
      perms,
      userMap,
      accessibleProjects,
      activeProject,
      allowDemoLogin,
      allowPublicRegistration,
      demoUsers,
      safeNavMode,
      activeProjectId,
      safeProjectTab,
      activeTaskId,
      focusedEntityId,
      toasts,
      addToast,
      dismissToast,
      confirmDialog,
      applyWorkspace,
      refreshWorkspace,
      toggleTheme,
      login,
      verify2fa,
      register,
      acceptInvite,
      demoLogin,
      logout,
      resetDemoData,
      openTaskInProject,
      navigateToProjectTab,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
}
