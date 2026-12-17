import crypto from 'node:crypto';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { createDefaultColumns } from '../src/data/seed.js';
import type {
  AuditEntry,
  PersonalApiToken,
  Project,
  RoleId,
  SuperAdminOverview,
  ThemeMode,
  User,
  WorkspaceNotification,
} from '../src/types/index.js';
import { relDate } from '../src/utils/dates.js';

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
  getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null>;

  getUserTotpAuth(userId: string): Promise<{ enabled: boolean; secret: string; recoveryHashes: string[] } | null>;
  setUserTotp(userId: string, config: { enabled: boolean; secret: string; recoveryHashes: string[] }): Promise<void>;
  consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean>;

  getProjects(orgId?: string): Promise<Project[]>;
  getProjectById(projectId: string, orgId?: string): Promise<Project | null>;
  getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null>;
  getProjectWebhookSecret(projectId: string): Promise<string>;
  setProjectWebhookSecret(projectId: string, secret: string): Promise<void>;
  saveProject(project: Project, expectedRevision?: number, orgId?: string): Promise<Project>;
  deleteProject(projectId: string, orgId?: string): Promise<boolean>;

  appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>, orgId?: string): Promise<AuditEntry>;
  getAuditLogs(limit?: number, orgId?: string): Promise<AuditEntry[]>;

  addNotification(input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>, orgId?: string): Promise<WorkspaceNotification>;
  getNotifications(limit?: number, orgId?: string): Promise<WorkspaceNotification[]>;
  markNotificationRead(id: string, userId: string): Promise<boolean>;
  markAllNotificationsRead(userId: string): Promise<void>;

  hasSentReminder(dedupeKey: string): Promise<boolean>;
  markReminderSent(dedupeKey: string): Promise<void>;

  saveFileRecord(rec: StoredFileRecord, orgId?: string): Promise<void>;
  getFileRecordById(id: string, orgId?: string): Promise<StoredFileRecord | null>;
  deleteFileRecord(id: string): Promise<void>;

  getSuperAdminOverview(
    blobStorageMode: 'local' | 'blob',
    defaultPublicRegistration: boolean
  ): Promise<SuperAdminOverview>;
}
