import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { getPermissions } from '../src/constants/rbac.js';
import type { AuditEntry, Project, User, WorkspaceData, WorkspaceNotification } from '../src/types/index.js';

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

function isSecureCookie(): boolean {
  return process.env.COOKIE_SECURE === 'true' || Boolean(process.env.VERCEL);
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(),
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureCookie(),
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
  // Rely on Express's trust-proxy-verified req.ip rather than spoofable leftmost X-Forwarded-For
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function userCanAccessProject(user: User, projectId: string): boolean {
  if (user.role === 'admin') return true;
  return (user.projectIds || []).includes(projectId);
}

/**
 * Strictly enforces RBAC and field-level security BEFORE any JSON leaves the server.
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
          connected: false,
          provider: 'github',
          name: 'Restricted',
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
    automations: perms.canManageAutomations ? p.automations : [],
    automationLogs: perms.canManageAutomations ? p.automationLogs : [],
    changeRequests: (p.changeRequests || []).map((cr) => ({
      ...cr,
      impact: {
        ...cr.impact,
        estimatedCostDelta: perms.canViewBudget ? cr.impact.estimatedCostDelta : null,
      },
    })),
    portal: p.portal
      ? {
          ...p.portal,
          token: perms.canEditProject ? p.portal.token : '',
        }
      : undefined,
    intakeQueue: perms.canEditTasks ? (p.intakeQueue || []) : [],
  }));

  // Collect user IDs referenced in accessible projects so collaborator avatars/names resolve
  // without leaking the entire workspace directory to restricted roles.
  const referencedUserIds = new Set<string>([actor.id]);
  for (const p of accessibleProjects) {
    for (const t of p.tasks) {
      if (t.assigneeId) referencedUserIds.add(t.assigneeId);
      for (const c of t.comments || []) referencedUserIds.add(c.authorId);
      for (const a of t.attachments || []) referencedUserIds.add(a.uploadedBy);
    }
    for (const r of p.requirements || []) {
      if (r.ownerId) referencedUserIds.add(r.ownerId);
      if (r.approvedBy) referencedUserIds.add(r.approvedBy);
    }
    for (const d of p.docs || []) referencedUserIds.add(d.authorId);
    for (const f of p.files || []) {
      referencedUserIds.add(f.uploadedBy);
      if (f.approvedBy) referencedUserIds.add(f.approvedBy);
    }
    for (const m of p.meetings || []) {
      referencedUserIds.add(m.hostId);
      for (const uid of m.attendees || []) referencedUserIds.add(uid);
    }
    for (const i of p.issues || []) referencedUserIds.add(i.assigneeId);
    for (const del of p.deliverables || []) referencedUserIds.add(del.ownerId);
  }

  const visibleUsers =
    actor.role === 'admin'
      ? raw.users
      : raw.users.filter(
          (u) =>
            u.id === actor.id ||
            referencedUserIds.has(u.id) ||
            (u.projectIds || []).some((pid) => accessibleProjectIds.has(pid))
        );

  const sanitizedUsers: User[] = visibleUsers.map((u) => {
    const isSelf = u.id === actor.id;
    const scopedProjectIds =
      actor.role === 'admin'
        ? u.projectIds
        : (u.projectIds || []).filter((pid) => accessibleProjectIds.has(pid));

    if (actor.role === 'viewer' && !isSelf) {
      return {
        ...u,
        email: '',
        department: '',
        hourlyRate: null,
        weeklyCapacity: 0,
        ptoDates: [],
        projectIds: scopedProjectIds,
      };
    }

    return {
      ...u,
      hourlyRate: perms.canViewBudget ? u.hourlyRate : null,
      projectIds: scopedProjectIds,
    };
  });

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
