import type {
  AutomationCondition,
  AutomationRule,
  Expense,
  HealthStatus,
  Issue,
  PriorityId,
  RoleId,
  Task,
  ThemeMode,
  TimeLogStatus,
  User,
  WorkspaceData,
} from '../types';

export class ApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }
  if (!res.ok) {
    throw new ApiError(
      typeof json.error === 'string' ? json.error : `Request failed (${res.status})`,
      res.status
    );
  }
  return json as T;
}

export interface DemoUserPreview {
  id: string;
  name: string;
  email: string;
  role: RoleId;
  title: string;
  initials: string;
  color: string;
}

export interface AuthResponse {
  user: User;
  workspace: WorkspaceData;
  sessionId?: string;
}

export interface SessionInfo {
  id: string;
  userId: string;
  expiresAt: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export const api = {
  getAuthConfig: () =>
    request<{ allowDemoLogin: boolean; demoUsers: DemoUserPreview[] }>('/api/v1/auth/config'),

  me: () => request<AuthResponse>('/api/v1/auth/me'),

  login: (email: string, password: string) =>
    request<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: { name: string; email: string; password: string; title?: string }) =>
    request<AuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  demoLogin: (userId: string) =>
    request<AuthResponse>('/api/v1/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  logout: () => request<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),

  listSessions: () =>
    request<{ currentSessionId: string; sessions: SessionInfo[] }>('/api/v1/auth/sessions'),

  revokeSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  getWorkspace: () => request<WorkspaceData>('/api/v1/workspace'),

  setTheme: (theme: ThemeMode) =>
    request<{ theme: ThemeMode }>('/api/v1/workspace/theme', {
      method: 'PATCH',
      body: JSON.stringify({ theme }),
    }),

  resetWorkspace: () =>
    request<AuthResponse>('/api/v1/workspace/reset', { method: 'POST' }),

  // Users
  createUser: (payload: {
    name: string;
    email: string;
    password?: string;
    role: RoleId;
    title: string;
    department?: string;
    hourlyRate?: number;
    weeklyCapacity?: number;
    projectIds?: string[];
  }) =>
    request<{ user: User; workspace: WorkspaceData }>('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    patch: Partial<Pick<User, 'name' | 'role' | 'title' | 'department' | 'status' | 'hourlyRate' | 'weeklyCapacity' | 'ptoDates' | 'projectIds'>>
  ) =>
    request<{ user: User; workspace: WorkspaceData }>(`/api/v1/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteUser: (userId: string) =>
    request<{ ok: boolean; workspace: WorkspaceData }>(`/api/v1/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),

  // Projects
  createProject: (payload: {
    name: string;
    key: string;
    color: string;
    currency?: 'USD' | 'EUR' | 'GBP' | 'CAD';
    totalBudget: number;
    charter?: string;
  }) =>
    request<{ project: WorkspaceData['projects'][number]; workspace: WorkspaceData }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProject: (
    projectId: string,
    patch: { name?: string; health?: HealthStatus; charter?: string; totalBudget?: number; currency?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteProject: (projectId: string) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
    }),

  // Columns, Sprints, Epics, Milestones
  createColumn: (
    projectId: string,
    payload: { name: string; color: string; category: string; wipLimit: number; wipStrict: boolean }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/columns`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateColumn: (
    projectId: string,
    colId: string,
    patch: { name?: string; wipLimit?: number; wipStrict?: boolean; color?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/columns/${encodeURIComponent(colId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  createSprint: (
    projectId: string,
    payload: { name: string; goal: string; startDate: string; endDate: string; status?: 'planned' | 'active' }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/sprints`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSprintStatus: (projectId: string, sprintId: string, status: 'planned' | 'active' | 'completed') =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/sprints/${encodeURIComponent(sprintId)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    ),

  createEpic: (projectId: string, payload: { name: string; color: string; description: string }) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/epics`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createMilestone: (projectId: string, payload: { title: string; dueDate: string }) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/milestones`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMilestone: (
    projectId: string,
    milestoneId: string,
    patch: { completed?: boolean; title?: string; dueDate?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  deleteMilestone: (projectId: string, milestoneId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'DELETE' }
    ),

  // Tasks
  createTask: (
    projectId: string,
    payload: {
      title: string;
      description: string;
      columnId: string;
      issueType?: Task['issueType'];
      epicId?: string;
      sprintId?: string;
      priority: PriorityId;
      assigneeId: string;
      startDate: string;
      dueDate: string;
      storyPoints: number;
      tags: string[];
    }
  ) =>
    request<{ task: Task; triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateTask: (projectId: string, taskId: string, patch: Partial<Task>) =>
    request<{ task: Task; triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  moveTask: (projectId: string, taskId: string, targetColId: string, position?: number) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/move`,
      { method: 'POST', body: JSON.stringify({ targetColId, position }) }
    ),

  bulkTasks: (
    projectId: string,
    payload: { taskIds: string[]; action: 'move' | 'priority' | 'assignee' | 'sprint' | 'delete'; value?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/tasks/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteTask: (projectId: string, taskId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'DELETE' }
    ),

  addComment: (projectId: string, taskId: string, text: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/comments`,
      { method: 'POST', body: JSON.stringify({ text }) }
    ),

  addTimeLog: (
    projectId: string,
    taskId: string,
    payload: { hours: number; note: string; billable?: boolean; date?: string }
  ) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/time-logs`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateTimeLogStatus: (projectId: string, taskId: string, logId: string, status: TimeLogStatus) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/time-logs/${encodeURIComponent(logId)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) }
    ),

  uploadAttachment: (projectId: string, taskId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments`,
      { method: 'POST', body: fd }
    );
  },

  // Issues
  createIssue: (
    projectId: string,
    payload: {
      title: string;
      type: Issue['type'];
      severity: Issue['severity'];
      assigneeId: string;
      linkedTaskKey: string;
      likelihood?: 1 | 2 | 3 | 4 | 5;
      impact?: 1 | 2 | 3 | 4 | 5;
      mitigationPlan?: string;
      notes?: string;
    }
  ) =>
    request<{ issue: Issue; triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/issues`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateIssue: (projectId: string, issueId: string, patch: Partial<Issue>) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  deleteIssue: (projectId: string, issueId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}`,
      { method: 'DELETE' }
    ),

  // Docs
  createDoc: (projectId: string, payload: { title: string; category: string; content: string }) =>
    request<{ doc: WorkspaceData['projects'][number]['docs'][number]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateDoc: (projectId: string, docId: string, payload: { title: string; category: string; content: string }) =>
    request<{ doc: WorkspaceData['projects'][number]['docs'][number]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),

  restoreDocVersion: (projectId: string, docId: string, version: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}/restore`,
      { method: 'POST', body: JSON.stringify({ version }) }
    ),

  deleteDoc: (projectId: string, docId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}`,
      { method: 'DELETE' }
    ),

  // Expenses
  createExpense: (
    projectId: string,
    payload: { title: string; category: string; amount: number; capex?: boolean }
  ) =>
    request<{ expense: Expense; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/expenses`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  decideExpense: (
    projectId: string,
    expId: string,
    status: 'Approved' | 'Rejected',
    rejectionReason?: string
  ) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/expenses/${encodeURIComponent(expId)}`,
      { method: 'PATCH', body: JSON.stringify({ status, rejectionReason }) }
    ),

  // Meetings
  createMeeting: (
    projectId: string,
    payload: {
      title: string;
      date: string;
      durationSec: number;
      status: 'Recorded' | 'Upcoming';
      attendees: string[];
      transcript: string;
    }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/meetings`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addMeetingActionItem: (projectId: string, meetingId: string, payload: { text: string; assigneeId: string }) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}/action-items`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  convertActionItem: (projectId: string, meetingId: string, itemId: string) =>
    request<{ task: Task; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}/action-items/${encodeURIComponent(itemId)}/convert`,
      { method: 'POST' }
    ),

  // Repo
  createPR: (projectId: string, payload: { title: string; branch: string; linkedTask: string }) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/repo/prs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  mergePR: (projectId: string, prId: string) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/repo/prs/${encodeURIComponent(prId)}/merge`,
      { method: 'POST' }
    ),

  triggerBuild: (projectId: string) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/repo/builds`, {
      method: 'POST',
    }),

  // Automations
  createAutomation: (
    projectId: string,
    payload: {
      name: string;
      trigger: AutomationRule['trigger'];
      conditions: AutomationCondition[];
      actions: AutomationRule['actions'];
    }
  ) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/projects/${encodeURIComponent(projectId)}/automations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleAutomation: (projectId: string, ruleId: string, enabled: boolean) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/automations/${encodeURIComponent(ruleId)}`,
      { method: 'PATCH', body: JSON.stringify({ enabled }) }
    ),

  deleteAutomation: (projectId: string, ruleId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/automations/${encodeURIComponent(ruleId)}`,
      { method: 'DELETE' }
    ),

  // Notifications
  markNotificationRead: (notifId: string) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/notifications/${encodeURIComponent(notifId)}/read`, {
      method: 'PATCH',
    }),

  markAllNotificationsRead: () =>
    request<{ workspace: WorkspaceData }>('/api/v1/notifications/read-all', { method: 'PATCH' }),
};
