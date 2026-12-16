import crypto from 'node:crypto';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { createDefaultColumns } from '../src/data/seed.js';
import type {
  AuditEntry,
  Project,
  RoleId,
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
  };

  const starterProject: Project = {
    id: 'p1',
    key: 'FB',
    name: 'Main Workspace',
    color: '#0052CC',
    currency: 'USD',
    health: 'on-track',
    charter: 'Organize initiatives, plan sprints, and track delivery across your team.',
    totalBudget: 0,
    revision: 1,
    updatedAt: now,
    nextSeq: 1,
    nextIssueSeq: 1,
    nextReqSeq: 1,
    columns: createDefaultColumns('p1'),
    savedViews: [],
    epics: [],
    sprints: [
      {
        id: 'sp-1',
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
        id: 'doc-welcome',
        title: 'Workspace Runbook',
        category: 'Getting Started',
        authorId: adminUser.id,
        updatedAt: now,
        version: 'v1.0',
        content:
          '# Welcome to FlowBoard Enterprise\n\nUse **Team & RBAC** to invite teammates with single-use invite tokens, assign roles (`Admin`, `PM`, `Developer`, `Client Viewer`), and control project access.',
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

  return {
    organizationName: orgName,
    theme: 'light',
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

  getOrgMeta(): Promise<{ name: string; theme: ThemeMode; schemaVersion: number }>;
  setTheme(theme: ThemeMode): Promise<void>;

  getUsers(): Promise<User[]>;
  getUserById(id: string): Promise<User | null>;
  getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null>;
  createUser(input: {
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

  createSession(userId: string, ipAddress: string, userAgent: string): Promise<{ token: string; session: StoredSession }>;
  getUserBySessionToken(token: string): Promise<{ user: User; sessionId: string } | null>;
  listSessionsForUser(userId: string): Promise<StoredSession[]>;
  revokeSessionByToken(token: string): Promise<void>;
  revokeSessionById(sessionId: string, userId: string): Promise<boolean>;
  revokeOtherSessions(userId: string, keepSessionId: string): Promise<number>;
  revokeAllSessionsForUser(userId: string): Promise<void>;

  getProjects(): Promise<Project[]>;
  getProjectById(projectId: string): Promise<Project | null>;
  getProjectWebhookSecret(projectId: string): Promise<string>;
  setProjectWebhookSecret(projectId: string, secret: string): Promise<void>;
  saveProject(project: Project, expectedRevision?: number): Promise<Project>;
  deleteProject(projectId: string): Promise<boolean>;

  appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>): Promise<AuditEntry>;
  getAuditLogs(limit?: number): Promise<AuditEntry[]>;

  addNotification(input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>): Promise<WorkspaceNotification>;
  getNotifications(limit?: number): Promise<WorkspaceNotification[]>;
  markNotificationRead(id: string, userId: string): Promise<boolean>;
  markAllNotificationsRead(userId: string): Promise<void>;

  hasSentReminder(dedupeKey: string): Promise<boolean>;
  markReminderSent(dedupeKey: string): Promise<void>;

  saveFileRecord(rec: StoredFileRecord): Promise<void>;
  getFileRecordById(id: string): Promise<StoredFileRecord | null>;
  deleteFileRecord(id: string): Promise<void>;
}
