import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION } from '../src/constants/rbac';
import { getInitialData } from '../src/data/seed';
import type {
  AuditEntry,
  Project,
  RoleId,
  ThemeMode,
  User,
  WorkspaceNotification,
} from '../src/types';
import { generateSessionToken, hashPassword, hashSessionToken, SESSION_TTL_MS } from './auth';

export const DEFAULT_SEED_PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'FlowBoard2026!';

export interface StoredSession {
  id: string;
  userId: string;
  expiresAt: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export interface StoredAttachment {
  id: string;
  projectId: string;
  taskId: string;
  filename: string;
  storedPath: string;
  mimeType: string;
  size: number;
  uploadedBy: string;
  uploadedAt: string;
}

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
}

interface ProjectRow {
  id: string;
  org_id: string;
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
  read: number;
  created_at: string;
}

export class FlowBoardDB {
  private db: DatabaseSync;
  public readonly orgId = 'org_default';

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
    this.ensureSeeded();
  }

  close(): void {
    this.db.close();
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        theme TEXT NOT NULL DEFAULT 'light',
        schema_version INTEGER NOT NULL DEFAULT 4,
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
        project_ids_json TEXT NOT NULL DEFAULT '[]'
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
        read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        project_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        uploaded_by TEXT NOT NULL,
        uploaded_at TEXT NOT NULL
      );
    `);
  }

  private ensureSeeded(): void {
    const row = this.db.prepare('SELECT id FROM organizations WHERE id = ?').get(this.orgId);
    if (!row) {
      this.seedFresh();
    }
  }

  public seedFresh(preserveTheme?: ThemeMode): void {
    const initial = getInitialData();
    const theme = preserveTheme ?? initial.theme;
    const now = new Date().toISOString();
    const defaultHash = hashPassword(DEFAULT_SEED_PASSWORD);

    this.db.exec('BEGIN IMMEDIATE');
    try {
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
          id, org_id, name, email, password_hash, role, title, department, status,
          initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const u of initial.users) {
        insertUser.run(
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
          JSON.stringify(u.projectIds || [])
        );
      }

      const insertProj = this.db.prepare(`
        INSERT INTO projects (id, org_id, key, name, position, data_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      initial.projects.forEach((p, idx) => {
        insertProj.run(p.id, this.orgId, p.key, p.name, idx, JSON.stringify(p), now);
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
        INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      hourlyRate: row.hourly_rate,
      weeklyCapacity: row.weekly_capacity,
      ptoDates: JSON.parse(row.pto_dates_json || '[]'),
      projectIds: JSON.parse(row.project_ids_json || '[]'),
    };
  }

  public getOrgMeta(): { name: string; theme: ThemeMode; schemaVersion: number } {
    const row = this.db
      .prepare('SELECT name, theme, schema_version FROM organizations WHERE id = ?')
      .get(this.orgId) as { name: string; theme: ThemeMode; schema_version: number } | undefined;
    return {
      name: row?.name ?? 'FlowBoard Corp',
      theme: row?.theme ?? 'light',
      schemaVersion: row?.schema_version ?? SCHEMA_VERSION,
    };
  }

  public setTheme(theme: ThemeMode): void {
    this.db.prepare('UPDATE organizations SET theme = ? WHERE id = ?').run(theme, this.orgId);
  }

  public getUsers(): User[] {
    const rows = this.db
      .prepare('SELECT * FROM users WHERE org_id = ? ORDER BY id ASC')
      .all(this.orgId) as unknown as UserRow[];
    return rows.map((r) => this.mapUser(r));
  }

  public getUserById(id: string): User | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE id = ? AND org_id = ?')
      .get(id, this.orgId) as unknown as UserRow | undefined;
    return row ? this.mapUser(row) : null;
  }

  public getUserAuthByEmail(email: string): { user: User; passwordHash: string } | null {
    const row = this.db
      .prepare('SELECT * FROM users WHERE email = ? AND org_id = ?')
      .get(email.trim().toLowerCase(), this.orgId) as unknown as UserRow | undefined;
    if (!row) return null;
    return { user: this.mapUser(row), passwordHash: row.password_hash };
  }

  public createUser(input: {
    name: string;
    email: string;
    password: string;
    role: RoleId;
    title: string;
    department?: string;
    hourlyRate?: number;
    weeklyCapacity?: number;
    projectIds?: string[];
  }): User {
    const id = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parts = input.name.trim().split(/\s+/);
    const initials = ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'US';
    const colors = ['bg-indigo-600', 'bg-emerald-600', 'bg-purple-600', 'bg-rose-600', 'bg-sky-600', 'bg-amber-600'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const hash = hashPassword(input.password);

    this.db
      .prepare(`
        INSERT INTO users (
          id, org_id, name, email, password_hash, role, title, department, status,
          initials, color, hourly_rate, weekly_capacity, pto_dates_json, project_ids_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, '[]', ?)
      `)
      .run(
        id,
        this.orgId,
        input.name.trim(),
        input.email.trim().toLowerCase(),
        hash,
        input.role,
        input.title.trim() || 'Team Member',
        input.department?.trim() || 'Engineering',
        initials,
        color,
        input.hourlyRate ?? 120,
        input.weeklyCapacity ?? 40,
        JSON.stringify(input.projectIds ?? [])
      );

    return this.getUserById(id)!;
  }

  public updateUser(
    id: string,
    patch: Partial<Pick<User, 'name' | 'role' | 'title' | 'department' | 'status' | 'hourlyRate' | 'weeklyCapacity' | 'ptoDates' | 'projectIds'>>
  ): User | null {
    const existing = this.getUserById(id);
    if (!existing) return null;

    const merged: User = {
      ...existing,
      ...patch,
      hourlyRate: patch.hourlyRate !== undefined ? (patch.hourlyRate ?? 0) : existing.hourlyRate,
      ptoDates: patch.ptoDates ?? existing.ptoDates,
      projectIds: patch.projectIds ?? existing.projectIds,
    };

    this.db
      .prepare(`
        UPDATE users
        SET name = ?, role = ?, title = ?, department = ?, status = ?,
            hourly_rate = ?, weekly_capacity = ?, pto_dates_json = ?, project_ids_json = ?
        WHERE id = ? AND org_id = ?
      `)
      .run(
        merged.name,
        merged.role,
        merged.title,
        merged.department,
        merged.status,
        merged.hourlyRate ?? 0,
        merged.weeklyCapacity,
        JSON.stringify(merged.ptoDates),
        JSON.stringify(merged.projectIds),
        id,
        this.orgId
      );

    return this.getUserById(id);
  }

  public deleteUser(id: string): boolean {
    const info = this.db.prepare('DELETE FROM users WHERE id = ? AND org_id = ?').run(id, this.orgId);
    return Number(info.changes) > 0;
  }

  public createSession(userId: string, ipAddress: string, userAgent: string): { token: string; session: StoredSession } {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);

    this.db
      .prepare(`
        INSERT INTO sessions (id, token_hash, user_id, expires_at, ip_address, user_agent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(id, tokenHash, userId, expires.toISOString(), ipAddress, userAgent.slice(0, 200), now.toISOString());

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

  public getUserBySessionToken(token: string): { user: User; sessionId: string } | null {
    const tokenHash = hashSessionToken(token);
    const row = this.db
      .prepare('SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as { id: string; user_id: string; expires_at: string } | undefined;

    if (!row) return null;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      return null;
    }
    const user = this.getUserById(row.user_id);
    if (!user || user.status === 'disabled') return null;
    return { user, sessionId: row.id };
  }

  public listSessionsForUser(userId: string): StoredSession[] {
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

  public revokeSessionByToken(token: string): void {
    const tokenHash = hashSessionToken(token);
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  public revokeSessionById(sessionId: string, userId: string): boolean {
    const info = this.db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
    return Number(info.changes) > 0;
  }

  public getProjects(): Project[] {
    const rows = this.db
      .prepare('SELECT id, org_id, data_json FROM projects WHERE org_id = ? ORDER BY position ASC, id ASC')
      .all(this.orgId) as unknown as ProjectRow[];
    return rows.map((r) => JSON.parse(r.data_json) as Project);
  }

  public getProjectById(projectId: string): Project | null {
    const row = this.db
      .prepare('SELECT data_json FROM projects WHERE id = ? AND org_id = ?')
      .get(projectId, this.orgId) as { data_json: string } | undefined;
    return row ? (JSON.parse(row.data_json) as Project) : null;
  }

  public saveProject(project: Project): Project {
    const now = new Date().toISOString();
    const existing = this.db.prepare('SELECT id FROM projects WHERE id = ?').get(project.id);
    if (existing) {
      this.db
        .prepare('UPDATE projects SET key = ?, name = ?, data_json = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .run(project.key, project.name, JSON.stringify(project), now, project.id, this.orgId);
    } else {
      const countRow = this.db
        .prepare('SELECT COUNT(*) as cnt FROM projects WHERE org_id = ?')
        .get(this.orgId) as { cnt: number };
      this.db
        .prepare('INSERT INTO projects (id, org_id, key, name, position, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(project.id, this.orgId, project.key, project.name, countRow.cnt, JSON.stringify(project), now);
    }
    return project;
  }

  public deleteProject(projectId: string): boolean {
    const info = this.db.prepare('DELETE FROM projects WHERE id = ? AND org_id = ?').run(projectId, this.orgId);
    return Number(info.changes) > 0;
  }

  public appendAudit(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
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
        this.orgId,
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

  public getAuditLogs(limit = 200): AuditEntry[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs WHERE org_id = ? ORDER BY timestamp DESC LIMIT ?')
      .all(this.orgId, limit) as unknown as AuditRow[];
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

  public addNotification(input: Omit<WorkspaceNotification, 'id' | 'read' | 'createdAt'>): WorkspaceNotification {
    const full: WorkspaceNotification = {
      id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      read: false,
      createdAt: new Date().toISOString(),
      ...input,
    };
    this.db
      .prepare(`
        INSERT INTO notifications (id, org_id, user_id, type, title, body, project_id, task_id, read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(
        full.id,
        this.orgId,
        full.userId,
        full.type,
        full.title,
        full.body,
        full.projectId ?? null,
        full.taskId ?? null,
        full.createdAt
      );
    return full;
  }

  public getNotifications(limit = 100): WorkspaceNotification[] {
    const rows = this.db
      .prepare('SELECT * FROM notifications WHERE org_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(this.orgId, limit) as unknown as NotificationRow[];
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      title: r.title,
      body: r.body,
      projectId: r.project_id ?? undefined,
      taskId: r.task_id ?? undefined,
      read: r.read === 1,
      createdAt: r.created_at,
    }));
  }

  public markNotificationRead(id: string, userId: string): void {
    this.db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(id, userId);
  }

  public markAllNotificationsRead(userId: string): void {
    this.db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(userId);
  }

  public saveAttachment(att: StoredAttachment): void {
    this.db
      .prepare(`
        INSERT INTO attachments (id, org_id, project_id, task_id, filename, stored_path, mime_type, size, uploaded_by, uploaded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        att.id,
        this.orgId,
        att.projectId,
        att.taskId,
        att.filename,
        att.storedPath,
        att.mimeType,
        att.size,
        att.uploadedBy,
        att.uploadedAt
      );
  }

  public getAttachmentById(id: string): StoredAttachment | null {
    const row = this.db
      .prepare('SELECT * FROM attachments WHERE id = ? AND org_id = ?')
      .get(id, this.orgId) as
      | {
          id: string;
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
      projectId: row.project_id,
      taskId: row.task_id,
      filename: row.filename,
      storedPath: row.stored_path,
      mimeType: row.mime_type,
      size: row.size,
      uploadedBy: row.uploaded_by,
      uploadedAt: row.uploaded_at,
    };
  }
}
