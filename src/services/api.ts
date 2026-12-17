import type {
  AutomationCondition,
  AutomationRule,
  ChangeRequest,
  ChangeRequestStatus,
  ClientPortalConfig,
  Deliverable,
  DeliverableStatus,
  DocumentApprovalStatus,
  Expense,
  FileFolder,
  HealthStatus,
  IntakeCategory,
  Issue,
  NotificationPreferences,
  Objective,
  PersonalApiToken,
  PriorityId,
  ProjectFile,
  RecurrenceFrequency,
  Release,
  ReleaseStatus,
  Requirement,
  RequirementStatus,
  RequirementType,
  RoleId,
  SavedBoardView,
  SuperAdminOverview,
  SwimlaneMode,
  Task,
  TaskTemplate,
  ThemeMode,
  TimeLogStatus,
  User,
  WorkflowGuardrails,
  WorkspaceData,
} from '../types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly workspace?: WorkspaceData;
  public readonly data?: Record<string, unknown>;
  constructor(message: string, status: number, code?: string, workspace?: WorkspaceData, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.workspace = workspace;
    this.data = data;
  }
}

const projectRevisions = new Map<string, number>();
const projectQueues = new Map<string, Promise<unknown>>();
let workspaceEtag: string | null = null;
let cachedWorkspace: WorkspaceData | null = null;

export function clearProjectRevisions(): void {
  projectRevisions.clear();
  workspaceEtag = null;
  cachedWorkspace = null;
}

export function syncProjectRevisions(workspace: WorkspaceData): void {
  for (const p of workspace.projects) {
    if (typeof p.revision === 'number') {
      const prev = projectRevisions.get(p.id);
      if (prev === undefined || p.revision > prev) {
        projectRevisions.set(p.id, p.revision);
      }
    }
  }
}

async function executeRequest<T>(url: string, init: RequestInit = {}, projectIdForLock?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (projectIdForLock && projectRevisions.has(projectIdForLock)) {
    headers.set('X-Expected-Revision', String(projectRevisions.get(projectIdForLock)));
  }

  const res = await fetch(url, { credentials: 'include', ...init, headers });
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
    const freshWs = json.workspace as WorkspaceData | undefined;
    if (freshWs) syncProjectRevisions(freshWs);
    throw new ApiError(
      typeof json.error === 'string' ? json.error : `Request failed (${res.status})`,
      res.status,
      typeof json.code === 'string' ? json.code : undefined,
      freshWs,
      json
    );
  }
  const maybeWs = (json as { workspace?: WorkspaceData }).workspace;
  if (maybeWs) {
    syncProjectRevisions(maybeWs);
    workspaceEtag = null;
    cachedWorkspace = null;
  }
  if (Array.isArray((json as unknown as WorkspaceData).projects)) {
    syncProjectRevisions(json as unknown as WorkspaceData);
  }
  return json as T;
}

function request<T>(url: string, init: RequestInit = {}, projectIdForLock?: string): Promise<T> {
  if (!projectIdForLock) return executeRequest<T>(url, init);
  const prev = projectQueues.get(projectIdForLock) ?? Promise.resolve();
  const next = prev.then(
    () => executeRequest<T>(url, init, projectIdForLock),
    () => executeRequest<T>(url, init, projectIdForLock)
  );
  const settled = next.finally(() => {
    if (projectQueues.get(projectIdForLock) === settled) {
      projectQueues.delete(projectIdForLock);
    }
  });
  projectQueues.set(projectIdForLock, settled);
  return next;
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

export type LoginResponse = AuthResponse | { requiresTotp: true; challengeToken: string };

export const api = {
  getAuthConfig: () =>
    request<{ allowDemoLogin: boolean; allowPublicRegistration: boolean; wsEnabled?: boolean; demoUsers: DemoUserPreview[] }>(
      '/api/v1/auth/config'
    ),
  me: () => request<AuthResponse>('/api/v1/auth/me'),
  login: (email: string, password: string, totpCode?: string) =>
    request<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
    }),
  verify2fa: (challengeToken: string, code: string) =>
    request<AuthResponse>('/api/v1/auth/verify-2fa', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    }),
  setup2fa: () =>
    request<{ secret: string; otpAuthUri: string; recoveryCodes: string[]; setupToken: string }>('/api/v1/auth/2fa/setup', {
      method: 'POST',
    }),
  enable2fa: (payload: { currentPassword: string; setupToken: string; code: string }) =>
    request<{ ok: boolean; user: User; workspace: WorkspaceData }>('/api/v1/auth/2fa/enable', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  disable2fa: (payload: { currentPassword: string; code: string }) =>
    request<{ ok: boolean; user: User; workspace: WorkspaceData }>('/api/v1/auth/2fa/disable', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listApiTokens: () => request<{ tokens: PersonalApiToken[] }>('/api/v1/auth/tokens'),
  createApiToken: (name: string, expiresInDays?: number | null) =>
    request<{ token: string; record: PersonalApiToken }>('/api/v1/auth/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, expiresInDays }),
    }),
  revokeApiToken: (tokenId: string) =>
    request<{ ok: boolean }>(`/api/v1/auth/tokens/${encodeURIComponent(tokenId)}`, { method: 'DELETE' }),
  register: (payload: { name: string; email: string; password: string; title?: string; orgName?: string }) =>
    request<AuthResponse>('/api/v1/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  acceptInvite: (token: string, password: string) =>
    request<LoginResponse>('/api/v1/auth/accept-invite', { method: 'POST', body: JSON.stringify({ token, password }) }),
  demoLogin: (userId: string) =>
    request<AuthResponse>('/api/v1/auth/demo-login', { method: 'POST', body: JSON.stringify({ userId }) }),
  logout: () => request<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  listSessions: () => request<{ currentSessionId: string; sessions: SessionInfo[] }>('/api/v1/auth/sessions'),
  revokeSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
  revokeOtherSessions: () => request<{ ok: boolean; revoked: number }>('/api/v1/auth/sessions/revoke-others', { method: 'POST' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  resetUserPassword: (userId: string) =>
    request<{ ok: boolean; resetToken?: string; workspace: WorkspaceData }>(
      `/api/v1/users/${encodeURIComponent(userId)}/reset-password`,
      { method: 'POST' }
    ),

  getWorkspace: async (): Promise<WorkspaceData> => {
    const headers = new Headers();
    if (workspaceEtag && cachedWorkspace) {
      headers.set('If-None-Match', workspaceEtag);
    }
    const res = await fetch('/api/v1/workspace', { credentials: 'include', headers });
    if (res.status === 304 && cachedWorkspace) {
      return cachedWorkspace;
    }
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
        res.status,
        typeof json.code === 'string' ? json.code : undefined,
        undefined,
        json
      );
    }
    const ws = json as unknown as WorkspaceData;
    syncProjectRevisions(ws);
    workspaceEtag = res.headers.get('etag');
    cachedWorkspace = ws;
    return ws;
  },
  setTheme: (theme: ThemeMode) =>
    request<{ theme: ThemeMode }>('/api/v1/workspace/theme', { method: 'PATCH', body: JSON.stringify({ theme }) }),
  resetWorkspace: () =>
    request<AuthResponse | { ok: true; requiresLogin: true }>('/api/v1/workspace/reset', { method: 'POST' }),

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
    request<{ user: User; inviteToken?: string; workspace: WorkspaceData }>('/api/v1/users', {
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
    request<{ ok: boolean; workspace: WorkspaceData }>(`/api/v1/users/${encodeURIComponent(userId)}`, { method: 'DELETE' }),

  // Projects
  createProject: (payload: {
    name: string;
    key: string;
    color: string;
    currency?: 'USD' | 'EUR' | 'GBP' | 'CAD';
    totalBudget: number;
    charter?: string;
    template?: 'software' | 'client' | 'blank';
  }) =>
    request<{ project: WorkspaceData['projects'][number]; workspace: WorkspaceData }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProject: (
    projectId: string,
    patch: {
      name?: string;
      health?: HealthStatus;
      charter?: string;
      totalBudget?: number;
      currency?: string;
      workflowRules?: WorkflowGuardrails;
    }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  // Saved Views
  createSavedView: (
    projectId: string,
    payload: { name: string; sprintFilter: string; priorityFilter: string; assigneeFilter: string; swimlane: SwimlaneMode; searchQuery: string }
  ) =>
    request<{ view: SavedBoardView; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/saved-views`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  deleteSavedView: (projectId: string, viewId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/saved-views/${encodeURIComponent(viewId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Columns, Sprints, Milestones
  updateColumn: (projectId: string, colId: string, patch: { name?: string; wipLimit?: number; wipStrict?: boolean; color?: string }) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/columns/${encodeURIComponent(colId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  createColumn: (
    projectId: string,
    payload: { name: string; category?: 'backlog' | 'todo' | 'in_progress' | 'review' | 'done'; color?: string; wipLimit?: number }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/columns`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  deleteColumn: (projectId: string, colId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/columns/${encodeURIComponent(colId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Releases / Fix Versions
  createRelease: (
    projectId: string,
    payload: { name: string; description?: string; startDate?: string; releaseDate: string }
  ) =>
    request<{ release: Release; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateRelease: (
    projectId: string,
    releaseId: string,
    patch: Partial<{ name: string; description: string; startDate: string; releaseDate: string; status: ReleaseStatus; force: boolean }>
  ) =>
    request<{ release: Release; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(releaseId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteRelease: (projectId: string, releaseId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/releases/${encodeURIComponent(releaseId)}`,
      { method: 'DELETE' },
      projectId
    ),

  createSprint: (
    projectId: string,
    payload: { name: string; goal: string; startDate: string; endDate: string; capacityPoints?: number; status?: 'planned' | 'active' }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/sprints`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateSprint: (
    projectId: string,
    sprintId: string,
    patch: {
      name?: string;
      goal?: string;
      startDate?: string;
      endDate?: string;
      capacityPoints?: number;
      status?: 'planned' | 'active' | 'completed';
      closeOtherActive?: boolean;
      carryOverToSprintId?: string | null;
    }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/sprints/${encodeURIComponent(sprintId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteSprint: (projectId: string, sprintId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/sprints/${encodeURIComponent(sprintId)}`,
      { method: 'DELETE' },
      projectId
    ),

  createMilestone: (projectId: string, payload: { title: string; dueDate: string }) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/milestones`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateMilestone: (projectId: string, milestoneId: string, patch: { completed?: boolean; title?: string; dueDate?: string }) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteMilestone: (projectId: string, milestoneId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(milestoneId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Deliverables
  createDeliverable: (
    projectId: string,
    payload: {
      name: string;
      description?: string;
      ownerId?: string;
      dueDate: string;
      requirementId?: string;
      taskId?: string;
      fileId?: string;
      evidence?: string;
    }
  ) =>
    request<{ deliverable: Deliverable; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/deliverables`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateDeliverable: (
    projectId: string,
    delId: string,
    patch: Partial<{
      name: string;
      description: string;
      ownerId: string;
      dueDate: string;
      status: DeliverableStatus;
      requirementId: string | null;
      taskId: string | null;
      fileId: string | null;
      evidence: string;
    }>
  ) =>
    request<{ deliverable: Deliverable; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/deliverables/${encodeURIComponent(delId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteDeliverable: (projectId: string, delId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/deliverables/${encodeURIComponent(delId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Requirements Register
  createRequirement: (
    projectId: string,
    payload: {
      title: string;
      statement: string;
      type: RequirementType;
      priority: PriorityId;
      epicId?: string;
      sprintId?: string;
      acceptanceCriteria: string[];
    }
  ) =>
    request<{ requirement: Requirement; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/requirements`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateRequirement: (
    projectId: string,
    reqId: string,
    patch: Partial<{
      title: string;
      statement: string;
      type: RequirementType;
      priority: PriorityId;
      status: RequirementStatus;
      epicId: string | null;
      sprintId: string | null;
      acceptanceCriteria: Requirement['acceptanceCriteria'];
      linkedTaskIds: string[];
      linkedDocIds: string[];
      linkedFileIds: string[];
    }>
  ) =>
    request<{ requirement: Requirement; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/requirements/${encodeURIComponent(reqId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  createTaskFromRequirement: (projectId: string, reqId: string) =>
    request<{ task: Task; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/requirements/${encodeURIComponent(reqId)}/create-task`,
      { method: 'POST' },
      projectId
    ),

  deleteRequirement: (projectId: string, reqId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/requirements/${encodeURIComponent(reqId)}`,
      { method: 'DELETE' },
      projectId
    ),

  createChangeRequest: (
    projectId: string,
    payload: { requirementId: string; title: string; reason: string; proposedDeltaPoints: number }
  ) =>
    request<{ changeRequest: ChangeRequest; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateChangeRequest: (projectId: string, crId: string, status: ChangeRequestStatus) =>
    request<{ changeRequest: ChangeRequest; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/change-requests/${encodeURIComponent(crId)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      projectId
    ),

  getCompliancePackUrl: (projectId: string, format: 'json' | 'html') =>
    `/api/v1/projects/${encodeURIComponent(projectId)}/compliance-pack?format=${format}`,

  // Client Portal & Intake Triage
  updateClientPortal: (
    projectId: string,
    patch: Partial<Omit<ClientPortalConfig, 'token' | 'expiresAt'>> & { expiresAt?: string | null; rotateToken?: boolean }
  ) =>
    request<{ portal: ClientPortalConfig; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/portal`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  triageIntake: (projectId: string, intakeId: string, decision: 'accept' | 'decline', columnId?: string) =>
    request<{ task?: Task; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/intake/${encodeURIComponent(intakeId)}/triage`,
      { method: 'POST', body: JSON.stringify({ decision, columnId }) },
      projectId
    ),

  getPublicPortal: (token: string) =>
    request<{
      organizationName: string;
      projectKey: string;
      projectName: string;
      health: HealthStatus;
      charter: string;
      updatedAt: string;
      portal: Omit<ClientPortalConfig, 'token'>;
      progress: { totalTasks: number; doneTasks: number; inProgressTasks: number; pct: number };
      activeSprint: { name: string; goal: string; startDate: string; endDate: string } | null;
      milestones: Array<{ id: string; title: string; dueDate: string; completed: boolean }>;
      deliverables: Array<{ id: string; name: string; description: string; dueDate: string; status: DeliverableStatus }>;
      releases: Array<{
        id: string;
        name: string;
        description: string;
        releaseDate: string;
        status: ReleaseStatus;
        totalIssues: number;
        doneIssues: number;
      }>;
      roadmapItems: Array<{
        key: string;
        title: string;
        issueType: Task['issueType'];
        priority: PriorityId;
        statusName: string;
        statusCategory: string;
        dueDate: string;
      }>;
    }>(`/api/v1/portal/${encodeURIComponent(token)}`),

  submitPortalIntake: (
    token: string,
    payload: {
      title: string;
      description: string;
      category: IntakeCategory;
      urgency: 'low' | 'medium' | 'high';
      requesterName: string;
      requesterEmail: string;
    }
  ) =>
    request<{ intake: { key: string; title: string; status: string; createdAt: string } }>(
      `/api/v1/portal/${encodeURIComponent(token)}/intake`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Initiatives / OKRs & Task Templates
  createObjective: (
    projectId: string,
    payload: {
      title: string;
      quarter: string;
      ownerId?: string;
      keyResults: Array<{ title: string; current: number; target: number; unit: string }>;
    }
  ) =>
    request<{ objective: Objective; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/objectives`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateObjective: (
    projectId: string,
    objId: string,
    patch: Partial<{
      title: string;
      quarter: string;
      status: Objective['status'];
      keyResults: Objective['keyResults'];
    }>
  ) =>
    request<{ objective: Objective; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/objectives/${encodeURIComponent(objId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteObjective: (projectId: string, objId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/objectives/${encodeURIComponent(objId)}`,
      { method: 'DELETE' },
      projectId
    ),

  createTaskTemplate: (
    projectId: string,
    payload: Omit<TaskTemplate, 'id'>
  ) =>
    request<{ template: TaskTemplate; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/templates`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  runCopilot: (
    projectId: string,
    payload: {
      mode: 'exec_brief' | 'sprint_plan' | 'meeting_actions' | 'req_criteria';
      prompt?: string;
      meetingId?: string;
      requirementId?: string;
      sprintCapacity?: number;
    }
  ) =>
    request<{
      mode: 'exec_brief' | 'sprint_plan' | 'meeting_actions' | 'req_criteria';
      engine: 'gemini' | 'deterministic';
      generatedAt: string;
      headline: string;
      summary: string;
      highlights: string[];
      risks: string[];
      recommendedSprintTaskIds?: string[];
      proposedTasks?: Array<{
        title: string;
        description: string;
        issueType: Task['issueType'];
        priority: PriorityId;
        storyPoints: number;
        tags: string[];
      }>;
      proposedCriteria?: string[];
      markdownBrief?: string;
    }>(`/api/v1/projects/${encodeURIComponent(projectId)}/copilot`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Project File Vault
  uploadProjectFile: (
    projectId: string,
    payload: { file: File; folder: FileFolder; description?: string; linkedRequirementId?: string; linkedMeetingId?: string }
  ) => {
    const fd = new FormData();
    fd.append('file', payload.file);
    fd.append('folder', payload.folder);
    if (payload.description) fd.append('description', payload.description);
    if (payload.linkedRequirementId) fd.append('linkedRequirementId', payload.linkedRequirementId);
    if (payload.linkedMeetingId) fd.append('linkedMeetingId', payload.linkedMeetingId);
    return request<{ file: ProjectFile; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/files`,
      { method: 'POST', body: fd },
      projectId
    );
  },

  updateProjectFile: (
    projectId: string,
    fileId: string,
    patch: Partial<{ status: DocumentApprovalStatus; description: string; folder: FileFolder }>
  ) =>
    request<{ file: ProjectFile; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteProjectFile: (projectId: string, fileId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`,
      { method: 'DELETE' },
      projectId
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
      requirementId?: string;
      fixVersionId?: string;
      priority: PriorityId;
      assigneeId: string;
      startDate: string;
      dueDate: string;
      storyPoints: number;
      tags: string[];
      recurrence?: { frequency: RecurrenceFrequency };
      subtasks?: Array<{ id: string; text: string; done: boolean }>;
    }
  ) =>
    request<{ task: Task; triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateTask: (projectId: string, taskId: string, patch: Record<string, unknown>) =>
    request<{ task: Task; triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  moveTask: (projectId: string, taskId: string, targetColId: string, position?: number, overrideGuardrails?: boolean) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/move`,
      { method: 'POST', body: JSON.stringify({ targetColId, position, overrideGuardrails }) },
      projectId
    ),

  bulkTasks: (
    projectId: string,
    payload: { taskIds: string[]; action: 'move' | 'priority' | 'assignee' | 'sprint' | 'delete'; value?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/bulk`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  deleteTask: (projectId: string, taskId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'DELETE' },
      projectId
    ),

  cloneTask: (projectId: string, taskId: string) =>
    request<{ task: Task; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/clone`,
      { method: 'POST' },
      projectId
    ),

  addComment: (projectId: string, taskId: string, text: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/comments`,
      { method: 'POST', body: JSON.stringify({ text }) },
      projectId
    ),

  addTimeLog: (projectId: string, taskId: string, payload: { hours: number; note: string; billable?: boolean; date?: string }) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/time-logs`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateTimeLogStatus: (projectId: string, taskId: string, logId: string, status: TimeLogStatus) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/time-logs/${encodeURIComponent(logId)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      projectId
    ),

  uploadAttachment: (projectId: string, taskId: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/attachments`,
      { method: 'POST', body: fd },
      projectId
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
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateIssue: (projectId: string, issueId: string, patch: Partial<Issue>) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
      projectId
    ),

  deleteIssue: (projectId: string, issueId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/issues/${encodeURIComponent(issueId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Docs
  createDoc: (projectId: string, payload: { title: string; category: string; content: string }) =>
    request<{ doc: WorkspaceData['projects'][number]['docs'][number]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  updateDoc: (projectId: string, docId: string, payload: { title: string; category: string; content: string }) =>
    request<{ doc: WorkspaceData['projects'][number]['docs'][number]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      projectId
    ),

  restoreDocVersion: (projectId: string, docId: string, version: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}/restore`,
      { method: 'POST', body: JSON.stringify({ version }) },
      projectId
    ),

  deleteDoc: (projectId: string, docId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/docs/${encodeURIComponent(docId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Expenses
  createExpense: (projectId: string, payload: { title: string; category: string; amount: number; capex?: boolean }) =>
    request<{ expense: Expense; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/expenses`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  decideExpense: (projectId: string, expId: string, status: 'Approved' | 'Rejected', rejectionReason?: string) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/expenses/${encodeURIComponent(expId)}`,
      { method: 'PATCH', body: JSON.stringify({ status, rejectionReason }) },
      projectId
    ),

  // Meetings & Real Media Upload
  createMeeting: (
    projectId: string,
    payload: {
      title: string;
      date: string;
      startTime: string;
      timezone: string;
      durationSec: number;
      meetingUrl?: string;
      agenda?: string;
      status: 'Recorded' | 'Upcoming';
      attendees: string[];
      transcript: string;
    }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  deleteMeeting: (projectId: string, meetingId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}`,
      { method: 'DELETE' },
      projectId
    ),

  uploadMeetingRecording: (projectId: string, meetingId: string, file: File) => {
    const fd = new FormData();
    fd.append('recording', file);
    return request<{ audioUrl: string; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}/recording`,
      { method: 'POST', body: fd },
      projectId
    );
  },

  addMeetingActionItem: (
    projectId: string,
    meetingId: string,
    payload: { text: string; assigneeId: string; linkedRequirementId?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}/action-items`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  convertActionItem: (projectId: string, meetingId: string, itemId: string) =>
    request<{ task: Task; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/meetings/${encodeURIComponent(meetingId)}/action-items/${encodeURIComponent(itemId)}/convert`,
      { method: 'POST' },
      projectId
    ),

  // Repo
  configureRepo: (
    projectId: string,
    payload: { provider?: 'github' | 'gitlab'; name?: string; branch?: string; cloneUrl?: string; connected?: boolean; webhookSecret?: string }
  ) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/repo/config`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      projectId
    ),

  createPR: (projectId: string, payload: { title: string; branch: string; linkedTask: string }) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/repo/prs`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  mergePR: (projectId: string, prId: string) =>
    request<{ triggered: string[]; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/repo/prs/${encodeURIComponent(prId)}/merge`,
      { method: 'POST' },
      projectId
    ),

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
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/automations`,
      { method: 'POST', body: JSON.stringify(payload) },
      projectId
    ),

  toggleAutomation: (projectId: string, ruleId: string, enabled: boolean) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/automations/${encodeURIComponent(ruleId)}`,
      { method: 'PATCH', body: JSON.stringify({ enabled }) },
      projectId
    ),

  deleteAutomation: (projectId: string, ruleId: string) =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/automations/${encodeURIComponent(ruleId)}`,
      { method: 'DELETE' },
      projectId
    ),

  // Notifications & Reminders
  updateNotificationPrefs: (prefs: NotificationPreferences) =>
    request<{ user: User; workspace: WorkspaceData }>('/api/v1/notifications/preferences', {
      method: 'PATCH',
      body: JSON.stringify(prefs),
    }),

  runReminders: () => request<{ created: number; workspace: WorkspaceData }>('/api/v1/reminders/run', { method: 'POST' }),

  markNotificationRead: (notifId: string) =>
    request<{ workspace: WorkspaceData }>(`/api/v1/notifications/${encodeURIComponent(notifId)}/read`, { method: 'PATCH' }),

  markAllNotificationsRead: () =>
    request<{ workspace: WorkspaceData }>('/api/v1/notifications/read-all', { method: 'PATCH' }),

  importTasks: (
    projectId: string,
    tasks: Array<{
      title: string;
      description?: string;
      issueType?: 'task' | 'story' | 'bug' | 'epic';
      priority?: PriorityId;
      status?: string;
      storyPoints?: number;
      startDate?: string;
      dueDate?: string;
      tags?: string[];
      sprintId?: string;
    }>
  ) =>
    request<{ importedCount: number; workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/import`,
      { method: 'POST', body: JSON.stringify({ tasks }) },
      projectId
    ),

  toggleCommentReaction: (projectId: string, taskId: string, commentId: string, emoji: '👍' | '🎉' | '👀' | '🚀' | '❤️') =>
    request<{ workspace: WorkspaceData }>(
      `/api/v1/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}/comments/${encodeURIComponent(commentId)}/reactions`,
      { method: 'POST', body: JSON.stringify({ emoji }) },
      projectId
    ),

  // Platform Super Admin
  getSuperAdminOverview: () => request<SuperAdminOverview>('/api/v1/super-admin/overview'),

  updatePlatformSettings: (payload: { allowPublicRegistration: boolean }) =>
    request<{ overview: SuperAdminOverview }>('/api/v1/super-admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  superAdminUpdateUser: (
    userId: string,
    patch: Partial<{ role: RoleId; status: User['status']; isSuperAdmin: boolean }>
  ) =>
    request<{ user: User; overview: SuperAdminOverview }>(
      `/api/v1/super-admin/users/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  superAdminRevokeUserSessions: (userId: string) =>
    request<{ ok: boolean; overview: SuperAdminOverview }>(
      `/api/v1/super-admin/users/${encodeURIComponent(userId)}/revoke-sessions`,
      { method: 'POST' }
    ),

  superAdminResetUserPassword: (userId: string) =>
    request<{ ok: boolean; resetToken?: string; overview: SuperAdminOverview }>(
      `/api/v1/super-admin/users/${encodeURIComponent(userId)}/reset-password`,
      { method: 'POST' }
    ),

  superAdminDeleteUser: (userId: string) =>
    request<{ ok: boolean; overview: SuperAdminOverview }>(
      `/api/v1/super-admin/users/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),

  superAdminDeleteOrg: (orgId: string) =>
    request<{ ok: boolean; overview: SuperAdminOverview }>(
      `/api/v1/super-admin/organizations/${encodeURIComponent(orgId)}`,
      { method: 'DELETE' }
    ),
};
