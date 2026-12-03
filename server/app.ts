import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import { getPermissions, ROLES } from '../src/constants/rbac';
import { createDefaultColumns } from '../src/data/seed';
import type {
  AutomationCondition,
  AutomationRule,
  Expense,
  Issue,
  Meeting,
  Permissions,
  Project,
  ProjectDoc,
  Task,
  User,
} from '../src/types';
import {
  applyBudgetAutomations,
  applyIssueAutomations,
  applyPRMergeAutomations,
  applyTaskMoveAutomations,
  evaluateAutomations,
} from '../src/utils/automations';
import { diffCalendarDays, relDate } from '../src/utils/dates';
import { hasDependencyCycle } from '../src/utils/scheduling';
import {
  clearSessionCookie,
  getClientIp,
  parseCookieHeader,
  sanitizeWorkspaceForUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  userCanAccessProject,
  verifyPassword,
} from './auth';
import { FlowBoardDB } from './db';

interface AuthenticatedRequest extends Request {
  user?: User;
  perms?: Permissions;
  sessionId?: string;
}

export interface ServerOptions {
  dbPath?: string;
  uploadsDir?: string;
  allowDemoLogin?: boolean;
  serveStaticDir?: string;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = getClientIp(req);
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many authentication attempts. Please try again shortly.' });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

function bumpDocVersion(currentVersion: string): string {
  const match = /^v?(\d+)(?:\.(\d+))?/.exec(currentVersion.trim());
  if (!match) return 'v1.1';
  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0) + 1;
  return `v${major}.${minor}`;
}

export function createServerApp(options: ServerOptions = {}) {
  const dbPath = options.dbPath ?? path.resolve(process.cwd(), 'data', 'flowboard.db');
  const uploadsDir = options.uploadsDir ?? path.resolve(process.cwd(), 'data', 'uploads');
  const allowDemoLogin =
    options.allowDemoLogin ?? (process.env.ALLOW_DEMO_LOGIN !== 'false');

  fs.mkdirSync(uploadsDir, { recursive: true });
  const db = new FlowBoardDB(dbPath);
  const app = express();
  const server = http.createServer(app);

  // WebSocket real-time hub
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientsByUser = new Map<string, Set<WebSocket>>();

  function getOnlineUserIds(): string[] {
    return Array.from(clientsByUser.keys());
  }

  function broadcastEvent(payload: Record<string, unknown>): void {
    const message = JSON.stringify(payload);
    for (const sockets of clientsByUser.values()) {
      for (const ws of sockets) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(message);
        }
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const auth = token ? db.getUserBySessionToken(token) : null;
    if (!auth) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const userId = auth.user.id;
    let set = clientsByUser.get(userId);
    if (!set) {
      set = new Set();
      clientsByUser.set(userId, set);
    }
    set.add(ws);
    broadcastEvent({ type: 'presence', onlineUserIds: getOnlineUserIds() });

    ws.on('close', () => {
      const s = clientsByUser.get(userId);
      if (s) {
        s.delete(ws);
        if (s.size === 0) clientsByUser.delete(userId);
      }
      broadcastEvent({ type: 'presence', onlineUserIds: getOnlineUserIds() });
    });
  });

  function notifyWorkspaceUpdated(actorId: string, event: string, projectId?: string): void {
    broadcastEvent({
      type: 'workspace_updated',
      actorId,
      event,
      projectId: projectId ?? null,
      onlineUserIds: getOnlineUserIds(),
      timestamp: new Date().toISOString(),
    });
  }

  // Security middleware
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:', 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Multer uploads
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadsDir),
      filename: (_req, file, cb) => {
        const safeBase = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
        cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}`);
      },
    }),
    limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  });

  // Auth middleware
  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const resolved = db.getUserBySessionToken(token);
    if (!resolved) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired or invalid' });
      return;
    }
    req.user = resolved.user;
    req.perms = getPermissions(resolved.user.role);
    req.sessionId = resolved.sessionId;
    next();
  }

  function requirePerm(perm: keyof Permissions) {
    return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
      if (!req.perms || !req.perms[perm]) {
        res.status(403).json({ error: `Permission denied: requires ${perm}` });
        return;
      }
      next();
    };
  }

  function getAuthorizedProject(req: AuthenticatedRequest, res: Response): Project | null {
    const projectId = String(req.params.projectId || req.params.id || '');
    const project = db.getProjectById(projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return null;
    }
    if (!req.user || !userCanAccessProject(req.user, project.id)) {
      res.status(403).json({ error: 'Forbidden: you do not have access to this project' });
      return null;
    }
    return project;
  }

  function buildSanitizedWorkspace(actor: User) {
    const meta = db.getOrgMeta();
    return sanitizeWorkspaceForUser(
      {
        schemaVersion: meta.schemaVersion,
        organizationName: meta.name,
        theme: meta.theme,
        users: db.getUsers(),
        projects: db.getProjects(),
        auditLog: db.getAuditLogs(200),
        notifications: db.getNotifications(100),
        onlineUserIds: getOnlineUserIds(),
        allowDemoLogin,
      },
      actor
    );
  }

  function dispatchAutomationSideEffects(
    project: Project,
    outcome: ReturnType<typeof evaluateAutomations>,
    actorId: string
  ) {
    for (const notif of outcome.notifications) {
      db.addNotification({
        userId: notif.userId,
        type: 'automation',
        title: notif.title,
        body: notif.body,
        projectId: project.id,
        taskId: notif.taskId,
      });
    }
    if (outcome.triggered.length > 0) {
      db.appendAudit({
        userId: actorId,
        action: 'triggered automation',
        target: outcome.triggered.join(', '),
        project: project.name,
        projectId: project.id,
        category: 'automation',
      });
    }
  }

  const authRateLimiter = createRateLimiter(30, 60_000);

  // --- Health & Config ---
  app.get('/api/v1/health', (_req, res) => {
    const meta = db.getOrgMeta();
    res.json({
      status: 'ok',
      organization: meta.name,
      schemaVersion: meta.schemaVersion,
      allowDemoLogin,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/auth/config', (_req, res) => {
    const demoUsers = allowDemoLogin
      ? db.getUsers().map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          title: u.title,
          initials: u.initials,
          color: u.color,
        }))
      : [];
    res.json({ allowDemoLogin, demoUsers });
  });

  // --- Authentication ---
  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post('/api/v1/auth/login', authRateLimiter, (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required' });
      return;
    }
    const found = db.getUserAuthByEmail(parsed.data.email);
    if (!found || found.user.status === 'disabled' || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const { token } = db.createSession(found.user.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    db.appendAudit({
      userId: found.user.id,
      action: 'signed in',
      target: found.user.email,
      project: 'Workspace',
      projectId: null,
      category: 'auth',
      details: `IP: ${getClientIp(req)}`,
    });

    const workspace = buildSanitizedWorkspace(found.user);
    const safeUser = workspace.users.find((u) => u.id === found.user.id) ?? found.user;
    res.json({ user: safeUser, workspace });
  });

  const registerSchema = z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(128),
    title: z.string().trim().max(80).optional(),
  });

  app.post('/api/v1/auth/register', authRateLimiter, (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name (2+ chars), valid email, and password (8+ chars) are required' });
      return;
    }
    if (db.getUserAuthByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const projects = db.getProjects();
    const created = db.createUser({
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
      role: 'dev',
      title: parsed.data.title || 'Team Member',
      projectIds: projects.slice(0, 1).map((p) => p.id),
    });
    const { token } = db.createSession(created.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    db.appendAudit({
      userId: created.id,
      action: 'registered account',
      target: created.email,
      project: 'Workspace',
      projectId: null,
      category: 'auth',
    });
    const workspace = buildSanitizedWorkspace(created);
    const safeUser = workspace.users.find((u) => u.id === created.id) ?? created;
    res.status(201).json({ user: safeUser, workspace });
  });

  app.post('/api/v1/auth/demo-login', authRateLimiter, (req, res) => {
    if (!allowDemoLogin) {
      res.status(403).json({ error: 'Demo login is disabled in production' });
      return;
    }
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const user = db.getUserById(userId);
    if (!user || user.status === 'disabled') {
      res.status(404).json({ error: 'Demo user not found' });
      return;
    }
    const { token } = db.createSession(user.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    db.appendAudit({
      userId: user.id,
      action: 'signed in (demo)',
      target: `${user.name} (${ROLES[user.role].label})`,
      project: 'Workspace',
      projectId: null,
      category: 'auth',
    });
    const workspace = buildSanitizedWorkspace(user);
    const safeUser = workspace.users.find((u) => u.id === user.id) ?? user;
    res.json({ user: safeUser, workspace });
  });

  app.post('/api/v1/auth/logout', (req: AuthenticatedRequest, res) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (token && typeof token === 'string') {
      const resolved = db.getUserBySessionToken(token);
      if (resolved) {
        db.appendAudit({
          userId: resolved.user.id,
          action: 'signed out',
          target: resolved.user.email,
          project: 'Workspace',
          projectId: null,
          category: 'auth',
        });
      }
      db.revokeSessionByToken(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/v1/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const workspace = buildSanitizedWorkspace(req.user!);
    const safeUser = workspace.users.find((u) => u.id === req.user!.id) ?? req.user!;
    res.json({ user: safeUser, sessionId: req.sessionId, workspace });
  });

  app.get('/api/v1/auth/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      currentSessionId: req.sessionId,
      sessions: db.listSessionsForUser(req.user!.id),
    });
  });

  app.delete('/api/v1/auth/sessions/:sessionId', requireAuth, (req: AuthenticatedRequest, res) => {
    const ok = db.revokeSessionById(String(req.params.sessionId), req.user!.id);
    if (!ok) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Workspace ---
  app.get('/api/v1/workspace', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(buildSanitizedWorkspace(req.user!));
  });

  app.patch('/api/v1/workspace/theme', requireAuth, (req: AuthenticatedRequest, res) => {
    const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
    db.setTheme(theme);
    res.json({ theme });
  });

  app.post('/api/v1/workspace/reset', requireAuth, requirePerm('canResetWorkspace'), (req: AuthenticatedRequest, res) => {
    const currentTheme = db.getOrgMeta().theme;
    const actorEmail = req.user!.email;
    db.seedFresh(currentTheme);
    const refreshed = db.getUserAuthByEmail(actorEmail)?.user ?? db.getUsers()[0];
    const { token } = db.createSession(refreshed.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    db.appendAudit({
      userId: refreshed.id,
      action: 'reset workspace data',
      target: 'Enterprise seed defaults',
      project: 'Workspace',
      projectId: null,
      category: 'rbac',
    });
    notifyWorkspaceUpdated(refreshed.id, 'workspace_reset');
    res.json({ user: refreshed, workspace: buildSanitizedWorkspace(refreshed) });
  });

  // --- Users & RBAC ---
  const createUserSchema = z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(128).optional(),
    role: z.enum(['admin', 'pm', 'dev', 'viewer']),
    title: z.string().trim().min(1).max(80),
    department: z.string().trim().max(60).optional(),
    hourlyRate: z.number().min(0).max(2000).optional(),
    weeklyCapacity: z.number().min(1).max(80).optional(),
    projectIds: z.array(z.string()).optional(),
  });

  app.post('/api/v1/users', requireAuth, requirePerm('canManageUsers'), (req: AuthenticatedRequest, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user payload', issues: parsed.error.issues });
      return;
    }
    if (db.getUserAuthByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'Email already exists' });
      return;
    }
    const created = db.createUser({
      ...parsed.data,
      password: parsed.data.password || 'FlowBoard2026!',
    });
    db.appendAudit({
      userId: req.user!.id,
      action: 'invited user',
      target: `${created.name} (${ROLES[created.role].label})`,
      project: 'Workspace',
      projectId: null,
      category: 'rbac',
    });
    notifyWorkspaceUpdated(req.user!.id, 'user_created');
    res.status(201).json({ user: created, workspace: buildSanitizedWorkspace(req.user!) });
  });

  const updateUserSchema = z.object({
    name: z.string().trim().min(2).max(80).optional(),
    role: z.enum(['admin', 'pm', 'dev', 'viewer']).optional(),
    title: z.string().trim().min(1).max(80).optional(),
    department: z.string().trim().max(60).optional(),
    status: z.enum(['active', 'invited', 'disabled']).optional(),
    hourlyRate: z.number().min(0).max(2000).optional(),
    weeklyCapacity: z.number().min(1).max(80).optional(),
    ptoDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
    projectIds: z.array(z.string()).optional(),
  });

  app.patch('/api/v1/users/:userId', requireAuth, requirePerm('canManageUsers'), (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update', issues: parsed.error.issues });
      return;
    }
    const existing = db.getUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    // Prevent demoting or disabling the last active admin
    if (
      existing.role === 'admin' &&
      ((parsed.data.role && parsed.data.role !== 'admin') || parsed.data.status === 'disabled')
    ) {
      const otherAdmins = db
        .getUsers()
        .filter((u) => u.id !== targetId && u.role === 'admin' && u.status === 'active');
      if (otherAdmins.length === 0) {
        res.status(400).json({ error: 'Cannot demote or disable the last active Workspace Admin' });
        return;
      }
    }

    const updated = db.updateUser(targetId, parsed.data)!;
    db.appendAudit({
      userId: req.user!.id,
      action: parsed.data.role ? 'changed user role' : 'updated user access',
      target: `${updated.name} (${ROLES[updated.role].label})`,
      project: 'Workspace',
      projectId: null,
      category: 'rbac',
    });
    notifyWorkspaceUpdated(req.user!.id, 'user_updated');
    res.json({ user: updated, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/users/:userId', requireAuth, requirePerm('canManageUsers'), (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own account' });
      return;
    }
    const target = db.getUserById(targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    db.deleteUser(targetId);
    db.appendAudit({
      userId: req.user!.id,
      action: 'removed user',
      target: target.name,
      project: 'Workspace',
      projectId: null,
      category: 'rbac',
    });
    notifyWorkspaceUpdated(req.user!.id, 'user_deleted');
    res.json({ ok: true, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Projects ---
  const createProjectSchema = z.object({
    name: z.string().trim().min(2).max(100),
    key: z.string().trim().regex(/^[A-Z0-9]{2,6}$/, 'Key must be 2–6 uppercase letters or digits'),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    currency: z.enum(['USD', 'EUR', 'GBP', 'CAD']).optional(),
    totalBudget: z.number().min(0).max(100_000_000),
    charter: z.string().trim().max(2000).optional(),
  });

  app.post('/api/v1/projects', requireAuth, requirePerm('canCreateProject'), (req: AuthenticatedRequest, res) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data' });
      return;
    }
    if (db.getProjects().some((p) => p.key.toUpperCase() === parsed.data.key.toUpperCase())) {
      res.status(409).json({ error: `Project key "${parsed.data.key}" already exists` });
      return;
    }

    const id = `p-${Date.now()}`;
    const newProject: Project = {
      id,
      name: parsed.data.name,
      key: parsed.data.key.toUpperCase(),
      color: parsed.data.color,
      currency: parsed.data.currency ?? 'USD',
      health: 'on-track',
      charter: parsed.data.charter || 'Enterprise delivery initiative.',
      totalBudget: parsed.data.totalBudget,
      nextSeq: 101,
      nextIssueSeq: 101,
      columns: createDefaultColumns(id),
      epics: [],
      sprints: [],
      milestones: [],
      tasks: [],
      issues: [],
      docs: [],
      expenses: [],
      meetings: [],
      repo: {
        name: `flowboard-corp/${parsed.data.key.toLowerCase()}`,
        branch: 'main',
        cloneUrl: `git@github.com:flowboard-corp/${parsed.data.key.toLowerCase()}.git`,
        ciStatus: 'Passing',
        lastBuildTime: new Date().toISOString(),
        dora: { deployFreqPerWeek: 0, leadTimeHours: 0, changeFailurePct: 0, mttrHours: 0 },
        prs: [],
        commits: [],
        deployments: [],
      },
      automations: [],
      automationLogs: [],
    };

    db.saveProject(newProject);
    // Grant creator access
    const creator = db.getUserById(req.user!.id)!;
    if (!creator.projectIds.includes(id)) {
      db.updateUser(creator.id, { projectIds: [...creator.projectIds, id] });
    }
    db.appendAudit({
      userId: req.user!.id,
      action: 'created project',
      target: `${newProject.name} (${newProject.key})`,
      project: newProject.name,
      projectId: newProject.id,
      category: 'project',
    });
    notifyWorkspaceUpdated(req.user!.id, 'project_created', id);
    res.status(201).json({ project: newProject, workspace: buildSanitizedWorkspace(db.getUserById(req.user!.id)!) });
  });

  app.patch('/api/v1/projects/:projectId', requireAuth, requirePerm('canEditProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const schema = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      health: z.enum(['on-track', 'at-risk', 'off-track']).optional(),
      charter: z.string().trim().max(2000).optional(),
      totalBudget: z.number().min(0).max(100_000_000).optional(),
      currency: z.enum(['USD', 'EUR', 'GBP', 'CAD']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project update' });
      return;
    }
    const updated: Project = { ...project, ...parsed.data };
    db.saveProject(updated);
    db.appendAudit({
      userId: req.user!.id,
      action: parsed.data.health ? 'updated project health' : 'updated project settings',
      target: parsed.data.health ? `${project.name} → ${parsed.data.health}` : project.name,
      project: project.name,
      projectId: project.id,
      category: 'project',
    });
    notifyWorkspaceUpdated(req.user!.id, 'project_updated', project.id);
    res.json({ project: updated, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId', requireAuth, requirePerm('canDeleteProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    db.deleteProject(project.id);
    db.appendAudit({
      userId: req.user!.id,
      action: 'deleted project',
      target: project.name,
      project: project.name,
      projectId: null,
      category: 'project',
    });
    notifyWorkspaceUpdated(req.user!.id, 'project_deleted');
    res.json({ ok: true, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Columns, Sprints, Epics, Milestones ---
  app.post('/api/v1/projects/:projectId/columns', requireAuth, requirePerm('canEditProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(1).max(40),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#6366f1'),
      category: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).default('in_progress'),
      wipLimit: z.number().int().min(0).max(50).default(0),
      wipStrict: z.boolean().default(false),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid column data' });
      return;
    }
    const col = { id: `${project.id}-col-${Date.now()}`, position: project.columns.length, ...parsed.data };
    db.saveProject({ ...project, columns: [...project.columns, col] });
    notifyWorkspaceUpdated(req.user!.id, 'column_created', project.id);
    res.status(201).json({ column: col, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/columns/:colId', requireAuth, requirePerm('canEditProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const colId = String(req.params.colId);
    const parsed = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      wipLimit: z.number().int().min(0).max(50).optional(),
      wipStrict: z.boolean().optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid column patch' });
      return;
    }
    db.saveProject({
      ...project,
      columns: project.columns.map((c) => (c.id === colId ? { ...c, ...parsed.data } : c)),
    });
    notifyWorkspaceUpdated(req.user!.id, 'column_updated', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/sprints', requireAuth, requirePerm('canManageSprints'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(60),
      goal: z.string().trim().max(300).default(''),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(['planned', 'active', 'completed']).default('planned'),
    }).safeParse(req.body);
    if (!parsed.success || diffCalendarDays(parsed.data.startDate, parsed.data.endDate) < 0) {
      res.status(400).json({ error: 'Invalid sprint dates or name' });
      return;
    }
    const sprint = { id: `sp-${Date.now()}`, ...parsed.data };
    db.saveProject({ ...project, sprints: [...project.sprints, sprint] });
    notifyWorkspaceUpdated(req.user!.id, 'sprint_created', project.id);
    res.status(201).json({ sprint, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/sprints/:sprintId', requireAuth, requirePerm('canManageSprints'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const sprintId = String(req.params.sprintId);
    const parsed = z.object({ status: z.enum(['planned', 'active', 'completed']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sprint status' });
      return;
    }
    db.saveProject({
      ...project,
      sprints: project.sprints.map((s) => {
        if (s.id === sprintId) return { ...s, status: parsed.data.status };
        if (parsed.data.status === 'active' && s.status === 'active') return { ...s, status: 'completed' };
        return s;
      }),
    });
    notifyWorkspaceUpdated(req.user!.id, 'sprint_updated', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/epics', requireAuth, requirePerm('canEditProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(80),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#6366f1'),
      description: z.string().trim().max(500).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid epic payload' });
      return;
    }
    const epic = { id: `ep-${Date.now()}`, status: 'open' as const, ...parsed.data };
    db.saveProject({ ...project, epics: [...project.epics, epic] });
    notifyWorkspaceUpdated(req.user!.id, 'epic_created', project.id);
    res.status(201).json({ epic, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/milestones', requireAuth, requirePerm('canEditTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(2).max(120),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Milestone title and valid YYYY-MM-DD due date are required' });
      return;
    }
    const milestone = { id: `m-${Date.now()}`, title: parsed.data.title, dueDate: parsed.data.dueDate, completed: false };
    db.saveProject({ ...project, milestones: [...project.milestones, milestone] });
    db.appendAudit({
      userId: req.user!.id,
      action: 'created milestone',
      target: milestone.title,
      project: project.name,
      projectId: project.id,
      category: 'project',
    });
    notifyWorkspaceUpdated(req.user!.id, 'milestone_created', project.id);
    res.status(201).json({ milestone, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/milestones/:milestoneId', requireAuth, requirePerm('canEditTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const mId = String(req.params.milestoneId);
    const parsed = z.object({
      completed: z.boolean().optional(),
      title: z.string().trim().min(2).max(120).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid milestone patch' });
      return;
    }
    db.saveProject({
      ...project,
      milestones: project.milestones.map((m) => (m.id === mId ? { ...m, ...parsed.data } : m)),
    });
    notifyWorkspaceUpdated(req.user!.id, 'milestone_updated', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/milestones/:milestoneId', requireAuth, requirePerm('canEditProject'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const mId = String(req.params.milestoneId);
    db.saveProject({ ...project, milestones: project.milestones.filter((m) => m.id !== mId) });
    notifyWorkspaceUpdated(req.user!.id, 'milestone_deleted', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Tasks ---
  const createTaskSchema = z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).default(''),
    columnId: z.string().min(1),
    issueType: z.enum(['task', 'story', 'bug', 'epic']).default('task'),
    epicId: z.string().optional(),
    sprintId: z.string().optional(),
    priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
    assigneeId: z.string().min(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    storyPoints: z.number().int().min(0).max(100).default(3),
    estimateHours: z.number().min(0).max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(30)).default([]),
  });

  app.post('/api/v1/projects/:projectId/tasks', requireAuth, requirePerm('canEditTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = createTaskSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid task data' });
      return;
    }
    if (diffCalendarDays(parsed.data.startDate, parsed.data.dueDate) < 0) {
      res.status(400).json({ error: 'Due date cannot be earlier than start date' });
      return;
    }
    const assignee = db.getUserById(parsed.data.assigneeId);
    if (!assignee || assignee.role === 'viewer') {
      res.status(400).json({ error: 'Tasks can only be assigned to non-viewer team members' });
      return;
    }

    const key = `${project.key}-${project.nextSeq}`;
    const nowIso = new Date().toISOString();
    const newTask: Task = {
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      key,
      position: 0,
      ...parsed.data,
      blockedBy: [],
      watchers: [req.user!.id, parsed.data.assigneeId].filter((v, i, a) => a.indexOf(v) === i),
      customFields: {},
      subtasks: [],
      timeLogs: [],
      comments: [],
      attachments: [],
      activity: [{ id: `act-${Date.now()}`, userId: req.user!.id, text: `Created ${key}`, createdAt: nowIso }],
    };

    const withTask: Project = {
      ...project,
      nextSeq: project.nextSeq + 1,
      tasks: [newTask, ...project.tasks.map((t) => (t.columnId === newTask.columnId ? { ...t, position: t.position + 1 } : t))],
    };
    const allUsers = db.getUsers();
    const outcome = evaluateAutomations(withTask, { trigger: 'task_created', taskId: newTask.id, actorId: req.user!.id }, allUsers);
    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);

    if (parsed.data.assigneeId !== req.user!.id) {
      db.addNotification({
        userId: parsed.data.assigneeId,
        type: 'assignment',
        title: `Assigned ${key}`,
        body: `${req.user!.name} assigned "${newTask.title}" to you.`,
        projectId: project.id,
        taskId: newTask.id,
      });
    }
    db.appendAudit({
      userId: req.user!.id,
      action: 'created task',
      target: `${key}: ${newTask.title}`,
      project: project.name,
      projectId: project.id,
      category: 'task',
    });
    notifyWorkspaceUpdated(req.user!.id, 'task_created', project.id);
    res.status(201).json({ task: newTask, triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/tasks/:taskId', requireAuth, requirePerm('canEditTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const existing = project.tasks.find((t) => t.id === taskId);
    if (!existing) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const patch = req.body as Partial<Task>;
    if (patch.title !== undefined && (!patch.title || !patch.title.trim())) {
      res.status(400).json({ error: 'Task title cannot be empty' });
      return;
    }
    const nextStart = patch.startDate ?? existing.startDate;
    const nextDue = patch.dueDate ?? existing.dueDate;
    if (nextStart && nextDue && diffCalendarDays(nextStart, nextDue) < 0) {
      res.status(400).json({ error: 'Due date cannot be earlier than start date' });
      return;
    }
    if (patch.storyPoints !== undefined && (patch.storyPoints < 0 || patch.storyPoints > 100)) {
      res.status(400).json({ error: 'Story points must be between 0 and 100' });
      return;
    }
    if (patch.assigneeId && patch.assigneeId !== existing.assigneeId) {
      const targetUser = db.getUserById(patch.assigneeId);
      if (!targetUser || targetUser.role === 'viewer') {
        res.status(400).json({ error: 'Cannot assign tasks to a Viewer account' });
        return;
      }
    }
    if (patch.blockedBy) {
      for (const bKey of patch.blockedBy) {
        if (!existing.blockedBy.includes(bKey) && hasDependencyCycle(project.tasks, existing.key, bKey)) {
          res.status(400).json({ error: `Circular dependency detected with ${bKey}` });
          return;
        }
      }
    }

    const merged: Task = {
      ...existing,
      ...patch,
      id: existing.id,
      key: existing.key,
      title: (patch.title ?? existing.title).trim(),
      storyPoints: Math.max(0, Math.min(100, Number(patch.storyPoints ?? existing.storyPoints) || 0)),
    };

    const columnChanged = patch.columnId && patch.columnId !== existing.columnId;
    let updatedProject: Project = {
      ...project,
      tasks: project.tasks.map((t) => (t.id === taskId ? merged : t)),
    };

    let triggered: string[] = [];
    if (columnChanged) {
      const targetCol = project.columns.find((c) => c.id === patch.columnId);
      if (targetCol && targetCol.wipLimit > 0 && targetCol.wipStrict) {
        const count = project.tasks.filter((t) => t.columnId === targetCol.id && t.id !== taskId).length;
        if (count >= targetCol.wipLimit) {
          res.status(400).json({ error: `Strict WIP limit (${targetCol.wipLimit}) reached in "${targetCol.name}"` });
          return;
        }
      }
      const outcome = applyTaskMoveAutomations(updatedProject, taskId, patch.columnId!, db.getUsers());
      updatedProject = outcome.project;
      triggered = outcome.triggered;
      dispatchAutomationSideEffects(updatedProject, outcome, req.user!.id);
    }

    db.saveProject(updatedProject);
    notifyWorkspaceUpdated(req.user!.id, 'task_updated', project.id);
    res.json({ task: updatedProject.tasks.find((t) => t.id === taskId), triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks/:taskId/move', requireAuth, requirePerm('canDragTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const parsed = z.object({
      targetColId: z.string().min(1),
      position: z.number().int().min(0).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid move payload' });
      return;
    }
    const task = project.tasks.find((t) => t.id === taskId);
    const targetCol = project.columns.find((c) => c.id === parsed.data.targetColId);
    if (!task || !targetCol) {
      res.status(404).json({ error: 'Task or column not found' });
      return;
    }
    if (task.columnId !== targetCol.id && targetCol.wipLimit > 0 && targetCol.wipStrict) {
      const colCount = project.tasks.filter((t) => t.columnId === targetCol.id).length;
      if (colCount >= targetCol.wipLimit) {
        res.status(400).json({ error: `Strict WIP limit (${targetCol.wipLimit}) reached in "${targetCol.name}"` });
        return;
      }
    }

    // Reorder within column and move across columns
    const colTasks = project.tasks
      .filter((t) => t.columnId === targetCol.id && t.id !== taskId)
      .sort((a, b) => a.position - b.position);
    const insertAt = Math.min(parsed.data.position ?? colTasks.length, colTasks.length);
    const movedTask: Task = {
      ...task,
      columnId: targetCol.id,
      activity: [
        {
          id: `act-${Date.now()}`,
          userId: req.user!.id,
          text: task.columnId === targetCol.id ? `Reordered in ${targetCol.name}` : `Moved to ${targetCol.name}`,
          createdAt: new Date().toISOString(),
        },
        ...(task.activity || []).slice(0, 19),
      ],
    };
    colTasks.splice(insertAt, 0, movedTask);
    const posMap = new Map(colTasks.map((t, idx) => [t.id, idx]));

    const updatedProject: Project = {
      ...project,
      tasks: project.tasks.map((t) => {
        if (t.id === taskId) return { ...movedTask, position: posMap.get(t.id) ?? 0 };
        if (posMap.has(t.id)) return { ...t, position: posMap.get(t.id)! };
        return t;
      }),
    };

    const outcome =
      task.columnId !== targetCol.id
        ? applyTaskMoveAutomations(updatedProject, taskId, targetCol.id, db.getUsers())
        : { project: updatedProject, triggered: [], notifications: [], webhooks: [] };

    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);
    if (task.columnId !== targetCol.id) {
      db.appendAudit({
        userId: req.user!.id,
        action: 'moved task',
        target: `${task.key} → ${targetCol.name}`,
        project: project.name,
        projectId: project.id,
        category: 'task',
      });
    }
    notifyWorkspaceUpdated(req.user!.id, 'task_moved', project.id);
    res.json({ triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks/bulk', requireAuth, requirePerm('canEditTasks'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      taskIds: z.array(z.string().min(1)).min(1),
      action: z.enum(['move', 'priority', 'assignee', 'sprint', 'delete']),
      value: z.string().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulk action' });
      return;
    }
    if (parsed.data.action === 'delete' && !req.perms!.canDeleteTask) {
      res.status(403).json({ error: 'Only Admin or PM can bulk delete tasks' });
      return;
    }
    const idSet = new Set(parsed.data.taskIds);
    let nextTasks = project.tasks;
    switch (parsed.data.action) {
      case 'delete':
        nextTasks = project.tasks.filter((t) => !idSet.has(t.id));
        break;
      case 'move':
        if (parsed.data.value) {
          nextTasks = project.tasks.map((t) => (idSet.has(t.id) ? { ...t, columnId: parsed.data.value! } : t));
        }
        break;
      case 'priority':
        if (parsed.data.value) {
          nextTasks = project.tasks.map((t) =>
            idSet.has(t.id) ? { ...t, priority: parsed.data.value as Task['priority'] } : t
          );
        }
        break;
      case 'assignee':
        if (parsed.data.value) {
          const u = db.getUserById(parsed.data.value);
          if (!u || u.role === 'viewer') {
            res.status(400).json({ error: 'Cannot bulk assign to a Viewer' });
            return;
          }
          nextTasks = project.tasks.map((t) => (idSet.has(t.id) ? { ...t, assigneeId: u.id } : t));
        }
        break;
      case 'sprint':
        nextTasks = project.tasks.map((t) =>
          idSet.has(t.id) ? { ...t, sprintId: parsed.data.value || undefined } : t
        );
        break;
    }

    db.saveProject({ ...project, tasks: nextTasks });
    db.appendAudit({
      userId: req.user!.id,
      action: `bulk ${parsed.data.action}`,
      target: `${idSet.size} task(s)`,
      project: project.name,
      projectId: project.id,
      category: 'task',
    });
    notifyWorkspaceUpdated(req.user!.id, 'tasks_bulk', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/tasks/:taskId', requireAuth, requirePerm('canDeleteTask'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const task = project.tasks.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    db.saveProject({
      ...project,
      tasks: project.tasks
        .filter((t) => t.id !== taskId)
        .map((t) => ({ ...t, blockedBy: (t.blockedBy || []).filter((k) => k !== task.key) })),
    });
    db.appendAudit({
      userId: req.user!.id,
      action: 'deleted task',
      target: `${task.key}: ${task.title}`,
      project: project.name,
      projectId: project.id,
      category: 'task',
    });
    notifyWorkspaceUpdated(req.user!.id, 'task_deleted', project.id);
    res.json({ ok: true, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Comments (Allowed for Viewer per RBAC canComment, isolated from task mutations!) ---
  app.post('/api/v1/projects/:projectId/tasks/:taskId/comments', requireAuth, requirePerm('canComment'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const task = project.tasks.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 4000) {
      res.status(400).json({ error: 'Comment text must be 1–4000 characters' });
      return;
    }
    const comment = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      authorId: req.user!.id,
      text,
      createdAt: new Date().toISOString(),
    };
    db.saveProject({
      ...project,
      tasks: project.tasks.map((t) => (t.id === taskId ? { ...t, comments: [...t.comments, comment] } : t)),
    });

    // Detect @mentions and notify mentioned users
    const allUsers = db.getUsers();
    const mentioned = new Set<string>();
    for (const u of allUsers) {
      const firstName = u.name.split(' ')[0].toLowerCase();
      if (text.toLowerCase().includes(`@${firstName}`) && u.id !== req.user!.id) {
        mentioned.add(u.id);
      }
    }
    for (const uid of mentioned) {
      db.addNotification({
        userId: uid,
        type: 'mention',
        title: `${req.user!.name} mentioned you on ${task.key}`,
        body: text.slice(0, 140),
        projectId: project.id,
        taskId: task.id,
      });
    }

    notifyWorkspaceUpdated(req.user!.id, 'comment_created', project.id);
    res.status(201).json({ comment, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Time Logs & Approvals (also fires budget watch automations!) ---
  app.post('/api/v1/projects/:projectId/tasks/:taskId/time-logs', requireAuth, requirePerm('canLogTime'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const parsed = z.object({
      hours: z.number().min(0.1).max(24),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      note: z.string().trim().max(240).default('Logged work'),
      billable: z.boolean().default(true),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Hours must be between 0.1 and 24' });
      return;
    }
    const log = {
      id: `tl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      userId: req.user!.id,
      hours: Math.round(parsed.data.hours * 100) / 100,
      date: parsed.data.date || relDate(0),
      note: parsed.data.note || 'Logged work',
      billable: parsed.data.billable,
      status: req.perms!.canApproveTimesheets ? ('approved' as const) : ('submitted' as const),
    };
    const updatedProject: Project = {
      ...project,
      tasks: project.tasks.map((t) => (t.id === taskId ? { ...t, timeLogs: [...t.timeLogs, log] } : t)),
    };
    const outcome = applyBudgetAutomations(updatedProject, db.getUsers(), 'time_logged');
    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);
    notifyWorkspaceUpdated(req.user!.id, 'timelog_created', project.id);
    res.status(201).json({ timeLog: log, triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch(
    '/api/v1/projects/:projectId/tasks/:taskId/time-logs/:logId',
    requireAuth,
    requirePerm('canApproveTimesheets'),
    (req: AuthenticatedRequest, res) => {
      const project = getAuthorizedProject(req, res);
      if (!project) return;
      const taskId = String(req.params.taskId);
      const logId = String(req.params.logId);
      const parsed = z.object({ status: z.enum(['submitted', 'approved', 'rejected']) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid timesheet status' });
        return;
      }
      db.saveProject({
        ...project,
        tasks: project.tasks.map((t) =>
          t.id === taskId
            ? { ...t, timeLogs: t.timeLogs.map((l) => (l.id === logId ? { ...l, status: parsed.data.status } : l)) }
            : t
        ),
      });
      notifyWorkspaceUpdated(req.user!.id, 'timelog_updated', project.id);
      res.json({ workspace: buildSanitizedWorkspace(req.user!) });
    }
  );

  // --- File Attachments ---
  app.post(
    '/api/v1/projects/:projectId/tasks/:taskId/attachments',
    requireAuth,
    requirePerm('canEditTasks'),
    upload.single('file'),
    (req: AuthenticatedRequest, res) => {
      const project = getAuthorizedProject(req, res);
      if (!project) return;
      const taskId = String(req.params.taskId);
      const task = project.tasks.find((t) => t.id === taskId);
      if (!task || !req.file) {
        res.status(400).json({ error: 'Task and file upload are required' });
        return;
      }
      const id = `att-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const attachment = {
        id,
        filename: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        url: `/api/v1/attachments/${id}`,
        uploadedBy: req.user!.id,
        uploadedAt: nowIso,
      };
      db.saveAttachment({
        ...attachment,
        projectId: project.id,
        taskId: task.id,
        storedPath: req.file.path,
      });
      db.saveProject({
        ...project,
        tasks: project.tasks.map((t) =>
          t.id === taskId ? { ...t, attachments: [...(t.attachments || []), attachment] } : t
        ),
      });
      notifyWorkspaceUpdated(req.user!.id, 'attachment_uploaded', project.id);
      res.status(201).json({ attachment, workspace: buildSanitizedWorkspace(req.user!) });
    }
  );

  app.get('/api/v1/attachments/:attId', requireAuth, (req: AuthenticatedRequest, res) => {
    const att = db.getAttachmentById(String(req.params.attId));
    if (!att) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }
    if (!userCanAccessProject(req.user!, att.projectId)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (!fs.existsSync(att.storedPath)) {
      res.status(404).json({ error: 'File missing on storage' });
      return;
    }
    res.setHeader('Content-Disposition', `inline; filename="${att.filename.replace(/"/g, '')}"`);
    res.type(att.mimeType);
    fs.createReadStream(att.storedPath).pipe(res);
  });

  // --- Issues & Risks (RAID) ---
  app.post('/api/v1/projects/:projectId/issues', requireAuth, requirePerm('canManageIssues'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(2).max(160),
      type: z.enum(['Bug', 'Risk', 'Security', 'Blocker']),
      severity: z.enum(['critical', 'high', 'medium', 'low']),
      assigneeId: z.string().min(1),
      linkedTaskKey: z.string().default(''),
      likelihood: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).default(3),
      impact: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).default(3),
      mitigationPlan: z.string().max(1000).default(''),
      notes: z.string().max(2000).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid issue payload' });
      return;
    }
    const prefix = parsed.data.type === 'Risk' ? 'RSK' : 'ISS';
    const seq = project.nextIssueSeq || 100 + project.issues.length + 1;
    const newIssue: Issue = {
      id: `iss-${Date.now()}`,
      key: `${prefix}-${seq}`,
      status: 'Open',
      createdAt: new Date().toISOString(),
      ...parsed.data,
    };
    const withIssue: Project = {
      ...project,
      nextIssueSeq: seq + 1,
      issues: [newIssue, ...project.issues],
    };
    const outcome = applyIssueAutomations(withIssue, newIssue, db.getUsers());
    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);
    db.appendAudit({
      userId: req.user!.id,
      action: 'logged issue',
      target: `${newIssue.key}: ${newIssue.title}`,
      project: project.name,
      projectId: project.id,
      category: 'issue',
    });
    notifyWorkspaceUpdated(req.user!.id, 'issue_created', project.id);
    res.status(201).json({ issue: newIssue, triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/issues/:issueId', requireAuth, requirePerm('canManageIssues'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const issueId = String(req.params.issueId);
    const existing = project.issues.find((i) => i.id === issueId);
    if (!existing) {
      res.status(404).json({ error: 'Issue not found' });
      return;
    }
    if (
      (existing.type === 'Security' || existing.type === 'Blocker') &&
      req.body?.status === 'Resolved' &&
      !req.perms!.canResolveSecurityIssues
    ) {
      res.status(403).json({ error: 'Only Admin or PM can resolve Security or Blocker issues' });
      return;
    }
    const parsed = z.object({
      status: z.enum(['Open', 'Investigating', 'Mitigated', 'Resolved']).optional(),
      mitigationPlan: z.string().max(1000).optional(),
      severity: z.enum(['critical', 'high', 'medium', 'low']).optional(),
      likelihood: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
      impact: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid issue update' });
      return;
    }
    db.saveProject({
      ...project,
      issues: project.issues.map((i) => (i.id === issueId ? { ...i, ...parsed.data } : i)),
    });
    notifyWorkspaceUpdated(req.user!.id, 'issue_updated', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/issues/:issueId', requireAuth, requirePerm('canDeleteTask'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const issueId = String(req.params.issueId);
    db.saveProject({ ...project, issues: project.issues.filter((i) => i.id !== issueId) });
    notifyWorkspaceUpdated(req.user!.id, 'issue_deleted', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Docs Wiki (with Real Version History & Restore) ---
  app.post('/api/v1/projects/:projectId/docs', requireAuth, requirePerm('canEditDocs'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(1).max(160),
      category: z.string().trim().min(1).max(60).default('General'),
      content: z.string().max(100_000).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Document title is required' });
      return;
    }
    const doc: ProjectDoc = {
      id: `doc-${Date.now()}`,
      title: parsed.data.title,
      category: parsed.data.category,
      version: 'v1.0',
      authorId: req.user!.id,
      updatedAt: new Date().toISOString(),
      content: parsed.data.content,
      versions: [],
    };
    db.saveProject({ ...project, docs: [doc, ...project.docs] });
    db.appendAudit({
      userId: req.user!.id,
      action: 'created doc',
      target: `${doc.title} (${doc.version})`,
      project: project.name,
      projectId: project.id,
      category: 'doc',
    });
    notifyWorkspaceUpdated(req.user!.id, 'doc_created', project.id);
    res.status(201).json({ doc, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.put('/api/v1/projects/:projectId/docs/:docId', requireAuth, requirePerm('canEditDocs'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const docId = String(req.params.docId);
    const existing = project.docs.find((d) => d.id === docId);
    if (!existing) {
      res.status(404).json({ error: 'Document not found' });
      return;
    }
    const parsed = z.object({
      title: z.string().trim().min(1).max(160),
      category: z.string().trim().min(1).max(60),
      content: z.string().max(100_000),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid document update' });
      return;
    }
    const snapshot = {
      version: existing.version,
      title: existing.title,
      content: existing.content,
      authorId: existing.authorId,
      createdAt: existing.updatedAt,
    };
    const updatedDoc: ProjectDoc = {
      ...existing,
      title: parsed.data.title,
      category: parsed.data.category,
      content: parsed.data.content,
      version: bumpDocVersion(existing.version),
      authorId: req.user!.id,
      updatedAt: new Date().toISOString(),
      versions: [snapshot, ...(existing.versions || [])].slice(0, 25),
    };
    db.saveProject({
      ...project,
      docs: project.docs.map((d) => (d.id === docId ? updatedDoc : d)),
    });
    db.appendAudit({
      userId: req.user!.id,
      action: 'published doc',
      target: `${updatedDoc.title} (${updatedDoc.version})`,
      project: project.name,
      projectId: project.id,
      category: 'doc',
    });
    notifyWorkspaceUpdated(req.user!.id, 'doc_updated', project.id);
    res.json({ doc: updatedDoc, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/docs/:docId/restore', requireAuth, requirePerm('canEditDocs'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const docId = String(req.params.docId);
    const existing = project.docs.find((d) => d.id === docId);
    const versionStr = typeof req.body?.version === 'string' ? req.body.version : '';
    const target = existing?.versions?.find((v) => v.version === versionStr);
    if (!existing || !target) {
      res.status(404).json({ error: 'Document version not found' });
      return;
    }
    const snapshot = {
      version: existing.version,
      title: existing.title,
      content: existing.content,
      authorId: existing.authorId,
      createdAt: existing.updatedAt,
    };
    const restored: ProjectDoc = {
      ...existing,
      title: target.title,
      content: target.content,
      version: bumpDocVersion(existing.version),
      authorId: req.user!.id,
      updatedAt: new Date().toISOString(),
      versions: [snapshot, ...existing.versions].slice(0, 25),
    };
    db.saveProject({
      ...project,
      docs: project.docs.map((d) => (d.id === docId ? restored : d)),
    });
    notifyWorkspaceUpdated(req.user!.id, 'doc_restored', project.id);
    res.json({ doc: restored, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/docs/:docId', requireAuth, requirePerm('canEditDocs'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const docId = String(req.params.docId);
    const doc = project.docs.find((d) => d.id === docId);
    db.saveProject({ ...project, docs: project.docs.filter((d) => d.id !== docId) });
    if (doc) {
      db.appendAudit({
        userId: req.user!.id,
        action: 'deleted doc',
        target: doc.title,
        project: project.name,
        projectId: project.id,
        category: 'doc',
      });
    }
    notifyWorkspaceUpdated(req.user!.id, 'doc_deleted', project.id);
    res.json({ ok: true, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Budget & Expenses (with Separation of Duties + Decimal Support) ---
  app.post('/api/v1/projects/:projectId/expenses', requireAuth, requirePerm('canAddExpense'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(2).max(160),
      category: z.string().trim().min(1).max(60),
      amount: z.number().positive().max(10_000_000),
      capex: z.boolean().default(false),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Expense title, category, and positive amount are required' });
      return;
    }
    // Separation of duties: all newly submitted expenses enter Pending unless sole approver in org
    const newExp: Expense = {
      id: `exp-${Date.now()}`,
      title: parsed.data.title,
      category: parsed.data.category,
      amount: Math.round(parsed.data.amount * 100) / 100,
      currency: project.currency || 'USD',
      date: relDate(0),
      submittedBy: req.user!.id,
      status: 'Pending',
      capex: parsed.data.capex,
    };
    const updatedProject: Project = { ...project, expenses: [newExp, ...project.expenses] };
    db.saveProject(updatedProject);

    // Notify approvers
    const approvers = db.getUsers().filter((u) => (u.role === 'admin' || u.role === 'pm') && u.id !== req.user!.id);
    for (const appr of approvers) {
      db.addNotification({
        userId: appr.id,
        type: 'approval',
        title: `Expense approval requested`,
        body: `${req.user!.name} submitted "${newExp.title}" ($${newExp.amount.toFixed(2)}) in ${project.name}.`,
        projectId: project.id,
      });
    }

    db.appendAudit({
      userId: req.user!.id,
      action: 'submitted expense',
      target: `${newExp.title} ($${newExp.amount.toFixed(2)})`,
      project: project.name,
      projectId: project.id,
      category: 'budget',
    });
    notifyWorkspaceUpdated(req.user!.id, 'expense_created', project.id);
    res.status(201).json({ expense: newExp, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/expenses/:expId', requireAuth, requirePerm('canApproveBudget'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const expId = String(req.params.expId);
    const exp = project.expenses.find((e) => e.id === expId);
    if (!exp) {
      res.status(404).json({ error: 'Expense not found' });
      return;
    }
    const parsed = z.object({
      status: z.enum(['Approved', 'Rejected']),
      rejectionReason: z.string().max(300).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid expense decision' });
      return;
    }

    // Enforce separation of duties when another approver exists
    const otherApprovers = db
      .getUsers()
      .filter((u) => (u.role === 'admin' || u.role === 'pm') && u.id !== exp.submittedBy && u.status === 'active');
    if (exp.submittedBy === req.user!.id && otherApprovers.length > 0 && parsed.data.status === 'Approved') {
      res.status(403).json({
        error: 'Separation of duties: another Admin or PM must approve an expense you submitted.',
      });
      return;
    }

    const updated: Project = {
      ...project,
      expenses: project.expenses.map((e) =>
        e.id === expId
          ? {
              ...e,
              status: parsed.data.status,
              approvedBy: req.user!.id,
              approvedAt: new Date().toISOString(),
              rejectionReason: parsed.data.rejectionReason,
            }
          : e
      ),
    };
    const outcome =
      parsed.data.status === 'Approved'
        ? applyBudgetAutomations(updated, db.getUsers(), 'expense_approved')
        : { project: updated, triggered: [], notifications: [], webhooks: [] };

    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);
    db.appendAudit({
      userId: req.user!.id,
      action: `${parsed.data.status.toLowerCase()} expense`,
      target: `${exp.title} ($${exp.amount.toFixed(2)})`,
      project: project.name,
      projectId: project.id,
      category: 'budget',
    });
    notifyWorkspaceUpdated(req.user!.id, 'expense_decided', project.id);
    res.json({ triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Meetings ---
  app.post('/api/v1/projects/:projectId/meetings', requireAuth, requirePerm('canManageMeetings'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(2).max(160),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      durationSec: z.number().int().min(60).max(14400).default(1800),
      status: z.enum(['Recorded', 'Upcoming']).default('Upcoming'),
      attendees: z.array(z.string()).default([]),
      transcript: z.string().max(20_000).default(''),
      actionItems: z.array(z.object({ text: z.string().trim().min(1), assigneeId: z.string() })).default([]),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid meeting data' });
      return;
    }
    const mins = Math.floor(parsed.data.durationSec / 60);
    const secs = parsed.data.durationSec % 60;
    const meeting: Meeting = {
      id: `mt-${Date.now()}`,
      title: parsed.data.title,
      date: parsed.data.date,
      durationSec: parsed.data.durationSec,
      duration: `${mins}:${String(secs).padStart(2, '0')}`,
      hostId: req.user!.id,
      attendees: parsed.data.attendees.length > 0 ? parsed.data.attendees : [req.user!.id],
      status: parsed.data.status,
      chapters: parsed.data.status === 'Recorded' ? [{ time: '00:00', pct: 0, label: 'Opening & Agenda' }] : [],
      transcript: parsed.data.transcript,
      actionItems: parsed.data.actionItems.map((ai, i) => ({
        id: `ai-${Date.now()}-${i}`,
        text: ai.text,
        assigneeId: ai.assigneeId,
        converted: false,
      })),
    };
    db.saveProject({ ...project, meetings: [meeting, ...project.meetings] });
    notifyWorkspaceUpdated(req.user!.id, 'meeting_created', project.id);
    res.status(201).json({ meeting, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post(
    '/api/v1/projects/:projectId/meetings/:meetingId/action-items',
    requireAuth,
    requirePerm('canConvertActionItems'),
    (req: AuthenticatedRequest, res) => {
      const project = getAuthorizedProject(req, res);
      if (!project) return;
      const meetingId = String(req.params.meetingId);
      const parsed = z.object({
        text: z.string().trim().min(2).max(200),
        assigneeId: z.string().min(1),
      }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Action item text and assignee are required' });
        return;
      }
      db.saveProject({
        ...project,
        meetings: project.meetings.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                actionItems: [
                  ...m.actionItems,
                  { id: `ai-${Date.now()}`, text: parsed.data.text, assigneeId: parsed.data.assigneeId, converted: false },
                ],
              }
            : m
        ),
      });
      notifyWorkspaceUpdated(req.user!.id, 'meeting_updated', project.id);
      res.status(201).json({ workspace: buildSanitizedWorkspace(req.user!) });
    }
  );

  app.post(
    '/api/v1/projects/:projectId/meetings/:meetingId/action-items/:itemId/convert',
    requireAuth,
    requirePerm('canConvertActionItems'),
    (req: AuthenticatedRequest, res) => {
      const project = getAuthorizedProject(req, res);
      if (!project) return;
      const meetingId = String(req.params.meetingId);
      const itemId = String(req.params.itemId);
      const meeting = project.meetings.find((m) => m.id === meetingId);
      const item = meeting?.actionItems.find((a) => a.id === itemId);
      if (!meeting || !item) {
        res.status(404).json({ error: 'Action item not found' });
        return;
      }
      if (item.converted) {
        res.status(400).json({ error: 'Action item already converted' });
        return;
      }
      const newKey = `${project.key}-${project.nextSeq}`;
      const todoCol = project.columns.find((c) => c.category === 'todo') ?? project.columns[0];
      const newTaskId = `t-${Date.now()}`;
      const newTask: Task = {
        id: newTaskId,
        key: newKey,
        columnId: todoCol.id,
        position: 0,
        issueType: 'task',
        title: item.text,
        description: `Converted from meeting "${meeting.title}" (${meeting.date}).`,
        priority: 'medium',
        assigneeId: item.assigneeId || req.user!.id,
        startDate: relDate(0),
        dueDate: relDate(5),
        storyPoints: 3,
        tags: ['Meeting'],
        blockedBy: [],
        watchers: [req.user!.id],
        customFields: {},
        subtasks: [],
        timeLogs: [],
        comments: [],
        attachments: [],
        activity: [{ id: `act-${Date.now()}`, userId: req.user!.id, text: `Converted from meeting "${meeting.title}"`, createdAt: new Date().toISOString() }],
      };
      db.saveProject({
        ...project,
        nextSeq: project.nextSeq + 1,
        tasks: [newTask, ...project.tasks],
        meetings: project.meetings.map((m) =>
          m.id === meetingId
            ? {
                ...m,
                actionItems: m.actionItems.map((ai) =>
                  ai.id === itemId ? { ...ai, converted: true, convertedTaskId: newTaskId } : ai
                ),
              }
            : m
        ),
      });
      notifyWorkspaceUpdated(req.user!.id, 'action_item_converted', project.id);
      res.status(201).json({ task: newTask, workspace: buildSanitizedWorkspace(req.user!) });
    }
  );

  // --- Repository & DevOps (+ Real Git Webhook Endpoint) ---
  app.post('/api/v1/projects/:projectId/repo/prs', requireAuth, requirePerm('canManageRepo'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(3).max(160),
      branch: z.string().trim().regex(/^[a-zA-Z0-9._/-]{2,80}$/, 'Invalid git branch name'),
      linkedTask: z.string().trim().max(30).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid PR payload' });
      return;
    }
    const maxNum = project.repo.prs.reduce((m, pr) => Math.max(m, pr.number), 100);
    const pr = {
      id: `pr-${Date.now()}`,
      number: maxNum + 1,
      title: parsed.data.title,
      authorId: req.user!.id,
      branch: parsed.data.branch,
      status: 'Open' as const,
      linkedTask: parsed.data.linkedTask,
      approvals: 0,
    };
    db.saveProject({
      ...project,
      repo: { ...project.repo, prs: [pr, ...project.repo.prs] },
    });
    notifyWorkspaceUpdated(req.user!.id, 'pr_created', project.id);
    res.status(201).json({ pr, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/repo/prs/:prId/merge', requireAuth, requirePerm('canMergePR'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const prId = String(req.params.prId);
    const pr = project.repo.prs.find((p) => p.id === prId);
    if (!pr) {
      res.status(404).json({ error: 'Pull request not found' });
      return;
    }
    const nowIso = new Date().toISOString();
    const commitHash = crypto.randomBytes(4).toString('hex').slice(0, 7);
    const withMerge: Project = {
      ...project,
      repo: {
        ...project.repo,
        prs: project.repo.prs.map((p) => (p.id === prId ? { ...p, status: 'Merged' } : p)),
        commits: [
          {
            id: `cm-${Date.now()}`,
            hash: commitHash,
            message: `Merge PR #${pr.number}: ${pr.title}`,
            authorId: req.user!.id,
            timestamp: nowIso,
          },
          ...project.repo.commits,
        ].slice(0, 30),
        dora: {
          ...project.repo.dora,
          deployFreqPerWeek: project.repo.dora.deployFreqPerWeek + 1,
        },
      },
    };
    const outcome = applyPRMergeAutomations(withMerge, { ...pr, status: 'Merged' }, db.getUsers());
    db.saveProject(outcome.project);
    dispatchAutomationSideEffects(outcome.project, outcome, req.user!.id);
    db.appendAudit({
      userId: req.user!.id,
      action: `merged PR #${pr.number}`,
      target: pr.title,
      project: project.name,
      projectId: project.id,
      category: 'repo',
    });
    notifyWorkspaceUpdated(req.user!.id, 'pr_merged', project.id);
    res.json({ triggered: outcome.triggered, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/repo/builds', requireAuth, requirePerm('canManageRepo'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const nowIso = new Date().toISOString();
    const nextVersion = `v2.${project.repo.deployments.length + 15}.0`;
    db.saveProject({
      ...project,
      repo: {
        ...project.repo,
        ciStatus: 'Passing',
        lastBuildTime: nowIso,
        deployments: [
          { id: `dep-${Date.now()}`, env: 'Staging', version: nextVersion, status: 'Healthy' as const, timestamp: nowIso },
          ...project.repo.deployments,
        ].slice(0, 10),
      },
    });
    db.appendAudit({
      userId: req.user!.id,
      action: 'triggered CI/CD pipeline',
      target: `${project.repo.name} (${nextVersion})`,
      project: project.name,
      projectId: project.id,
      category: 'repo',
    });
    notifyWorkspaceUpdated(req.user!.id, 'build_completed', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  // Real inbound GitHub/GitLab webhook endpoint (HMAC-SHA256 verified when GIT_WEBHOOK_SECRET is configured)
  app.post('/api/v1/webhooks/git/:projectId', (req, res) => {
    const secret = process.env.GIT_WEBHOOK_SECRET;
    if (secret) {
      const sig = String(req.headers['x-hub-signature-256'] || '');
      const expected = `sha256=${crypto.createHmac('sha256', secret).update(JSON.stringify(req.body)).digest('hex')}`;
      if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        res.status(401).json({ error: 'Invalid webhook signature' });
        return;
      }
    }
    const project = db.getProjectById(String(req.params.projectId));
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }
    const commitMsg = typeof req.body?.commitMessage === 'string' ? req.body.commitMessage : 'Webhook push event';
    const hash = typeof req.body?.sha === 'string' ? req.body.sha.slice(0, 7) : crypto.randomBytes(4).toString('hex').slice(0, 7);
    db.saveProject({
      ...project,
      repo: {
        ...project.repo,
        commits: [
          { id: `cm-wh-${Date.now()}`, hash, message: commitMsg, authorId: 'u1', timestamp: new Date().toISOString() },
          ...project.repo.commits,
        ].slice(0, 30),
      },
    });
    notifyWorkspaceUpdated('webhook', 'git_webhook', project.id);
    res.json({ accepted: true, hash });
  });

  // --- Structured Automations ---
  const conditionSchema = z.object({
    field: z.enum(['column_category', 'priority', 'severity', 'burn_rate_gt', 'has_tag', 'issue_type']),
    operator: z.enum(['eq', 'neq', 'gt', 'contains']),
    value: z.string().trim().min(1).max(80),
  });
  const actionSchema = z.object({
    type: z.enum([
      'complete_subtasks',
      'set_priority',
      'assign_user',
      'set_project_health',
      'move_linked_task_done',
      'add_task_comment',
      'create_followup_task',
      'notify_leads',
      'webhook',
    ]),
    value: z.string().max(300).optional(),
  });

  app.post('/api/v1/projects/:projectId/automations', requireAuth, requirePerm('canManageAutomations'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(100),
      trigger: z.enum(['task_moved', 'task_created', 'issue_created', 'time_logged', 'expense_approved', 'pr_merged']),
      conditions: z.array(conditionSchema).default([]),
      actions: z.array(actionSchema).min(1),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Automation name, trigger, and at least one action are required' });
      return;
    }
    const rule: AutomationRule = {
      id: `aut-${Date.now()}`,
      name: parsed.data.name,
      trigger: parsed.data.trigger,
      conditions: parsed.data.conditions as AutomationCondition[],
      actions: parsed.data.actions,
      enabled: true,
      runs: 0,
    };
    db.saveProject({ ...project, automations: [rule, ...project.automations] });
    db.appendAudit({
      userId: req.user!.id,
      action: 'created automation rule',
      target: rule.name,
      project: project.name,
      projectId: project.id,
      category: 'automation',
    });
    notifyWorkspaceUpdated(req.user!.id, 'automation_created', project.id);
    res.status(201).json({ rule, workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/automations/:ruleId', requireAuth, requirePerm('canManageAutomations'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const ruleId = String(req.params.ruleId);
    const enabled = Boolean(req.body?.enabled);
    db.saveProject({
      ...project,
      automations: project.automations.map((a) => (a.id === ruleId ? { ...a, enabled } : a)),
    });
    notifyWorkspaceUpdated(req.user!.id, 'automation_toggled', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/automations/:ruleId', requireAuth, requirePerm('canManageAutomations'), (req: AuthenticatedRequest, res) => {
    const project = getAuthorizedProject(req, res);
    if (!project) return;
    const ruleId = String(req.params.ruleId);
    db.saveProject({ ...project, automations: project.automations.filter((a) => a.id !== ruleId) });
    notifyWorkspaceUpdated(req.user!.id, 'automation_deleted', project.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Notifications ---
  app.patch('/api/v1/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    db.markAllNotificationsRead(req.user!.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/notifications/:notifId/read', requireAuth, (req: AuthenticatedRequest, res) => {
    db.markNotificationRead(String(req.params.notifId), req.user!.id);
    res.json({ workspace: buildSanitizedWorkspace(req.user!) });
  });

  // --- Static Frontend Serving (Production) ---
  if (options.serveStaticDir && fs.existsSync(options.serveStaticDir)) {
    app.use(express.static(options.serveStaticDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(options.serveStaticDir!, 'index.html'));
    });
  }

  return { app, server, db, wss };
}
