import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { getPermissions } from '../src/constants/rbac';
import type { AuditEntry, Project, User, WorkspaceData, WorkspaceNotification } from '../src/types';

export const SESSION_COOKIE_NAME = 'flowboard_sid';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function setSessionCookie(res: Response, token: string): void {
  const isProd = process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE === 'true';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

export function userCanAccessProject(user: User, projectId: string): boolean {
  if (user.role === 'admin') return true;
  return (user.projectIds || []).includes(projectId);
}

/**
 * Strictly enforces RBAC and field-level security BEFORE any JSON leaves the server.
 * - Filters projects to only those the user is authorized to view
 * - Masks hourlyRate, totalBudget, and expenses when !perms.canViewBudget
 * - Strips repo metadata when !perms.canViewRepo
 * - Strips automations & run logs when !perms.canManageAutomations
 * - Scopes audit logs to accessible projects (and strips budget/internal events for viewers)
 */
export function sanitizeWorkspaceForUser(
  raw: {
    schemaVersion: number;
    organizationName: string;
    theme: 'light' | 'dark';
    users: User[];
    projects: Project[];
    auditLog: AuditEntry[];
    notifications: WorkspaceNotification[];
    onlineUserIds: string[];
    allowDemoLogin: boolean;
  },
  actor: User
): WorkspaceData {
  const perms = getPermissions(actor.role);

  const accessibleProjects = raw.projects.filter((p) => userCanAccessProject(actor, p.id));
  const accessibleProjectIds = new Set(accessibleProjects.map((p) => p.id));

  const sanitizedProjects: Project[] = accessibleProjects.map((p) => ({
    ...p,
    totalBudget: perms.canViewBudget ? p.totalBudget : 0,
    expenses: perms.canViewBudget ? p.expenses : [],
    repo: perms.canViewRepo
      ? p.repo
      : {
          name: 'Restricted',
          branch: 'main',
          cloneUrl: '',
          ciStatus: 'Passing',
          lastBuildTime: '',
          dora: { deployFreqPerWeek: 0, leadTimeHours: 0, changeFailurePct: 0, mttrHours: 0 },
          prs: [],
          commits: [],
          deployments: [],
        },
    automations: perms.canManageAutomations ? p.automations : [],
    automationLogs: perms.canManageAutomations ? p.automationLogs : [],
  }));

  const sanitizedUsers: User[] = raw.users.map((u) => ({
    ...u,
    hourlyRate: perms.canViewBudget ? u.hourlyRate : null,
  }));

  const sanitizedAuditLog: AuditEntry[] = perms.canViewAuditLog
    ? raw.auditLog.filter((a) => !a.projectId || accessibleProjectIds.has(a.projectId))
    : raw.auditLog.filter(
        (a) =>
          a.projectId !== null &&
          accessibleProjectIds.has(a.projectId) &&
          a.category !== 'budget' &&
          a.category !== 'rbac' &&
          a.category !== 'auth'
      );

  const userNotifications = raw.notifications.filter((n) => n.userId === actor.id);

  return {
    schemaVersion: raw.schemaVersion,
    organizationName: raw.organizationName,
    theme: raw.theme,
    users: sanitizedUsers,
    projects: sanitizedProjects,
    auditLog: sanitizedAuditLog,
    notifications: userNotifications,
    onlineUserIds: raw.onlineUserIds,
    allowDemoLogin: raw.allowDemoLogin,
  };
}
