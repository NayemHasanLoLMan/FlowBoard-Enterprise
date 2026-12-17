import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { getInitialData } from '../src/data/seed.js';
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
import {
  decryptSecret,
  encryptSecret,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  safeEqual,
  SESSION_TTL_MS,
} from './auth.js';
import {
  type AdminBootstrapConfig,
  assembleSuperAdminOverview,
  buildCleanProductionSeed,
  buildStarterProject,
  DDL_VERSION,
  DEFAULT_SEED_PASSWORD,
  extractPortalColumns,
  type FlowBoardStore,
  isExpiredIso,
  mapAuditRow,
  mapFileRow,
  mapNotificationRow,
  mapProjectRow,
  mapUserRow,
  OptimisticLockError,
  type SeedMode,
  type SharedAuditRow,
  type SharedFileRow,
  type SharedNotificationRow,
  type SharedProjectRow,
  type SharedUserRow,
  type StoredFileRecord,
  type StoredSession,
  SUPER_ADMIN_USER_COLS,
  type TotpChallengeRecord,
} from './store.js';

export { DEFAULT_SEED_PASSWORD, OptimisticLockError };
export type { StoredFileRecord, StoredSession };

const USER_COLS_U =
  'u.id, u.org_id, u.is_super_admin, u.name, u.email, u.role, u.title, u.department, u.status, u.initials, u.color, u.hourly_rate, u.weekly_capacity, u.pto_dates_json, u.project_ids_json, u.notification_prefs_json, u.created_at, u.last_login_at, u.login_count, u.totp_enabled';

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
      PRAGMA busy_timeout = 5000;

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

      CREATE TABLE IF NOT EXISTS totp_challenges (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        password_hash_prefix TEXT NOT NULL,
        payload_json TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    this.ensureColumn('users', 'is_super_admin', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'created_at', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('users', 'last_login_at', 'TEXT');
    this.ensureColumn('users', 'login_count', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'totp_secret', 'TEXT');
    this.ensureColumn('users', 'totp_recovery_json', 'TEXT');
    this.ensureColumn('users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('users', 'notification_prefs_json', "TEXT NOT NULL DEFAULT '{}'");
    this.ensureColumn('projects', 'revision', 'INTEGER NOT NULL DEFAULT 1');
    this.ensureColumn('projects', 'webhook_secret', "TEXT NOT NULL DEFAULT ''");
    this.ensureColumn('projects', 'portal_token_hash', 'TEXT');
    this.ensureColumn('projects', 'portal_enabled', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('projects', 'portal_expires_at', 'TEXT');
    this.ensureColumn('notifications', 'target_tab', 'TEXT');
    this.ensureColumn('notifications', 'target_entity_id', 'TEXT');
    this.ensureColumn('attachments', 'scope', "TEXT NOT NULL DEFAULT 'task'");

    this.db.exec(`
      DROP INDEX IF EXISTS idx_sessions_token_hash;
      CREATE INDEX IF NOT EXISTS idx_users_org_id ON users(org_id);
      CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users(LOWER(email));
      CREATE INDEX IF NOT EXISTS idx_projects_org_pos ON projects(org_id, position, id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_portal_token_hash ON projects(portal_token_hash) WHERE portal_token_hash IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_audit_org_timestamp ON audit_logs(org_id, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_user_invites_user_id ON user_invites(user_id);
      CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id);
      CREATE INDEX IF NOT EXISTS idx_totp_challenges_expires_at ON totp_challenges(expires_at);
      CREATE INDEX IF NOT EXISTS idx_attachments_org_id ON attachments(org_id);
      CREATE INDEX IF NOT EXISTS idx_attachments_project_id ON attachments(project_id);
      CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start ON rate_limits(window_start);
      CREATE INDEX IF NOT EXISTS idx_reminder_log_sent_at ON reminder_log(sent_at);
    `);
  }

  private ensureSeededSync(): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('SELECT id, schema_version, theme FROM organizations WHERE id = ?')
        .get(this.orgId) as { id: string; schema_version: number; theme: ThemeMode } | undefined;
      const wasFresh = !row;
      if (!row) {
        this.seedFreshBodySync();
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

      // Backfill portal_token_hash for any existing rows created before indexed portal columns
      const portalRows = this.db
        .prepare("SELECT id, data_json FROM projects WHERE portal_token_hash IS NULL AND data_json LIKE '%\"portal\"%'")
        .all() as Array<{ id: string; data_json: string }>;
      for (const pr of portalRows) {
        try {
          const parsed = JSON.parse(pr.data_json) as Project;
          const cols = extractPortalColumns(parsed);
          if (cols.portalTokenHash) {
            this.db
              .prepare('UPDATE projects SET portal_token_hash = ?, portal_enabled = ?, portal_expires_at = ? WHERE id = ?')
              .run(cols.portalTokenHash, cols.portalEnabled ? 1 : 0, cols.portalExpiresAt, pr.id);
          }
        } catch {
          // ignore malformed legacy row
        }
      }

      const now = new Date().toISOString();
      this.db.prepare("UPDATE users SET created_at = ? WHERE created_at = '' OR created_at IS NULL").run(now);
      if (wasFresh) {
        const ownerEmail = (this.adminConfig.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
        if (ownerEmail) {
          this.db.prepare('UPDATE users SET is_super_admin = 1 WHERE LOWER(email) = ? AND org_id = ?').run(ownerEmail, this.orgId);
        }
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
      this.db
        .prepare(
          `INSERT INTO platform_settings (key, value, updated_at) VALUES ('ddl_version', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .run(DDL_VERSION, now);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  private seedFreshBodySync(preserveTheme?: ThemeMode): void {
    const initial =
      this.seedMode === 'clean'
        ? buildCleanProductionSeed(this.adminConfig)
        : { ...getInitialData(), adminPassword: DEFAULT_SEED_PASSWORD };
    const theme = preserveTheme ?? initial.theme;
    const now = new Date().toISOString();
    const defaultHash = hashPassword(initial.adminPassword);

    this.db.exec('DELETE FROM totp_challenges');
    this.db.exec('DELETE FROM api_tokens');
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
      INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, portal_token_hash, portal_enabled, portal_expires_at, data_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
    `);
    initial.projects.forEach((p, idx) => {
      const portal = extractPortalColumns(p);
      insertProj.run(p.id, this.orgId, p.key, p.name, idx, p.revision || 1, portal.portalTokenHash, portal.portalEnabled ? 1 : 0, portal.portalExpiresAt, JSON.stringify(p), now);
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
  }

  private seedFreshSync(preserveTheme?: ThemeMode): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.seedFreshBodySync(preserveTheme);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  public async seedFresh(preserveTheme?: ThemeMode): Promise<void> {
    this.seedFreshSync(preserveTheme);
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
    const row = this.db
      .prepare(
        `INSERT INTO rate_limits (key, window_start, count)
         VALUES (?, ?, 1)
         ON CONFLICT(key) DO UPDATE SET
           window_start = CASE WHEN ? - rate_limits.window_start >= ? THEN ? ELSE rate_limits.window_start END,
           count = CASE WHEN ? - rate_limits.window_start >= ? THEN 1 ELSE rate_limits.count + 1 END
         RETURNING count`
      )
      .get(key, now, now, windowMs, now, now, windowMs) as { count: number } | undefined;
    return Number(row?.count ?? 1) <= maxRequests;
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
      .prepare(`SELECT ${USER_COLS_U} FROM users u WHERE u.org_id = ? ORDER BY u.id ASC`)
      .all(orgId) as unknown as SharedUserRow[];
    return rows.map((r) => mapUserRow(r));
  }

  private getUserByIdSync(id: string): User | null {
    const row = this.db
      .prepare(`SELECT ${USER_COLS_U} FROM users u WHERE u.id = ?`)
      .get(id) as unknown as SharedUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  public async getUserById(id: string): Promise<User | null> {
    return this.getUserByIdSync(id);
  }

  public async getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null> {
    const row = this.db
      .prepare(`SELECT ${USER_COLS_U}, u.password_hash FROM users u WHERE LOWER(u.email) = ?`)
      .get(email.trim().toLowerCase()) as unknown as (SharedUserRow & { password_hash: string }) | undefined;
    if (!row) return null;
    return { user: mapUserRow(row), passwordHash: row.password_hash };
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
    const newHash = hashPassword(newPassword);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db
        .prepare('DELETE FROM user_invites WHERE token_hash = ? RETURNING user_id, expires_at')
        .get(tokenHash) as { user_id: string; expires_at: string } | undefined;
      if (!row || isExpiredIso(row.expires_at, true)) {
        this.db.exec('COMMIT');
        return null;
      }
      const updated = this.db
        .prepare(`UPDATE users SET password_hash = ?, status = 'active' WHERE id = ? AND status <> 'disabled' RETURNING *`)
        .get(newHash, row.user_id) as unknown as SharedUserRow | undefined;
      if (!updated) {
        this.db.exec('COMMIT');
        return null;
      }
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id);
      this.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(row.user_id);
      this.db.prepare('DELETE FROM totp_challenges WHERE user_id = ?').run(row.user_id);
      this.db.exec('COMMIT');
      return mapUserRow(updated);
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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
    const sets: string[] = [];
    const values: Array<string | number | null> = [];
    if (patch.name !== undefined) { sets.push('name = ?'); values.push(patch.name); }
    if (patch.role !== undefined) { sets.push('role = ?'); values.push(patch.role); }
    if (patch.isSuperAdmin !== undefined) { sets.push('is_super_admin = ?'); values.push(patch.isSuperAdmin ? 1 : 0); }
    if (patch.title !== undefined) { sets.push('title = ?'); values.push(patch.title); }
    if (patch.department !== undefined) { sets.push('department = ?'); values.push(patch.department); }
    if (patch.status !== undefined) { sets.push('status = ?'); values.push(patch.status); }
    if (patch.hourlyRate !== undefined) { sets.push('hourly_rate = ?'); values.push(patch.hourlyRate ?? 0); }
    if (patch.weeklyCapacity !== undefined) { sets.push('weekly_capacity = ?'); values.push(patch.weeklyCapacity); }
    if (patch.ptoDates !== undefined) { sets.push('pto_dates_json = ?'); values.push(JSON.stringify(patch.ptoDates)); }
    if (patch.projectIds !== undefined) { sets.push('project_ids_json = ?'); values.push(JSON.stringify(patch.projectIds)); }
    if (patch.notificationPrefs !== undefined) { sets.push('notification_prefs_json = ?'); values.push(JSON.stringify(patch.notificationPrefs)); }

    if (sets.length > 0) {
      values.push(id);
      const info = this.db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...values);
      if (Number(info.changes) === 0) return null;
    }

    if (patch.status === 'disabled') {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM user_invites WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(id);
      this.db.prepare('DELETE FROM totp_challenges WHERE user_id = ?').run(id);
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
      .prepare(
        `SELECT s.id AS _sess_id, s.expires_at AS _sess_expires_at, ${USER_COLS_U}
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as unknown as (SharedUserRow & { _sess_id: string; _sess_expires_at: string }) | undefined;

    if (!row) return null;
    if (isExpiredIso(row._sess_expires_at, true)) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(row._sess_id);
      return null;
    }
    const user = mapUserRow(row);
    if (user.status !== 'active') return null;
    return { user, sessionId: row._sess_id };
  }

  public async listSessionsForUser(userId: string): Promise<StoredSession[]> {
    const nowIso = new Date().toISOString();
    const rows = this.db
      .prepare('SELECT id, user_id, expires_at, ip_address, user_agent, created_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC')
      .all(userId, nowIso) as Array<{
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
    const nowIso = new Date().toISOString();
    const rows = this.db
      .prepare('SELECT id, name, prefix, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = ? AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC')
      .all(userId, nowIso) as Array<{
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

  public async revokeAllApiTokensForUser(userId: string): Promise<void> {
    this.db.prepare('DELETE FROM api_tokens WHERE user_id = ?').run(userId);
  }

  public async getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null> {
    if (!rawToken.startsWith('fb_pat_')) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = this.db
      .prepare(
        `SELECT t.id AS _tok_id, t.expires_at AS _tok_expires_at, t.last_used_at AS _tok_last_used_at, ${USER_COLS_U}
         FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?`
      )
      .get(tokenHash) as unknown as
      | (SharedUserRow & { _tok_id: string; _tok_expires_at: string | null; _tok_last_used_at: string | null })
      | undefined;
    if (!row) return null;
    if (isExpiredIso(row._tok_expires_at, false)) {
      this.db.prepare('DELETE FROM api_tokens WHERE id = ?').run(row._tok_id);
      return null;
    }
    const user = mapUserRow(row);
    if (user.status !== 'active') return null;
    const lastMs = row._tok_last_used_at ? Date.parse(row._tok_last_used_at) : 0;
    if (!lastMs || Date.now() - lastMs >= 5 * 60_000) {
      this.db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), row._tok_id);
    }
    return { user, tokenId: row._tok_id };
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
    return { enabled: row.totp_enabled === 1, secret: decryptSecret(row.totp_secret), recoveryHashes };
  }

  public async setUserTotp(
    userId: string,
    config: { enabled: boolean; secret: string; recoveryHashes: string[]; lastStep?: number }
  ): Promise<void> {
    this.db
      .prepare('UPDATE users SET totp_enabled = ?, totp_secret = ?, totp_recovery_json = ?, totp_last_step = ? WHERE id = ?')
      .run(
        config.enabled ? 1 : 0,
        config.enabled ? encryptSecret(config.secret) : null,
        JSON.stringify(config.enabled ? config.recoveryHashes : []),
        config.enabled ? (config.lastStep ?? 0) : 0,
        userId
      );
  }

  public async setUserTotpLastStep(userId: string, step: number): Promise<boolean> {
    const info = this.db
      .prepare('UPDATE users SET totp_last_step = ? WHERE id = ? AND totp_enabled = 1 AND COALESCE(totp_last_step, 0) < ?')
      .run(step, userId, step);
    return Number(info.changes) > 0;
  }

  public async consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean> {
    const row = this.db
      .prepare('SELECT totp_enabled, totp_recovery_json FROM users WHERE id = ?')
      .get(userId) as { totp_enabled: number | null; totp_recovery_json: string | null } | undefined;
    if (!row || row.totp_enabled !== 1 || !row.totp_recovery_json) return false;
    let hashes: string[] = [];
    try {
      const parsed = JSON.parse(row.totp_recovery_json);
      if (Array.isArray(parsed)) hashes = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      return false;
    }
    if (!hashes.includes(codeHash)) return false;
    const remaining = hashes.filter((h) => h !== codeHash);
    const info = this.db
      .prepare('UPDATE users SET totp_recovery_json = ? WHERE id = ? AND totp_enabled = 1 AND totp_recovery_json = ?')
      .run(JSON.stringify(remaining), userId, row.totp_recovery_json);
    return Number(info.changes) > 0;
  }

  public async createTotpChallenge(input: {
    tokenHash: string;
    userId: string;
    kind: 'login' | 'setup';
    passwordHashPrefix: string;
    payloadJson?: string;
    ttlMs: number;
  }): Promise<void> {
    const now = new Date();
    const expires = new Date(now.getTime() + input.ttlMs);
    if (input.kind === 'setup') {
      this.db.prepare("DELETE FROM totp_challenges WHERE user_id = ? AND kind = 'setup'").run(input.userId);
    }
    this.db
      .prepare(
        `INSERT INTO totp_challenges (token_hash, user_id, kind, password_hash_prefix, payload_json, attempts, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(input.tokenHash, input.userId, input.kind, input.passwordHashPrefix, input.payloadJson ?? null, expires.toISOString(), now.toISOString());
  }

  public async getTotpChallenge(tokenHash: string): Promise<TotpChallengeRecord | null> {
    const row = this.db
      .prepare('SELECT token_hash, user_id, kind, password_hash_prefix, payload_json, attempts, expires_at FROM totp_challenges WHERE token_hash = ?')
      .get(tokenHash) as
      | {
          token_hash: string;
          user_id: string;
          kind: 'login' | 'setup';
          password_hash_prefix: string;
          payload_json: string | null;
          attempts: number;
          expires_at: string;
        }
      | undefined;
    if (!row) return null;
    if (isExpiredIso(row.expires_at, true) || row.attempts >= 5) {
      this.db.prepare('DELETE FROM totp_challenges WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return {
      tokenHash: row.token_hash,
      userId: row.user_id,
      kind: row.kind,
      passwordHashPrefix: row.password_hash_prefix,
      payloadJson: row.payload_json,
      attempts: Number(row.attempts),
      expiresAt: row.expires_at,
    };
  }

  public async incrementTotpChallengeAttempts(tokenHash: string): Promise<number> {
    const row = this.db
      .prepare('UPDATE totp_challenges SET attempts = attempts + 1 WHERE token_hash = ? RETURNING attempts')
      .get(tokenHash) as { attempts: number } | undefined;
    const attempts = Number(row?.attempts ?? 5);
    if (attempts >= 5) {
      this.db.prepare('DELETE FROM totp_challenges WHERE token_hash = ?').run(tokenHash);
    }
    return attempts;
  }

  public async deleteTotpChallenge(tokenHash: string): Promise<boolean> {
    const info = this.db.prepare('DELETE FROM totp_challenges WHERE token_hash = ?').run(tokenHash);
    return Number(info.changes) > 0;
  }

  private getProjectsSync(orgId = this.orgId): Project[] {
    const rows = this.db
      .prepare('SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE org_id = ? ORDER BY position ASC, id ASC')
      .all(orgId) as unknown as SharedProjectRow[];
    return rows.map((r) => mapProjectRow(r));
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
          .get(projectId)) as unknown as SharedProjectRow | undefined;
    return row ? mapProjectRow(row) : null;
  }

  public async getProjectWithOrgById(projectId: string): Promise<{ orgId: string; project: Project } | null> {
    const row = this.db
      .prepare('SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = ?')
      .get(projectId) as unknown as SharedProjectRow | undefined;
    return row ? { orgId: row.org_id, project: mapProjectRow(row) } : null;
  }

  public async getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null> {
    const clean = token.trim();
    if (!clean || clean.length < 16) return null;
    const tokenHash = hashSessionToken(clean);
    const row = this.db
      .prepare(
        `SELECT p.id, p.org_id, p.revision, p.updated_at, p.webhook_secret, p.data_json, p.portal_expires_at, o.name AS org_name
         FROM projects p
         JOIN organizations o ON o.id = p.org_id
         WHERE p.portal_token_hash = ? AND p.portal_enabled = 1`
      )
      .get(tokenHash) as unknown as (SharedProjectRow & { org_name: string; portal_expires_at: string | null }) | undefined;
    if (!row || isExpiredIso(row.portal_expires_at, false)) return null;
    const project = mapProjectRow(row);
    const portal = project.portal;
    if (!portal?.enabled || !portal.token || isExpiredIso(portal.expiresAt, false)) return null;
    if (!safeEqual(portal.token, clean)) return null;
    return { orgId: row.org_id, orgName: row.org_name, project };
  }

  public async getProjectWebhookSecret(projectId: string): Promise<string> {
    const row = this.db
      .prepare('SELECT webhook_secret FROM projects WHERE id = ?')
      .get(projectId) as { webhook_secret: string } | undefined;
    return decryptSecret(row?.webhook_secret);
  }

  public async setProjectWebhookSecret(projectId: string, secret: string): Promise<void> {
    const trimmed = secret.trim();
    this.db.prepare('UPDATE projects SET webhook_secret = ? WHERE id = ?').run(trimmed ? encryptSecret(trimmed) : '', projectId);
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
      const portal = extractPortalColumns(toStore);
      const info = this.db
        .prepare(
          `UPDATE projects
           SET key = ?, name = ?, revision = ?, portal_token_hash = ?, portal_enabled = ?, portal_expires_at = ?, data_json = ?, updated_at = ?
           WHERE id = ? AND org_id = ? AND revision = ?`
        )
        .run(
          toStore.key,
          toStore.name,
          nextRevision,
          portal.portalTokenHash,
          portal.portalEnabled ? 1 : 0,
          portal.portalExpiresAt,
          JSON.stringify(toStore),
          now,
          toStore.id,
          targetOrgId,
          existing.revision
        );
      if (Number(info.changes) === 0) {
        const fresh = this.db
          .prepare('SELECT revision FROM projects WHERE id = ? AND org_id = ?')
          .get(toStore.id, targetOrgId) as { revision: number } | undefined;
        throw new OptimisticLockError(Number(fresh?.revision ?? 0));
      }
      return toStore;
    }

    if (expectedRevision !== undefined) {
      // Never silently resurrect a project that was deleted concurrently
      throw new OptimisticLockError(0);
    }

    const countRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM projects WHERE org_id = ?')
      .get(targetOrgId) as { cnt: number };
    const toStore: Project = { ...project, revision: 1, updatedAt: now };
    const portal = extractPortalColumns(toStore);
    this.db
      .prepare(
        `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, portal_token_hash, portal_enabled, portal_expires_at, data_json, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, '', ?, ?, ?, ?, ?)`
      )
      .run(toStore.id, targetOrgId, toStore.key, toStore.name, countRow.cnt, portal.portalTokenHash, portal.portalEnabled ? 1 : 0, portal.portalExpiresAt, JSON.stringify(toStore), now);
    return toStore;
  }

  public async saveProject(project: Project, expectedRevision?: number, orgId?: string): Promise<Project> {
    return this.saveProjectSync(project, expectedRevision, orgId);
  }

  public async deleteProject(projectId: string, orgId = this.orgId): Promise<boolean> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const info = this.db.prepare('DELETE FROM projects WHERE id = ? AND org_id = ?').run(projectId, orgId);
      if (Number(info.changes) === 0) {
        this.db.exec('COMMIT');
        return false;
      }
      this.db.prepare('DELETE FROM attachments WHERE project_id = ? AND org_id = ?').run(projectId, orgId);
      const members = this.db
        .prepare('SELECT id, project_ids_json FROM users WHERE org_id = ?')
        .all(orgId) as Array<{ id: string; project_ids_json: string }>;
      for (const m of members) {
        try {
          const ids = JSON.parse(m.project_ids_json || '[]') as string[];
          if (ids.includes(projectId)) {
            this.db.prepare('UPDATE users SET project_ids_json = ? WHERE id = ?').run(
              JSON.stringify(ids.filter((pid) => pid !== projectId)),
              m.id
            );
          }
        } catch {
          // ignore malformed JSON
        }
      }
      this.db.exec('COMMIT');
      return true;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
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
      .prepare('SELECT id, user_id, action, target, project, project_id, category, timestamp, details FROM audit_logs WHERE org_id = ? ORDER BY timestamp DESC LIMIT ?')
      .all(orgId, limit) as unknown as SharedAuditRow[];
    return rows.map((r) => mapAuditRow(r));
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

  public async getNotifications(limit = 150, orgId = this.orgId, userId?: string): Promise<WorkspaceNotification[]> {
    const rows = (userId
      ? this.db
          .prepare('SELECT id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at FROM notifications WHERE org_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(orgId, userId, limit)
      : this.db
          .prepare('SELECT id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at FROM notifications WHERE org_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(orgId, limit)) as unknown as SharedNotificationRow[];
    return rows.map((r) => mapNotificationRow(r));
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

  public async claimReminder(dedupeKey: string): Promise<boolean> {
    const info = this.db
      .prepare('INSERT OR IGNORE INTO reminder_log (dedupe_key, sent_at) VALUES (?, ?)')
      .run(dedupeKey, new Date().toISOString());
    return Number(info.changes) > 0;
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
      : this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id)) as unknown as SharedFileRow | undefined;
    return row ? mapFileRow(row) : null;
  }

  public async listFileRecordsByProject(projectId: string, orgId?: string): Promise<StoredFileRecord[]> {
    const rows = (orgId
      ? this.db.prepare('SELECT * FROM attachments WHERE project_id = ? AND org_id = ?').all(projectId, orgId)
      : this.db.prepare('SELECT * FROM attachments WHERE project_id = ?').all(projectId)) as unknown as SharedFileRow[];
    return rows.map((r) => mapFileRow(r));
  }

  public async listFileRecordsByOrg(orgId: string): Promise<StoredFileRecord[]> {
    const rows = this.db.prepare('SELECT * FROM attachments WHERE org_id = ?').all(orgId) as unknown as SharedFileRow[];
    return rows.map((r) => mapFileRow(r));
  }

  public async listAllFileRecords(): Promise<StoredFileRecord[]> {
    const rows = this.db.prepare('SELECT * FROM attachments').all() as unknown as SharedFileRow[];
    return rows.map((r) => mapFileRow(r));
  }

  public async deleteFileRecord(id: string): Promise<void> {
    this.db.prepare('DELETE FROM attachments WHERE id = ?').run(id);
  }

  public async deleteFileRecordsByProject(projectId: string, orgId?: string): Promise<void> {
    if (orgId) {
      this.db.prepare('DELETE FROM attachments WHERE project_id = ? AND org_id = ?').run(projectId, orgId);
    } else {
      this.db.prepare('DELETE FROM attachments WHERE project_id = ?').run(projectId);
    }
  }

  public async getWorkspaceStamp(orgId: string, userId: string): Promise<string> {
    const org = this.db.prepare('SELECT name, theme, schema_version FROM organizations WHERE id = ?').get(orgId);
    const proj = this.db
      .prepare("SELECT COUNT(*) AS c, COALESCE(SUM(revision), 0) AS r, COALESCE(MAX(updated_at), '') AS u FROM projects WHERE org_id = ?")
      .get(orgId);
    const users = this.db
      .prepare('SELECT id, name, role, status, title, department, hourly_rate, totp_enabled, project_ids_json, notification_prefs_json, last_login_at, login_count FROM users WHERE org_id = ? ORDER BY id ASC')
      .all(orgId);
    const audit = this.db
      .prepare("SELECT COUNT(*) AS c, COALESCE(MAX(timestamp), '') AS t FROM audit_logs WHERE org_id = ?")
      .get(orgId);
    const notifs = this.db
      .prepare("SELECT COUNT(*) AS c, COALESCE(SUM(CASE WHEN read = 0 THEN 1 ELSE 0 END), 0) AS u, COALESCE(MAX(created_at), '') AS t FROM notifications WHERE org_id = ? AND user_id = ?")
      .get(orgId, userId);
    return crypto.createHash('sha256').update(JSON.stringify({ org, proj, users, audit, notifs })).digest('base64url');
  }

  public async pruneExpired(): Promise<void> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rateCutoff = nowMs - 24 * 3_600_000;
    const reminderCutoff = new Date(nowMs - 30 * 86_400_000).toISOString();
    const notifCutoff = new Date(nowMs - 90 * 86_400_000).toISOString();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
    this.db.prepare('DELETE FROM user_invites WHERE expires_at <= ?').run(nowIso);
    this.db.prepare('DELETE FROM totp_challenges WHERE expires_at <= ?').run(nowIso);
    this.db.prepare('DELETE FROM api_tokens WHERE expires_at IS NOT NULL AND expires_at <= ?').run(nowIso);
    this.db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(rateCutoff);
    this.db.prepare('DELETE FROM reminder_log WHERE sent_at < ?').run(reminderCutoff);
    this.db.prepare('DELETE FROM notifications WHERE read = 1 AND created_at < ?').run(notifCutoff);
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
      .prepare(`SELECT ${SUPER_ADMIN_USER_COLS} FROM users ORDER BY created_at DESC, id ASC`)
      .all() as unknown as Parameters<typeof assembleSuperAdminOverview>[0]['userRows'];
    const sessionCounts = this.db
      .prepare('SELECT user_id, COUNT(*) AS cnt FROM sessions WHERE expires_at > ? GROUP BY user_id')
      .all(nowIso) as Array<{ user_id: string; cnt: number }>;
    const projectStats = this.db
      .prepare(
        `SELECT org_id, COUNT(*) AS project_count,
                COALESCE(SUM(CASE WHEN json_valid(data_json) AND json_type(data_json, '$.tasks') = 'array' THEN json_array_length(data_json, '$.tasks') ELSE 0 END), 0) AS task_count,
                MAX(updated_at) AS last_updated
         FROM projects GROUP BY org_id`
      )
      .all() as Array<{ org_id: string; project_count: number; task_count: number; last_updated: string | null }>;
    const fileStats = this.db
      .prepare('SELECT org_id, COUNT(*) AS file_count, COALESCE(SUM(size), 0) AS total_bytes FROM attachments GROUP BY org_id')
      .all() as Array<{ org_id: string; file_count: number; total_bytes: number }>;
    const auditRows = this.db
      .prepare('SELECT id, org_id, user_id, action, target, project, project_id, category, timestamp, details FROM audit_logs ORDER BY timestamp DESC LIMIT 100')
      .all() as unknown as Array<SharedAuditRow & { org_id: string }>;
    const regSetting = await this.getPlatformSetting('allow_public_registration');

    return assembleSuperAdminOverview({
      storageEngine: this.storageEngine,
      blobStorageMode,
      allowPublicRegistration: regSetting !== null ? regSetting === 'true' : defaultPublicRegistration,
      orgs,
      userRows,
      sessionCounts,
      projectStats,
      fileStats,
      auditRows,
    });
  }
}
