import crypto from 'node:crypto';
import { attachDatabasePool } from '@vercel/functions';
import { Pool, type PoolClient } from 'pg';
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

const USER_COLS_U =
  'u.id, u.org_id, u.is_super_admin, u.name, u.email, u.role, u.title, u.department, u.status, u.initials, u.color, u.hourly_rate, u.weekly_capacity, u.pto_dates_json, u.project_ids_json, u.notification_prefs_json, u.created_at, u.last_login_at, u.login_count, u.totp_enabled';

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
    this.pool.on('error', (err) => {
      console.error('[pg] idle client error:', err);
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
    // Fast-path: skip advisory lock and DDL when another instance has already applied DDL_VERSION
    try {
      const fast = await this.pool.query<{ value: string }>(
        "SELECT value FROM platform_settings WHERE key = 'ddl_version'"
      );
      if (fast.rows[0]?.value === DDL_VERSION) {
        return;
      }
    } catch {
      // Fresh database before platform_settings exists; proceed into locked migration
    }

    // Use transaction-scoped pg_advisory_xact_lock so serialization works under Neon PgBouncer transaction pooling
    const client = await this.pool.connect();
    let released = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [SCHEMA_LOCK_KEY]);

      // Re-check inside lock in case a concurrent cold start finished while we waited
      const hasSettings = await client.query<{ reg: string | null }>(
        "SELECT to_regclass('public.platform_settings')::text AS reg"
      );
      if (hasSettings.rows[0]?.reg) {
        const ver = await client.query<{ value: string }>(
          "SELECT value FROM platform_settings WHERE key = 'ddl_version'"
        );
        if (ver.rows[0]?.value === DDL_VERSION) {
          await client.query('COMMIT');
          return;
        }
      }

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

      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TEXT NOT NULL DEFAULT '';
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_recovery_json TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS notification_prefs_json TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS revision INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS webhook_secret TEXT NOT NULL DEFAULT '';
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS portal_token_hash TEXT;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS portal_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE projects ADD COLUMN IF NOT EXISTS portal_expires_at TEXT;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_tab TEXT;
      ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_entity_id TEXT;
      ALTER TABLE attachments ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'task';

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

      const existingOrg = await client.query<{ id: string }>('SELECT id FROM organizations WHERE id = $1', [
        this.orgId,
      ]);
      const wasFresh = existingOrg.rowCount === 0;
      if (wasFresh) {
        await this.seedFreshWithClient(client);
      } else {
        const portalRows = await client.query<{ id: string; data_json: string }>(
          "SELECT id, data_json FROM projects WHERE portal_token_hash IS NULL AND data_json LIKE '%\"portal\"%'"
        );
        for (const pr of portalRows.rows) {
          try {
            const parsed = JSON.parse(pr.data_json) as Project;
            const cols = extractPortalColumns(parsed);
            if (cols.portalTokenHash) {
              await client.query(
                'UPDATE projects SET portal_token_hash = $1, portal_enabled = $2, portal_expires_at = $3 WHERE id = $4',
                [cols.portalTokenHash, cols.portalEnabled, cols.portalExpiresAt, pr.id]
              );
            }
          } catch {
            // ignore malformed legacy row
          }
        }
      }

      const now = new Date().toISOString();
      await client.query("UPDATE users SET created_at = $1 WHERE created_at = '' OR created_at IS NULL", [now]);
      // Only promote ADMIN_EMAIL inside the primary org on fresh bootstrap
      if (wasFresh) {
        const ownerEmail = (this.adminConfig.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
        if (ownerEmail) {
          await client.query('UPDATE users SET is_super_admin = TRUE WHERE LOWER(email) = $1 AND org_id = $2', [
            ownerEmail,
            this.orgId,
          ]);
        }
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

      await client.query(
        `INSERT INTO platform_settings (key, value, updated_at) VALUES ('ddl_version', $1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
        [DDL_VERSION, now]
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release(err instanceof Error ? err : new Error(String(err)));
      released = true;
      throw err;
    } finally {
      if (!released) client.release();
    }
  }

  private async seedFreshWithClient(client: PoolClient, preserveTheme?: ThemeMode): Promise<void> {
    const now = new Date().toISOString();
    const initial =
      this.seedMode === 'clean'
        ? buildCleanProductionSeed(this.adminConfig)
        : { ...getInitialData(), adminPassword: DEFAULT_SEED_PASSWORD };
    const theme = preserveTheme ?? initial.theme;
    const defaultHash = hashPassword(initial.adminPassword);

    await client.query('DELETE FROM totp_challenges');
    await client.query('DELETE FROM api_tokens');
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
      const portal = extractPortalColumns(p);
      await client.query(
        `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, portal_token_hash, portal_enabled, portal_expires_at, data_json, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, '', $7, $8, $9, $10, $11)`,
        [p.id, this.orgId, p.key, p.name, idx, p.revision || 1, portal.portalTokenHash, portal.portalEnabled, portal.portalExpiresAt, JSON.stringify(p), now]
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
  }

  public async seedFresh(preserveTheme?: ThemeMode): Promise<void> {
    const client = await this.pool.connect();
    let released = false;
    try {
      await client.query('BEGIN');
      await this.seedFreshWithClient(client, preserveTheme);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release(err instanceof Error ? err : new Error(String(err)));
      released = true;
      throw err;
    } finally {
      if (!released) client.release();
    }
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
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }

    const user = (await this.getUserById(userId))!;
    return { orgId, user, project: starterProject };
  }

  public async getUsers(orgId = this.orgId): Promise<User[]> {
    await this.ensureReady();
    const res = await this.pool.query<SharedUserRow>(`SELECT ${USER_COLS_U} FROM users u WHERE u.org_id = $1 ORDER BY u.id ASC`, [orgId]);
    return res.rows.map((r) => mapUserRow(r));
  }

  public async getUserById(id: string): Promise<User | null> {
    await this.ensureReady();
    const res = await this.pool.query<SharedUserRow>(`SELECT ${USER_COLS_U} FROM users u WHERE u.id = $1`, [id]);
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  public async getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null> {
    await this.ensureReady();
    const res = await this.pool.query<SharedUserRow & { password_hash: string }>(
      `SELECT ${USER_COLS_U}, u.password_hash FROM users u WHERE LOWER(u.email) = $1`,
      [email.trim().toLowerCase()]
    );
    const row = res.rows[0];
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
    const newHash = hashPassword(newPassword);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const delRes = await client.query<{ user_id: string; expires_at: string }>(
        'DELETE FROM user_invites WHERE token_hash = $1 RETURNING user_id, expires_at',
        [tokenHash]
      );
      const row = delRes.rows[0];
      if (!row || isExpiredIso(row.expires_at, true)) {
        await client.query('COMMIT');
        return null;
      }
      const updRes = await client.query<SharedUserRow>(
        `UPDATE users SET password_hash = $1, status = 'active' WHERE id = $2 AND status <> 'disabled' RETURNING *`,
        [newHash, row.user_id]
      );
      const updated = updRes.rows[0];
      if (!updated) {
        await client.query('COMMIT');
        return null;
      }
      await client.query('DELETE FROM sessions WHERE user_id = $1', [row.user_id]);
      await client.query('DELETE FROM api_tokens WHERE user_id = $1', [row.user_id]);
      await client.query('DELETE FROM totp_challenges WHERE user_id = $1', [row.user_id]);
      await client.query('COMMIT');
      return mapUserRow(updated);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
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
    await this.ensureReady();
    const sets: string[] = [];
    const values: unknown[] = [];
    const push = (col: string, val: unknown) => {
      values.push(val);
      sets.push(`${col} = $${values.length}`);
    };
    if (patch.name !== undefined) push('name', patch.name);
    if (patch.role !== undefined) push('role', patch.role);
    if (patch.isSuperAdmin !== undefined) push('is_super_admin', Boolean(patch.isSuperAdmin));
    if (patch.title !== undefined) push('title', patch.title);
    if (patch.department !== undefined) push('department', patch.department);
    if (patch.status !== undefined) push('status', patch.status);
    if (patch.hourlyRate !== undefined) push('hourly_rate', patch.hourlyRate ?? 0);
    if (patch.weeklyCapacity !== undefined) push('weekly_capacity', patch.weeklyCapacity);
    if (patch.ptoDates !== undefined) push('pto_dates_json', JSON.stringify(patch.ptoDates));
    if (patch.projectIds !== undefined) push('project_ids_json', JSON.stringify(patch.projectIds));
    if (patch.notificationPrefs !== undefined) push('notification_prefs_json', JSON.stringify(patch.notificationPrefs));

    if (sets.length > 0) {
      values.push(id);
      const upd = await this.pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${values.length}`, values);
      if ((upd.rowCount ?? 0) === 0) return null;
    }

    if (patch.status === 'disabled') {
      await Promise.all([
        this.revokeAllSessionsForUser(id),
        this.pool.query('DELETE FROM user_invites WHERE user_id = $1', [id]),
        this.pool.query('DELETE FROM api_tokens WHERE user_id = $1', [id]),
        this.pool.query('DELETE FROM totp_challenges WHERE user_id = $1', [id]),
      ]);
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
    const res = await this.pool.query<SharedUserRow & { _sess_id: string; _sess_expires_at: string }>(
      `SELECT s.id AS _sess_id, s.expires_at AS _sess_expires_at, ${USER_COLS_U}
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (isExpiredIso(row._sess_expires_at, true)) {
      await this.pool.query('DELETE FROM sessions WHERE id = $1', [row._sess_id]);
      return null;
    }
    const user = mapUserRow(row);
    if (user.status !== 'active') return null;
    return { user, sessionId: row._sess_id };
  }

  public async listSessionsForUser(userId: string): Promise<StoredSession[]> {
    await this.ensureReady();
    const nowIso = new Date().toISOString();
    const res = await this.pool.query<{
      id: string;
      user_id: string;
      expires_at: string;
      ip_address: string;
      user_agent: string;
      created_at: string;
    }>(
      'SELECT id, user_id, expires_at, ip_address, user_agent, created_at FROM sessions WHERE user_id = $1 AND expires_at > $2 ORDER BY created_at DESC',
      [userId, nowIso]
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
    const nowIso = new Date().toISOString();
    const res = await this.pool.query<{
      id: string;
      name: string;
      prefix: string;
      created_at: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>(
      'SELECT id, name, prefix, created_at, last_used_at, expires_at FROM api_tokens WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > $2) ORDER BY created_at DESC',
      [userId, nowIso]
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

  public async revokeAllApiTokensForUser(userId: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('DELETE FROM api_tokens WHERE user_id = $1', [userId]);
  }

  public async getUserByApiToken(rawToken: string): Promise<{ user: User; tokenId: string } | null> {
    await this.ensureReady();
    if (!rawToken.startsWith('fb_pat_')) return null;
    const tokenHash = hashSessionToken(rawToken);
    const res = await this.pool.query<
      SharedUserRow & { _tok_id: string; _tok_expires_at: string | null; _tok_last_used_at: string | null }
    >(
      `SELECT t.id AS _tok_id, t.expires_at AS _tok_expires_at, t.last_used_at AS _tok_last_used_at, ${USER_COLS_U}
       FROM api_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = $1`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (isExpiredIso(row._tok_expires_at, false)) {
      await this.pool.query('DELETE FROM api_tokens WHERE id = $1', [row._tok_id]);
      return null;
    }
    const user = mapUserRow(row);
    if (user.status !== 'active') return null;
    const lastMs = row._tok_last_used_at ? Date.parse(row._tok_last_used_at) : 0;
    if (!lastMs || Date.now() - lastMs >= 5 * 60_000) {
      await this.pool.query('UPDATE api_tokens SET last_used_at = $1 WHERE id = $2', [
        new Date().toISOString(),
        row._tok_id,
      ]);
    }
    return { user, tokenId: row._tok_id };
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
    return { enabled: Boolean(row.totp_enabled), secret: decryptSecret(row.totp_secret), recoveryHashes };
  }

  public async setUserTotp(
    userId: string,
    config: { enabled: boolean; secret: string; recoveryHashes: string[]; lastStep?: number }
  ): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      'UPDATE users SET totp_enabled = $1, totp_secret = $2, totp_recovery_json = $3, totp_last_step = $4 WHERE id = $5',
      [
        config.enabled,
        config.enabled ? encryptSecret(config.secret) : null,
        JSON.stringify(config.enabled ? config.recoveryHashes : []),
        config.enabled ? (config.lastStep ?? 0) : 0,
        userId,
      ]
    );
  }

  public async setUserTotpLastStep(userId: string, step: number): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query(
      'UPDATE users SET totp_last_step = $1 WHERE id = $2 AND totp_enabled = TRUE AND COALESCE(totp_last_step, 0) < $1',
      [step, userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  public async consumeRecoveryCodeHash(userId: string, codeHash: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query<{ totp_enabled: boolean | null; totp_recovery_json: string | null }>(
      'SELECT totp_enabled, totp_recovery_json FROM users WHERE id = $1',
      [userId]
    );
    const row = res.rows[0];
    if (!row || !row.totp_enabled || !row.totp_recovery_json) return false;
    let hashes: string[] = [];
    try {
      const parsed = JSON.parse(row.totp_recovery_json);
      if (Array.isArray(parsed)) hashes = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      return false;
    }
    if (!hashes.includes(codeHash)) return false;
    const remaining = hashes.filter((h) => h !== codeHash);
    const upd = await this.pool.query(
      'UPDATE users SET totp_recovery_json = $1 WHERE id = $2 AND totp_enabled = TRUE AND totp_recovery_json = $3',
      [JSON.stringify(remaining), userId, row.totp_recovery_json]
    );
    return (upd.rowCount ?? 0) > 0;
  }

  public async createTotpChallenge(input: {
    tokenHash: string;
    userId: string;
    kind: 'login' | 'setup';
    passwordHashPrefix: string;
    payloadJson?: string;
    ttlMs: number;
  }): Promise<void> {
    await this.ensureReady();
    const now = new Date();
    const expires = new Date(now.getTime() + input.ttlMs);
    if (input.kind === 'setup') {
      await this.pool.query("DELETE FROM totp_challenges WHERE user_id = $1 AND kind = 'setup'", [input.userId]);
    }
    await this.pool.query(
      `INSERT INTO totp_challenges (token_hash, user_id, kind, password_hash_prefix, payload_json, attempts, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7)`,
      [input.tokenHash, input.userId, input.kind, input.passwordHashPrefix, input.payloadJson ?? null, expires.toISOString(), now.toISOString()]
    );
  }

  public async getTotpChallenge(tokenHash: string): Promise<TotpChallengeRecord | null> {
    await this.ensureReady();
    const res = await this.pool.query<{
      token_hash: string;
      user_id: string;
      kind: 'login' | 'setup';
      password_hash_prefix: string;
      payload_json: string | null;
      attempts: number;
      expires_at: string;
    }>(
      'SELECT token_hash, user_id, kind, password_hash_prefix, payload_json, attempts, expires_at FROM totp_challenges WHERE token_hash = $1',
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row) return null;
    if (isExpiredIso(row.expires_at, true) || Number(row.attempts) >= 5) {
      await this.pool.query('DELETE FROM totp_challenges WHERE token_hash = $1', [tokenHash]);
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
    await this.ensureReady();
    const res = await this.pool.query<{ attempts: number }>(
      'UPDATE totp_challenges SET attempts = attempts + 1 WHERE token_hash = $1 RETURNING attempts',
      [tokenHash]
    );
    const attempts = Number(res.rows[0]?.attempts ?? 5);
    if (attempts >= 5) {
      await this.pool.query('DELETE FROM totp_challenges WHERE token_hash = $1', [tokenHash]);
    }
    return attempts;
  }

  public async deleteTotpChallenge(tokenHash: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM totp_challenges WHERE token_hash = $1', [tokenHash]);
    return (res.rowCount ?? 0) > 0;
  }

  public async getProjects(orgId = this.orgId): Promise<Project[]> {
    await this.ensureReady();
    const res = await this.pool.query<SharedProjectRow>(
      'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE org_id = $1 ORDER BY position ASC, id ASC',
      [orgId]
    );
    return res.rows.map((r) => mapProjectRow(r));
  }

  public async getProjectById(projectId: string, orgId?: string): Promise<Project | null> {
    await this.ensureReady();
    const res = orgId
      ? await this.pool.query<SharedProjectRow>(
          'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1 AND org_id = $2',
          [projectId, orgId]
        )
      : await this.pool.query<SharedProjectRow>(
          'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1',
          [projectId]
        );
    return res.rows[0] ? mapProjectRow(res.rows[0]) : null;
  }

  public async getProjectWithOrgById(projectId: string): Promise<{ orgId: string; project: Project } | null> {
    await this.ensureReady();
    const res = await this.pool.query<SharedProjectRow>(
      'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1',
      [projectId]
    );
    return res.rows[0] ? { orgId: res.rows[0].org_id, project: mapProjectRow(res.rows[0]) } : null;
  }

  public async getProjectByPortalToken(token: string): Promise<{ orgId: string; orgName: string; project: Project } | null> {
    await this.ensureReady();
    const clean = token.trim();
    if (!clean || clean.length < 16) return null;
    const tokenHash = hashSessionToken(clean);
    const res = await this.pool.query<SharedProjectRow & { org_name: string; portal_expires_at: string | null }>(
      `SELECT p.id, p.org_id, p.revision, p.updated_at, p.webhook_secret, p.data_json, p.portal_expires_at, o.name AS org_name
       FROM projects p
       JOIN organizations o ON o.id = p.org_id
       WHERE p.portal_token_hash = $1 AND p.portal_enabled = TRUE`,
      [tokenHash]
    );
    const row = res.rows[0];
    if (!row || isExpiredIso(row.portal_expires_at, false)) return null;
    const project = mapProjectRow(row);
    const portal = project.portal;
    if (!portal?.enabled || !portal.token || isExpiredIso(portal.expiresAt, false)) return null;
    if (!safeEqual(portal.token, clean)) return null;
    return { orgId: row.org_id, orgName: row.org_name, project };
  }

  public async getProjectWebhookSecret(projectId: string): Promise<string> {
    await this.ensureReady();
    const res = await this.pool.query<{ webhook_secret: string }>(
      'SELECT webhook_secret FROM projects WHERE id = $1',
      [projectId]
    );
    return decryptSecret(res.rows[0]?.webhook_secret);
  }

  public async setProjectWebhookSecret(projectId: string, secret: string): Promise<void> {
    await this.ensureReady();
    const trimmed = secret.trim();
    await this.pool.query('UPDATE projects SET webhook_secret = $1 WHERE id = $2', [
      trimmed ? encryptSecret(trimmed) : '',
      projectId,
    ]);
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
      const portal = extractPortalColumns(toStore);
      const upd = await this.pool.query(
        `UPDATE projects
         SET key = $1, name = $2, revision = $3, portal_token_hash = $4, portal_enabled = $5, portal_expires_at = $6, data_json = $7, updated_at = $8
         WHERE id = $9 AND org_id = $10 AND revision = $11`,
        [
          toStore.key,
          toStore.name,
          nextRevision,
          portal.portalTokenHash,
          portal.portalEnabled,
          portal.portalExpiresAt,
          JSON.stringify(toStore),
          now,
          toStore.id,
          targetOrgId,
          currentRev,
        ]
      );
      if ((upd.rowCount ?? 0) === 0) {
        const fresh = await this.pool.query<{ revision: number }>(
          'SELECT revision FROM projects WHERE id = $1 AND org_id = $2',
          [toStore.id, targetOrgId]
        );
        throw new OptimisticLockError(Number(fresh.rows[0]?.revision ?? 0));
      }
      return toStore;
    }

    if (expectedRevision !== undefined) {
      throw new OptimisticLockError(0);
    }

    const cntRes = await this.pool.query<{ cnt: string }>(
      'SELECT COUNT(*)::text as cnt FROM projects WHERE org_id = $1',
      [targetOrgId]
    );
    const position = Number(cntRes.rows[0]?.cnt ?? 0);
    const toStore: Project = { ...project, revision: 1, updatedAt: now };
    const portal = extractPortalColumns(toStore);
    await this.pool.query(
      `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, portal_token_hash, portal_enabled, portal_expires_at, data_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, '', $6, $7, $8, $9, $10)`,
      [
        toStore.id,
        targetOrgId,
        toStore.key,
        toStore.name,
        position,
        portal.portalTokenHash,
        portal.portalEnabled,
        portal.portalExpiresAt,
        JSON.stringify(toStore),
        now,
      ]
    );
    return toStore;
  }

  public async deleteProject(projectId: string, orgId = this.orgId): Promise<boolean> {
    await this.ensureReady();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('DELETE FROM projects WHERE id = $1 AND org_id = $2', [projectId, orgId]);
      if ((res.rowCount ?? 0) === 0) {
        await client.query('COMMIT');
        return false;
      }
      await client.query('DELETE FROM attachments WHERE project_id = $1 AND org_id = $2', [projectId, orgId]);
      const members = await client.query<{ id: string; project_ids_json: string }>(
        'SELECT id, project_ids_json FROM users WHERE org_id = $1',
        [orgId]
      );
      for (const m of members.rows) {
        try {
          const ids = JSON.parse(m.project_ids_json || '[]') as string[];
          if (ids.includes(projectId)) {
            await client.query('UPDATE users SET project_ids_json = $1 WHERE id = $2', [
              JSON.stringify(ids.filter((pid) => pid !== projectId)),
              m.id,
            ]);
          }
        } catch {
          // ignore malformed JSON
        }
      }
      await client.query('COMMIT');
      return true;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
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
    const res = await this.pool.query<SharedAuditRow>(
      'SELECT id, user_id, action, target, project, project_id, category, timestamp, details FROM audit_logs WHERE org_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [orgId, limit]
    );
    return res.rows.map((r) => mapAuditRow(r));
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

  public async getNotifications(limit = 150, orgId = this.orgId, userId?: string): Promise<WorkspaceNotification[]> {
    await this.ensureReady();
    const res = userId
      ? await this.pool.query<SharedNotificationRow>(
          'SELECT id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at FROM notifications WHERE org_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT $3',
          [orgId, userId, limit]
        )
      : await this.pool.query<SharedNotificationRow>(
          'SELECT id, user_id, type, title, body, project_id, task_id, target_tab, target_entity_id, read, created_at FROM notifications WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2',
          [orgId, limit]
        );
    return res.rows.map((r) => mapNotificationRow(r));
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

  public async claimReminder(dedupeKey: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query(
      'INSERT INTO reminder_log (dedupe_key, sent_at) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [dedupeKey, new Date().toISOString()]
    );
    return (res.rowCount ?? 0) > 0;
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
    const res = await this.pool.query<SharedFileRow>(query, params);
    return res.rows[0] ? mapFileRow(res.rows[0]) : null;
  }

  public async listFileRecordsByProject(projectId: string, orgId?: string): Promise<StoredFileRecord[]> {
    await this.ensureReady();
    const res = orgId
      ? await this.pool.query<SharedFileRow>('SELECT * FROM attachments WHERE project_id = $1 AND org_id = $2', [projectId, orgId])
      : await this.pool.query<SharedFileRow>('SELECT * FROM attachments WHERE project_id = $1', [projectId]);
    return res.rows.map((r) => mapFileRow(r));
  }

  public async listFileRecordsByOrg(orgId: string): Promise<StoredFileRecord[]> {
    await this.ensureReady();
    const res = await this.pool.query<SharedFileRow>('SELECT * FROM attachments WHERE org_id = $1', [orgId]);
    return res.rows.map((r) => mapFileRow(r));
  }

  public async listAllFileRecords(): Promise<StoredFileRecord[]> {
    await this.ensureReady();
    const res = await this.pool.query<SharedFileRow>('SELECT * FROM attachments');
    return res.rows.map((r) => mapFileRow(r));
  }

  public async deleteFileRecord(id: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('DELETE FROM attachments WHERE id = $1', [id]);
  }

  public async deleteFileRecordsByProject(projectId: string, orgId?: string): Promise<void> {
    await this.ensureReady();
    if (orgId) {
      await this.pool.query('DELETE FROM attachments WHERE project_id = $1 AND org_id = $2', [projectId, orgId]);
    } else {
      await this.pool.query('DELETE FROM attachments WHERE project_id = $1', [projectId]);
    }
  }

  public async getWorkspaceStamp(orgId: string, userId: string): Promise<string> {
    await this.ensureReady();
    const [orgRes, projRes, usersRes, auditRes, notifsRes] = await Promise.all([
      this.pool.query('SELECT name, theme, schema_version FROM organizations WHERE id = $1', [orgId]),
      this.pool.query(
        "SELECT COUNT(*)::text AS c, COALESCE(SUM(revision), 0)::text AS r, COALESCE(MAX(updated_at), '') AS u FROM projects WHERE org_id = $1",
        [orgId]
      ),
      this.pool.query(
        'SELECT id, name, role, status, title, department, hourly_rate, totp_enabled, project_ids_json, notification_prefs_json, last_login_at, login_count FROM users WHERE org_id = $1 ORDER BY id ASC',
        [orgId]
      ),
      this.pool.query(
        "SELECT COUNT(*)::text AS c, COALESCE(MAX(timestamp), '') AS t FROM audit_logs WHERE org_id = $1",
        [orgId]
      ),
      this.pool.query(
        "SELECT COUNT(*)::text AS c, COALESCE(SUM(CASE WHEN read = FALSE THEN 1 ELSE 0 END), 0)::text AS u, COALESCE(MAX(created_at), '') AS t FROM notifications WHERE org_id = $1 AND user_id = $2",
        [orgId, userId]
      ),
    ]);
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          org: orgRes.rows[0],
          proj: projRes.rows[0],
          users: usersRes.rows,
          audit: auditRes.rows[0],
          notifs: notifsRes.rows[0],
        })
      )
      .digest('base64url');
  }

  public async pruneExpired(): Promise<void> {
    await this.ensureReady();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const rateCutoff = nowMs - 24 * 3_600_000;
    const reminderCutoff = new Date(nowMs - 30 * 86_400_000).toISOString();
    const notifCutoff = new Date(nowMs - 90 * 86_400_000).toISOString();
    await Promise.all([
      this.pool.query('DELETE FROM sessions WHERE expires_at <= $1', [nowIso]),
      this.pool.query('DELETE FROM user_invites WHERE expires_at <= $1', [nowIso]),
      this.pool.query('DELETE FROM totp_challenges WHERE expires_at <= $1', [nowIso]),
      this.pool.query('DELETE FROM api_tokens WHERE expires_at IS NOT NULL AND expires_at <= $1', [nowIso]),
      this.pool.query('DELETE FROM rate_limits WHERE window_start < $1', [rateCutoff]),
      this.pool.query('DELETE FROM reminder_log WHERE sent_at < $1', [reminderCutoff]),
      this.pool.query('DELETE FROM notifications WHERE read = TRUE AND created_at < $1', [notifCutoff]),
    ]);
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
      this.pool.query<Parameters<typeof assembleSuperAdminOverview>[0]['userRows'][number]>(
        `SELECT ${SUPER_ADMIN_USER_COLS} FROM users ORDER BY created_at DESC, id ASC`
      ),
      this.pool.query<{ user_id: string; cnt: string }>(
        'SELECT user_id, COUNT(*)::text AS cnt FROM sessions WHERE expires_at > $1 GROUP BY user_id',
        [nowIso]
      ),
      this.pool.query<{ org_id: string; project_count: string; task_count: string; last_updated: string | null }>(
        `SELECT org_id, COUNT(*)::text AS project_count,
                COALESCE(SUM(CASE WHEN jsonb_typeof((data_json::jsonb)->'tasks') = 'array' THEN jsonb_array_length((data_json::jsonb)->'tasks') ELSE 0 END), 0)::text AS task_count,
                MAX(updated_at) AS last_updated
         FROM projects GROUP BY org_id`
      ),
      this.pool.query<{ org_id: string; file_count: string; total_bytes: string }>(
        'SELECT org_id, COUNT(*)::text AS file_count, COALESCE(SUM(size), 0)::text AS total_bytes FROM attachments GROUP BY org_id'
      ),
      this.pool.query<SharedAuditRow & { org_id: string }>(
        'SELECT id, org_id, user_id, action, target, project, project_id, category, timestamp, details FROM audit_logs ORDER BY timestamp DESC LIMIT 100'
      ),
      this.getPlatformSetting('allow_public_registration'),
    ]);

    return assembleSuperAdminOverview({
      storageEngine: this.storageEngine,
      blobStorageMode,
      allowPublicRegistration: regSetting !== null ? regSetting === 'true' : defaultPublicRegistration,
      orgs: orgsRes.rows,
      userRows: usersRes.rows,
      sessionCounts: sessRes.rows,
      projectStats: projRes.rows,
      fileStats: fileRes.rows,
      auditRows: auditRes.rows,
    });
  }
}
