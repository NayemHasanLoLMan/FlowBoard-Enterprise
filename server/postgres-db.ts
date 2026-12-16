import crypto from 'node:crypto';
import { attachDatabasePool } from '@vercel/functions';
import { Pool } from 'pg';
import { DEFAULT_NOTIFICATION_PREFS, SCHEMA_VERSION } from '../src/constants/rbac.js';
import { getInitialData } from '../src/data/seed.js';
import type {
  AuditEntry,
  NotificationPreferences,
  Project,
  ProjectTabId,
  RoleId,
  ThemeMode,
  User,
  WorkspaceNotification,
} from '../src/types/index.js';
import { generateSessionToken, hashPassword, hashSessionToken, SESSION_TTL_MS } from './auth.js';
import {
  type AdminBootstrapConfig,
  buildCleanProductionSeed,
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
      connectionString: options.connectionString,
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
    await this.pool.query(`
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
    `);

    const existingOrg = await this.pool.query<{ id: string }>('SELECT id FROM organizations WHERE id = $1', [
      this.orgId,
    ]);
    if (existingOrg.rowCount === 0) {
      await this.seedFresh();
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
        await client.query(
          `INSERT INTO users (
            id, org_id, name, email, password_hash, role, title, department, status,
            initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
          [
            u.id,
            this.orgId,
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
    };
  }

  public async getOrgMeta(): Promise<{ name: string; theme: ThemeMode; schemaVersion: number }> {
    await this.ensureReady();
    const res = await this.pool.query<{ name: string; theme: ThemeMode; schema_version: number }>(
      'SELECT name, theme, schema_version FROM organizations WHERE id = $1',
      [this.orgId]
    );
    const row = res.rows[0];
    return {
      name: row?.name ?? 'FlowBoard Enterprise',
      theme: row?.theme ?? 'light',
      schemaVersion: row?.schema_version ?? SCHEMA_VERSION,
    };
  }

  public async setTheme(theme: ThemeMode): Promise<void> {
    await this.ensureReady();
    await this.pool.query('UPDATE organizations SET theme = $1 WHERE id = $2', [theme, this.orgId]);
  }

  public async getUsers(): Promise<User[]> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE org_id = $1 ORDER BY id ASC', [this.orgId]);
    return res.rows.map((r) => this.mapUser(r));
  }

  public async getUserById(id: string): Promise<User | null> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE id = $1 AND org_id = $2', [id, this.orgId]);
    return res.rows[0] ? this.mapUser(res.rows[0]) : null;
  }

  public async getUserAuthByEmail(email: string): Promise<{ user: User; passwordHash: string } | null> {
    await this.ensureReady();
    const res = await this.pool.query<UserRow>('SELECT * FROM users WHERE email = $1 AND org_id = $2', [
      email.trim().toLowerCase(),
      this.orgId,
    ]);
    const row = res.rows[0];
    if (!row) return null;
    return { user: this.mapUser(row), passwordHash: row.password_hash };
  }

  public async createUser(input: {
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
    const id = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parts = input.name.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'US';
    const colors = ['bg-indigo-600', 'bg-emerald-600', 'bg-purple-600', 'bg-rose-600', 'bg-sky-600', 'bg-amber-600'];
    const color = colors[Math.floor(Math.random() * colors.length)];

    const isInvite = !input.password;
    const rawPassword = input.password || crypto.randomBytes(32).toString('base64url');
    const hash = hashPassword(rawPassword);
    const status: User['status'] = input.status ?? (isInvite ? 'invited' : 'active');

    await this.pool.query(
      `INSERT INTO users (
        id, org_id, name, email, password_hash, role, title, department, status,
        initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json, notification_prefs_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '[]', $14, $15)`,
      [
        id,
        this.orgId,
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
    const newHash = hashPassword(newPassword);
    await this.pool.query(
      "UPDATE users SET password_hash = $1, status = 'active' WHERE id = $2 AND org_id = $3",
      [newHash, row.user_id, this.orgId]
    );
    await this.pool.query('DELETE FROM user_invites WHERE token_hash = $1', [tokenHash]);
    return this.getUserById(row.user_id);
  }

  public async setUserPassword(userId: string, newPassword: string): Promise<boolean> {
    await this.ensureReady();
    const newHash = hashPassword(newPassword);
    const res = await this.pool.query('UPDATE users SET password_hash = $1 WHERE id = $2 AND org_id = $3', [
      newHash,
      userId,
      this.orgId,
    ]);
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
      hourlyRate: patch.hourlyRate !== undefined ? (patch.hourlyRate ?? 0) : existing.hourlyRate,
      ptoDates: patch.ptoDates ?? existing.ptoDates,
      projectIds: patch.projectIds ?? existing.projectIds,
      notificationPrefs: patch.notificationPrefs ?? existing.notificationPrefs,
    };

    await this.pool.query(
      `UPDATE users
       SET name = $1, role = $2, title = $3, department = $4, status = $5,
           hourly_rate = $6, weekly_capacity = $7, pto_dates_json = $8, project_ids_json = $9, notification_prefs_json = $10
       WHERE id = $11 AND org_id = $12`,
      [
        merged.name,
        merged.role,
        merged.title,
        merged.department,
        merged.status,
        merged.hourlyRate ?? 0,
        merged.weeklyCapacity,
        JSON.stringify(merged.ptoDates),
        JSON.stringify(merged.projectIds),
        JSON.stringify(merged.notificationPrefs),
        id,
        this.orgId,
      ]
    );

    if (merged.status === 'disabled') {
      await this.revokeAllSessionsForUser(id);
    }

    return this.getUserById(id);
  }

  public async deleteUser(id: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM users WHERE id = $1 AND org_id = $2', [id, this.orgId]);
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
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    await this.pool.query(
      `INSERT INTO sessions (id, token_hash, user_id, expires_at, ip_address, user_agent, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, tokenHash, userId, expires.toISOString(), ipAddress, userAgent.slice(0, 200), now.toISOString()]
    );

    return {
      token,
      session: {
        id,
        userId,
        expiresAt: expires.toISOString(),
        ipAddress,
        userAgent: userAgent.slice(0, 200),
        createdAt: now.toISOString(),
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
    if (!user || user.status === 'disabled') return null;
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

  public async getProjects(): Promise<Project[]> {
    await this.ensureReady();
    const res = await this.pool.query<ProjectRow>(
      'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE org_id = $1 ORDER BY position ASC, id ASC',
      [this.orgId]
    );
    return res.rows.map((r) => this.mapProject(r));
  }

  public async getProjectById(projectId: string): Promise<Project | null> {
    await this.ensureReady();
    const res = await this.pool.query<ProjectRow>(
      'SELECT id, org_id, revision, updated_at, webhook_secret, data_json FROM projects WHERE id = $1 AND org_id = $2',
      [projectId, this.orgId]
    );
    return res.rows[0] ? this.mapProject(res.rows[0]) : null;
  }

  public async getProjectWebhookSecret(projectId: string): Promise<string> {
    await this.ensureReady();
    const res = await this.pool.query<{ webhook_secret: string }>(
      'SELECT webhook_secret FROM projects WHERE id = $1 AND org_id = $2',
      [projectId, this.orgId]
    );
    return res.rows[0]?.webhook_secret || '';
  }

  public async setProjectWebhookSecret(projectId: string, secret: string): Promise<void> {
    await this.ensureReady();
    await this.pool.query('UPDATE projects SET webhook_secret = $1 WHERE id = $2 AND org_id = $3', [
      secret.trim(),
      projectId,
      this.orgId,
    ]);
  }

  public async saveProject(project: Project, expectedRevision?: number): Promise<Project> {
    await this.ensureReady();
    const now = new Date().toISOString();
    const existingRes = await this.pool.query<{ revision: number; webhook_secret: string }>(
      'SELECT revision, webhook_secret FROM projects WHERE id = $1 AND org_id = $2',
      [project.id, this.orgId]
    );
    const existing = existingRes.rows[0];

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
        [toStore.key, toStore.name, nextRevision, JSON.stringify(toStore), now, toStore.id, this.orgId, currentRev]
      );
      if ((upd.rowCount ?? 0) === 0) {
        throw new OptimisticLockError(currentRev + 1);
      }
      return toStore;
    }

    const cntRes = await this.pool.query<{ cnt: string }>(
      'SELECT COUNT(*)::text as cnt FROM projects WHERE org_id = $1',
      [this.orgId]
    );
    const position = Number(cntRes.rows[0]?.cnt ?? 0);
    const toStore: Project = { ...project, revision: 1, updatedAt: now };
    await this.pool.query(
      `INSERT INTO projects (id, org_id, key, name, position, revision, webhook_secret, data_json, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, '', $6, $7)`,
      [toStore.id, this.orgId, toStore.key, toStore.name, position, JSON.stringify(toStore), now]
    );
    return toStore;
  }

  public async deleteProject(projectId: string): Promise<boolean> {
    await this.ensureReady();
    const res = await this.pool.query('DELETE FROM projects WHERE id = $1 AND org_id = $2', [projectId, this.orgId]);
    return (res.rowCount ?? 0) > 0;
  }

  public async appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>): Promise<AuditEntry> {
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
        this.orgId,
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

  public async getAuditLogs(limit = 200): Promise<AuditEntry[]> {
    await this.ensureReady();
    const res = await this.pool.query<AuditRow>(
      'SELECT * FROM audit_logs WHERE org_id = $1 ORDER BY timestamp DESC LIMIT $2',
      [this.orgId, limit]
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
    input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>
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
        this.orgId,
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

  public async getNotifications(limit = 150): Promise<WorkspaceNotification[]> {
    await this.ensureReady();
    const res = await this.pool.query<NotificationRow>(
      'SELECT * FROM notifications WHERE org_id = $1 ORDER BY created_at DESC LIMIT $2',
      [this.orgId, limit]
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

  public async saveFileRecord(rec: StoredFileRecord): Promise<void> {
    await this.ensureReady();
    await this.pool.query(
      `INSERT INTO attachments (id, org_id, scope, project_id, task_id, filename, stored_path, mime_type, size, uploaded_by, uploaded_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        rec.id,
        this.orgId,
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

  public async getFileRecordById(id: string): Promise<StoredFileRecord | null> {
    await this.ensureReady();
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
    }>('SELECT * FROM attachments WHERE id = $1 AND org_id = $2', [id, this.orgId]);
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
    await this.pool.query('DELETE FROM attachments WHERE id = $1 AND org_id = $2', [id, this.orgId]);
  }
}
