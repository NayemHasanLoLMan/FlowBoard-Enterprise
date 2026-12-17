import crypto from 'node:crypto';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { createDefaultColumns } from '../src/data/seed.js';
import type {
  AuditEntry,
  NotificationPreferences,
  PersonalApiToken,
  Project,
  ProjectTabId,
  RoleId,
  SuperAdminOverview,
  ThemeMode,
  User,
  WorkspaceNotification,
} from '../src/types/index.js';
import { relDate } from '../src/utils/dates.js';
import { hashSessionToken } from './auth.js';

/** Stored in platform_settings['ddl_version'] so warm Postgres pools skip DDL on cold starts. */
export const DDL_VERSION = '6';

export const DEFAULT_SEED_PASSWORD =
  process.env.ADMIN_PASSWORD ||
  process.env.SEED_DEFAULT_PASSWORD ||
  (process.env.NODE_ENV === 'production'
    ? crypto.randomBytes(18).toString('base64url')
    : 'FlowBoard2026!');

export type SeedMode = 'demo' | 'clean';

export interface AdminBootstrapConfig {
  email?: string;
  name?: string;
  password?: string;
  orgName?: string;
}

export class OptimisticLockError extends Error {
  public readonly currentRevision: number;
  constructor(currentRevision: number) {
    super('This project was modified by another user. Please refresh to view the latest changes.');
    this.name = 'OptimisticLockError';
    this.currentRevision = currentRevision;
  }
}

export interface StoredSession {
  id: string;
  userId: string;
  expiresAt: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export interface StoredFileRecord {
  id: string;
  scope: 'task' | 'project_file' | 'meeting_media';
  projectId: string;
  entityId: string;
  filename: string;
  storedPath: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface TotpChallengeRecord {
  tokenHash: string;
  userId: string;
  kind: 'login' | 'setup';
  passwordHashPrefix: string;
  payloadJson: string | null;
  attempts: number;
  expiresAt: string;
}

export interface SharedUserRow {
  id: string;
  org_id: string;
  is_super_admin?: boolean | number;
  name: string;
  email: string;
  password_hash?: string;
  role: RoleId;
  title: string;
  department: string;
  status: User['status'];
  initials: string;
  color: string;
  hourly_rate: number;
  weekly_capacity: number;
  pto_dates_json: string;
  project_ids_json: string;
  notification_prefs_json?: string;
  created_at?: string;
  last_login_at?: string | null;
  login_count?: number;
  totp_enabled?: boolean | number;
  totp_secret?: string | null;
  totp_recovery_json?: string | null;
}

export interface SharedProjectRow {
  id: string;
  org_id: string;
  revision: number;
  updated_at: string;
  webhook_secret: string;
  data_json: string;
}

export interface SharedAuditRow {
  id: string;
  user_id: string;
  action: string;
  target: string;
  project: string;
  project_id: string | null;
  category: AuditEntry['category'];
  timestamp: string;
  details: string | null;
}

export interface SharedNotificationRow {
  id: string;
  user_id: string;
  type: WorkspaceNotification['type'];
  title: string;
  body: string;
  project_id: string | null;
  task_id: string | null;
  target_tab: string | null;
  target_entity_id: string | null;
  read: boolean | number;
  created_at: string;
}

export interface SharedFileRow {
  id: string;
  scope: StoredFileRecord['scope'];
  project_id: string;
  task_id: string;
  filename: string;
  stored_path: string;
  mime_type: string;
  size: number;
  uploaded_by: string;
  uploaded_at: string;
}

/** Explicit non-secret projection used by super-admin overview (never reads password_hash or totp_secret). */
export const SUPER_ADMIN_USER_COLS =
  'id, org_id, is_super_admin, name, email, role, title, status, initials, color, project_ids_json, created_at, last_login_at, login_count';

/** Returns true when a required or present ISO expiry string is malformed (NaN) or already elapsed. */
export function isExpiredIso(iso: string | null | undefined, required = false): boolean {
  if (!iso) return required;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) || ms <= Date.now();
}

export function parseNotificationPrefs(raw?: string | null): NotificationPreferences {
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<NotificationPreferences>) : {};
    return {
      ...DEFAULT_NOTIFICATION_PREFS,
      ...parsed,
      events: { ...DEFAULT_NOTIFICATION_PREFS.events, ...(parsed.events || {}) },
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS, events: { ...DEFAULT_NOTIFICATION_PREFS.events } };
  }
}

export function mapUserRow(row: SharedUserRow): User {
  return {
    id: row.id,
    orgId: row.org_id,
    isSuperAdmin: Boolean(row.is_super_admin) && row.is_super_admin !== 0,
    name: row.name,
    email: row.email,
    role: row.role,
    title: row.title,
    department: row.department,
    status: row.status,
    initials: row.initials,
    color: row.color,
    hourlyRate: Number(row.hourly_rate),
    weeklyCapacity: Number(row.weekly_capacity),
    ptoDates: JSON.parse(row.pto_dates_json || '[]') as string[],
    projectIds: JSON.parse(row.project_ids_json || '[]') as string[],
    notificationPrefs: parseNotificationPrefs(row.notification_prefs_json),
    createdAt: row.created_at || undefined,
    lastLoginAt: row.last_login_at ?? null,
    loginCount: Number(row.login_count ?? 0),
    totpEnabled: Boolean(row.totp_enabled) && row.totp_enabled !== 0,
  };
}

export function mapProjectRow(row: SharedProjectRow): Project {
  const parsed = JSON.parse(row.data_json) as Project;
  return {
    ...parsed,
    revision: Number(row.revision),
    updatedAt: row.updated_at,
    repo: {
      ...parsed.repo,
      hasWebhookSecret: Boolean(row.webhook_secret),
    },
  };
}

export function mapAuditRow(r: SharedAuditRow): AuditEntry {
  return {
    id: r.id,
    userId: r.user_id,
    action: r.action,
    target: r.target,
    project: r.project,
    projectId: r.project_id,
    category: r.category,
    timestamp: r.timestamp,
    details: r.details ?? undefined,
  };
}

export function mapNotificationRow(r: SharedNotificationRow): WorkspaceNotification {
  return {
    id: r.id,
    userId: r.user_id,
    type: r.type,
    title: r.title,
    body: r.body,
    projectId: r.project_id ?? undefined,
    taskId: r.task_id ?? undefined,
    targetTab: (r.target_tab as ProjectTabId | null) ?? undefined,
    targetEntityId: r.target_entity_id ?? undefined,
    read: Boolean(r.read) && r.read !== 0,
    createdAt: r.created_at,
  };
}

export function mapFileRow(row: SharedFileRow): StoredFileRecord {
  return {
    id: row.id,
    scope: row.scope || 'task',
    projectId: row.project_id,
    entityId: row.task_id,
    filename: row.filename,
    storedPath: row.stored_path,
    mimeType: row.mime_type,
    size: Number(row.size),
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
  };
}

export function extractPortalColumns(project: Project): {
  portalTokenHash: string | null;
  portalEnabled: boolean;
  portalExpiresAt: string | null;
} {
  const portal = project.portal;
  if (portal?.enabled && portal.token) {
    return {
      portalTokenHash: hashSessionToken(portal.token.trim()),
      portalEnabled: true,
      portalExpiresAt: portal.expiresAt ?? null,
    };
  }
  return { portalTokenHash: null, portalEnabled: false, portalExpiresAt: null };
}

export function assembleSuperAdminOverview(input: {
  storageEngine: 'sqlite' | 'postgres';
  blobStorageMode: 'local' | 'blob';
  allowPublicRegistration: boolean;
  orgs: Array<{ id: string; name: string; created_at: string }>;
  userRows: Array<{
    id: string;
    org_id: string;
    is_super_admin?: boolean | number;
    name: string;
    email: string;
    role: RoleId;
    title: string;
    status: User['status'];
    initials: string;
    color: string;
    project_ids_json: string;
    created_at?: string;
    last_login_at?: string | null;
    login_count?: number;
  }>;
  sessionCounts: Array<{ user_id: string; cnt: number | string }>;
  projectStats: Array<{ org_id: string; project_count: number | string; task_count: number | string; last_updated: string | null }>;
  fileStats: Array<{ org_id: string; file_count: number | string; total_bytes: number | string }>;
  auditRows: Array<SharedAuditRow & { org_id: string }>;
}): SuperAdminOverview {
  const nowIso = new Date().toISOString();
  const orgNameById = new Map(input.orgs.map((o) => [o.id, o.name]));
  const userById = new Map(input.userRows.map((u) => [u.id, u]));

  let activeSessions = 0;
  const sessionsByUser = new Map<string, number>();
  for (const s of input.sessionCounts) {
    const cnt = Number(s.cnt || 0);
    sessionsByUser.set(s.user_id, cnt);
    activeSessions += cnt;
  }

  let totalProjects = 0;
  let totalTasks = 0;
  const projectsByOrg = new Map<string, { count: number; tasks: number; lastUpdated: string | null }>();
  for (const p of input.projectStats) {
    const count = Number(p.project_count || 0);
    const tasks = Number(p.task_count || 0);
    totalProjects += count;
    totalTasks += tasks;
    projectsByOrg.set(p.org_id, { count, tasks, lastUpdated: p.last_updated });
  }

  let totalFiles = 0;
  let totalStorageBytes = 0;
  const filesByOrg = new Map<string, { count: number; bytes: number }>();
  for (const f of input.fileStats) {
    const count = Number(f.file_count || 0);
    const bytes = Number(f.total_bytes || 0);
    totalFiles += count;
    totalStorageBytes += bytes;
    filesByOrg.set(f.org_id, { count, bytes });
  }

  const nowMs = Date.now();
  const sevenDaysMs = 7 * 86_400_000;
  const oneDayMs = 86_400_000;
  let activeUsers = 0;
  let invitedUsers = 0;
  let disabledUsers = 0;
  let signupsLast7d = 0;
  let activeLogins24h = 0;

  const usersByOrg = new Map<string, typeof input.userRows>();
  const users = input.userRows.map((r) => {
    const list = usersByOrg.get(r.org_id) || [];
    list.push(r);
    usersByOrg.set(r.org_id, list);

    if (r.status === 'active') activeUsers += 1;
    else if (r.status === 'invited') invitedUsers += 1;
    else if (r.status === 'disabled') disabledUsers += 1;
    const createdMs = r.created_at ? Date.parse(r.created_at) : NaN;
    if (!Number.isNaN(createdMs) && nowMs - createdMs <= sevenDaysMs) signupsLast7d += 1;
    const loginMs = r.last_login_at ? Date.parse(r.last_login_at) : NaN;
    if (!Number.isNaN(loginMs) && nowMs - loginMs <= oneDayMs) activeLogins24h += 1;

    const projectIds = JSON.parse(r.project_ids_json || '[]') as string[];
    return {
      id: r.id,
      orgId: r.org_id,
      orgName: orgNameById.get(r.org_id) || r.org_id,
      name: r.name,
      email: r.email,
      role: r.role,
      isSuperAdmin: Boolean(r.is_super_admin) && r.is_super_admin !== 0,
      title: r.title,
      status: r.status,
      initials: r.initials,
      color: r.color,
      createdAt: r.created_at || nowIso,
      lastLoginAt: r.last_login_at ?? null,
      loginCount: Number(r.login_count ?? 0),
      activeSessionCount: sessionsByUser.get(r.id) || 0,
      projectCount: r.role === 'admin' ? (projectsByOrg.get(r.org_id)?.count ?? projectIds.length) : projectIds.length,
    };
  });

  const organizations = input.orgs.map((o) => {
    const members = usersByOrg.get(o.id) || [];
    const owner = members.find((m) => m.role === 'admin') || members[0];
    const pStats = projectsByOrg.get(o.id) || { count: 0, tasks: 0, lastUpdated: null };
    const fStats = filesByOrg.get(o.id) || { count: 0, bytes: 0 };
    const lastLogin = members
      .map((m) => m.last_login_at)
      .filter((d): d is string => Boolean(d))
      .sort()
      .pop();
    const lastActivityAt =
      lastLogin && pStats.lastUpdated
        ? lastLogin > pStats.lastUpdated
          ? lastLogin
          : pStats.lastUpdated
        : lastLogin || pStats.lastUpdated || o.created_at;
    return {
      id: o.id,
      name: o.name,
      createdAt: o.created_at,
      ownerName: owner?.name || 'Unassigned',
      ownerEmail: owner?.email || '',
      memberCount: members.length,
      projectCount: pStats.count,
      taskCount: pStats.tasks,
      fileCount: fStats.count,
      storageBytes: fStats.bytes,
      lastActivityAt,
    };
  });

  const recentActivity = input.auditRows.map((a) => {
    const actor = userById.get(a.user_id);
    return {
      id: a.id,
      orgId: a.org_id,
      orgName: orgNameById.get(a.org_id) || a.org_id,
      userId: a.user_id,
      actorName: actor?.name || 'System',
      actorEmail: actor?.email || '',
      action: a.action,
      target: a.target,
      project: a.project,
      category: a.category,
      timestamp: a.timestamp,
      details: a.details ?? undefined,
    };
  });

  return {
    metrics: {
      totalUsers: input.userRows.length,
      activeUsers,
      invitedUsers,
      disabledUsers,
      totalOrganizations: input.orgs.length,
      activeSessions,
      totalProjects,
      totalTasks,
      totalFiles,
      totalStorageBytes,
      signupsLast7d,
      activeLogins24h,
    },
    settings: {
      allowPublicRegistration: input.allowPublicRegistration,
      storageEngine: input.storageEngine,
      blobStorageMode: input.blobStorageMode,
    },
    organizations,
    users,
    recentActivity,
  };
}

export function buildStarterProject(projectId: string, adminUserId: string, orgName: string): Project {
  const now = new Date().toISOString();
  return {
    id: projectId,
    key: 'FB',
    name: 'Main Workspace',
    color: '#c85225',
    currency: 'USD',
    health: 'on-track',
    charter: `Organize initiatives, plan sprints, and track delivery across ${orgName}.`,
    totalBudget: 0,
    revision: 1,
    updatedAt: now,
    nextSeq: 1,
    nextIssueSeq: 1,
    nextReqSeq: 1,
    columns: createDefaultColumns(projectId),
    savedViews: [],
    epics: [],
    sprints: [
      {
        id: `sp-${projectId}-1`,
        name: 'Sprint 1',
        goal: 'Initial project planning and kickoff',
        startDate: relDate(0),
        endDate: relDate(14),
        status: 'active',
        capacityPoints: 20,
      },
    ],
    releases: [],
    requirements: [],
    files: [],
    milestones: [],
    deliverables: [],
    tasks: [],
    issues: [],
    docs: [
      {
        id: `doc-${projectId}-welcome`,
        title: 'Workspace Runbook',
        category: 'Getting Started',
        authorId: adminUserId,
        updatedAt: now,
        version: 'v1.0',
        content:
          '# Welcome to FlowBoard Enterprise\n\nUse **Team & access** to invite teammates with one-click invite links, assign roles (`Admin`, `PM`, `Developer`, `Client Viewer`), and control project access.',
        versions: [],
      },
    ],
    expenses: [],
    meetings: [],
    repo: {
      connected: false,
      provider: 'github',
      name: '',
      branch: 'main',
      cloneUrl: '',
      hasWebhookSecret: false,
      ciStatus: 'Unknown',
      lastBuildTime: '',
      dora: null,
      prs: [],
      commits: [],
      deployments: [],
    },
    automations: [],
    automationLogs: [],
  };
}

export function buildCleanProductionSeed(admin: AdminBootstrapConfig): {
  organizationName: string;
  theme: ThemeMode;
  adminPassword: string;
  users: User[];
  projects: Project[];
  auditLog: AuditEntry[];
  notifications: WorkspaceNotification[];
} {
  const now = new Date().toISOString();
  const orgName = admin.orgName?.trim() || 'FlowBoard Enterprise';
  const email = (admin.email || process.env.ADMIN_EMAIL || 'admin@flowboard.io').trim().toLowerCase();
  const name = (admin.name || process.env.ADMIN_NAME || 'Workspace Admin').trim();
  const parts = name.split(/\s+/);
  const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'AD';
  const adminPassword = admin.password || DEFAULT_SEED_PASSWORD;

  const adminUser: User = {
    id: 'u-admin',
    orgId: 'org_default',
    isSuperAdmin: true,
    name,
    email,
    role: 'admin',
    title: 'Workspace Administrator',
    department: 'Administration',
    status: 'active',
    initials,
    color: 'bg-indigo-600',
    hourlyRate: 0,
    weeklyCapacity: 40,
    ptoDates: [],
    projectIds: ['p1'],
    notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
    createdAt: now,
    lastLoginAt: null,
    loginCount: 0,
  };

  const starterProject = buildStarterProject('p1', adminUser.id, orgName);

  return {
    organizationName: orgName,
    theme: 'dark',
    adminPassword,
    users: [adminUser],
    projects: [starterProject],
    auditLog: [
      {
        id: 'a-init',
        userId: adminUser.id,
        action: 'initialized workspace',
        target: orgName,
        project: starterProject.name,
        projectId: starterProject.id,
        category: 'auth',
        timestamp: now,
        details: `Schema v${SCHEMA_VERSION}`,
      },
    ],
    notifications: [],
  };
}

export interface FlowBoardStore {
  readonly orgId: string;
  readonly storageEngine: 'sqlite' | 'postgres';
  ensureReady(): Promise<void>;
  close(): Promise<void>;
  seedFresh(preserveTheme?: ThemeMode): Promise<void>;

  getOrgMeta(orgId?: string): Promise<{ name: string; theme: ThemeMode; schemaVersion: number }>;
  listOrganizationIds(): Promise<string[]>;
  setTheme(theme: ThemeMode, orgId?: string): Promise<void>;
  getPlatformSetting(key: string): Promise<string | null>;
  setPlatformSetting(key: string, value: string): Promise<void>;
  consumeRateLimit(key: string, maxRequests: number, windowMs: number): Promise<boolean>;

  createOrganizationWithAdmin(input: {
    orgName: string;
    name: string;
    email: string;
    password: string;
    title?: string;
  }): Promise<{ orgId: string; user: User; project: Project }>;

  getUsers(orgId?: string): Promise<User[]>;
  getUserById(id: string): Promise<User | null>;
  getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null>;
  createUser(input: {
    orgId?: string;
    isSuperAdmin?: boolean;
    name: string;
    email: string;
    password?: string;
    status?: User['status'];
    role: RoleId;
    title: string;
    department?: string;
    hourlyRate?: number;
    weeklyCapacity?: number;
    projectIds?: string[];
  }): Promise<{ user: User; inviteToken?: string }>;
  acceptInvite(inviteToken: string, newPassword: string): Promise<User | null>;
  setUserPassword(userId: string, newPassword: string): Promise<boolean>;
  createPasswordResetInvite(userId: string): Promise<string | null>;
  updateUser(
    id: string,
    patch: Partial<
      Pick<
        User,
        | 'name'
        | 'role'
        | 'isSuperAdmin'
        | 'title'
        | 'department'
        | 'status'
        | 'hourlyRate'
        | 'weeklyCapacity'
        | 'ptoDates'
        | 'projectIds'
        | 'notificationPrefs'
      >
    >
  ): Promise<User | null>;
  deleteUser(id: string): Promise<boolean>;
  deleteOrganization(orgId: string): Promise<boolean>;

  createSession(userId: string, ipAddress: string, userAgent: string): Promise<{ token: string; session: StoredSession }>;
  getUserBySessionToken(token: string): Promise<{ user: User; sessionId: string } | null>;
  listSessionsForUser(userId: string): Promise<StoredSession[]>;
  revokeSessionByToken(token: string): Promise<void>;
  revokeSessionById(sessionId: string, userId: string): Promise<boolean>;
  revokeOtherSessions(userId: string, keepSessionId: string): Promise<number>;
  revokeAllSessionsForUser(userId: string): Promise<void>;

  createApiToken(userId: string, name: string, expiresInDays?: number | null): Promise<{ token: string; record: PersonalApiToken }>;
  listApiTokens(userId: string): Promise<PersonalApiToken[]>;
  revokeApiToken(tokenId: string, userId: string): Promise<boolean>;
  revokeAllApiTokensForUser(userId: string): Promise<void>;
  getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null>;

  getUserTotpAuth(userId: string): Promise<{ enabled: boolean; secret: string; recoveryHashes: string[] } | null>;
  setUserTotp(userId: string, config: { enabled: boolean; secret: string; recoveryHashes: string[]; lastStep?: number }): Promise<void>;
  setUserTotpLastStep(userId: string, step: number): Promise<boolean>;
  consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean>;

  createTotpChallenge(input: {
    tokenHash: string;
    userId: string;
    kind: 'login' | 'setup';
    passwordHashPrefix: string;
    payloadJson?: string;
    ttlMs: number;
  }): Promise<void>;
  getTotpChallenge(tokenHash: string): Promise<TotpChallengeRecord | null>;
  incrementTotpChallengeAttempts(tokenHash: string): Promise<number>;
  deleteTotpChallenge(tokenHash: string): Promise<boolean>;

  getProjects(orgId?: string): Promise<Project[]>;
  getProjectById(projectId: string, orgId?: string): Promise<Project | null>;
  getProjectWithOrgById(projectId: string): Promise<{ orgId: string; project: Project } | null>;
  getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null>;
  getProjectWebhookSecret(projectId: string): Promise<string>;
  setProjectWebhookSecret(projectId: string, secret: string): Promise<void>;
  saveProject(project: Project, expectedRevision?: number, orgId?: string): Promise<Project>;
  deleteProject(projectId: string, orgId?: string): Promise<boolean>;

  appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>, orgId?: string): Promise<AuditEntry>;
  getAuditLogs(limit?: number, orgId?: string): Promise<AuditEntry[]>;

  addNotification(input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>, orgId?: string): Promise<WorkspaceNotification>;
  getNotifications(limit?: number, orgId?: string, userId?: string): Promise<WorkspaceNotification[]>;
  markNotificationRead(id: string, userId: string): Promise<boolean>;
  markAllNotificationsRead(userId: string): Promise<void>;

  hasSentReminder(dedupeKey: string): Promise<boolean>;
  markReminderSent(dedupeKey: string): Promise<void>;
  claimReminder(dedupeKey: string): Promise<boolean>;

  saveFileRecord(rec: StoredFileRecord, orgId?: string): Promise<void>;
  getFileRecordById(id: string, orgId?: string): Promise<StoredFileRecord | null>;
  listFileRecordsByProject(projectId: string, orgId?: string): Promise<StoredFileRecord[]>;
  listFileRecordsByOrg(orgId: string): Promise<StoredFileRecord[]>;
  listAllFileRecords(): Promise<StoredFileRecord[]>;
  deleteFileRecord(id: string): Promise<void>;
  deleteFileRecordsByProject(projectId: string, orgId?: string): Promise<void>;

  getWorkspaceStamp(orgId: string, userId: string): Promise<string>;
  pruneExpired(): Promise<void>;

  getSuperAdminOverview(
    blobStorageMode: 'local' | 'blob',
    defaultPublicRegistration: boolean
  ): Promise<SuperAdminOverview>;
}
