import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { DEFAULT_NOTIFICATION_PREFS, getPermissions } from '../src/constants/rbac.js';
import type { AuditEntry, Project, User, WorkspaceData, WorkspaceNotification } from '../src/types/index.js';

export const SESSION_COOKIE_NAME = 'flowboard_sid';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const ENC_PREFIX = 'enc:v1:';
let ephemeralDevSecret: string | null = null;

/** Constant-time string comparison safe for arbitrary UTF-8 lengths (never throws RangeError). */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Resolves the server master secret with fail-closed behavior in production.
 * Prefers dedicated AUTH_SECRET; falls back to existing deployed secrets so live upgrades keep zero downtime.
 */
export function resolveMasterSecret(): string {
  const configured =
    process.env.AUTH_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    process.env.DATABASE_URL_POOLED?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET (or CRON_SECRET / DATABASE_URL) must be set in production.');
  }
  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecret;
}

/** Derives a domain-separated 32-byte key from the master secret. */
export function deriveKey(label: string): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', resolveMasterSecret(), 'flowboard-enterprise-v1', label, 32));
}

/** Encrypts a sensitive secret at rest with AES-256-GCM (`enc:v1:<iv>:<tag>:<ciphertext>`). */
export function encryptSecret(plain: string): string {
  if (!plain) return '';
  if (plain.startsWith(ENC_PREFIX)) return plain;
  const key = deriveKey('at-rest-secrets');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${ct.toString('hex')}`;
}

/** Decrypts an AES-256-GCM secret; passes legacy plaintext rows through unchanged for zero-downtime migration. */
export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return '';
  if (!stored.startsWith(ENC_PREFIX)) return stored;
  const parts = stored.slice(ENC_PREFIX.length).split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, ctHex] = parts;
    const key = deriveKey('at-rest-secrets');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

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
  if (process.env.COOKIE_SECURE === 'false') return false;
  if (process.env.COOKIE_SECURE === 'true') return true;
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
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
    const rawVal = part.slice(idx + 1).trim();
    let val: string;
    try {
      val = decodeURIComponent(rawVal);
    } catch {
      // Malformed percent-encoding in untrusted Cookie header must not throw
      continue;
    }
    if (key) result[key] = val;
  }
  return result;
}

export function getClientIp(req: Request): string {
  // Rely on Express's trust-proxy-verified req.ip rather than spoofable leftmost X-Forwarded-For
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function userCanAccessProject(user: User, projectId: string, projectOrgId?: string): boolean {
  if (projectOrgId && (user.orgId || 'org_default') !== projectOrgId) return false;
  if (user.role === 'admin') return true;
  return (user.projectIds || []).includes(projectId);
}

export function redactRepoForProject(project: Project): Project {
  return {
    ...project,
    repo: {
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
  };
}

export function sanitizeProjectForActor(project: Project, actor: User): Project {
  const perms = getPermissions(actor.role);
  const base = perms.canViewRepo ? project : redactRepoForProject(project);
  return {
    ...base,
    totalBudget: perms.canViewBudget ? project.totalBudget : 0,
    expenses: perms.canViewBudget ? project.expenses : [],
    automations: perms.canManageAutomations ? project.automations : [],
    automationLogs: perms.canManageAutomations ? project.automationLogs : [],
    changeRequests: (project.changeRequests || []).map((cr) => ({
      ...cr,
      impact: {
        ...cr.impact,
        estimatedCostDelta: perms.canViewBudget ? cr.impact.estimatedCostDelta : null,
      },
    })),
    portal: project.portal
      ? {
          ...project.portal,
          token: perms.canEditProject ? project.portal.token : '',
        }
      : undefined,
    intakeQueue: perms.canEditTasks ? (project.intakeQueue || []) : [],
  };
}

export function sanitizeUserForActor(u: User, actor: User, accessibleProjectIds?: Set<string>): User {
  const perms = getPermissions(actor.role);
  const isSelf = u.id === actor.id;
  const scopedProjectIds =
    actor.role === 'admin' || !accessibleProjectIds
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
      isSuperAdmin: false,
      totpEnabled: false,
      lastLoginAt: null,
      loginCount: 0,
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS, events: { ...DEFAULT_NOTIFICATION_PREFS.events } },
    };
  }

  return {
    ...u,
    hourlyRate: perms.canViewBudget ? u.hourlyRate : null,
    projectIds: scopedProjectIds,
  };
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

  const sanitizedProjects: Project[] = accessibleProjects.map((p) => sanitizeProjectForActor(p, actor));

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

  const sanitizedUsers: User[] = visibleUsers.map((u) => sanitizeUserForActor(u, actor, accessibleProjectIds));
  const visibleUserIds = new Set(visibleUsers.map((u) => u.id));

  const sanitizedAuditLog: AuditEntry[] = raw.auditLog.filter((a) => {
    if (a.projectId !== null && !accessibleProjectIds.has(a.projectId)) return false;
    if (a.projectId === null && (a.category === 'auth' || a.category === 'rbac')) {
      return actor.role === 'admin';
    }
    if (a.category === 'repo' && !perms.canViewRepo) return false;
    if (a.category === 'automation' && !perms.canManageAutomations) return false;
    if (perms.canViewAuditLog) {
      return a.projectId === null || accessibleProjectIds.has(a.projectId);
    }
    return a.projectId !== null && a.category !== 'budget' && a.category !== 'rbac' && a.category !== 'auth';
  });

  const userNotifications = raw.notifications.filter((n) => n.userId === actor.id);

  return {
    schemaVersion: raw.schemaVersion,
    organizationName: raw.organizationName,
    theme: raw.theme,
    users: sanitizedUsers,
    projects: sanitizedProjects,
    auditLog: sanitizedAuditLog,
    notifications: userNotifications,
    onlineUserIds: raw.onlineUserIds.filter((id) => visibleUserIds.has(id)),
    allowDemoLogin: raw.allowDemoLogin,
  };
}
