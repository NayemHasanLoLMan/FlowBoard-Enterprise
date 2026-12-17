import crypto from 'node:crypto';
import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';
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

interface UserRow {
  id: string;
  org_id: string;
  is_super_admin?: boolean | number;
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
  totp_enabled?: boolean | number;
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
  read: boolean | number;
  created_at: string;
}

function normalizePostgresConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    const mode = url.searchParams.get('sslmode')?.toLowerCase();
    if (mode === 'require' || mode === 'prefer' || mode === 'verify-ca') {
      url.searchParams.set('sslmode', 'verify-full');
      return url.toString();
    }
  } catch {
    // Non-URL connection strings are passed through as-is
  }
  return connectionString;
}

const SCHEMA_LOCK_KEY = 74291042;

export class PostgresFlowBoardDB implements FlowBoardStore {
  private readonly pool: Pool;
  private readyPromise: Promise<void> | null = null;
  private readonly seedMode: SeedMode;
  private readonly adminConfig: AdminBootstrapConfig;
  public readonly orgId = 'org_default';
  public readonly storageEngine = 'postgres' as const;

  constructor(options: { connectionString: string; seedMode?: SeedMode; adminConfig?: AdminBootstrapConfig }) {
    this.seedMode = options.seedMode ?? 'clean';
    this.adminConfig = options.adminConfig ?? {};
    this.pool = new Pool({
      connectionString: normalizePostgresConnectionString(options.connectionString),
      max: 5,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 10_000,
    });
    attachDatabasePool(this.pool);
  }

  public async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.initAndSeed().catch((err) => {
        this.readyPromise = null;
        throw err;
      });
    }
    await this.readyPromise;
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }

  private async initAndSeed(): Promise<void> {
    // Serialize cold-start schema migrations across concurrent serverless instances to prevent pg_type races
    const client = await this.pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_LOCK_KEY]);
      await client.query(`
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
        hourly_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
        weekly_capacity DOUBLE PRECISION NOT NULL DEFAULT 40,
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
        read BOOLEAN NOT NULL DEFAULT FALSE,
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
        window_start BIGINT NOT NULL,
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

      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_json TEXT;
    `);

      const existingOrg = await client.query<{ id: string }>('SELECT id FROM organizations WHERE id = $1', [
        this.orgId,
      ]);
      if (existingOrg.rowCount === 0) {
        await this.seedFresh();
      }

      // Backfill created_at and guarantee platform owner has super_admin privilege
      const now = new Date().toISOString();
      await client.query("UPDATE users SET created_at = $1 WHERE created_at = '' OR created_at IS NULL", [now]);
      const ownerEmail = (this.adminConfig.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
      if (ownerEmail) {
        await client.query('UPDATE users SET is_super_admin = TRUE WHERE LOWER(email) = $1', [ownerEmail]);
      }
      const superCnt = await client.query<{ cnt: string }>(
        'SELECT COUNT(*)::text AS cnt FROM users WHERE is_super_admin = TRUE'
      );
      if (Number(superCnt.rows[0]?.cnt ?? 0) === 0) {
        await client.query(
          `UPDATE users SET is_super_admin = TRUE
           WHERE id = (SELECT id FROM users WHERE org_id = $1 AND role = 'admin' ORDER BY id ASC LIMIT 1)`,
          [this.orgId]
        );
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [SCHEMA_LOCK_KEY]).catch(() => undefined);
      client.release();
    }
  }

  public async seedFresh(preserveTheme?: ThemeMode): Promise<void> {
    const now = new Date().toISOString();
    const initial =
      this.seedMode === 'clean'
        ? buildCleanProductionSeed(this.adminConfig)
        : { ...getInitialData(), adminPassword: DEFAULT_SEED_PASSWORD };
    const theme = preserveTheme ?? initial.theme;
    const defaultHash = hashPassword(initial.adminPassword);

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM reminder_log');
      await client.query('DELETE FROM user_invites');
      await client.query('DELETE FROM attachments');
      await client.query('DELETE FROM notifications');
      await client.query('DELETE FROM audit_logs');
      await client.query('DELETE FROM projects');
      await client.query('DELETE FROM sessions');
      await client.query('DELETE FROM users');
      await client.query('DELETE FROM organizations');

      await client.query(
        'INSERT INTO organizations (id, name, theme, schema_version, created_at) VALUES ($1, $2, $3, $4, $5)',
        [this.orgId, initial.organizationName, theme, SCHEMA_VERSION, now]
      );

      for (const u of initial.users) {
        const isSuper = Boolean(u.isSuperAdmin) || (u.role === 'admin' && (u.id === 'u-admin' || u.id === 'u1'));
        await client.query(
          `INSERT INTO users (
            id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
            initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
            created_at, last_login_at, login_count
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, NULL, 0)`,
          [
            u.id,
            this.orgId,
            isSuper,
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
            now,
          ]
        );
      }

      for (let idx = 0; idx < initial.projects.length; idx++) {
        const p = initial.projects[idx];
        await client.query(
          `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8)`,
          [p.id, this.orgId, p.key, p.name, idx, p.revision || 1, JSON.stringify(p), now]
        );
      }

      for (const a of initial.auditLog) {
        await client.query(
          `INSERT INTO audit_logs (id, org_id, user_id, action, target, project, project_id, category, timestamp, details)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            a.id,
            this.orgId,
            a.userId,
            a.action,
            a.target,
            a.project,
            a.projectId,
            a.category,
            a.timestamp,
            a.details ?? null,
          ]
        );
      }

      for (const n of initial.notifications) {
        await client.query(
          `INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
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
            Boolean(n.read),
            n.createdAt,
          ]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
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
      isSuperAdmin: Boolean(row.is_super_admin),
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
      ptoDates: JSON.parse(row.pto_dates_json || '[]'),
      projectIds: JSON.parse(row.project_ids_json || '[]'),
      notificationPrefs: this.parseNotificationPrefs(row.notification_prefs_json),
      createdAt: row.created_at || undefined,
      lastLoginAt: row.last_login_at ?? null,
      loginCount: Number(row.login_count ?? 0),
      totpEnabled: Boolean(row.totp_enabled),
    };
  }

  public async getOrgMeta(orgId = this.orgId): Promise<{ name: string; theme: ThemeMode; schemaVersion: number }> {
    await this.ensureReady();
    const res = await this.pool.query<{ name: string; theme: ThemeMode; schema_version: number }>(
      'SELECT name, theme, schema_version FROM organizations WHERE id = $1',
      [orgId]
    );
    const row = res.rows[0];
    return {
      name: row?.name ?? 'FlowBoard Enterprise',
      theme: row?.theme ?? 'dark',
      schemaVersion: row?.schema_version ?? SCHEMA_VERSION,
    };
  }

  public async listOrganizationIds(): Promise<string[]> {
    await this.ensureReady();
    const res = await this.pool.query<{ id: string }>('SELECT id FROM organizations ORDER BY created_at ASC');
    return res.rows.map((r) => r.id);
  }

  public async consumeRateLimit(key: string, maxRequests: number, windowMs: number): Promise<boolean> {
    await this.ensureReady();
    const now = Date.now();
    const res = await this.pool.query<{ count: number }>(
      `INSERT INTO rate_limits (key, window_start, count)
       VALUES ($1, $2, 1)
       ON CONFLICT (key) DO UPDATE SET
         window_start = CASE WHEN $2 - rate_limits.window_start >= $3 THEN $2 ELSE rate_limits.window_start END,
         count = CASE WHEN $2 - rate_limits.window_start >= $3 THEN 1 ELSE rate_limits.count + 1 END
       RETURNING count`,
      [key, now, windowMs]
    );
    return Number(res.rows[0]?.count ?? 1) <= maxRequests;
  }

  public async setTheme(theme: ThemeMode, orgId = this.orgId): Promise<void> {
    await this.ensureReady();
    await this.pool.query('UPDATE organizations SET theme = $1 WHERE id = $2', [theme, orgId]);
  }

  public async getPlatformSetting(key: string): Promise<string | null> {
    await this.ensureReady();
    const res = await this.pool.query<{ value: string }>('SELECT value FROM platform_settings WHERE key = $1', [key]);
    return res.rows[0]?.value ?? null;
  }

  public async setPlatformSetting(key: string, value: string): Promise<void> {
    await this.ensureReady();
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
      [key, value, now]
    );
  }

  public async createOrganizationWithAdmin(input: {
    orgName: string;
    name: string;
    email: string;
    password: string;
    title?: string;
  }): Promise<{ orgId: string; user: User; project: Project }> {
    await this.ensureReady();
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

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'INSERT INTO organizations (id, name, theme, schema_version, created_at) VALUES ($1, $2, $3, $4, $5)',
        [orgId, orgName, 'dark', SCHEMA_VERSION, now]
      );
      await client.query(
        `INSERT INTO users (
          id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
          initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
          created_at, last_login_at, login_count
        ) VALUES ($1, $2, FALSE, $3, $4, $5, 'admin', $6, 'Administration', 'active', $7, $8, 0, 40, '[]', $9, $10, $11, NULL, 0)`,
        [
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
          now,
        ]
      );
      await client.query(
        `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at)
         VALUES ($1, $2, $3, $4, 0, 1, '', $5, $6)`,
        [starterProject.id, orgId, starterProject.key, starterProject.name, JSON.stringify(starterProject), now]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const user = (await this.getUserById(userId))!;
    return { orgId, user, project: starterProject };
  }

  public async getUsers(orgId = this.orgId): Promise<User[]> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE org_id = $1 ORDER BY id ASC', [orgId]);
    return res.rows.map((r) => this.mapUser(r));
  }

  public async getUserById(id: string): Promise<User | null> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  public async getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE LOWER(email) = $1', [
      email.trim().toLowerCase(),
    ]);
    const row = res.rows[0];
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
    await this.ensureReady();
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

    await this.pool.query(
      `INSERT INTO users (
        id, org_id, is_super_admin, name, email, password_hash, role, title, department, status,
        initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json,
        created_at, last_login_at, login_count
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, '[]', $15, $16, $17, NULL, 0)`,
      [
        id,
        targetOrgId,
        Boolean(input.isSuperAdmin),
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
        nowIso,
      ]
    );

    let inviteToken: string | undefined;
    if (isInvite) {
      inviteToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = hashSessionToken(inviteToken);
      const now = new Date();
      const expires = new Date(now.getTime() + 72 * 3_600_000);
      await this.pool.query(
        'INSERT INTO user_invites (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)',
        [tokenHash, id, expires.toISOString(), now.toISOString()]
      );
    }

    const created = await this.getUserById(id);
    return { user: created!, inviteToken };
  }

  public async acceptInvite(inviteToken: string, newPassword: string): Promise<User | null> {
    await this.ensureReady();
    const tokenHash = hashSessionToken(inviteToken);
    const res = await this.pool.query<{ user_id: string; expires_at: string }>(
      'SELECT user_id, expires_at FROM user_invites WHERE token_hash = $1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      await this.pool.query('DELETE FROM user_invites WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    const targetUser = await this.getUserById(row.user_id);
    if (!targetUser || targetUser.status === 'disabled') {
      await this.pool.query('DELETE FROM user_invites WHERE token_hash = $1', [tokenHash]);
      return null;
    }
    const newHash = hashPassword(newPassword);
    await this.pool.query("UPDATE users SET password_hash = $1, status = 'active' WHERE id = $2", [
      newHash,
      row.user_id,
    ]);
    await this.pool.query('DELETE FROM user_invites WHERE token_hash = $1', [tokenHash]);
    return this.getUserById(row.user_id);
  }

  public async setUserPassword(userId: string, newPassword: string): Promise<boolean> {
    await this.ensureReady();
    const newHash = hashPassword(newPassword);
    const res = await this.pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, userId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async createPasswordResetInvite(userId: string): Promise<string | null> {
    await this.ensureReady();
    const user = await this.getUserById(userId);
    if (!user) return null;
    const token = crypto.randomBytes(24).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const now = new Date();
    const expires = new Date(now.getTime() + 72 * 3_600_000);
    await this.pool.query('DELETE FROM user_invites WHERE user_id = $1', [userId]);
    await this.pool.query(
      'INSERT INTO user_invites (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, $4)',
      [tokenHash, userId, expires.toISOString(), now.toISOString()]
    );
    return token;
  }

  public async updateUser(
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
  ): Promise<User | null> {
    const existing = await this.getUserById(id);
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

    await this.pool.query(
      `UPDATE users
       SET name = $1, role = $2, is_super_admin = $3, title = $4, department = $5, status = $6,
           hourly_rate = $7, weekly_capacity = $8, pto_dates_json = $9, project_ids_json = $10, notification_prefs_json = $11
       WHERE id = $12`,
      [
        merged.name,
        merged.role,
        Boolean(merged.isSuperAdmin),
        merged.title,
        merged.department,
        merged.status,
        merged.hourlyRate ?? 0,
        merged.weeklyCapacity,
        JSON.stringify(merged.ptoDates),
        JSON.stringify(merged.projectIds),
        JSON.stringify(merged.notificationPrefs),
        id,
      ]
    );

    if (merged.status === 'disabled') {
      await this.revokeAllSessionsForUser(id);
      await this.pool.query('DELETE FROM user_invites WHERE user_id = $1', [id]);
      await this.pool.query('DELETE FROM api_tokens WHERE user_id = $1', [id]);
    }

    return this.getUserById(id);
  }

  public async deleteUser(id: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM users WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  public async deleteOrganization(orgId: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM organizations WHERE id = $1', [orgId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async createSession(
    userId: string,
    ipAddress: string,
    userAgent: string
  ): Promise<{ token: string; session: StoredSession }> {
    await this.ensureReady();
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();
    const nowIso = now.toISOString();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    await this.pool.query(
      `INSERT INTO sessions (id, token_hash, user_id, expires_at, ip_address, user_agent, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, tokenHash, userId, expires.toISOString(), ipAddress, userAgent.slice(0, 200), nowIso]
    );
    await this.pool.query(
      'UPDATE users SET last_login_at = $1, login_count = COALESCE(login_count, 0) + 1 WHERE id = $2',
      [nowIso, userId]
    );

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
    await this.ensureReady();
    const tokenHash = hashSessionToken(token);
    const res = await this.pool.query<{ id: string; user_id: string; expires_at: string }>(
      'SELECT id, user_id, expires_at FROM sessions WHERE token_hash = $1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      await this.pool.query('DELETE FROM sessions WHERE id = $1', [row.id]);
      return null;
    }
    const user = await this.getUserById(row.user_id);
    if (!user || user.status !== 'active') return null;
    return { user, sessionId: row.id };
  }

  public async listSessionsForUser(userId: string): Promise<StoredSession[]> {
    await this.ensureReady();
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      expires_at: string;
      ip_address: string;
      user_agent: string;
      created_at: string;
    }>(
      'SELECT id, user_id, expires_at, ip_address, user_agent, created_at FROM sessions WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      expiresAt: r.expires_at,
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      createdAt: r.created_at,
    }));
  }

  public async revokeSessionByToken(token: string): Promise<void> {
    await this.ensureReady();
    const tokenHash = hashSessionToken(token);
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  public async revokeSessionById(sessionId: string, userId: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM sessions WHERE id = $1 AND user_id = $2', [sessionId, userId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async revokeOtherSessions(userId: string, keepSessionId: string): Promise<number> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [
      userId,
      keepSessionId,
    ]);
    return res.rowCount ?? 0;
  }

  public async revokeAllSessionsForUser(userId: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }

  public async createApiToken(
    userId: string,
    name: string,
    expiresInDays?: number | null
  ): Promise<{ token: string; record: PersonalApiToken }> {
    await this.ensureReady();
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
    await this.pool.query(
      `INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at, last_used_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, NULL, $7)`,
      [id, userId, name.trim(), prefix, tokenHash, createdAt, expiresAt]
    );
    return {
      token,
      record: { id, name: name.trim(), prefix, createdAt, lastUsedAt: null, expiresAt },
    };
  }

  public async listApiTokens(userId: string): Promise<PersonalApiToken[]> {
    await this.ensureReady();
    const res = await this.pool.query<{
      id: string;
      name: string;
      prefix: string;
      created_at: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>(
      'SELECT id, name, prefix, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC',
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      name: r.name,
      prefix: r.prefix,
      createdAt: r.created_at,
      lastUsedAt: r.last_used_at ?? null,
      expiresAt: r.expires_at ?? null,
    }));
  }

  public async revokeApiToken(tokenId: string, userId: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [tokenId, userId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null> {
    await this.ensureReady();
    if (!rawToken.startsWith('fb_pat_')) return null;
    const tokenHash = hashSessionToken(rawToken);
    const res = await this.pool.query<{ id: string; user_id: string; expires_at: string | null }>(
      'SELECT id, user_id, expires_at FROM api_tokens WHERE token_hash = $1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
      await this.pool.query('DELETE FROM api_tokens WHERE id = $1', [row.id]);
      return null;
    }
    const user = await this.getUserById(row.user_id);
    if (!user || user.status !== 'active') return null;
    await this.pool.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [new Date().toISOString(), row.id]);
    return { user, tokenId: row.id };
  }

  public async getUserTotpAuth(
    userId: string
  ): Promise<{ enabled: boolean; secret: string; recoveryHashes: string[] } | null> {
    await this.ensureReady();
    const res = await this.pool.query<{
      totp_enabled: boolean | null;
      totp_secret: string | null;
      totp_recovery_json: string | null;
    }>('SELECT totp_enabled, totp_secret, totp_recovery_json FROM users WHERE id = $1', [userId]);
    const row = res.rows[0];
    if (!row) return null;
    let recoveryHashes: string[] = [];
    try {
      const parsed = JSON.parse(row.totp_recovery_json || '[]');
      if (Array.isArray(parsed)) recoveryHashes = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      recoveryHashes = [];
    }
    return { enabled: Boolean(row.totp_enabled), secret: row.totp_secret || '', recoveryHashes };
  }

  public async setUserTotp(
    userId: string,
    config: { enabled: boolean; secret: string; recoveryHashes: string[] }
  ): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      'UPDATE users SET totp_enabled = $1, totp_secret = $2, totp_recovery_json = $3 WHERE id = $4',
      [config.enabled, config.enabled ? config.secret : null, JSON.stringify(config.enabled ? config.recoveryHashes : []), userId]
    );
  }

  public async consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean> {
    const auth = await this.getUserTotpAuth(userId);
    if (!auth || !auth.enabled || !auth.recoveryHashes.includes(codeHash)) return false;
    const remaining = auth.recoveryHashes.filter((h) => h !== codeHash);
    await this.pool.query('UPDATE users SET totp_recovery_json = $1 WHERE id = $2', [
      JSON.stringify(remaining),
      userId,
    ]);
    return true;
  }

  private mapProject(row: ProjectRow): Project {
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

  public async getProjects(orgId = this.orgId): Promise<Project[]> {
    await this.ensureReady();
    const res = await this.pool.query<ProjectRow>(
      'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE org_id = $1 ORDER BY position ASC, id ASC',
      [orgId]
    );
    return res.rows.map((r) => this.mapProject(r));
  }

  public async getProjectById(projectId: string, orgId?: string): Promise<Project | null> {
    await this.ensureReady();
    const res = orgId
      ? await this.pool.query<ProjectRow>(
          'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1 AND org_id = $2',
          [projectId, orgId]
        )
      : await this.pool.query<ProjectRow>(
          'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1',
          [projectId]
        );
    return res.rows[0] ? this.mapProject(res.rows[0]) : null;
  }

  public async getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null> {
    await this.ensureReady();
    const clean = token.trim();
    if (!clean || clean.length < 16) return null;
    const expectedBuf = Buffer.from(clean, 'utf8');
    // shortcut: scans projects table to avoid a schema migration; add a dedicated portal_tokens index table if org/project count exceeds ~500
    const res = await this.pool.query<ProjectRow & { org_name: string }>(
      `SELECT p.id, p.org_id, p.revision, p.updated_at, p.webhook_secret, p.data_json, o.name AS org_name
       FROM projects p
       JOIN organizations o ON o.id = p.org_id`
    );
    for (const row of res.rows) {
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
    await this.ensureReady();
    const res = await this.pool.query<{ webhook_secret: string }>(
      'SELECT webhook_secret FROM projects WHERE id = $1',
      [projectId]
    );
    return res.rows[0]?.webhook_secret || '';
  }

  public async setProjectWebhookSecret(projectId: string, secret: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('UPDATE projects SET webhook_secret = $1 WHERE id = $2', [secret.trim(), projectId]);
  }

  public async saveProject(project: Project, expectedRevision?: number, orgId?: string): Promise<Project> {
    await this.ensureReady();
    const now = new Date().toISOString();
    const existingRes = orgId
      ? await this.pool.query<{ org_id: string; revision: number; webhook_secret: string }>(
          'SELECT org_id, revision, webhook_secret FROM projects WHERE id = $1 AND org_id = $2',
          [project.id, orgId]
        )
      : await this.pool.query<{ org_id: string; revision: number; webhook_secret: string }>(
          'SELECT org_id, revision, webhook_secret FROM projects WHERE id = $1',
          [project.id]
        );
    const existing = existingRes.rows[0];
    const targetOrgId = orgId ?? existing?.org_id ?? this.orgId;

    if (existing) {
      const currentRev = Number(existing.revision);
      if (expectedRevision !== undefined && currentRev !== expectedRevision) {
        throw new OptimisticLockError(currentRev);
      }
      const nextRevision = currentRev + 1;
      const toStore: Project = {
        ...project,
        revision: nextRevision,
        updatedAt: now,
        repo: {
          ...project.repo,
          hasWebhookSecret: Boolean(existing.webhook_secret),
        },
      };
      const upd = await this.pool.query(
        `UPDATE projects
         SET key = $1, name = $2, revision = $3, data_json = $4, updated_at = $5
         WHERE id = $6 AND org_id = $7 AND revision = $8`,
        [toStore.key, toStore.name, nextRevision, JSON.stringify(toStore), now, toStore.id, targetOrgId, currentRev]
      );
      if ((upd.rowCount ?? 0) === 0) {
        throw new OptimisticLockError(currentRev + 1);
      }
      return toStore;
    }

    const cntRes = await this.pool.query<{ cnt: string }>(
      'SELECT COUNT(*)::text as cnt FROM projects WHERE org_id = $1',
      [targetOrgId]
    );
    const position = Number(cntRes.rows[0]?.cnt ?? 0);
    const toStore: Project = { ...project, revision: 1, updatedAt: now };
    await this.pool.query(
      `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, '', $6, $7)`,
      [toStore.id, targetOrgId, toStore.key, toStore.name, position, JSON.stringify(toStore), now]
    );
    return toStore;
  }

  public async deleteProject(projectId: string, orgId = this.orgId): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM projects WHERE id = $1 AND org_id = $2', [projectId, orgId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>, orgId = this.orgId): Promise<AuditEntry> {
    await this.ensureReady();
    const full: AuditEntry = {
      id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    await this.pool.query(
      `INSERT INTO audit_logs (id, org_id, user_id, action, target, project, project_id, category, timestamp, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        full.id,
        orgId,
        full.userId,
        full.action,
        full.target,
        full.project,
        full.projectId,
        full.category,
        full.timestamp,
        full.details ?? null,
      ]
    );
    return full;
  }

  public async getAuditLogs(limit = 200, orgId = this.orgId): Promise<AuditEntry[]> {
    await this.ensureReady();
    const res = await this.pool.query<AuditRow>(
      'SELECT * FROM audit_logs WHERE org_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [orgId, limit]
    );
    return res.rows.map((r) => ({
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
    await this.ensureReady();
    const full: WorkspaceNotification = {
      id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      read: false,
      createdAt: new Date().toISOString(),
      ...input,
    };
    await this.pool.query(
      `INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, FALSE, $11)`,
      [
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
        full.createdAt,
      ]
    );
    return full;
  }

  public async getNotifications(limit = 150, orgId = this.orgId): Promise<WorkspaceNotification[]> {
    await this.ensureReady();
    const res = await this.pool.query<NotificationRow>(
      'SELECT * FROM notifications WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2',
      [orgId, limit]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      title: r.title,
      body: r.body,
      projectId: r.project_id ?? undefined,
      taskId: r.task_id ?? undefined,
      targetTab: (r.target_tab as ProjectTabId | null) ?? undefined,
      targetEntityId: r.target_entity_id ?? undefined,
      read: Boolean(r.read),
      createdAt: r.created_at,
    }));
  }

  public async markNotificationRead(id: string, userId: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('UPDATE notifications SET read = TRUE WHERE id = $1 AND user_id = $2', [
      id,
      userId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  public async markAllNotificationsRead(userId: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('UPDATE notifications SET read = TRUE WHERE user_id = $1', [userId]);
  }

  public async hasSentReminder(dedupeKey: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('SELECT dedupe_key FROM reminder_log WHERE dedupe_key = $1', [dedupeKey]);
    return (res.rowCount ?? 0) > 0;
  }

  public async markReminderSent(dedupeKey: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('INSERT INTO reminder_log (dedupe_key, sent_at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      dedupeKey,
      new Date().toISOString(),
    ]);
  }

  public async saveFileRecord(rec: StoredFileRecord, orgId = this.orgId): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO attachments (id, org_id, scope, project_id, task_id, filename, stored_path, mime_type, size, uploaded_by, uploaded_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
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
        rec.uploadedAt,
      ]
    );
  }

  public async getFileRecordById(id: string, orgId?: string): Promise<StoredFileRecord | null> {
    await this.ensureReady();
    const query = orgId
      ? 'SELECT * FROM attachments WHERE id = $1 AND org_id = $2'
      : 'SELECT * FROM attachments WHERE id = $1';
    const params = orgId ? [id, orgId] : [id];
    const res = await this.pool.query<{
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
    }>(query, params);
    const row = res.rows[0];
    if (!row) return null;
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

  public async deleteFileRecord(id: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('DELETE FROM attachments WHERE id = $1', [id]);
  }

  public async getSuperAdminOverview(
    blobStorageMode: 'local' | 'blob',
    defaultPublicRegistration: boolean
  ): Promise<SuperAdminOverview> {
    await this.ensureReady();
    const nowIso = new Date().toISOString();
    const [orgsRes, usersRes, sessRes, projRes, fileRes, auditRes, regSetting] = await Promise.all([
      this.pool.query<{ id: string; name: string; created_at: string }>(
        'SELECT id, name, created_at FROM organizations ORDER BY created_at DESC'
      ),
      this.pool.query<UserRow>('SELECT * FROM users ORDER BY created_at DESC, id ASC'),
      this.pool.query<{ user_id: string }>('SELECT user_id FROM sessions WHERE expires_at > $1', [nowIso]),
      this.pool.query<{ id: string; org_id: string; data_json: string; updated_at: string }>(
        'SELECT id, org_id, data_json, updated_at FROM projects'
      ),
      this.pool.query<{ org_id: string; size: number }>('SELECT org_id, size FROM attachments'),
      this.pool.query<AuditRow & { org_id: string }>(
        'SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100'
      ),
      this.getPlatformSetting('allow_public_registration'),
    ]);

    const orgNameById = new Map(orgsRes.rows.map((o) => [o.id, o.name]));
    const userById = new Map(usersRes.rows.map((u) => [u.id, u]));
    const sessionsByUser = new Map<string, number>();
    for (const s of sessRes.rows) {
      sessionsByUser.set(s.user_id, (sessionsByUser.get(s.user_id) || 0) + 1);
    }

    let totalTasks = 0;
    const projectsByOrg = new Map<string, { count: number; tasks: number; lastUpdated: string | null }>();
    for (const p of projRes.rows) {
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
    for (const f of fileRes.rows) {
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
    const users = usersRes.rows.map((r) => {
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
        isSuperAdmin: Boolean(r.is_super_admin),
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

    const organizations = orgsRes.rows.map((o) => {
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

    const recentActivity = auditRes.rows.map((a) => {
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
        totalUsers: usersRes.rows.length,
        activeUsers,
        invitedUsers,
        disabledUsers,
        totalOrganizations: orgsRes.rows.length,
        activeSessions: sessRes.rows.length,
        totalProjects: projRes.rows.length,
        totalTasks,
        totalFiles: fileRes.rows.length,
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
