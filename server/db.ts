import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { getInitialData } from '../src/data/seed.js';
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
import { generateSessionToken, hashPassword, hashSessionToken, SESSION_TTL_MS } from './auth.js';
import {
  type AdminBootstrapConfig,
  buildCleanProductionSeed,
  buildStarterProject,
  DEFAULT_SEED_PASSWORD,
  type FlowBoardStore,
  OptimisticLockError,
  type SeedMode,
  type StoredFileRecord,
  type StoredSession,
} from './store.js';

export { DEFAULT_SEED_PASSWORD, OptimisticLockError };
export type { StoredFileRecord, StoredSession };

interface UserRow {
  id: string;
  org_id: string;
  is_super_admin?: number;
  name: string;
  email: string;
  password_hash: string;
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
  totp_enabled?: number;
  totp_secret?: string | null;
  totp_recovery_json?: string | null;
}

interface ProjectRow {
  id: string;
  org_id: string;
  revision: number;
  updated_at: string;
  webhook_secret: string;
  data_json: string;
}

interface AuditRow {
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

interface NotificationRow {
  id: string;
  user_id: string;
  type: WorkspaceNotification['type'];
  title: string;
  body: string;
  project_id: string | null;
  task_id: string | null;
  target_tab: string | null;
  target_entity_id: string | null;
  read: number;
  created_at: string;
}

export class FlowBoardDB implements FlowBoardStore {
  private db: DatabaseSync;
  private readonly seedMode: SeedMode;
  private readonly adminConfig: AdminBootstrapConfig;
  public readonly orgId = 'org_default';
  public readonly storageEngine = 'sqlite' as const;

  constructor(dbPath: string, options: { seedMode?: SeedMode; adminConfig?: AdminBootstrapConfig } = {}) {
    this.seedMode = options.seedMode ?? 'demo';
    this.adminConfig = options.adminConfig ?? {};
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.ensureSeededSync();
  }

  public async ensureReady(): Promise<void> {
    // SQLite schema & seed run synchronously in constructor
  }

  public async close(): Promise<void> {
    this.db.close();
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        theme TEXT NOT NULL DEFAULT 'light',
        schema_version INTEGER NOT NULL DEFAULT 5,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        title TEXT NOT NULL,
        department TEXT NOT NULL DEFAULT 'General',
        status TEXT NOT NULL DEFAULT 'active',
        initials TEXT NOT NULL,
        color TEXT NOT NULL,
        hourly_rate REAL NOT NULL DEFAULT 0,
        weekly_capacity REAL NOT NULL DEFAULT 40,
        pto_dates_json TEXT NOT NULL DEFAULT '[]',
        project_ids_json TEXT NOT NULL DEFAULT '[]',
        notification_prefs_json TEXT NOT NULL DEFAULT '{}'
      );

      CREATE TABLE IF NOT EXISTS user_invites (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at TEXT NOT NULL,
        ip_address TEXT NOT NULL DEFAULT '',
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        name TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 1,
        webhook_secret TEXT NOT NULL DEFAULT '',
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        project TEXT NOT NULL,
        project_id TEXT,
        category TEXT NOT NULL DEFAULT 'task',
        timestamp TEXT NOT NULL,
        details TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_logs(timestamp DESC);

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        project_id TEXT,
        task_id TEXT,
        target_tab TEXT,
        target_entity_id TEXT,
        read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        scope TEXT NOT NULL DEFAULT 'task',
        project_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        uploaded_by TEXT NOT NULL,
        uploaded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reminder_log (
        dedupe_key TEXT PRIMARY KEY,
        sent_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        window_start INTEGER NOT NULL,
        count INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS api_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        prefix TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        last_used_at TEXT,
        expires_at TEXT
      );
    `);

    this.ensureColumn('users', 'is_super_admin', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'created_at', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('users', 'last_login_at', 'TEXT');
    this.ensureColumn('users', 'login_count', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'totp_secret', 'TEXT');
    this.ensureColumn('users', 'totp_recovery_json', 'TEXT');
    this.ensureColumn('users', 'notification_prefs_json', "TEXT NOT NULL DEFAULT '{}'");
    this.ensureColumn('projects', 'revision', 'INTEGER NOT NULL DEFAULT 1');
    this.ensureColumn('projects', 'webhook_secret', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('notifications', 'target_tab', 'TEXT');
    this.ensureColumn('notifications', 'target_entity_id', 'TEXT');
    this.ensureColumn('attachments', 'scope', "TEXT NOT NULL DEFAULT 'task'");
  }

  private ensureSeededSync(): void {
    const row = this.db
      .prepare('SELECT id, schema_version, theme FROM organizations WHERE id = ?')
      .get(this.orgId) as { id: string; schema_version: number; theme: ThemeMode } | undefined;
    if (!row) {
      this.seedFreshSync();
    } else if (row.schema_version < SCHEMA_VERSION) {
      const projects = this.getProjectsSync();
      for (const p of projects) {
        const normalized: Project = {
          ...p,
          revision: p.revision || 1,
          updatedAt: p.updatedAt || new Date().toISOString(),
          nextReqSeq: p.nextReqSeq || (p.requirements?.length || 0) + 1,
          savedViews: p.savedViews || [],
          requirements: p.requirements || [],
          files: p.files || [],
          sprints: (p.sprints || []).map((s) => ({ ...s, capacityPoints: s.capacityPoints ?? 20 })),
          meetings: (p.meetings || []).map((m) => ({
            ...m,
            startTime: m.startTime || '14:00',
            timezone: m.timezone || 'UTC',
            chapters: (m.chapters || []).map((ch) => ({
              time: ch.time,
              seconds: typeof ch.seconds === 'number' ? ch.seconds : 0,
              label: ch.label,
            })),
          })),
          repo: {
            ...p.repo,
            connected: Boolean(p.repo?.connected),
            provider: p.repo?.provider || 'github',
            hasWebhookSecret: Boolean(p.repo?.hasWebhookSecret),
            dora: p.repo?.deployments?.length ? p.repo.dora : null,
          },
        };
        this.saveProjectSync(normalized);
      }
      this.db.prepare('UPDATE organizations SET schema_version = ? WHERE id = ?').run(SCHEMA_VERSION, this.orgId);
    }

    const now = new Date().toISOString();
    this.db.prepare("UPDATE users SET created_at = ? WHERE created_at = '' OR created_at IS NULL").run(now);
    const ownerEmail = (this.adminConfig.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    if (ownerEmail) {
      this.db.prepare('UPDATE users SET is_super_admin = 1 WHERE LOWER(email) = ?').run(ownerEmail);
    }
    const superCnt = this.db
      .prepare('SELECT COUNT(*) as cnt FROM users WHERE is_super_admin = 1')
      .get() as { cnt: number };
    if (superCnt.cnt === 0) {
      this.db
        .prepare(
          `UPDATE users SET is_super_admin = 1
           WHERE id = (SELECT id FROM users WHERE org_id = ? AND role = 'admin' ORDER BY id ASC LIMIT 1)`
        )
        .run(this.orgId);
    }
  }

  private seedFreshSync(preserveTheme?: ThemeMode): void {
    const initial =
      this.seedMode === 'clean'
        ? buildCleanProductionSeed(this.adminConfig)
        : { ...getInitialData(), adminPassword: DEFAULT_SEED_PASSWORD };
    const theme = preserveTheme ?? initial.theme;
    const now = new Date().toISOString();
    const defaultHash = hashPassword(initial.adminPassword);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM reminder_log');
      this.db.exec('DELETE FROM user_invites');
      this.db.exec('DELETE FROM attachments');
      this.db.exec('DELETE FROM notifications');
      this.db.exec('DELETE FROM audit_logs');
      this.db.exec('DELETE FROM projects');
      this.db.exec('DELETE FROM sessions');
      this.db.exec('DELETE FROM users');
      this.db.exec('DELETE FROM organizations');

      this.db
        .prepare(
          'INSERT INTO organizations (id, name, theme, schema_version, created_at) VALUES (?, ?, ?, ?, ?)'
        )
        .run(this.orgId, initial.organizationName, theme, SCHEMA_VERSION, now);

      const insertUser = this.db.prepare(`
        INSERT INTO users (
          id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
          initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
          created_at, last_login_at, login_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)
      `);

      for (const u of initial.users) {
        const isSuper = Boolean(u.isSuperAdmin) || (u.role === 'admin' && (u.id === 'u-admin' || u.id === 'u1'));
        insertUser.run(
          u.id,
          this.orgId,
          isSuper ? 1 : 0,
          u.name,
          u.email.toLowerCase(),
          defaultHash,
          u.role,
          u.title,
          u.department,
          u.status,
          u.initials,
          u.color,
          u.hourlyRate ?? 0,
          u.weeklyCapacity,
          JSON.stringify(u.ptoDates || []),
          JSON.stringify(u.projectIds || []),
          JSON.stringify(u.notificationPrefs || DEFAULT_NOTIFICATION_PREFS),
          now
        );
      }

      const insertProj = this.db.prepare(`
        INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)
      `);
      initial.projects.forEach((p, idx) => {
        insertProj.run(p.id, this.orgId, p.key, p.name, idx, p.revision || 1, JSON.stringify(p), now);
      });

      const insertAudit = this.db.prepare(`
        INSERT INTO audit_logs (id, org_id, user_id, action, target, project, project_id, category, timestamp, details)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of initial.auditLog) {
        insertAudit.run(
          a.id,
          this.orgId,
          a.userId,
          a.action,
          a.target,
          a.project,
          a.projectId,
          a.category,
          a.timestamp,
          a.details ?? null
        );
      }

      const insertNotif = this.db.prepare(`
        INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const n of initial.notifications) {
        insertNotif.run(
          n.id,
          this.orgId,
          n.userId,
          n.type,
          n.title,
          n.body,
          n.projectId ?? null,
          n.taskId ?? null,
          n.targetTab ?? null,
          n.targetEntityId ?? null,
          n.read ? 1 : 0,
          n.createdAt
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public async seedFresh(preserveTheme?: ThemeMode): Promise<void> {
    this.seedFreshSync(preserveTheme);
  }

  private parseNotificationPrefs(raw?: string): NotificationPreferences {
    try {
      const parsed = raw ? (JSON.parse(raw) as Partial<NotificationPreferences>) : {};
      return {
        ...DEFAULT_NOTIFICATION_PREFS,
        ...parsed,
        events: { ...DEFAULT_NOTIFICATION_PREFS.events, ...(parsed.events || {}) },
      };
    } catch {
      return { ...DEFAULT_NOTIFICATION_PREFS };
    }
  }

  private mapUser(row: UserRow): User {
    return {
      id: row.id,
      orgId: row.org_id,
      isSuperAdmin: row.is_super_admin === 1,
      name: row.name,
      email: row.email,
      role: row.role,
      title: row.title,
      department: row.department,
      status: row.status,
      initials: row.initials,
      color: row.color,
      hourlyRate: row.hourly_rate,
      weeklyCapacity: row.weekly_capacity,
      ptoDates: JSON.parse(row.pto_dates_json || '[]'),
      projectIds: JSON.parse(row.project_ids_json || '[]'),
      notificationPrefs: this.parseNotificationPrefs(row.notification_prefs_json),
      createdAt: row.created_at || undefined,
      lastLoginAt: row.last_login_at ?? null,
      loginCount: Number(row.login_count ?? 0),
      totpEnabled: row.totp_enabled === 1,
    };
  }

  public async getOrgMeta(orgId = this.orgId): Promise<{ name: string; theme: ThemeMode; schemaVersion: number }> {
    const row = this.db
      .prepare('SELECT name, theme, schema_version FROM organizations WHERE id = ?')
      .get(orgId) as { name: string; theme: ThemeMode; schema_version: number } | undefined;
    return {
      name: row?.name ?? 'FlowBoard Enterprise',
      theme: row?.theme ?? 'dark',
      schemaVersion: row?.schema_version ?? SCHEMA_VERSION,
    };
  }

  public async listOrganizationIds(): Promise<string[]> {
    const rows = this.db.prepare('SELECT id FROM organizations ORDER BY created_at ASC').all() as Array<{ id: string }>;
    return rows.map((r) => r.id);
  }

  public async consumeRateLimit(key: string, maxRequests: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    const existing = this.db
      .prepare('SELECT window_start, count FROM rate_limits WHERE key = ?')
      .get(key) as { window_start: number; count: number } | undefined;
    if (!existing || now - existing.window_start >= windowMs) {
      this.db
        .prepare('INSERT OR REPLACE INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)')
        .run(key, now);
      return true;
    }
    const nextCount = existing.count + 1;
    this.db.prepare('UPDATE rate_limits SET count = ? WHERE key = ?').run(nextCount, key);
    return nextCount <= maxRequests;
  }

  public async setTheme(theme: ThemeMode, orgId = this.orgId): Promise<void> {
    this.db.prepare('UPDATE organizations SET theme = ? WHERE id = ?').run(theme, orgId);
  }

  public async getPlatformSetting(key: string): Promise<string | null> {
    const row = this.db
      .prepare('SELECT value FROM platform_settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  public async setPlatformSetting(key: string, value: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, now);
  }

  public async createOrganizationWithAdmin(input: {
    orgName: string;
    name: string;
    email: string;
    password: string;
    title?: string;
  }): Promise<{ orgId: string; user: User; project: Project }> {
    const now = new Date().toISOString();
    const orgId = `org-${crypto.randomBytes(6).toString('hex')}`;
    const userId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const projectId = `p-${crypto.randomBytes(4).toString('hex')}`;
    const orgName = input.orgName.trim() || `${input.name.trim()}'s Workspace`;
    const parts = input.name.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'US';
    const colors = ['bg-indigo-600', 'bg-emerald-600', 'bg-purple-600', 'bg-rose-600', 'bg-sky-600', 'bg-amber-600'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const hash = hashPassword(input.password);
    const starterProject = buildStarterProject(projectId, userId, orgName);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('INSERT INTO organizations (id, name, theme, schema_version, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(orgId, orgName, 'dark', SCHEMA_VERSION, now);
      this.db
        .prepare(`
          INSERT INTO users (
            id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
            initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
            created_at, last_login_at, login_count
          ) VALUES (?, ?, 0, ?, ?, ?, 'admin', ?, 'Administration', 'active', ?, ?, 0, 40, '[]', ?, ?, ?, NULL, 0)
        `)
        .run(
          userId,
          orgId,
          input.name.trim(),
          input.email.trim().toLowerCase(),
          hash,
          input.title?.trim() || 'Workspace Owner',
          initials,
          color,
          JSON.stringify([projectId]),
          JSON.stringify(DEFAULT_NOTIFICATION_PREFS),
          now
        );
      this.db
        .prepare(
          "INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at) VALUES (?, ?, ?, ?, 0, 1, '', ?, ?)"
        )
        .run(starterProject.id, orgId, starterProject.key, starterProject.name, JSON.stringify(starterProject), now);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { orgId, user: this.getUserByIdSync(userId)!, project: starterProject };
  }

  public async getUsers(orgId = this.orgId): Promise<User[]> {
    const rows = this.db
      .prepare('SELECT * FROM users WHERE org_id = ? ORDER BY id ASC')
      .all(orgId) as unknown as UserRow[];
    return rows.map((r) => this.mapUser(r));
  }

  private getUserByIdSync(id: string): User | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(id) as unknown as UserRow | undefined;
    return row ? this.mapUser(row) : null;
  }

  public async getUserById(id: string): Promise<User | null> {
    return this.getUserByIdSync(id);
  }

  public async getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null> {
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .get(email.trim().toLowerCase()) as unknown as UserRow | undefined;
    if (!row) return null;
    return { user: this.mapUser(row), passwordHash: row.password_hash };
  }

  public async createUser(input: {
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
  }): Promise<{ user: User; inviteToken?: string }> {
    const targetOrgId = input.orgId || this.orgId;
    const id = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parts = input.name.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'US';
    const colors = ['bg-indigo-600', 'bg-emerald-600', 'bg-purple-600', 'bg-rose-600', 'bg-sky-600', 'bg-amber-600'];
    const color = colors[Math.floor(Math.random() * colors.length)];

    const isInvite = !input.password;
    const rawPassword = input.password || crypto.randomBytes(32).toString('base64url');
    const hash = hashPassword(rawPassword);
    const status: User['status'] = input.status ?? (isInvite ? 'invited' : 'active');
    const nowIso = new Date().toISOString();

    this.db
      .prepare(`
        INSERT INTO users (
          id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
          initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
          created_at, last_login_at, login_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, NULL, 0)
      `)
      .run(
        id,
        targetOrgId,
        input.isSuperAdmin ? 1 : 0,
        input.name.trim(),
        input.email.trim().toLowerCase(),
        hash,
        input.role,
        input.title.trim() || 'Team Member',
        input.department?.trim() || 'Engineering',
        status,
        initials,
        color,
        input.hourlyRate ?? 120,
        input.weeklyCapacity ?? 40,
        JSON.stringify(input.projectIds ?? []),
        JSON.stringify(DEFAULT_NOTIFICATION_PREFS),
        nowIso
      );

    let inviteToken: string | undefined;
    if (isInvite) {
      inviteToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = hashSessionToken(inviteToken);
      const now = new Date();
      const expires = new Date(now.getTime() + 72 * 3_600_000);
      this.db
        .prepare('INSERT INTO user_invites (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .run(tokenHash, id, expires.toISOString(), now.toISOString());
    }

    return { user: this.getUserByIdSync(id)!, inviteToken };
  }

  public async acceptInvite(inviteToken: string, newPassword: string): Promise<User | null> {
    const tokenHash = hashSessionToken(inviteToken);
    const row = this.db
      .prepare('SELECT user_id, expires_at FROM user_invites WHERE token_hash = ?')
      .get(tokenHash) as { user_id: string; expires_at: string } | undefined;
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM user_invites WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    const targetUser = this.getUserByIdSync(row.user_id);
    if (!targetUser || targetUser.status === 'disabled') {
      this.db.prepare('DELETE FROM user_invites WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    const newHash = hashPassword(newPassword);
    this.db.prepare("UPDATE users SET password_hash = ?, status = 'active' WHERE id = ?").run(newHash, row.user_id);
    this.db.prepare('DELETE FROM user_invites WHERE token_hash = ?').run(tokenHash);
    return this.getUserByIdSync(row.user_id);
  }

  public async setUserPassword(userId: string, newPassword: string): Promise<boolean> {
    const newHash = hashPassword(newPassword);
    const info = this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userId);
    return Number(info.changes) > 0;
  }

  public async createPasswordResetInvite(userId: string): Promise<string | null> {
    if (!this.getUserByIdSync(userId)) return null;
    const token = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const now = new Date();
    const expires = new Date(now.getTime() + 72 * 3_600_000);
    this.db.prepare('DELETE FROM user_invites WHERE user_id = ?').run(userId);
    this.db
      .prepare('INSERT INTO user_invites (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(tokenHash, userId, expires.toISOString(), now.toISOString());
    return token;
  }

  public async updateUser(
    id: string,
    patch: Partial<
      Pick<
        User,
        'name' | 'role' | 'isSuperAdmin' | 'title' | 'department' | 'status' | 'hourlyRate' | 'weeklyCapacity' | 'ptoDates' | 'projectIds' | 'notificationPrefs'
      >
    >
  ): Promise<User | null> {
    const existing = this.getUserByIdSync(id);
    if (!existing) return null;

    const merged: User = {
      ...existing,
      ...patch,
      isSuperAdmin: patch.isSuperAdmin !== undefined ? patch.isSuperAdmin : Boolean(existing.isSuperAdmin),
      hourlyRate: patch.hourlyRate !== undefined ? (patch.hourlyRate ?? 0) : existing.hourlyRate,
      ptoDates: patch.ptoDates ?? existing.ptoDates,
      projectIds: patch.projectIds ?? existing.projectIds,
      notificationPrefs: patch.notificationPrefs ?? existing.notificationPrefs,
    };

    this.db
      .prepare(`
        UPDATE users
        SET name = ?, role = ?, is_super_admin = ?, title = ?, department = ?, status = ?,
            hourly_rate = ?, weekly_capacity = ?, pto_dates_json = ?, project_ids_json = ?, notification_prefs_json = ?
        WHERE id = ?
      `)
      .run(
        merged.name,
        merged.role,
        merged.isSuperAdmin ? 1 : 0,
        merged.title,
        merged.department,
        merged.status,
        merged.hourlyRate ?? 0,
        merged.weeklyCapacity,
        JSON.stringify(merged.ptoDates),
        JSON.stringify(merged.projectIds),
        JSON.stringify(merged.notificationPrefs),
        id
      );

    if (merged.status === 'disabled') {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM user_invites WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(id);
    }

    return this.getUserByIdSync(id);
  }

  public async deleteUser(id: string): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return Number(info.changes) > 0;
  }

  public async deleteOrganization(orgId: string): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM organizations WHERE id = ?').run(orgId);
    return Number(info.changes) > 0;
  }

  public async createSession(
    userId: string,
    ipAddress: string,
    userAgent: string
  ): Promise<{ token: string; session: StoredSession }> {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    this.db
      .prepare(`
        INSERT INTO sessions (id, token_hash, user_id, expires_at, ip_address, user_agent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(id, tokenHash, userId, expires.toISOString(), ipAddress, userAgent.slice(0, 200), nowIso);

    this.db
      .prepare('UPDATE users SET last_login_at = ?, login_count = COALESCE(login_count, 0) + 1 WHERE id = ?')
      .run(nowIso, userId);

    return {
      token,
      session: {
        id,
        userId,
        expiresAt: expires.toISOString(),
        ipAddress,
        userAgent: userAgent.slice(0, 200),
        createdAt: nowIso,
      },
    };
  }

  public async getUserBySessionToken(token: string): Promise<{ user: User; sessionId: string } | null> {
    const tokenHash = hashSessionToken(token);
    const row = this.db
      .prepare('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string } | undefined;

    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      return null;
    }
    const user = this.getUserByIdSync(row.user_id);
    if (!user || user.status !== 'active') return null;
    return { user, sessionId: row.id };
  }

  public async listSessionsForUser(userId: string): Promise<StoredSession[]> {
    const rows = this.db
      .prepare('SELECT id, user_id, expires_at, ip_address, user_agent, created_at FROM sessions WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Array<{
      id: string;
      user_id: string;
      expires_at: string;
      ip_address: string;
      user_agent: string;
      created_at: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      expiresAt: r.expires_at,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      createdAt: r.created_at,
    }));
  }

  public async revokeSessionByToken(token: string): Promise<void> {
    const tokenHash = hashSessionToken(token);
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  public async revokeSessionById(sessionId: string, userId: string): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
    return Number(info.changes) > 0;
  }

  public async revokeOtherSessions(userId: string, keepSessionId: string): Promise<number> {
    const info = this.db
      .prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?')
      .run(userId, keepSessionId);
    return Number(info.changes);
  }

  public async revokeAllSessionsForUser(userId: string): Promise<void> {
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  public async createApiToken(
    userId: string,
    name: string,
    expiresInDays?: number | null
  ): Promise<{ token: string; record: PersonalApiToken }> {
    const rawSecret = crypto.randomBytes(24).toString('base64url');
    const token = `fb_pat_${rawSecret}`;
    const prefix = token.slice(0, 14);
    const tokenHash = hashSessionToken(token);
    const id = `pat-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt =
      expiresInDays && expiresInDays > 0
        ? new Date(now.getTime() + expiresInDays * 86_400_000).toISOString()
        : null;
    this.db
      .prepare(
        `INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at, last_used_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(id, userId, name.trim(), prefix, tokenHash, createdAt, expiresAt);
    return {
      token,
      record: { id, name: name.trim(), prefix, createdAt, lastUsedAt: null, expiresAt },
    };
  }

  public async listApiTokens(userId: string): Promise<PersonalApiToken[]> {
    const rows = this.db
      .prepare('SELECT id, name, prefix, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC')
      .all(userId) as Array<{
      id: string;
      name: string;
      prefix: string;
      created_at: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      prefix: r.prefix,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at ?? null,
      expiresAt: r.expires_at ?? null,
    }));
  }

  public async revokeApiToken(tokenId: string, userId: string): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?').run(tokenId, userId);
    return Number(info.changes) > 0;
  }

  public async getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null> {
    if (!rawToken.startsWith('fb_pat_')) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = this.db
      .prepare('SELECT id, user_id, expires_at FROM api_tokens WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string | null } | undefined;
    if (!row) return null;
    if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM api_tokens WHERE id = ?').run(row.id);
      return null;
    }
    const user = this.getUserByIdSync(row.user_id);
    if (!user || user.status !== 'active') return null;
    this.db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    return { user, tokenId: row.id };
  }

  public async getUserTotpAuth(
    userId: string
  ): Promise<{ enabled: boolean; secret: string; recoveryHashes: string[] } | null> {
    const row = this.db
      .prepare('SELECT totp_enabled, totp_secret, totp_recovery_json FROM users WHERE id = ?')
      .get(userId) as
      | { totp_enabled: number | null; totp_secret: string | null; totp_recovery_json: string | null }
      | undefined;
    if (!row) return null;
    let recoveryHashes: string[] = [];
    try {
      const parsed = JSON.parse(row.totp_recovery_json || '[]');
      if (Array.isArray(parsed)) recoveryHashes = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      recoveryHashes = [];
    }
    return { enabled: row.totp_enabled === 1, secret: row.totp_secret || '', recoveryHashes };
  }

  public async setUserTotp(
    userId: string,
    config: { enabled: boolean; secret: string; recoveryHashes: string[] }
  ): Promise<void> {
    this.db
      .prepare('UPDATE users SET totp_enabled = ?, totp_secret = ?, totp_recovery_json = ? WHERE id = ?')
      .run(config.enabled ? 1 : 0, config.enabled ? config.secret : null, JSON.stringify(config.enabled ? config.recoveryHashes : []), userId);
  }

  public async consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean> {
    const auth = await this.getUserTotpAuth(userId);
    if (!auth || !auth.enabled || !auth.recoveryHashes.includes(codeHash)) return false;
    const remaining = auth.recoveryHashes.filter((h) => h !== codeHash);
    this.db.prepare('UPDATE users SET totp_recovery_json = ? WHERE id = ?').run(JSON.stringify(remaining), userId);
    return true;
  }

  private mapProject(row: ProjectRow): Project {
    const parsed = JSON.parse(row.data_json) as Project;
    return {
      ...parsed,
      revision: row.revision,
      updatedAt: row.updated_at,
      repo: {
        ...parsed.repo,
        hasWebhookSecret: Boolean(row.webhook_secret),
      },
    };
  }

  private getProjectsSync(orgId = this.orgId): Project[] {
    const rows = this.db
      .prepare('SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE org_id = ? ORDER BY position ASC, id ASC')
      .all(orgId) as unknown as ProjectRow[];
    return rows.map((r) => this.mapProject(r));
  }

  public async getProjects(orgId = this.orgId): Promise<Project[]> {
    return this.getProjectsSync(orgId);
  }

  public async getProjectById(projectId: string, orgId?: string): Promise<Project | null> {
    const row = (orgId
      ? this.db
          .prepare('SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = ? AND org_id = ?')
          .get(projectId, orgId)
      : this.db
          .prepare('SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = ?')
          .get(projectId)) as unknown as ProjectRow | undefined;
    return row ? this.mapProject(row) : null;
  }

  public async getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null> {
    const clean = token.trim();
    if (!clean || clean.length < 16) return null;
    const expectedBuf = Buffer.from(clean, 'utf8');
    // shortcut: scans projects table to avoid a schema migration; add a dedicated portal_tokens index table if org/project count exceeds ~500
    const rows = this.db
      .prepare(
        `SELECT p.id, p.org_id, p.revision, p.updated_at, p.webhook_secret, p.data_json, o.name AS org_name
         FROM projects p
         JOIN organizations o ON o.id = p.org_id`
      )
      .all() as unknown as Array<ProjectRow & { org_name: string }>;
    for (const row of rows) {
      const project = this.mapProject(row);
      const portal = project.portal;
      if (!portal?.enabled || !portal.token) continue;
      if (portal.expiresAt && Date.parse(portal.expiresAt) <= Date.now()) continue;
      const storedBuf = Buffer.from(portal.token, 'utf8');
      if (storedBuf.length === expectedBuf.length && crypto.timingSafeEqual(storedBuf, expectedBuf)) {
        return { orgId: row.org_id, orgName: row.org_name, project };
      }
    }
    return null;
  }

  public async getProjectWebhookSecret(projectId: string): Promise<string> {
    const row = this.db
      .prepare('SELECT webhook_secret FROM projects WHERE id = ?')
      .get(projectId) as { webhook_secret: string } | undefined;
    return row?.webhook_secret || '';
  }

  public async setProjectWebhookSecret(projectId: string, secret: string): Promise<void> {
    this.db.prepare('UPDATE projects SET webhook_secret = ? WHERE id = ?').run(secret.trim(), projectId);
  }

  private saveProjectSync(project: Project, expectedRevision?: number, orgId?: string): Project {
    const now = new Date().toISOString();
    const existing = (orgId
      ? this.db
          .prepare('SELECT org_id, revision, webhook_secret FROM projects WHERE id = ? AND org_id = ?')
          .get(project.id, orgId)
      : this.db
          .prepare('SELECT org_id, revision, webhook_secret FROM projects WHERE id = ?')
          .get(project.id)) as { org_id: string; revision: number; webhook_secret: string } | undefined;
    const targetOrgId = orgId ?? existing?.org_id ?? this.orgId;

    if (existing) {
      if (expectedRevision !== undefined && existing.revision !== expectedRevision) {
        throw new OptimisticLockError(existing.revision);
      }
      const nextRevision = existing.revision + 1;
      const toStore: Project = {
        ...project,
        revision: nextRevision,
        updatedAt: now,
        repo: {
          ...project.repo,
          hasWebhookSecret: Boolean(existing.webhook_secret),
        },
      };
      const info = this.db
        .prepare(
          'UPDATE projects SET key = ?, name = ?, revision = ?, data_json = ?, updated_at = ? WHERE id = ? AND org_id = ? AND revision = ?'
        )
        .run(
          toStore.key,
          toStore.name,
          nextRevision,
          JSON.stringify(toStore),
          now,
          toStore.id,
          targetOrgId,
          existing.revision
        );
      if (Number(info.changes) === 0) {
        throw new OptimisticLockError(existing.revision + 1);
      }
      return toStore;
    }

    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM projects WHERE org_id = ?')
      .get(targetOrgId) as { cnt: number };
    const toStore: Project = { ...project, revision: 1, updatedAt: now };
    this.db
      .prepare(
        "INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at) VALUES (?, ?, ?, ?, ?, 1, '', ?, ?)"
      )
      .run(toStore.id, targetOrgId, toStore.key, toStore.name, countRow.cnt, JSON.stringify(toStore), now);
    return toStore;
  }

  public async saveProject(project: Project, expectedRevision?: number, orgId?: string): Promise<Project> {
    return this.saveProjectSync(project, expectedRevision, orgId);
  }

  public async deleteProject(projectId: string, orgId = this.orgId): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM projects WHERE id = ? AND org_id = ?').run(projectId, orgId);
    return Number(info.changes) > 0;
  }

  public async appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>, orgId = this.orgId): Promise<AuditEntry> {
    const full: AuditEntry = {
      id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.db
      .prepare(`
        INSERT INTO audit_logs (id, org_id, user_id, action, target, project, project_id, category, timestamp, details)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        full.id,
        orgId,
        full.userId,
        full.action,
        full.target,
        full.project,
        full.projectId,
        full.category,
        full.timestamp,
        full.details ?? null
      );
    return full;
  }

  public async getAuditLogs(limit = 200, orgId = this.orgId): Promise<AuditEntry[]> {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs WHERE org_id = ? ORDER BY timestamp DESC LIMIT ?')
      .all(orgId, limit) as unknown as AuditRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      action: r.action,
      target: r.target,
      project: r.project,
      projectId: r.project_id,
      category: r.category,
      timestamp: r.timestamp,
      details: r.details ?? undefined,
    }));
  }

  public async addNotification(
    input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>,
    orgId = this.orgId
  ): Promise<WorkspaceNotification> {
    const full: WorkspaceNotification = {
      id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      read: false,
      createdAt: new Date().toISOString(),
      ...input,
    };
    this.db
      .prepare(`
        INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(
        full.id,
        orgId,
        full.userId,
        full.type,
        full.title,
        full.body,
        full.projectId ?? null,
        full.taskId ?? null,
        full.targetTab ?? null,
        full.targetEntityId ?? null,
        full.createdAt
      );
    return full;
  }

  public async getNotifications(limit = 150, orgId = this.orgId): Promise<WorkspaceNotification[]> {
    const rows = this.db
      .prepare('SELECT * FROM notifications WHERE org_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(orgId, limit) as unknown as NotificationRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      title: r.title,
      body: r.body,
      projectId: r.project_id ?? undefined,
      taskId: r.task_id ?? undefined,
      targetTab: (r.target_tab as ProjectTabId | null) ?? undefined,
      targetEntityId: r.target_entity_id ?? undefined,
      read: r.read === 1,
      createdAt: r.created_at,
    }));
  }

  public async markNotificationRead(id: string, userId: string): Promise<boolean> {
    const info = this.db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(id, userId);
    return Number(info.changes) > 0;
  }

  public async markAllNotificationsRead(userId: string): Promise<void> {
    this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
  }

  public async hasSentReminder(dedupeKey: string): Promise<boolean> {
    const row = this.db.prepare('SELECT dedupe_key FROM reminder_log WHERE dedupe_key = ?').get(dedupeKey);
    return Boolean(row);
  }

  public async markReminderSent(dedupeKey: string): Promise<void> {
    this.db
      .prepare('INSERT OR IGNORE INTO reminder_log (dedupe_key, sent_at) VALUES (?, ?)')
      .run(dedupeKey, new Date().toISOString());
  }

  public async saveFileRecord(rec: StoredFileRecord, orgId = this.orgId): Promise<void> {
    this.db
      .prepare(`
        INSERT INTO attachments (id, org_id, scope, project_id, task_id, filename, stored_path, mime_type, size, uploaded_by, uploaded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        rec.id,
        orgId,
        rec.scope,
        rec.projectId,
        rec.entityId,
        rec.filename,
        rec.storedPath,
        rec.mimeType,
        rec.size,
        rec.uploadedBy,
        rec.uploadedAt
      );
  }

  public async getFileRecordById(id: string, orgId?: string): Promise<StoredFileRecord | null> {
    const row = (orgId
      ? this.db.prepare('SELECT * FROM attachments WHERE id = ? AND org_id = ?').get(id, orgId)
      : this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id)) as
      | {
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
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      scope: row.scope || 'task',
      projectId: row.project_id,
      entityId: row.task_id,
      filename: row.filename,
      storedPath: row.stored_path,
      mimeType: row.mime_type,
      size: row.size,
      uploadedBy: row.uploaded_by,
      uploadedAt: row.uploaded_at,
    };
  }

  public async deleteFileRecord(id: string): Promise<void> {
    this.db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
  }

  public async getSuperAdminOverview(
    blobStorageMode: 'local' | 'blob',
    defaultPublicRegistration: boolean
  ): Promise<SuperAdminOverview> {
    const nowIso = new Date().toISOString();
    const orgs = this.db
      .prepare('SELECT id, name, created_at FROM organizations ORDER BY created_at DESC')
      .all() as Array<{ id: string; name: string; created_at: string }>;
    const userRows = this.db
      .prepare('SELECT * FROM users ORDER BY created_at DESC, id ASC')
      .all() as unknown as UserRow[];
    const sessRows = this.db
      .prepare('SELECT user_id FROM sessions WHERE expires_at > ?')
      .all(nowIso) as Array<{ user_id: string }>;
    const projRows = this.db
      .prepare('SELECT id, org_id, data_json, updated_at FROM projects')
      .all() as Array<{ id: string; org_id: string; data_json: string; updated_at: string }>;
    const fileRows = this.db
      .prepare('SELECT org_id, size FROM attachments')
      .all() as Array<{ org_id: string; size: number }>;
    const auditRows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100')
      .all() as unknown as Array<AuditRow & { org_id: string }>;
    const regSetting = await this.getPlatformSetting('allow_public_registration');

    const orgNameById = new Map(orgs.map((o) => [o.id, o.name]));
    const userById = new Map(userRows.map((u) => [u.id, u]));
    const sessionsByUser = new Map<string, number>();
    for (const s of sessRows) {
      sessionsByUser.set(s.user_id, (sessionsByUser.get(s.user_id) || 0) + 1);
    }

    let totalTasks = 0;
    const projectsByOrg = new Map<string, { count: number; tasks: number; lastUpdated: string | null }>();
    for (const p of projRows) {
      let taskCount = 0;
      try {
        const parsed = JSON.parse(p.data_json) as { tasks?: unknown[] };
        if (Array.isArray(parsed.tasks)) taskCount = parsed.tasks.length;
      } catch {
        // leave 0 on malformed JSON
      }
      totalTasks += taskCount;
      const cur = projectsByOrg.get(p.org_id) || { count: 0, tasks: 0, lastUpdated: null };
      cur.count += 1;
      cur.tasks += taskCount;
      if (!cur.lastUpdated || p.updated_at > cur.lastUpdated) cur.lastUpdated = p.updated_at;
      projectsByOrg.set(p.org_id, cur);
    }

    let totalStorageBytes = 0;
    const filesByOrg = new Map<string, { count: number; bytes: number }>();
    for (const f of fileRows) {
      const sz = Number(f.size || 0);
      totalStorageBytes += sz;
      const cur = filesByOrg.get(f.org_id) || { count: 0, bytes: 0 };
      cur.count += 1;
      cur.bytes += sz;
      filesByOrg.set(f.org_id, cur);
    }

    const nowMs = Date.now();
    const sevenDaysMs = 7 * 86_400_000;
    const oneDayMs = 86_400_000;
    let activeUsers = 0;
    let invitedUsers = 0;
    let disabledUsers = 0;
    let signupsLast7d = 0;
    let activeLogins24h = 0;

    const usersByOrg = new Map<string, UserRow[]>();
    const users = userRows.map((r) => {
      const list = usersByOrg.get(r.org_id) || [];
      list.push(r);
      usersByOrg.set(r.org_id, list);

      if (r.status === 'active') activeUsers += 1;
      else if (r.status === 'invited') invitedUsers += 1;
      else if (r.status === 'disabled') disabledUsers += 1;
      if (r.created_at && nowMs - Date.parse(r.created_at) <= sevenDaysMs) signupsLast7d += 1;
      if (r.last_login_at && nowMs - Date.parse(r.last_login_at) <= oneDayMs) activeLogins24h += 1;

      const projectIds = JSON.parse(r.project_ids_json || '[]') as string[];
      return {
        id: r.id,
        orgId: r.org_id,
        orgName: orgNameById.get(r.org_id) || r.org_id,
        name: r.name,
        email: r.email,
        role: r.role,
        isSuperAdmin: r.is_super_admin === 1,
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

    const organizations = orgs.map((o) => {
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

    const recentActivity = auditRows.map((a) => {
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

    const allowPublicRegistration =
      regSetting !== null ? regSetting === 'true' : defaultPublicRegistration;

    return {
      metrics: {
        totalUsers: userRows.length,
        activeUsers,
        invitedUsers,
        disabledUsers,
        totalOrganizations: orgs.length,
        activeSessions: sessRows.length,
        totalProjects: projRows.length,
        totalTasks,
        totalFiles: fileRows.length,
        totalStorageBytes,
        signupsLast7d,
        activeLogins24h,
      },
      settings: {
        allowPublicRegistration,
        storageEngine: this.storageEngine,
        blobStorageMode,
      },
      organizations,
      users,
      recentActivity,
    };
  }
}
