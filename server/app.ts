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
import { getPermissions, ROLES } from '../src/constants/rbac.js';
import { createDefaultColumns } from '../src/data/seed.js';
import type {
  AutomationCondition,
  AutomationRule,
  ChangeRequest,
  ClientPortalConfig,
  Deliverable,
  DoraMetrics,
  Expense,
  FileFolder,
  IntakeItem,
  Issue,
  Meeting,
  Objective,
  Permissions,
  Project,
  ProjectDoc,
  ProjectFile,
  PullRequest,
  Release,
  Repository,
  Requirement,
  Task,
  TaskTemplate,
  User,
  WorkflowGuardrails,
} from '../src/types/index.js';
import {
  applyBudgetAutomations,
  applyIssueAutomations,
  applyPRMergeAutomations,
  applyTaskMoveAutomations,
  evaluateAutomations,
} from '../src/utils/automations.js';
import { diffCalendarDays, relDate } from '../src/utils/dates.js';
import {
  analyzeRequirementChangeImpact,
  buildComplianceExportPack,
  evaluateReleaseReadiness,
  evaluateTaskTransition,
  renderComplianceHtml,
  shiftDateByFrequency,
} from '../src/utils/delivery.js';
import { isDoneColumnId } from '../src/utils/financials.js';
import { hasDependencyCycle } from '../src/utils/scheduling.js';
import {
  clearSessionCookie,
  getClientIp,
  hashSessionToken,
  parseCookieHeader,
  sanitizeWorkspaceForUser,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  userCanAccessProject,
  verifyPassword,
} from './auth.js';
import { FlowBoardDB, OptimisticLockError } from './db.js';
import { createEmailTransport } from './email.js';
import { buildMeetingIcs, buildWorkspaceIcs } from './ics.js';
import { runDeliveryCopilot } from './copilot.js';
import { handleMcpRequest } from './mcp.js';
import { PostgresFlowBoardDB } from './postgres-db.js';
import { runReminderSweep } from './reminders.js';
import { LocalDiskStorage, type StorageProvider, validateUploadedBuffer, VercelBlobStorage } from './storage.js';
import type { AdminBootstrapConfig, FlowBoardStore, SeedMode } from './store.js';
import {
  buildOtpAuthUri,
  createTotpChallengeToken,
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  verifyTotpChallengeToken,
  verifyTotpCode,
} from './totp.js';

interface AuthenticatedRequest extends Request {
  user?: User;
  perms?: Permissions;
  sessionId?: string;
}

export interface ServerOptions {
  dbPath?: string;
  databaseUrl?: string;
  seedMode?: SeedMode;
  adminConfig?: AdminBootstrapConfig;
  uploadsDir?: string;
  storage?: StorageProvider;
  allowDemoLogin?: boolean;
  allowPublicRegistration?: boolean;
  serveStaticDir?: string;
  enableReminderTimer?: boolean;
  useWebSocket?: boolean;
}

function createRateLimiter(db: FlowBoardStore, bucket: string, maxRequests: number, windowMs: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `${bucket}:${getClientIp(req)}`;
    try {
      const allowed = await db.consumeRateLimit(key, maxRequests, windowMs);
      if (!allowed) {
        res.status(429).json({ error: 'Too many authentication attempts. Please try again shortly.' });
        return;
      }
      next();
    } catch {
      next();
    }
  };
}

function isSafeOutboundWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('169.254.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^fc|^fd|^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function bumpDocVersion(currentVersion: string): string {
  const match = /^v?(\d+)(?:\.(\d+))?/.exec(currentVersion.trim());
  if (!match) return 'v1.1';
  const major = Number(match[1]);
  const minor = Number(match[2] ?? 0) + 1;
  return `v${major}.${minor}`;
}

function extractTaskKey(text: string, projectKey: string): string {
  const re = new RegExp(`\\b(${projectKey}-\\d+)\\b`, 'i');
  const m = re.exec(text || '');
  return m ? m[1].toUpperCase() : '';
}

/**
 * Computes honest DORA metrics strictly from real stored deployments and merged PRs.
 * Returns null if there are zero recorded deployments so we never fabricate numbers.
 */
function computeRealDora(repo: Repository): DoraMetrics | null {
  const deployments = repo.deployments || [];
  if (deployments.length === 0) return null;

  const now = Date.now();
  const weekMs = 7 * 86_400_000;
  const recent30d = deployments.filter((d) => now - Date.parse(d.timestamp) <= 30 * 86_400_000);
  const sample = recent30d.length > 0 ? recent30d : deployments;

  const oldestTs = Math.min(...sample.map((d) => Date.parse(d.timestamp) || now));
  const spanWeeks = Math.max(1, (now - oldestTs) / weekMs);
  const deployFreqPerWeek = Math.round((sample.length / spanWeeks) * 10) / 10;

  const failedCount = sample.filter((d) => d.status === 'Failed').length;
  const changeFailurePct = Math.round((failedCount / sample.length) * 1000) / 10;

  const mergedPrs = (repo.prs || []).filter((pr) => pr.status === 'Merged' && pr.createdAt && pr.mergedAt);
  const leadTimeHours =
    mergedPrs.length > 0
      ? Math.round(
          (mergedPrs.reduce((sum, pr) => {
            const diff = Math.max(0.1, (Date.parse(pr.mergedAt!) - Date.parse(pr.createdAt!)) / 3_600_000);
            return sum + diff;
          }, 0) /
            mergedPrs.length) *
            10
        ) / 10
      : 0;

  // Approximate MTTR from Failed -> next Healthy deployment interval
  const chrono = [...deployments].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const recoveryHours: number[] = [];
  for (let i = 0; i < chrono.length; i++) {
    if (chrono[i].status === 'Failed') {
      const nextHealthy = chrono.slice(i + 1).find((d) => d.status === 'Healthy' && d.env === chrono[i].env);
      if (nextHealthy) {
        recoveryHours.push(Math.max(0.1, (Date.parse(nextHealthy.timestamp) - Date.parse(chrono[i].timestamp)) / 3_600_000));
      }
    }
  }
  const mttrHours =
    recoveryHours.length > 0
      ? Math.round((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length) * 10) / 10
      : 0;

  return {
    deployFreqPerWeek,
    leadTimeHours,
    changeFailurePct,
    mttrHours,
    sampleSize: sample.length,
  };
}

export function createServerApp(options: ServerOptions = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  const databaseUrl =
    options.databaseUrl ?? (options.dbPath ? undefined : process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL);
  const seedMode: SeedMode =
    options.seedMode ?? (process.env.PRODUCTION_SEED_MODE === 'clean' || (isProd && Boolean(databaseUrl)) ? 'clean' : 'demo');
  const adminConfig: AdminBootstrapConfig = options.adminConfig ?? {
    email: process.env.ADMIN_EMAIL,
    name: process.env.ADMIN_NAME,
    password: process.env.ADMIN_PASSWORD,
    orgName: process.env.ADMIN_ORG_NAME,
  };

  const allowDemoLogin =
    options.allowDemoLogin ?? (isProd ? process.env.ALLOW_DEMO_LOGIN === 'true' : process.env.ALLOW_DEMO_LOGIN !== 'false');
  const allowPublicRegistration =
    options.allowPublicRegistration ?? process.env.ALLOW_PUBLIC_REGISTRATION === 'true';

  const useBlob = Boolean(!options.storage && !options.uploadsDir && process.env.BLOB_READ_WRITE_TOKEN);
  const storage: StorageProvider =
    options.storage ??
    (useBlob
      ? new VercelBlobStorage()
      : new LocalDiskStorage(options.uploadsDir ?? path.resolve(process.cwd(), 'data', 'uploads')));

  const storageMode: 'local' | 'blob' = storage.mode === 'blob' ? 'blob' : 'local';
  const emailTransport = createEmailTransport();
  const db: FlowBoardStore = databaseUrl
    ? new PostgresFlowBoardDB({ connectionString: databaseUrl, seedMode, adminConfig })
    : new FlowBoardDB(options.dbPath ?? path.resolve(process.cwd(), 'data', 'flowboard.db'), { seedMode, adminConfig });

  const app = express();
  app.set('trust proxy', 1);
  const server = http.createServer(app);

  // Scoped WebSocket real-time hub (disabled in stateless serverless functions)
  const useWebSocket = options.useWebSocket ?? !process.env.VERCEL;
  const wss = useWebSocket ? new WebSocketServer({ server, path: '/ws' }) : null;
  const clientsByUser = new Map<string, { orgId: string; sockets: Set<WebSocket> }>();

  function getOnlineUserIds(orgId?: string): string[] {
    const out: string[] = [];
    for (const [uid, entry] of clientsByUser.entries()) {
      if (!orgId || entry.orgId === orgId) out.push(uid);
    }
    return out;
  }

  async function broadcastEvent(
    payload: Record<string, unknown>,
    projectId?: string | null,
    orgId?: string | null
  ): Promise<void> {
    if (!wss || clientsByUser.size === 0) return;
    const message = JSON.stringify(payload);
    for (const [userId, entry] of clientsByUser.entries()) {
      if (orgId && entry.orgId !== orgId) continue;
      if (projectId) {
        const u = await db.getUserById(userId);
        if (!u || !userCanAccessProject(u, projectId)) continue;
      }
      for (const ws of entry.sockets) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(message);
        }
      }
    }
  }

  wss?.on('connection', async (ws, req) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (origin && host) {
      try {
        if (new URL(origin).host !== host) {
          ws.close(4003, 'Forbidden origin');
          return;
        }
      } catch {
        ws.close(4003, 'Invalid origin');
        return;
      }
    }
    const cookies = parseCookieHeader(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    const auth = token ? await db.getUserBySessionToken(token) : null;
    if (!auth) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    const userId = auth.user.id;
    const orgId = auth.user.orgId || db.orgId;
    let entry = clientsByUser.get(userId);
    if (!entry) {
      entry = { orgId, sockets: new Set() };
      clientsByUser.set(userId, entry);
    }
    entry.sockets.add(ws);
    void broadcastEvent({ type: 'presence', onlineUserIds: getOnlineUserIds(orgId) }, null, orgId);

    ws.on('close', () => {
      const current = clientsByUser.get(userId);
      if (current) {
        current.sockets.delete(ws);
        if (current.sockets.size === 0) clientsByUser.delete(userId);
      }
      void broadcastEvent({ type: 'presence', onlineUserIds: getOnlineUserIds(orgId) }, null, orgId);
    });
  });

  function notifyWorkspaceUpdated(actorId: string, event: string, projectId?: string, orgId?: string): void {
    const targetOrgId = orgId ?? clientsByUser.get(actorId)?.orgId ?? null;
    void broadcastEvent(
      {
        type: 'workspace_updated',
        actorId,
        event,
        projectId: projectId ?? null,
        onlineUserIds: getOnlineUserIds(targetOrgId ?? undefined),
        timestamp: new Date().toISOString(),
      },
      projectId ?? null,
      targetOrgId
    );
  }

  // Background reminder sweep timer (every 5 min when enabled)
  let reminderInterval: ReturnType<typeof setInterval> | null = null;
  if (options.enableReminderTimer) {
    void runReminderSweep(db, emailTransport);
    reminderInterval = setInterval(() => {
      void runReminderSweep(db, emailTransport);
    }, 5 * 60_000);
    server.on('close', () => {
      if (reminderInterval) clearInterval(reminderInterval);
    });
  }

  // Security middleware
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'blob:', 'data:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          frameSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  // Defense-in-depth CSRF protection (Origin + Fetch Metadata) on mutating cookie-authenticated API calls
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    if (req.path.startsWith('/api/v1/webhooks/git/')) {
      next();
      return;
    }
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer fb_pat_')) {
      next();
      return;
    }
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite === 'cross-site') {
      res.status(403).json({ error: 'Cross-site request blocked (CSRF protection)' });
      return;
    }
    const origin = req.headers.origin;
    const host = req.get('host');
    if (typeof origin === 'string' && host) {
      try {
        if (new URL(origin).host !== host) {
          res.status(403).json({ error: 'Origin mismatch blocked (CSRF protection)' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Invalid Origin header' });
        return;
      }
    }
    next();
  });
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  app.use(cookieParser());

  // Multer uploads in memory so magic-byte validation + Vercel Blob / local disk persistence work identically
  // Vercel Functions cap request bodies at 4.5 MB, so cap serverless uploads at 4 MB.
  const serverlessMaxBytes = 4 * 1024 * 1024;
  const createUploadMiddleware = (maxBytes: number) =>
    multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: process.env.VERCEL ? Math.min(maxBytes, serverlessMaxBytes) : maxBytes },
    });

  const persistUploadedFile = async (file: Express.Multer.File, mimeType: string): Promise<string> => {
    const safeBase = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const key = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeBase}`;
    return storage.saveBuffer(key, file.buffer, mimeType);
  };

  const taskUpload = createUploadMiddleware(10 * 1024 * 1024);
  const vaultUpload = createUploadMiddleware(25 * 1024 * 1024);

  const totpSigningKey = crypto
    .createHash('sha256')
    .update(process.env.CRON_SECRET || process.env.DATABASE_URL || 'flowboard-totp-challenge-dev-key')
    .digest('hex');

  async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
    const authHeader = String(req.headers.authorization || '');
    if (authHeader.startsWith('Bearer ')) {
      const rawPat = authHeader.slice(7).trim();
      const patResolved = await db.getUserByApiToken(rawPat);
      if (!patResolved) {
        res.status(401).json({ error: 'API token is invalid or expired' });
        return;
      }
      req.user = patResolved.user;
      req.perms = getPermissions(patResolved.user.role);
      req.sessionId = `pat:${patResolved.tokenId}`;
      next();
      return;
    }
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const resolved = await db.getUserBySessionToken(token);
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

  function userOrgId(user?: User): string {
    return user?.orgId || db.orgId;
  }

  async function getEffectivePublicRegistration(): Promise<boolean> {
    const persisted = await db.getPlatformSetting('allow_public_registration');
    if (persisted === 'true') return true;
    if (persisted === 'false') return false;
    return allowPublicRegistration;
  }

  function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
    if (!req.user?.isSuperAdmin) {
      res.status(403).json({ error: 'Forbidden: Platform Super Admin privilege required' });
      return;
    }
    next();
  }

  async function getAuthorizedProject(req: AuthenticatedRequest, res: Response): Promise<Project | null> {
    const projectId = String(req.params.projectId || req.params.id || '');
    const project = await db.getProjectById(projectId, userOrgId(req.user));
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

  function getExpectedRevision(req: Request): number | undefined {
    const hdr = req.headers['x-expected-revision'];
    if (typeof hdr === 'string' && /^\d+$/.test(hdr.trim())) {
      return Number(hdr.trim());
    }
    if (typeof req.body?.expectedRevision === 'number' && Number.isInteger(req.body.expectedRevision)) {
      return req.body.expectedRevision;
    }
    return undefined;
  }

  async function buildSanitizedWorkspace(actor: User) {
    const orgId = userOrgId(actor);
    const meta = await db.getOrgMeta(orgId);
    const orgUsers = await db.getUsers(orgId);
    const orgUserIds = new Set(orgUsers.map((u) => u.id));
    return sanitizeWorkspaceForUser(
      {
        schemaVersion: meta.schemaVersion,
        organizationName: meta.name,
        theme: meta.theme,
        users: orgUsers,
        projects: await db.getProjects(orgId),
        auditLog: await db.getAuditLogs(200, orgId),
        notifications: await db.getNotifications(150, orgId),
        onlineUserIds: getOnlineUserIds().filter((id) => orgUserIds.has(id)),
        allowDemoLogin,
      },
      actor
    );
  }

  /**
   * Wrapper around db.saveProject that translates OptimisticLockError into HTTP 409 Conflict
   * with fresh workspace payload so the client can immediately recover without losing visibility.
   */
  async function saveProjectWithLock(req: AuthenticatedRequest, res: Response, project: Project): Promise<Project | null> {
    try {
      return await db.saveProject(project, getExpectedRevision(req), userOrgId(req.user));
    } catch (err) {
      if (err instanceof OptimisticLockError) {
        res.status(409).json({
          error: err.message,
          code: 'OPTIMISTIC_LOCK_CONFLICT',
          currentRevision: err.currentRevision,
          workspace: req.user ? await buildSanitizedWorkspace(req.user) : undefined,
        });
        return null;
      }
      throw err;
    }
  }

  async function dispatchAutomationSideEffects(
    project: Project,
    outcome: ReturnType<typeof evaluateAutomations>,
    actorId: string,
    orgId?: string
  ): Promise<void> {
    for (const notif of outcome.notifications) {
      await db.addNotification(
        {
          userId: notif.userId,
          type: 'automation',
          title: notif.title,
          body: notif.body,
          projectId: project.id,
          taskId: notif.taskId,
          targetTab: notif.taskId ? 'board' : 'automations',
        },
        orgId
      );
    }
    if (outcome.triggered.length > 0) {
      await db.appendAudit(
        {
          userId: actorId,
          action: 'triggered automation',
          target: outcome.triggered.join(', '),
          project: project.name,
          projectId: project.id,
          category: 'automation',
        },
        orgId
      );
    }
    for (const wh of outcome.webhooks) {
      if (!isSafeOutboundWebhookUrl(wh.url)) continue;
      // Fire-and-forget SSRF-safe Slack/Teams/Webhook dispatch (5s timeout, HTTPS public hosts only)
      void fetch(wh.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'FlowBoard-Enterprise/5.0' },
        body: JSON.stringify({
          text: `[FlowBoard • ${project.name}] ${String(wh.payload.rule || 'Automation triggered')}`,
          ...wh.payload,
        }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    }
  }

  const authRateLimiter = createRateLimiter(db, 'auth', 40, 60_000);

  // --- Health, Cron & Auth Config ---
  app.get('/api/v1/health', async (_req, res) => {
    try {
      const meta = await db.getOrgMeta();
      const effectivePublicReg = await getEffectivePublicRegistration();
      res.json({
        status: 'ok',
        organization: meta.name,
        schemaVersion: meta.schemaVersion,
        db: db.storageEngine,
        storage: storage.mode,
        mode: isProd ? 'production' : 'development',
        emailProvider: emailTransport.providerName,
        allowDemoLogin,
        allowPublicRegistration: effectivePublicReg,
        wsEnabled: useWebSocket,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      console.error('[health] Database health check failed:', err);
      res.status(503).json({
        status: 'error',
        db: db.storageEngine,
        error: 'Database unavailable',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Vercel Cron / External Scheduler endpoint for scheduled reminders across all workspaces
  app.get('/api/v1/cron/reminders', async (req: Request, res: Response) => {
    const cronSecret = process.env.CRON_SECRET || '';
    if (!cronSecret) {
      res.status(401).json({ error: 'CRON_SECRET is not configured on this server' });
      return;
    }
    const authHeader = String(req.headers.authorization || '');
    const expected = `Bearer ${cronSecret}`;
    if (
      authHeader.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(authHeader), Buffer.from(expected))
    ) {
      res.status(401).json({ error: 'Invalid cron authorization token' });
      return;
    }
    const created = await runReminderSweep(db, emailTransport);
    res.json({ ok: true, created, timestamp: new Date().toISOString() });
  });

  app.get('/api/v1/auth/config', async (_req, res) => {
    const effectivePublicReg = await getEffectivePublicRegistration();
    const demoUsers = allowDemoLogin
      ? (await db.getUsers()).map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role,
          title: u.title,
          initials: u.initials,
          color: u.color,
        }))
      : [];
    res.json({ allowDemoLogin, allowPublicRegistration: effectivePublicReg, wsEnabled: useWebSocket, demoUsers });
  });

  // --- Auth Routes ---
  const completeLoginSession = async (req: Request, res: Response, user: User, methodNote?: string) => {
    const { token } = await db.createSession(user.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    await db.appendAudit(
      {
        userId: user.id,
        action: methodNote ? `signed in (${methodNote})` : 'signed in',
        target: user.email,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
        details: `IP: ${getClientIp(req)}`,
      },
      userOrgId(user)
    );
    const workspace = await buildSanitizedWorkspace(user);
    const safeUser = workspace.users.find((u) => u.id === user.id) ?? user;
    res.json({ user: safeUser, workspace });
  };

  app.post('/api/v1/auth/login', authRateLimiter, async (req, res) => {
    const parsed = z
      .object({
        email: z.string().email(),
        password: z.string().min(1),
        totpCode: z.string().trim().max(32).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required' });
      return;
    }
    const found = await db.getUserAuthByEmail(parsed.data.email);
    if (!found || found.user.status === 'disabled' || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const totp = await db.getUserTotpAuth(found.user.id);
    if (totp?.enabled && totp.secret) {
      if (!parsed.data.totpCode) {
        const challengeToken = createTotpChallengeToken(found.user.id, totpSigningKey);
        res.json({ requiresTotp: true, challengeToken });
        return;
      }
      const validTotp = verifyTotpCode(totp.secret, parsed.data.totpCode);
      const validRecovery = !validTotp
        ? await db.consumeRecoveryCodeHash(found.user.id, hashSessionToken(normalizeRecoveryCode(parsed.data.totpCode)))
        : false;
      if (!validTotp && !validRecovery) {
        res.status(401).json({ error: 'Invalid authenticator or recovery code' });
        return;
      }
      await completeLoginSession(req, res, found.user, validRecovery ? '2FA recovery' : '2FA');
      return;
    }

    await completeLoginSession(req, res, found.user);
  });

  app.post('/api/v1/auth/verify-2fa', authRateLimiter, async (req, res) => {
    const parsed = z
      .object({
        challengeToken: z.string().min(10),
        code: z.string().trim().min(4).max(32),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid challenge token and 6-digit code are required' });
      return;
    }
    const userId = verifyTotpChallengeToken(parsed.data.challengeToken, totpSigningKey);
    if (!userId) {
      res.status(401).json({ error: '2FA verification challenge expired. Please sign in again.' });
      return;
    }
    const user = await db.getUserById(userId);
    const totp = user ? await db.getUserTotpAuth(user.id) : null;
    if (!user || user.status !== 'active' || !totp?.enabled || !totp.secret) {
      res.status(401).json({ error: 'Account unavailable for 2FA verification' });
      return;
    }
    const validTotp = verifyTotpCode(totp.secret, parsed.data.code);
    const validRecovery = !validTotp
      ? await db.consumeRecoveryCodeHash(user.id, hashSessionToken(normalizeRecoveryCode(parsed.data.code)))
      : false;
    if (!validTotp && !validRecovery) {
      res.status(401).json({ error: 'Invalid authenticator or recovery code' });
      return;
    }
    await completeLoginSession(req, res, user, validRecovery ? '2FA recovery' : '2FA');
  });

  app.post('/api/v1/auth/2fa/setup', requireAuth, async (req: AuthenticatedRequest, res) => {
    const secret = generateTotpSecret();
    const otpAuthUri = buildOtpAuthUri({
      issuer: 'FlowBoard Enterprise',
      email: req.user!.email,
      secret,
    });
    const recoveryCodes = generateRecoveryCodes(8);
    res.json({ secret, otpAuthUri, recoveryCodes });
  });

  app.post('/api/v1/auth/2fa/enable', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        secret: z.string().trim().min(16).max(64),
        code: z.string().trim().min(6).max(12),
        recoveryCodes: z.array(z.string().min(6).max(20)).min(4).max(12),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid TOTP secret, 6-digit code, and recovery codes are required' });
      return;
    }
    if (!verifyTotpCode(parsed.data.secret, parsed.data.code)) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator code. Check your device clock and try again.' });
      return;
    }
    const recoveryHashes = parsed.data.recoveryCodes.map((c) => hashSessionToken(normalizeRecoveryCode(c)));
    await db.setUserTotp(req.user!.id, { enabled: true, secret: parsed.data.secret, recoveryHashes });
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'enabled 2FA authenticator',
        target: req.user!.email,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    const updatedUser = (await db.getUserById(req.user!.id))!;
    res.json({ ok: true, user: updatedUser, workspace: await buildSanitizedWorkspace(updatedUser) });
  });

  app.post('/api/v1/auth/2fa/disable', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({ currentPassword: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Current password is required to disable 2FA' });
      return;
    }
    const found = await db.getUserAuthByEmail(req.user!.email);
    if (!found || !verifyPassword(parsed.data.currentPassword, found.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
    await db.setUserTotp(req.user!.id, { enabled: false, secret: '', recoveryHashes: [] });
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'disabled 2FA authenticator',
        target: req.user!.email,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    const updatedUser = (await db.getUserById(req.user!.id))!;
    res.json({ ok: true, user: updatedUser, workspace: await buildSanitizedWorkspace(updatedUser) });
  });

  // --- Personal API Tokens (PATs) ---
  app.get('/api/v1/auth/tokens', requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json({ tokens: await db.listApiTokens(req.user!.id) });
  });

  app.post('/api/v1/auth/tokens', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(60),
        expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Token name (2–60 chars) is required' });
      return;
    }
    const created = await db.createApiToken(req.user!.id, parsed.data.name, parsed.data.expiresInDays ?? 90);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created personal API token',
        target: `${created.record.name} (${created.record.prefix}…)`,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    res.status(201).json(created);
  });

  app.delete('/api/v1/auth/tokens/:tokenId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ok = await db.revokeApiToken(String(req.params.tokenId), req.user!.id);
    if (!ok) {
      res.status(404).json({ error: 'API token not found' });
      return;
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'revoked personal API token',
        target: String(req.params.tokenId),
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    res.json({ ok: true });
  });

  // --- Built-in RBAC-Enforced MCP Server (Streamable HTTP JSON-RPC 2.0) ---
  app.post('/api/v1/mcp', requireAuth, async (req: AuthenticatedRequest, res) => {
    const result = await handleMcpRequest(req.body as Record<string, unknown>, req.user!, db);
    if (result.status === 202) {
      res.status(202).end();
      return;
    }
    res.status(result.status).json(result.payload);
  });

  app.post('/api/v1/auth/register', authRateLimiter, async (req, res) => {
    if (!(await getEffectivePublicRegistration())) {
      res.status(403).json({ error: 'Registration is invitation-only. Ask a workspace admin for an invite link or token.' });
      return;
    }
    const parsed = z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().email(),
      password: z.string().min(8).max(128),
      title: z.string().trim().max(80).optional(),
      orgName: z.string().trim().min(2).max(80).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Name (2+ chars), valid email, and password (8+ chars) are required' });
      return;
    }
    if (await db.getUserAuthByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'An account with this email already exists' });
      return;
    }
    const orgName = parsed.data.orgName || `${parsed.data.name}'s Workspace`;
    const { user: created, orgId } = await db.createOrganizationWithAdmin({
      orgName,
      name: parsed.data.name,
      email: parsed.data.email,
      password: parsed.data.password,
      title: parsed.data.title || 'Workspace Owner',
    });
    const { token } = await db.createSession(created.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    await db.appendAudit(
      {
        userId: created.id,
        action: 'created team workspace',
        target: `${orgName} (${created.email})`,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      orgId
    );
    const workspace = await buildSanitizedWorkspace(created);
    res.status(201).json({ user: workspace.users.find((u) => u.id === created.id) ?? created, workspace });
  });

  app.post('/api/v1/auth/forgot-password', authRateLimiter, async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email address is required' });
      return;
    }
    const found = await db.getUserAuthByEmail(parsed.data.email);
    // Always return identical 200 response to prevent email enumeration
    if (found && found.user.status !== 'disabled') {
      const resetToken = await db.createPasswordResetInvite(found.user.id);
      if (resetToken) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
        const host = req.get('host') || 'flow-board-enterprise.vercel.app';
        const resetUrl = `${proto}://${host}/?invite=${encodeURIComponent(resetToken)}`;
        await emailTransport.send({
          to: found.user.email,
          subject: 'Reset your FlowBoard Enterprise password',
          text: `Hi ${found.user.name},\n\nUse this single-use link (valid for 72 hours) to set a new password:\n${resetUrl}\n\nOr paste token: ${resetToken}`,
        });
        await db.appendAudit(
          {
            userId: found.user.id,
            action: 'requested password recovery',
            target: found.user.email,
            project: 'Workspace',
            projectId: null,
            category: 'auth',
          },
          userOrgId(found.user)
        );
      }
    }
    res.json({
      ok: true,
      message: 'If an active account matches that email, a password recovery link has been dispatched.',
    });
  });

  app.post('/api/v1/auth/accept-invite', authRateLimiter, async (req, res) => {
    const parsed = z.object({
      token: z.string().min(10),
      password: z.string().min(8).max(128),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid invite token and password (8+ chars) are required' });
      return;
    }
    const activated = await db.acceptInvite(parsed.data.token, parsed.data.password);
    if (!activated) {
      res.status(400).json({ error: 'Invite token is invalid or expired' });
      return;
    }
    const { token } = await db.createSession(activated.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    await db.appendAudit(
      {
        userId: activated.id,
        action: 'accepted team invite',
        target: activated.email,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(activated)
    );
    const workspace = await buildSanitizedWorkspace(activated);
    res.json({ user: workspace.users.find((u) => u.id === activated.id) ?? activated, workspace });
  });

  app.post('/api/v1/auth/demo-login', authRateLimiter, async (req, res) => {
    if (!allowDemoLogin) {
      res.status(403).json({ error: 'Demo login is disabled in production' });
      return;
    }
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const user = await db.getUserById(userId);
    if (!user || user.status === 'disabled') {
      res.status(404).json({ error: 'Demo user not found' });
      return;
    }
    const { token } = await db.createSession(user.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    await db.appendAudit(
      {
        userId: user.id,
        action: 'signed in (demo)',
        target: `${user.name} (${ROLES[user.role].label})`,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(user)
    );
    const workspace = await buildSanitizedWorkspace(user);
    res.json({ user: workspace.users.find((u) => u.id === user.id) ?? user, workspace });
  });

  app.post('/api/v1/auth/logout', async (req: AuthenticatedRequest, res) => {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (token && typeof token === 'string') {
      const resolved = await db.getUserBySessionToken(token);
      if (resolved) {
        await db.appendAudit(
          {
            userId: resolved.user.id,
            action: 'signed out',
            target: resolved.user.email,
            project: 'Workspace',
            projectId: null,
            category: 'auth',
          },
          userOrgId(resolved.user)
        );
      }
      await db.revokeSessionByToken(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/v1/auth/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const workspace = await buildSanitizedWorkspace(req.user!);
    res.json({ user: workspace.users.find((u) => u.id === req.user!.id) ?? req.user!, sessionId: req.sessionId, workspace });
  });

  app.get('/api/v1/auth/sessions', requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json({ currentSessionId: req.sessionId, sessions: await db.listSessionsForUser(req.user!.id) });
  });

  app.delete('/api/v1/auth/sessions/:sessionId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ok = await db.revokeSessionById(String(req.params.sessionId), req.user!.id);
    if (!ok) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/v1/auth/sessions/revoke-others', requireAuth, async (req: AuthenticatedRequest, res) => {
    const revoked = await db.revokeOtherSessions(req.user!.id, req.sessionId || '');
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'revoked other sessions',
        target: `${revoked} session(s)`,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    res.json({ ok: true, revoked });
  });

  app.post('/api/v1/auth/change-password', requireAuth, authRateLimiter, async (req: AuthenticatedRequest, res) => {
    const parsed = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Current password and a new password (8+ characters) are required' });
      return;
    }
    const found = await db.getUserAuthByEmail(req.user!.email);
    if (!found || !verifyPassword(parsed.data.currentPassword, found.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
    await db.setUserPassword(req.user!.id, parsed.data.newPassword);
    await db.revokeOtherSessions(req.user!.id, req.sessionId || '');
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'changed password',
        target: req.user!.email,
        project: 'Workspace',
        projectId: null,
        category: 'auth',
      },
      userOrgId(req.user)
    );
    res.json({ ok: true });
  });

  // --- Workspace & Calendar Feed ---
  app.get('/api/v1/workspace', requireAuth, async (req: AuthenticatedRequest, res) => {
    res.json(await buildSanitizedWorkspace(req.user!));
  });

  app.get('/api/v1/calendar.ics', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ws = await buildSanitizedWorkspace(req.user!);
    const ics = buildWorkspaceIcs(ws.projects, ws.users);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="flowboard-workspace.ics"');
    res.send(ics);
  });

  app.patch('/api/v1/workspace/theme', requireAuth, async (req: AuthenticatedRequest, res) => {
    const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
    await db.setTheme(theme, userOrgId(req.user));
    res.json({ theme });
  });

  app.post('/api/v1/workspace/reset', requireAuth, requirePerm('canResetWorkspace'), async (req: AuthenticatedRequest, res) => {
    if (!req.user?.isSuperAdmin && userOrgId(req.user) !== db.orgId) {
      res.status(403).json({ error: 'Only the Platform Super Admin can reset the platform workspace' });
      return;
    }
    const currentTheme = (await db.getOrgMeta()).theme;
    const actorEmail = req.user!.email;
    await db.seedFresh(currentTheme);
    const refreshed = (await db.getUserAuthByEmail(actorEmail))?.user ?? (await db.getUsers())[0];
    const { token } = await db.createSession(refreshed.id, getClientIp(req), req.headers['user-agent'] || '');
    setSessionCookie(res, token);
    await db.appendAudit(
      {
        userId: refreshed.id,
        action: 'reset workspace data',
        target: 'Enterprise seed defaults',
        project: 'Workspace',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(refreshed)
    );
    notifyWorkspaceUpdated(refreshed.id, 'workspace_reset');
    res.json({ user: refreshed, workspace: await buildSanitizedWorkspace(refreshed) });
  });

  // --- Users & RBAC (Tenant-Scoped Invite Token Flow!) ---
  app.post('/api/v1/users', requireAuth, requirePerm('canManageUsers'), async (req: AuthenticatedRequest, res) => {
    const orgId = userOrgId(req.user);
    const parsed = z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().email(),
      password: z.string().min(8).max(128).optional(),
      role: z.enum(['admin', 'pm', 'dev', 'viewer']),
      title: z.string().trim().min(1).max(80),
      department: z.string().trim().max(60).optional(),
      hourlyRate: z.number().min(0).max(2000).optional(),
      weeklyCapacity: z.number().min(1).max(80).optional(),
      projectIds: z.array(z.string()).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user payload' });
      return;
    }
    if (await db.getUserAuthByEmail(parsed.data.email)) {
      res.status(409).json({ error: 'Email already exists' });
      return;
    }
    const orgProjectIds = new Set((await db.getProjects(orgId)).map((p) => p.id));
    const scopedProjectIds = (parsed.data.projectIds || []).filter((pid) => orgProjectIds.has(pid));
    const { user: created, inviteToken } = await db.createUser({
      ...parsed.data,
      orgId,
      projectIds: scopedProjectIds,
    });
    if (inviteToken) {
      await emailTransport.send({
        to: created.email,
        subject: 'You are invited to FlowBoard Enterprise',
        text: `Hi ${created.name}, accept your invitation with token: ${inviteToken}`,
      });
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: inviteToken ? 'invited user' : 'created user',
        target: `${created.name} (${ROLES[created.role].label})`,
        project: 'Workspace',
        projectId: null,
        category: 'rbac',
      },
      orgId
    );
    notifyWorkspaceUpdated(req.user!.id, 'user_created');
    res.status(201).json({
      user: created,
      inviteToken,
      workspace: await buildSanitizedWorkspace(req.user!),
    });
  });

  app.patch('/api/v1/users/:userId', requireAuth, requirePerm('canManageUsers'), async (req: AuthenticatedRequest, res) => {
    const orgId = userOrgId(req.user);
    const targetId = String(req.params.userId);
    const parsed = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      role: z.enum(['admin', 'pm', 'dev', 'viewer']).optional(),
      title: z.string().trim().min(1).max(80).optional(),
      department: z.string().trim().max(60).optional(),
      status: z.enum(['active', 'invited', 'disabled']).optional(),
      hourlyRate: z.number().min(0).max(2000).optional(),
      weeklyCapacity: z.number().min(1).max(80).optional(),
      ptoDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
      projectIds: z.array(z.string()).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user update' });
      return;
    }
    const existing = await db.getUserById(targetId);
    if (!existing || userOrgId(existing) !== orgId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (existing.isSuperAdmin && !req.user!.isSuperAdmin) {
      res.status(403).json({ error: 'Forbidden: only a Platform Super Admin can modify a Super Admin account' });
      return;
    }
    if (
      existing.role === 'admin' &&
      ((parsed.data.role && parsed.data.role !== 'admin') || parsed.data.status === 'disabled')
    ) {
      const otherAdmins = (await db.getUsers(orgId)).filter((u) => u.id !== targetId && u.role === 'admin' && u.status === 'active');
      if (otherAdmins.length === 0) {
        res.status(400).json({ error: 'Cannot demote or disable the last active Workspace Admin' });
        return;
      }
    }
    const patch = { ...parsed.data };
    if (patch.projectIds) {
      const orgProjectIds = new Set((await db.getProjects(orgId)).map((p) => p.id));
      patch.projectIds = patch.projectIds.filter((pid) => orgProjectIds.has(pid));
    }
    const updated = (await db.updateUser(targetId, patch))!;
    if (patch.status === 'disabled') {
      await db.revokeAllSessionsForUser(targetId);
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: parsed.data.role ? 'changed user role' : 'updated user access',
        target: `${updated.name} (${ROLES[updated.role].label})`,
        project: 'Workspace',
        projectId: null,
        category: 'rbac',
      },
      orgId
    );
    notifyWorkspaceUpdated(req.user!.id, 'user_updated');
    res.json({ user: updated, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/users/:userId/reset-password', requireAuth, requirePerm('canManageUsers'), async (req: AuthenticatedRequest, res) => {
    const orgId = userOrgId(req.user);
    const targetId = String(req.params.userId);
    const target = await db.getUserById(targetId);
    if (!target || userOrgId(target) !== orgId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.isSuperAdmin && !req.user!.isSuperAdmin) {
      res.status(403).json({ error: 'Forbidden: only a Platform Super Admin can reset a Super Admin password' });
      return;
    }
    const resetToken = await db.createPasswordResetInvite(targetId);
    if (!resetToken) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await db.revokeAllSessionsForUser(targetId);
    await emailTransport.send({
      to: target.email,
      subject: 'Your FlowBoard password reset token',
      text: `Hi ${target.name}, use this single-use token on the Accept Invite tab to set a new password: ${resetToken}`,
    });
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'generated password reset',
        target: target.email,
        project: 'Workspace',
        projectId: null,
        category: 'rbac',
      },
      orgId
    );
    res.json({ ok: true, resetToken, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/users/:userId', requireAuth, requirePerm('canManageUsers'), async (req: AuthenticatedRequest, res) => {
    const orgId = userOrgId(req.user);
    const targetId = String(req.params.userId);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own account' });
      return;
    }
    const target = await db.getUserById(targetId);
    if (!target || userOrgId(target) !== orgId) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (target.isSuperAdmin && !req.user!.isSuperAdmin) {
      res.status(403).json({ error: 'Forbidden: only a Platform Super Admin can delete a Super Admin account' });
      return;
    }
    await db.deleteUser(targetId);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'removed user',
        target: target.name,
        project: 'Workspace',
        projectId: null,
        category: 'rbac',
      },
      orgId
    );
    notifyWorkspaceUpdated(req.user!.id, 'user_deleted');
    res.json({ ok: true, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Platform Super Admin Routes (Cross-Tenant Governance & Telemetry) ---
  app.get('/api/v1/super-admin/overview', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res) => {
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json(overview);
  });

  app.patch('/api/v1/super-admin/settings', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({ allowPublicRegistration: z.boolean() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid platform settings payload' });
      return;
    }
    await db.setPlatformSetting('allow_public_registration', String(parsed.data.allowPublicRegistration));
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: parsed.data.allowPublicRegistration ? 'enabled public registration' : 'restricted registration to invite-only',
        target: 'Platform Governance',
        project: 'Platform',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(req.user)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ overview });
  });

  app.patch('/api/v1/super-admin/users/:userId', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    const parsed = z.object({
      role: z.enum(['admin', 'pm', 'dev', 'viewer']).optional(),
      status: z.enum(['active', 'invited', 'disabled']).optional(),
      isSuperAdmin: z.boolean().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user moderation update' });
      return;
    }
    const existing = await db.getUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (targetId === req.user!.id && (parsed.data.status === 'disabled' || parsed.data.isSuperAdmin === false)) {
      res.status(400).json({ error: 'You cannot suspend or remove Super Admin privilege from your own account' });
      return;
    }
    const updated = (await db.updateUser(targetId, parsed.data))!;
    if (parsed.data.status === 'disabled') {
      await db.revokeAllSessionsForUser(targetId);
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: parsed.data.status === 'disabled' ? 'suspended account' : parsed.data.status === 'active' ? 'reactivated account' : 'moderated account',
        target: `${updated.name} (${updated.email})`,
        project: 'Platform',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(existing)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ user: updated, overview });
  });

  app.post('/api/v1/super-admin/users/:userId/revoke-sessions', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    const existing = await db.getUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await db.revokeAllSessionsForUser(targetId);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'revoked all sessions (super admin)',
        target: existing.email,
        project: 'Platform',
        projectId: null,
        category: 'auth',
      },
      userOrgId(existing)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ ok: true, overview });
  });

  app.post('/api/v1/super-admin/users/:userId/reset-password', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    const existing = await db.getUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const resetToken = await db.createPasswordResetInvite(targetId);
    if (!resetToken) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await db.revokeAllSessionsForUser(targetId);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'issued password reset (super admin)',
        target: existing.email,
        project: 'Platform',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(existing)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ ok: true, resetToken, overview });
  });

  app.delete('/api/v1/super-admin/users/:userId', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.userId);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'You cannot delete your own Super Admin account' });
      return;
    }
    const existing = await db.getUserById(targetId);
    if (!existing) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    await db.deleteUser(targetId);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'deleted account (super admin)',
        target: `${existing.name} (${existing.email})`,
        project: 'Platform',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(req.user)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ ok: true, overview });
  });

  app.delete('/api/v1/super-admin/organizations/:orgId', requireAuth, requireSuperAdmin, async (req: AuthenticatedRequest, res) => {
    const targetOrgId = String(req.params.orgId);
    if (targetOrgId === userOrgId(req.user) || targetOrgId === db.orgId) {
      res.status(400).json({ error: 'Cannot delete the primary platform organization' });
      return;
    }
    const deleted = await db.deleteOrganization(targetOrgId);
    if (!deleted) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'deleted organization',
        target: targetOrgId,
        project: 'Platform',
        projectId: null,
        category: 'rbac',
      },
      userOrgId(req.user)
    );
    const overview = await db.getSuperAdminOverview(storageMode, allowPublicRegistration);
    res.json({ ok: true, overview });
  });

  // --- Projects (with Starter Templates!) ---
  app.post('/api/v1/projects', requireAuth, requirePerm('canCreateProject'), async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({
      name: z.string().trim().min(2).max(100),
      key: z.string().trim().regex(/^[A-Z0-9]{2,6}$/, 'Key must be 2–6 uppercase letters or digits'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      currency: z.enum(['USD', 'EUR', 'GBP', 'CAD']).optional(),
      totalBudget: z.number().min(0).max(100_000_000),
      charter: z.string().trim().max(2000).optional(),
      template: z.enum(['software', 'client', 'blank']).default('software'),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project data' });
      return;
    }
    if ((await db.getProjects(userOrgId(req.user))).some((p) => p.key.toUpperCase() === parsed.data.key.toUpperCase())) {
      res.status(409).json({ error: `Project key "${parsed.data.key}" already exists` });
      return;
    }

    const id = `p-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const withStarter = parsed.data.template !== 'blank';
    const starterSprintId = `sp-${Date.now()}`;

    const newProject: Project = {
      id,
      name: parsed.data.name,
      key: parsed.data.key.toUpperCase(),
      color: parsed.data.color,
      currency: parsed.data.currency ?? 'USD',
      health: 'on-track',
      charter: parsed.data.charter || 'Enterprise delivery initiative.',
      totalBudget: parsed.data.totalBudget,
      revision: 1,
      updatedAt: nowIso,
      nextSeq: 101,
      nextIssueSeq: 101,
      nextReqSeq: withStarter ? 2 : 1,
      columns: createDefaultColumns(id),
      savedViews: [],
      epics: [],
      sprints: withStarter
        ? [
            {
              id: starterSprintId,
              name: 'Sprint 1',
              goal: parsed.data.template === 'client' ? 'Discovery & Requirements Sign-off' : 'Core Architecture & MVP Setup',
              startDate: relDate(0),
              endDate: relDate(14),
              capacityPoints: 20,
              status: 'active',
            },
          ]
        : [],
      requirements: withStarter
        ? [
            {
              id: `req-${Date.now()}`,
              key: 'REQ-01',
              title: parsed.data.template === 'client' ? 'Client Scope & Acceptance Sign-off' : 'Core Functional Baseline',
              statement: 'Define initial deliverable scope, success metrics, and acceptance criteria before sprint execution.',
              type: 'functional',
              priority: 'high',
              status: 'draft',
              ownerId: req.user!.id,
              acceptanceCriteria: [{ id: `ac-${Date.now()}`, text: 'Stakeholder sign-off recorded', verified: false }],
              sprintId: starterSprintId,
              linkedTaskIds: [],
              linkedDocIds: [],
              linkedFileIds: [],
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ]
        : [],
      files: [],
      milestones: withStarter
        ? [{ id: `m-${Date.now()}`, title: 'Kickoff & Scope Baseline', dueDate: relDate(14), completed: false }]
        : [],
      tasks: [],
      issues: [],
      docs: withStarter
        ? [
            {
              id: `doc-${Date.now()}`,
              title: `${parsed.data.name} — Project Brief`,
              category: 'Architecture',
              version: 'v1.0',
              authorId: req.user!.id,
              updatedAt: nowIso,
              content: `# ${parsed.data.name}\n\n## Objectives\n- ${parsed.data.charter || 'Deliver project scope on schedule.'}\n\n## Next Steps\n1. Finalize requirements in **Plan → Requirements**\n2. Plan Sprint 1 backlog`,
              versions: [],
            },
          ]
        : [],
      expenses: [],
      meetings: [],
      repo: {
        connected: false,
        provider: 'github',
        name: `org/${parsed.data.key.toLowerCase()}`,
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
      automations: [],
      automationLogs: [],
    };

    await db.saveProject(newProject, undefined, userOrgId(req.user));
    const creator = (await db.getUserById(req.user!.id))!;
    if (!creator.projectIds.includes(id)) {
      await db.updateUser(creator.id, { projectIds: [...creator.projectIds, id] });
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created project',
        target: `${newProject.name} (${newProject.key})`,
        project: newProject.name,
        projectId: newProject.id,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'project_created', id);
    res.status(201).json({ project: newProject, workspace: await buildSanitizedWorkspace((await db.getUserById(req.user!.id))!) });
  });

  app.patch('/api/v1/projects/:projectId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(100).optional(),
      health: z.enum(['on-track', 'at-risk', 'off-track']).optional(),
      charter: z.string().trim().max(2000).optional(),
      totalBudget: z.number().min(0).max(100_000_000).optional(),
      currency: z.enum(['USD', 'EUR', 'GBP', 'CAD']).optional(),
      workflowRules: z
        .object({
          requireAssigneeForInProgress: z.boolean(),
          requireNoOpenBlockersForDone: z.boolean(),
          requireSubtasksDoneForDone: z.boolean(),
          requireLinkedPrMergedForDone: z.boolean(),
          requireReleaseGateToShip: z.boolean(),
          allowPmOverride: z.boolean(),
        })
        .optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project update' });
      return;
    }
    const nextProject: Project = {
      ...project,
      ...parsed.data,
      workflowRules: (parsed.data.workflowRules ?? project.workflowRules) as WorkflowGuardrails | undefined,
    };
    const saved = await saveProjectWithLock(req, res, nextProject);
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: parsed.data.workflowRules
          ? 'updated workflow guardrails'
          : parsed.data.health
            ? 'updated project health'
            : 'updated project settings',
        target: parsed.data.health ? `${project.name} → ${parsed.data.health}` : project.name,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'project_updated', project.id);
    res.json({ project: saved, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId', requireAuth, requirePerm('canDeleteProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    await db.deleteProject(project.id, userOrgId(req.user));
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'deleted project',
        target: project.name,
        project: project.name,
        projectId: null,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'project_deleted');
    res.json({ ok: true, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Saved Board Views ---
  app.post('/api/v1/projects/:projectId/saved-views', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(60),
      sprintFilter: z.string().default('all'),
      priorityFilter: z.string().default('all'),
      assigneeFilter: z.string().default('all'),
      swimlane: z.enum(['none', 'assignee', 'priority', 'epic']).default('none'),
      searchQuery: z.string().max(100).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Saved view name is required' });
      return;
    }
    const view = { id: `sv-${Date.now()}`, ...parsed.data };
    const saved = await saveProjectWithLock(req, res, { ...project, savedViews: [...(project.savedViews || []), view] });
    if (!saved) return;
    res.status(201).json({ view, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/saved-views/:viewId', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const viewId = String(req.params.viewId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      savedViews: (project.savedViews || []).filter((v) => v.id !== viewId),
    });
    if (!saved) return;
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Columns, Sprints (Full Edit/Delete/Confirm), Epics, Milestones ---
  app.patch('/api/v1/projects/:projectId/columns/:colId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      columns: project.columns.map((c) => (c.id === colId ? { ...c, ...parsed.data } : c)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'column_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/columns', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(1).max(40),
      category: z.enum(['backlog', 'todo', 'in_progress', 'review', 'done']).default('in_progress'),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#0C66E4'),
      wipLimit: z.number().int().min(0).max(50).default(0),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Column name is required' });
      return;
    }
    const newCol = {
      id: `${project.id}-col-${Date.now()}`,
      name: parsed.data.name,
      category: parsed.data.category,
      color: parsed.data.color,
      position: project.columns.length,
      wipLimit: parsed.data.wipLimit,
    };
    const saved = await saveProjectWithLock(req, res, { ...project, columns: [...project.columns, newCol] });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'column_created', project.id);
    res.status(201).json({ column: newCol, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/columns/:colId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const colId = String(req.params.colId);
    if (project.columns.length <= 2) {
      res.status(400).json({ error: 'A board must keep at least 2 columns' });
      return;
    }
    if (project.tasks.some((t) => t.columnId === colId)) {
      res.status(400).json({ error: 'Move tasks out of this column before deleting it' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      columns: project.columns.filter((c) => c.id !== colId).map((c, idx) => ({ ...c, position: idx })),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'column_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Releases / Fix Versions CRUD (Jira Releases) ---
  app.post('/api/v1/projects/:projectId/releases', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(500).default(''),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Release version name and valid YYYY-MM-DD release date are required' });
      return;
    }
    const release: Release = {
      id: `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: parsed.data.name,
      description: parsed.data.description,
      startDate: parsed.data.startDate,
      releaseDate: parsed.data.releaseDate,
      status: 'unreleased',
      createdAt: new Date().toISOString(),
    };
    const saved = await saveProjectWithLock(req, res, { ...project, releases: [release, ...(project.releases || [])] });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created release version',
        target: release.name,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'release_created', project.id);
    res.status(201).json({ release, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/releases/:releaseId', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const releaseId = String(req.params.releaseId);
    const existing = (project.releases || []).find((r) => r.id === releaseId);
    if (!existing) {
      res.status(404).json({ error: 'Release not found' });
      return;
    }
    const parsed = z.object({
      name: z.string().trim().min(1).max(60).optional(),
      description: z.string().trim().max(500).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      status: z.enum(['unreleased', 'released', 'archived']).optional(),
      force: z.boolean().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid release update' });
      return;
    }

    let gateOverridden = false;
    if (parsed.data.status === 'released' && existing.status !== 'released' && project.workflowRules?.requireReleaseGateToShip) {
      const readiness = evaluateReleaseReadiness(project, releaseId);
      if (!readiness.ready) {
        const canOverride =
          (project.workflowRules?.allowPmOverride ?? true) && (req.user!.role === 'admin' || req.user!.role === 'pm');
        if (!parsed.data.force || !canOverride) {
          res.status(422).json({
            error: `Release gate blocked ${existing.name}: ${readiness.blockerCount} blocker check(s) failed`,
            code: 'RELEASE_GATE_BLOCKED',
            canOverride,
            readiness,
          });
          return;
        }
        gateOverridden = true;
      }
    }

    const { force: _force, ...releasePatch } = parsed.data;
    void _force;
    const updated: Release = { ...existing, ...releasePatch };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      releases: (project.releases || []).map((r) => (r.id === releaseId ? updated : r)),
    });
    if (!saved) return;
    if (parsed.data.status && parsed.data.status !== existing.status) {
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: gateOverridden ? 'force-released (gate override)' : `marked release ${parsed.data.status}`,
          target: updated.name,
          project: project.name,
          projectId: project.id,
          category: 'project',
          details: gateOverridden ? 'PM/Admin overrode failed release-readiness gate' : undefined,
        },
        userOrgId(req.user)
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'release_updated', project.id);
    res.json({ release: updated, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/releases/:releaseId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const releaseId = String(req.params.releaseId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      releases: (project.releases || []).filter((r) => r.id !== releaseId),
      tasks: project.tasks.map((t) => (t.fixVersionId === releaseId ? { ...t, fixVersionId: undefined } : t)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'release_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/sprints', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(60),
      goal: z.string().trim().max(300).default(''),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      capacityPoints: z.number().int().min(1).max(500).default(20),
      status: z.enum(['planned', 'active', 'completed']).default('planned'),
    }).safeParse(req.body);
    if (!parsed.success || diffCalendarDays(parsed.data.startDate, parsed.data.endDate) < 0) {
      res.status(400).json({ error: 'Invalid sprint dates or name' });
      return;
    }
    const sprint = { id: `sp-${Date.now()}`, ...parsed.data };
    const saved = await saveProjectWithLock(req, res, { ...project, sprints: [...project.sprints, sprint] });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'sprint_created', project.id);
    res.status(201).json({ sprint, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/sprints/:sprintId', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const sprintId = String(req.params.sprintId);
    const existing = project.sprints.find((s) => s.id === sprintId);
    if (!existing) {
      res.status(404).json({ error: 'Sprint not found' });
      return;
    }
    const parsed = z.object({
      name: z.string().trim().min(2).max(60).optional(),
      goal: z.string().trim().max(300).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      capacityPoints: z.number().int().min(1).max(500).optional(),
      status: z.enum(['planned', 'active', 'completed']).optional(),
      closeOtherActive: z.boolean().optional(),
      carryOverToSprintId: z.string().nullable().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid sprint update' });
      return;
    }
    const nextStart = parsed.data.startDate ?? existing.startDate;
    const nextEnd = parsed.data.endDate ?? existing.endDate;
    if (diffCalendarDays(nextStart, nextEnd) < 0) {
      res.status(400).json({ error: 'Sprint end date cannot be before start date' });
      return;
    }
    // Require explicit confirmation before closing another active sprint
    if (parsed.data.status === 'active') {
      const otherActive = project.sprints.find((s) => s.id !== sprintId && s.status === 'active');
      if (otherActive && !parsed.data.closeOtherActive) {
        res.status(409).json({
          error: `"${otherActive.name}" is currently active. Confirm closing it before starting "${existing.name}".`,
          code: 'ACTIVE_SPRINT_EXISTS',
          activeSprintName: otherActive.name,
        });
        return;
      }
    }

    let nextTasks = project.tasks;
    if (parsed.data.status === 'completed' && parsed.data.carryOverToSprintId !== undefined) {
      const doneIds = new Set(project.columns.filter((c) => c.category === 'done').map((c) => c.id));
      nextTasks = project.tasks.map((t) =>
        t.sprintId === sprintId && !doneIds.has(t.columnId)
          ? { ...t, sprintId: parsed.data.carryOverToSprintId || undefined }
          : t
      );
    }

    const nextSprints = project.sprints.map((s) => {
      if (s.id === sprintId) {
        return {
          ...s,
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.goal !== undefined ? { goal: parsed.data.goal } : {}),
          ...(parsed.data.startDate !== undefined ? { startDate: parsed.data.startDate } : {}),
          ...(parsed.data.endDate !== undefined ? { endDate: parsed.data.endDate } : {}),
          ...(parsed.data.capacityPoints !== undefined ? { capacityPoints: parsed.data.capacityPoints } : {}),
          ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        };
      }
      if (parsed.data.status === 'active' && parsed.data.closeOtherActive && s.status === 'active') {
        return { ...s, status: 'completed' as const };
      }
      return s;
    });

    const saved = await saveProjectWithLock(req, res, { ...project, sprints: nextSprints, tasks: nextTasks });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'sprint_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/sprints/:sprintId', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const sprintId = String(req.params.sprintId);
    const hasTasks = project.tasks.some((t) => t.sprintId === sprintId);
    if (hasTasks) {
      res.status(400).json({ error: 'Cannot delete a sprint that still contains tasks. Move tasks to Backlog first.' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      sprints: project.sprints.filter((s) => s.id !== sprintId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'sprint_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/milestones', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, { ...project, milestones: [...project.milestones, milestone] });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'milestone_created', project.id);
    res.status(201).json({ milestone, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/milestones/:milestoneId', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      milestones: project.milestones.map((m) => (m.id === mId ? { ...m, ...parsed.data } : m)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'milestone_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/milestones/:milestoneId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const mId = String(req.params.milestoneId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      milestones: project.milestones.filter((m) => m.id !== mId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'milestone_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Deliverables CRUD & Approval Workflow ---
  app.post('/api/v1/projects/:projectId/deliverables', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      name: z.string().trim().min(2).max(160),
      description: z.string().trim().max(1500).default(''),
      ownerId: z.string().min(1).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      requirementId: z.string().optional(),
      taskId: z.string().optional(),
      fileId: z.string().optional(),
      evidence: z.string().trim().max(1000).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Deliverable name and valid YYYY-MM-DD due date are required' });
      return;
    }
    if (parsed.data.ownerId) {
      const owner = await db.getUserById(parsed.data.ownerId);
      if (!owner || userOrgId(owner) !== userOrgId(req.user)) {
        res.status(400).json({ error: 'Deliverable owner must belong to your workspace' });
        return;
      }
    }
    const deliverable: Deliverable = {
      id: `del-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: parsed.data.name,
      description: parsed.data.description,
      ownerId: parsed.data.ownerId || req.user!.id,
      dueDate: parsed.data.dueDate,
      status: 'pending',
      requirementId: parsed.data.requirementId || undefined,
      taskId: parsed.data.taskId || undefined,
      fileId: parsed.data.fileId || undefined,
      evidence: parsed.data.evidence || undefined,
      createdAt: new Date().toISOString(),
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      deliverables: [deliverable, ...(project.deliverables || [])],
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created deliverable',
        target: deliverable.name,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'deliverable_created', project.id);
    res.status(201).json({ deliverable, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/deliverables/:delId', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const delId = String(req.params.delId);
    const existing = (project.deliverables || []).find((d) => d.id === delId);
    if (!existing) {
      res.status(404).json({ error: 'Deliverable not found' });
      return;
    }
    const parsed = z.object({
      name: z.string().trim().min(2).max(160).optional(),
      description: z.string().trim().max(1500).optional(),
      ownerId: z.string().min(1).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      status: z.enum(['pending', 'in_review', 'approved', 'rejected']).optional(),
      requirementId: z.string().nullable().optional(),
      taskId: z.string().nullable().optional(),
      fileId: z.string().nullable().optional(),
      evidence: z.string().trim().max(1000).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid deliverable update' });
      return;
    }
    if ((parsed.data.status === 'approved' || parsed.data.status === 'rejected') && !req.perms!.canApproveRequirements) {
      res.status(403).json({ error: 'Only Admin or PM can approve or reject deliverables' });
      return;
    }
    const nowIso = new Date().toISOString();
    const updatedDel: Deliverable = {
      ...existing,
      ...parsed.data,
      requirementId: parsed.data.requirementId === null ? undefined : (parsed.data.requirementId ?? existing.requirementId),
      taskId: parsed.data.taskId === null ? undefined : (parsed.data.taskId ?? existing.taskId),
      fileId: parsed.data.fileId === null ? undefined : (parsed.data.fileId ?? existing.fileId),
      ...(parsed.data.status === 'approved' || parsed.data.status === 'rejected'
        ? { approvedBy: req.user!.id, approvedAt: nowIso }
        : {}),
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      deliverables: (project.deliverables || []).map((d) => (d.id === delId ? updatedDel : d)),
    });
    if (!saved) return;
    if (parsed.data.status && parsed.data.status !== existing.status) {
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: `marked deliverable ${parsed.data.status}`,
          target: existing.name,
          project: project.name,
          projectId: project.id,
          category: 'project',
        },
        userOrgId(req.user)
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'deliverable_updated', project.id);
    res.json({ deliverable: updatedDel, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/deliverables/:delId', requireAuth, requirePerm('canEditProject'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const delId = String(req.params.delId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      deliverables: (project.deliverables || []).filter((d) => d.id !== delId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'deliverable_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Phase 2: Requirements Register ---
  app.post('/api/v1/projects/:projectId/requirements', requireAuth, requirePerm('canManageRequirements'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(3).max(180),
      statement: z.string().trim().min(3).max(5000),
      type: z.enum(['functional', 'non_functional', 'constraint']).default('functional'),
      priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
      epicId: z.string().optional(),
      sprintId: z.string().optional(),
      acceptanceCriteria: z.array(z.string().trim().min(1).max(300)).default([]),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Requirement title and statement are required' });
      return;
    }
    const seq = project.nextReqSeq || (project.requirements?.length || 0) + 1;
    const key = `REQ-${String(seq).padStart(2, '0')}`;
    const nowIso = new Date().toISOString();
    const requirement: Requirement = {
      id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      key,
      title: parsed.data.title,
      statement: parsed.data.statement,
      type: parsed.data.type,
      priority: parsed.data.priority,
      status: 'draft',
      ownerId: req.user!.id,
      acceptanceCriteria: parsed.data.acceptanceCriteria.map((text, idx) => ({
        id: `ac-${Date.now()}-${idx}`,
        text,
        verified: false,
      })),
      epicId: parsed.data.epicId || undefined,
      sprintId: parsed.data.sprintId || undefined,
      linkedTaskIds: [],
      linkedDocIds: [],
      linkedFileIds: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      nextReqSeq: seq + 1,
      requirements: [requirement, ...(project.requirements || [])],
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created requirement',
        target: `${requirement.key}: ${requirement.title}`,
        project: project.name,
        projectId: project.id,
        category: 'requirement',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'requirement_created', project.id);
    res.status(201).json({ requirement, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/requirements/:reqId', requireAuth, requirePerm('canManageRequirements'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const reqId = String(req.params.reqId);
    const existing = (project.requirements || []).find((r) => r.id === reqId);
    if (!existing) {
      res.status(404).json({ error: 'Requirement not found' });
      return;
    }
    const parsed = z.object({
      title: z.string().trim().min(3).max(180).optional(),
      statement: z.string().trim().min(3).max(5000).optional(),
      type: z.enum(['functional', 'non_functional', 'constraint']).optional(),
      priority: z.enum(['urgent', 'high', 'medium', 'low']).optional(),
      status: z.enum(['draft', 'in_review', 'approved', 'in_sprint', 'done']).optional(),
      epicId: z.string().nullable().optional(),
      sprintId: z.string().nullable().optional(),
      acceptanceCriteria: z.array(z.object({ id: z.string(), text: z.string().min(1), verified: z.boolean() })).optional(),
      linkedTaskIds: z.array(z.string()).optional(),
      linkedDocIds: z.array(z.string()).optional(),
      linkedFileIds: z.array(z.string()).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid requirement update' });
      return;
    }
    if (parsed.data.status === 'approved' && existing.status !== 'approved' && !req.perms!.canApproveRequirements) {
      res.status(403).json({ error: 'Only Admin or PM can approve requirements' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updatedReq: Requirement = {
      ...existing,
      ...parsed.data,
      epicId: parsed.data.epicId === null ? undefined : (parsed.data.epicId ?? existing.epicId),
      sprintId: parsed.data.sprintId === null ? undefined : (parsed.data.sprintId ?? existing.sprintId),
      ...(parsed.data.status === 'approved' && existing.status !== 'approved'
        ? { approvedBy: req.user!.id, approvedAt: nowIso }
        : {}),
      updatedAt: nowIso,
    };

    const saved = await saveProjectWithLock(req, res, {
      ...project,
      requirements: (project.requirements || []).map((r) => (r.id === reqId ? updatedReq : r)),
    });
    if (!saved) return;

    if (parsed.data.status === 'approved' && existing.status !== 'approved') {
      await db.addNotification(
        {
          userId: existing.ownerId,
          type: 'requirement',
          title: `${existing.key} approved`,
          body: `${req.user!.name} approved "${existing.title}" in ${project.name}.`,
          projectId: project.id,
          targetTab: 'requirements',
          targetEntityId: existing.id,
        },
        userOrgId(req.user)
      );
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: 'approved requirement',
          target: `${existing.key}: ${existing.title}`,
          project: project.name,
          projectId: project.id,
          category: 'requirement',
        },
        userOrgId(req.user)
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'requirement_updated', project.id);
    res.json({ requirement: updatedReq, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post(
    '/api/v1/projects/:projectId/requirements/:reqId/create-task',
    requireAuth,
    requirePerm('canEditTasks'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const reqId = String(req.params.reqId);
      const requirement = (project.requirements || []).find((r) => r.id === reqId);
      if (!requirement) {
        res.status(404).json({ error: 'Requirement not found' });
        return;
      }
      const key = `${project.key}-${project.nextSeq}`;
      const todoCol = project.columns.find((c) => c.category === 'todo') ?? project.columns[0];
      const activeSprint = project.sprints.find((s) => s.status === 'active');
      const nowIso = new Date().toISOString();
      const newTask: Task = {
        id: `t-${Date.now()}`,
        key,
        columnId: todoCol.id,
        position: 0,
        issueType: 'story',
        epicId: requirement.epicId,
        sprintId: requirement.sprintId || activeSprint?.id,
        requirementId: requirement.id,
        title: `Implement ${requirement.key}: ${requirement.title}`,
        description: `${requirement.statement}\n\nAcceptance Criteria:\n${requirement.acceptanceCriteria.map((c) => `- ${c.text}`).join('\n')}`,
        priority: requirement.priority,
        assigneeId: req.user!.role !== 'viewer' ? req.user!.id : requirement.ownerId,
        startDate: relDate(0),
        dueDate: relDate(7),
        storyPoints: 5,
        tags: [requirement.key],
        blockedBy: [],
        watchers: [req.user!.id, requirement.ownerId],
        customFields: {},
        subtasks: requirement.acceptanceCriteria.map((c, idx) => ({
          id: `sub-${Date.now()}-${idx}`,
          text: c.text,
          done: c.verified,
        })),
        timeLogs: [],
        comments: [],
        attachments: [],
        activity: [{ id: `act-${Date.now()}`, userId: req.user!.id, text: `Generated from ${requirement.key}`, createdAt: nowIso }],
      };

      const saved = await saveProjectWithLock(req, res, {
        ...project,
        nextSeq: project.nextSeq + 1,
        tasks: [newTask, ...project.tasks],
        requirements: (project.requirements || []).map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: r.status === 'approved' ? 'in_sprint' : r.status,
                linkedTaskIds: [...r.linkedTaskIds, newTask.id],
                updatedAt: nowIso,
              }
            : r
        ),
      });
      if (!saved) return;
      notifyWorkspaceUpdated(req.user!.id, 'task_created', project.id);
      res.status(201).json({ task: newTask, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.delete('/api/v1/projects/:projectId/requirements/:reqId', requireAuth, requirePerm('canApproveRequirements'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const reqId = String(req.params.reqId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      requirements: (project.requirements || []).filter((r) => r.id !== reqId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'requirement_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Batch 2: Change-Request Impact Analysis & Compliance Export Pack ---
  app.post(
    '/api/v1/projects/:projectId/change-requests',
    requireAuth,
    requirePerm('canManageRequirements'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const parsed = z
        .object({
          requirementId: z.string().min(1),
          title: z.string().trim().min(3).max(160),
          reason: z.string().trim().min(3).max(1500),
          proposedDeltaPoints: z.number().int().min(0).max(200).default(0),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid change request payload' });
        return;
      }
      const reqItem = (project.requirements || []).find((r) => r.id === parsed.data.requirementId);
      if (!reqItem) {
        res.status(404).json({ error: 'Requirement not found' });
        return;
      }
      const orgId = userOrgId(req.user);
      const users = await db.getUsers(orgId);
      // Store full cost estimate server-side; sanitizeWorkspaceForUser masks it for roles without canViewBudget
      const impact = analyzeRequirementChangeImpact(project, reqItem.id, users, parsed.data.proposedDeltaPoints, true);
      const existingCrs = project.changeRequests || [];
      const cr: ChangeRequest = {
        id: `cr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        key: `CR-${existingCrs.length + 1}`,
        requirementId: reqItem.id,
        title: parsed.data.title,
        reason: parsed.data.reason,
        proposedDeltaPoints: parsed.data.proposedDeltaPoints,
        status: 'proposed',
        impact,
        createdBy: req.user!.id,
        createdAt: new Date().toISOString(),
      };
      const saved = await saveProjectWithLock(req, res, {
        ...project,
        changeRequests: [cr, ...existingCrs],
      });
      if (!saved) return;
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: 'submitted change request',
          target: `${cr.key} (${reqItem.key}) — ${impact.riskLevel} risk`,
          project: project.name,
          projectId: project.id,
          category: 'requirement',
          details: `${impact.directTaskIds.length} direct, ${impact.downstreamTaskIds.length} downstream tasks`,
        },
        orgId
      );
      const leads = users.filter((u) => (u.role === 'admin' || u.role === 'pm') && u.id !== req.user!.id);
      for (const lead of leads) {
        await db.addNotification(
          {
            userId: lead.id,
            type: 'requirement',
            title: `Change Request ${cr.key} on ${reqItem.key}`,
            body: `${req.user!.name} proposed "${cr.title}" (${impact.riskLevel} risk, +${cr.proposedDeltaPoints} pts).`,
            projectId: project.id,
            targetTab: 'requirements',
            targetEntityId: reqItem.id,
          },
          orgId
        );
      }
      notifyWorkspaceUpdated(req.user!.id, 'change_request_created', project.id);
      const perms = getPermissions(req.user!.role);
      const sanitizedCr: ChangeRequest = {
        ...cr,
        impact: {
          ...cr.impact,
          estimatedCostDelta: perms.canViewBudget ? cr.impact.estimatedCostDelta : null,
        },
      };
      res.status(201).json({ changeRequest: sanitizedCr, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.patch(
    '/api/v1/projects/:projectId/change-requests/:crId',
    requireAuth,
    requirePerm('canApproveRequirements'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const crId = String(req.params.crId);
      const existing = (project.changeRequests || []).find((c) => c.id === crId);
      if (!existing) {
        res.status(404).json({ error: 'Change request not found' });
        return;
      }
      const parsed = z.object({ status: z.enum(['proposed', 'approved', 'rejected']) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid change request status' });
        return;
      }
      const updated: ChangeRequest = {
        ...existing,
        status: parsed.data.status,
        decidedBy: parsed.data.status === 'proposed' ? undefined : req.user!.id,
        decidedAt: parsed.data.status === 'proposed' ? undefined : new Date().toISOString(),
      };
      const saved = await saveProjectWithLock(req, res, {
        ...project,
        changeRequests: (project.changeRequests || []).map((c) => (c.id === crId ? updated : c)),
      });
      if (!saved) return;
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: `${parsed.data.status} change request`,
          target: `${updated.key}: ${updated.title}`,
          project: project.name,
          projectId: project.id,
          category: 'requirement',
        },
        userOrgId(req.user)
      );
      notifyWorkspaceUpdated(req.user!.id, 'change_request_updated', project.id);
      res.json({ changeRequest: updated, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.get('/api/v1/projects/:projectId/compliance-pack', requireAuth, async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const orgId = userOrgId(req.user);
    const perms = getPermissions(req.user!.role);
    const format = req.query.format === 'html' ? 'html' : 'json';
    const [users, rawAudit] = await Promise.all([db.getUsers(orgId), db.getAuditLogs(200, orgId)]);
    const allowedAudit = perms.canViewAuditLog
      ? rawAudit
      : rawAudit.filter((a) => a.category !== 'budget' && a.category !== 'rbac' && a.category !== 'auth');
    const pack = buildComplianceExportPack(project, users, allowedAudit, perms.canViewBudget);

    await db.appendAudit(
      {
        userId: req.user!.id,
        action: `exported compliance pack (${format.toUpperCase()})`,
        target: project.key,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      orgId
    );

    const safeSlug = project.key.replace(/[^a-zA-Z0-9_-]/g, '');
    if (format === 'html') {
      const html = renderComplianceHtml(pack);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-compliance-pack.html"`);
      res.send(html);
      return;
    }
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-compliance-pack.json"`);
    res.json(pack);
  });

  // --- Batch 3: Branded Client Portal, Expiring Share Links & Client Intake Triage ---
  app.patch(
    '/api/v1/projects/:projectId/portal',
    requireAuth,
    requirePerm('canEditProject'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const parsed = z
        .object({
          enabled: z.boolean().optional(),
          brandTitle: z.string().trim().max(100).optional(),
          welcomeMessage: z.string().trim().max(600).optional(),
          accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          expiresAt: z.string().datetime().nullable().optional(),
          showMilestones: z.boolean().optional(),
          showDeliverables: z.boolean().optional(),
          showReleases: z.boolean().optional(),
          showRoadmap: z.boolean().optional(),
          allowIntake: z.boolean().optional(),
          rotateToken: z.boolean().optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid client portal configuration' });
        return;
      }
      const existing: ClientPortalConfig = project.portal || {
        enabled: false,
        token: '',
        brandTitle: project.name,
        welcomeMessage: 'Live delivery progress, milestones, and stakeholder request portal.',
        accentColor: '#4f46e5',
        expiresAt: null,
        showMilestones: true,
        showDeliverables: true,
        showReleases: true,
        showRoadmap: true,
        allowIntake: true,
      };
      const needsToken = parsed.data.rotateToken || (!existing.token && parsed.data.enabled !== false);
      const nextToken = needsToken ? `fb_portal_${crypto.randomBytes(24).toString('base64url')}` : existing.token;
      const { rotateToken: _rot, ...portalPatch } = parsed.data;
      void _rot;
      const nextPortal: ClientPortalConfig = {
        ...existing,
        ...portalPatch,
        token: nextToken,
      };
      const saved = await saveProjectWithLock(req, res, { ...project, portal: nextPortal });
      if (!saved) return;
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: parsed.data.rotateToken ? 'rotated client portal share link' : 'updated client portal settings',
          target: `${project.key} (${nextPortal.enabled ? 'enabled' : 'disabled'})`,
          project: project.name,
          projectId: project.id,
          category: 'project',
        },
        userOrgId(req.user)
      );
      notifyWorkspaceUpdated(req.user!.id, 'portal_updated', project.id);
      res.json({ portal: nextPortal, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.post(
    '/api/v1/projects/:projectId/intake/:intakeId/triage',
    requireAuth,
    requirePerm('canEditTasks'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const intakeId = String(req.params.intakeId);
      const existing = (project.intakeQueue || []).find((i) => i.id === intakeId);
      if (!existing) {
        res.status(404).json({ error: 'Intake request not found' });
        return;
      }
      if (existing.status !== 'pending') {
        res.status(409).json({ error: `Intake request is already ${existing.status}` });
        return;
      }
      const parsed = z
        .object({
          decision: z.enum(['accept', 'decline']),
          columnId: z.string().min(1).optional(),
        })
        .safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid triage payload' });
        return;
      }
      const nowIso = new Date().toISOString();
      const orgId = userOrgId(req.user);

      if (parsed.data.decision === 'decline') {
        const updatedQueue = (project.intakeQueue || []).map((i) =>
          i.id === intakeId ? { ...i, status: 'declined' as const, triagedBy: req.user!.id, triagedAt: nowIso } : i
        );
        const saved = await saveProjectWithLock(req, res, { ...project, intakeQueue: updatedQueue });
        if (!saved) return;
        await db.appendAudit(
          {
            userId: req.user!.id,
            action: 'declined client intake request',
            target: `${existing.key}: ${existing.title}`,
            project: project.name,
            projectId: project.id,
            category: 'task',
          },
          orgId
        );
        notifyWorkspaceUpdated(req.user!.id, 'intake_triaged', project.id);
        res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
        return;
      }

      const targetCol =
        (parsed.data.columnId && project.columns.find((c) => c.id === parsed.data.columnId)) ||
        project.columns.find((c) => c.category === 'backlog') ||
        project.columns.find((c) => c.category === 'todo') ||
        project.columns[0];
      const activeSprint = project.sprints.find((s) => s.status === 'active');
      const taskKey = `${project.key}-${project.nextSeq}`;
      const newTask: Task = {
        id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        key: taskKey,
        columnId: targetCol.id,
        position: 0,
        issueType: existing.category === 'bug' ? 'bug' : existing.category === 'feature' ? 'story' : 'task',
        sprintId: activeSprint?.id,
        title: existing.title,
        description: `${existing.description}\n\n---\nSubmitted via Client Portal (${existing.key}) by ${existing.requesterName} <${existing.requesterEmail}>`,
        priority: existing.urgency === 'high' ? 'high' : existing.urgency === 'low' ? 'low' : 'medium',
        assigneeId: req.user!.id,
        reporterId: req.user!.id,
        startDate: relDate(0),
        dueDate: relDate(10),
        storyPoints: 3,
        tags: ['Client Intake', existing.category],
        blockedBy: [],
        watchers: [req.user!.id],
        customFields: { intakeKey: existing.key, requester: existing.requesterName },
        subtasks: [],
        timeLogs: [],
        comments: [],
        attachments: [],
        activity: [{ id: `act-${Date.now()}`, userId: req.user!.id, text: `Accepted from Client Intake ${existing.key}`, createdAt: nowIso }],
      };

      const updatedQueue = (project.intakeQueue || []).map((i) =>
        i.id === intakeId
          ? {
              ...i,
              status: 'accepted' as const,
              convertedTaskId: newTask.id,
              triagedBy: req.user!.id,
              triagedAt: nowIso,
            }
          : i
      );
      const saved = await saveProjectWithLock(req, res, {
        ...project,
        nextSeq: project.nextSeq + 1,
        tasks: [newTask, ...project.tasks],
        intakeQueue: updatedQueue,
      });
      if (!saved) return;
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: 'accepted client intake into board',
          target: `${existing.key} → ${newTask.key}`,
          project: project.name,
          projectId: project.id,
          category: 'task',
        },
        orgId
      );
      notifyWorkspaceUpdated(req.user!.id, 'intake_accepted', project.id);
      res.status(201).json({ task: newTask, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  // Public tokenized read-only Client Portal (strict zero-leak projection)
  app.get('/api/v1/portal/:token', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const allowed = await db.consumeRateLimit(`portal_view:${ip}`, 60, 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const token = String(req.params.token || '');
    const found = await db.getProjectByPortalToken(token);
    if (!found) {
      res.status(404).json({ error: 'Portal link is invalid, disabled, or expired' });
      return;
    }
    const { orgName, project } = found;
    const portal = project.portal!;
    const doneTasks = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
    const inProgressTasks = project.tasks.filter((t) => {
      const cat = project.columns.find((c) => c.id === t.columnId)?.category;
      return cat === 'in_progress' || cat === 'review';
    }).length;
    const totalTasks = project.tasks.length;
    const activeSprint = project.sprints.find((s) => s.status === 'active');

    res.json({
      organizationName: orgName,
      projectKey: project.key,
      projectName: project.name,
      health: project.health,
      charter: project.charter,
      updatedAt: project.updatedAt,
      portal: {
        brandTitle: portal.brandTitle || project.name,
        welcomeMessage: portal.welcomeMessage || '',
        accentColor: portal.accentColor || '#4f46e5',
        expiresAt: portal.expiresAt || null,
        showMilestones: portal.showMilestones,
        showDeliverables: portal.showDeliverables,
        showReleases: portal.showReleases,
        showRoadmap: portal.showRoadmap,
        allowIntake: portal.allowIntake,
      },
      progress: {
        totalTasks,
        doneTasks,
        inProgressTasks,
        pct: totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0,
      },
      activeSprint: activeSprint
        ? {
            name: activeSprint.name,
            goal: activeSprint.goal,
            startDate: activeSprint.startDate,
            endDate: activeSprint.endDate,
          }
        : null,
      milestones: portal.showMilestones
        ? project.milestones.map((m) => ({ id: m.id, title: m.title, dueDate: m.dueDate, completed: m.completed }))
        : [],
      deliverables: portal.showDeliverables
        ? (project.deliverables || []).map((d) => ({
            id: d.id,
            name: d.name,
            description: d.description,
            dueDate: d.dueDate,
            status: d.status,
          }))
        : [],
      releases: portal.showReleases
        ? (project.releases || []).map((r) => {
            const relTasks = project.tasks.filter((t) => t.fixVersionId === r.id);
            return {
              id: r.id,
              name: r.name,
              description: r.description,
              releaseDate: r.releaseDate,
              status: r.status,
              totalIssues: relTasks.length,
              doneIssues: relTasks.filter((t) => isDoneColumnId(project, t.columnId)).length,
            };
          })
        : [],
      roadmapItems: portal.showRoadmap
        ? project.tasks.slice(0, 60).map((t) => {
            const col = project.columns.find((c) => c.id === t.columnId);
            return {
              key: t.key,
              title: t.title,
              issueType: t.issueType,
              priority: t.priority,
              statusName: col?.name || 'To Do',
              statusCategory: col?.category || 'todo',
              dueDate: t.dueDate,
            };
          })
        : [],
    });
  });

  // Public tokenized Client Intake submission (rate-limited, never exposes workspace)
  app.post('/api/v1/portal/:token/intake', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const token = String(req.params.token || '');
    const allowed = await db.consumeRateLimit(`portal_intake:${ip}:${token.slice(0, 16)}`, 10, 15 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Too many requests submitted. Please wait a few minutes.' });
      return;
    }
    const found = await db.getProjectByPortalToken(token);
    if (!found) {
      res.status(404).json({ error: 'Portal link is invalid, disabled, or expired' });
      return;
    }
    const { orgId, project } = found;
    if (!project.portal?.allowIntake) {
      res.status(403).json({ error: 'Client intake submissions are disabled on this portal' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(3).max(160),
        description: z.string().trim().min(5).max(3000),
        category: z.enum(['feature', 'bug', 'question']).default('feature'),
        urgency: z.enum(['low', 'medium', 'high']).default('medium'),
        requesterName: z.string().trim().min(2).max(80),
        requesterEmail: z.string().trim().email().max(120),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid title, description, name, and email' });
      return;
    }
    const existingQueue = project.intakeQueue || [];
    const item: IntakeItem = {
      id: `in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      key: `IN-${existingQueue.length + 1}`,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
      urgency: parsed.data.urgency,
      requesterName: parsed.data.requesterName,
      requesterEmail: parsed.data.requesterEmail,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    await db.saveProject({ ...project, intakeQueue: [item, ...existingQueue] }, undefined, orgId);
    const users = await db.getUsers(orgId);
    for (const lead of users.filter((u) => u.role === 'admin' || u.role === 'pm')) {
      await db.addNotification(
        {
          userId: lead.id,
          type: 'system',
          title: `New Client Intake ${item.key}: ${item.title}`,
          body: `${item.requesterName} (${item.category}, ${item.urgency} urgency) submitted a request via the Client Portal.`,
          projectId: project.id,
          targetTab: 'overview',
        },
        orgId
      );
    }
    notifyWorkspaceUpdated('portal-guest', 'intake_submitted', project.id, orgId);
    res.status(201).json({
      intake: {
        key: item.key,
        title: item.title,
        status: item.status,
        createdAt: item.createdAt,
      },
    });
  });

  // --- Batch 4: Initiatives / OKRs & Reusable Task Templates ---
  const keyResultSchema = z.object({
    id: z.string().min(1).optional(),
    title: z.string().trim().min(1).max(160),
    current: z.number().min(0).max(1_000_000_000).default(0),
    target: z.number().positive().max(1_000_000_000),
    unit: z.string().trim().max(24).default('%'),
  });

  app.post('/api/v1/projects/:projectId/objectives', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z
      .object({
        title: z.string().trim().min(3).max(160),
        quarter: z.string().trim().min(2).max(30).default('Q4 2026'),
        ownerId: z.string().min(1).optional(),
        keyResults: z.array(keyResultSchema).min(1).max(10),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Objective title and at least one key result are required' });
      return;
    }
    const obj: Objective = {
      id: `obj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: parsed.data.title,
      quarter: parsed.data.quarter,
      ownerId: parsed.data.ownerId || req.user!.id,
      status: 'on_track',
      keyResults: parsed.data.keyResults.map((kr, idx) => ({
        id: kr.id || `kr-${Date.now()}-${idx}`,
        title: kr.title,
        current: kr.current,
        target: kr.target,
        unit: kr.unit,
      })),
      createdAt: new Date().toISOString(),
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      objectives: [obj, ...(project.objectives || [])],
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created OKR objective',
        target: `${obj.quarter}: ${obj.title}`,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'objective_created', project.id);
    res.status(201).json({ objective: obj, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/objectives/:objId', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const objId = String(req.params.objId);
    const existing = (project.objectives || []).find((o) => o.id === objId);
    if (!existing) {
      res.status(404).json({ error: 'Objective not found' });
      return;
    }
    const parsed = z
      .object({
        title: z.string().trim().min(3).max(160).optional(),
        quarter: z.string().trim().min(2).max(30).optional(),
        status: z.enum(['on_track', 'at_risk', 'behind', 'achieved']).optional(),
        keyResults: z.array(keyResultSchema).min(1).max(10).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid objective update' });
      return;
    }
    const updated: Objective = {
      ...existing,
      ...parsed.data,
      keyResults: parsed.data.keyResults
        ? parsed.data.keyResults.map((kr, idx) => ({
            id: kr.id || `kr-${Date.now()}-${idx}`,
            title: kr.title,
            current: kr.current,
            target: kr.target,
            unit: kr.unit,
          }))
        : existing.keyResults,
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      objectives: (project.objectives || []).map((o) => (o.id === objId ? updated : o)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'objective_updated', project.id);
    res.json({ objective: updated, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/objectives/:objId', requireAuth, requirePerm('canManageSprints'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const objId = String(req.params.objId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      objectives: (project.objectives || []).filter((o) => o.id !== objId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'objective_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/templates', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(80),
        issueType: z.enum(['task', 'story', 'bug', 'epic']).default('task'),
        priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
        storyPoints: z.number().int().min(0).max(100).default(3),
        description: z.string().max(4000).default(''),
        tags: z.array(z.string().trim().min(1).max(30)).default([]),
        subtasks: z.array(z.string().trim().min(1).max(140)).default([]),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task template payload' });
      return;
    }
    const template: TaskTemplate = {
      id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      ...parsed.data,
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      taskTemplates: [template, ...(project.taskTemplates || [])].slice(0, 30),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'template_created', project.id);
    res.status(201).json({ template, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/templates/:tplId', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const tplId = String(req.params.tplId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      taskTemplates: (project.taskTemplates || []).filter((t) => t.id !== tplId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'template_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Batch 5: RBAC-Enforced AI Delivery Copilot (Gemini + Deterministic Fallback) ---
  app.post('/api/v1/projects/:projectId/copilot', requireAuth, async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const allowed = await db.consumeRateLimit(`copilot:${req.user!.id}`, 30, 15 * 60_000);
    if (!allowed) {
      res.status(429).json({ error: 'Copilot rate limit reached. Please wait a few minutes.' });
      return;
    }
    const parsed = z
      .object({
        mode: z.enum(['exec_brief', 'sprint_plan', 'meeting_actions', 'req_criteria']),
        prompt: z.string().max(6000).optional(),
        meetingId: z.string().max(80).optional(),
        requirementId: z.string().max(80).optional(),
        sprintCapacity: z.number().int().min(5).max(200).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Copilot request payload' });
      return;
    }
    const orgId = userOrgId(req.user);
    const perms = getPermissions(req.user!.role);
    const users = await db.getUsers(orgId);
    const result = await runDeliveryCopilot(project, users, perms, parsed.data);
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: `ran AI delivery copilot (${parsed.data.mode})`,
        target: `${project.key} (${result.engine})`,
        project: project.name,
        projectId: project.id,
        category: 'project',
      },
      orgId
    );
    res.json(result);
  });

  // --- Phase 2: Project Document & File Vault ---
  app.post(
    '/api/v1/projects/:projectId/files',
    requireAuth,
    requirePerm('canEditDocs'),
    vaultUpload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      if (!req.file) {
        res.status(400).json({ error: 'File upload is required' });
        return;
      }
      const checked = validateUploadedBuffer(req.file.buffer, req.file.originalname, 'any');
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const allowedFolders = new Set<FileFolder>(['Requirements', 'Design', 'Contracts', 'Meeting Packs', 'Other']);
      const rawFolder = String(req.body?.folder || 'Other') as FileFolder;
      const folder: FileFolder = allowedFolders.has(rawFolder) ? rawFolder : 'Other';
      const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : '';
      const linkedRequirementId = typeof req.body?.linkedRequirementId === 'string' && req.body.linkedRequirementId ? req.body.linkedRequirementId : undefined;
      const linkedMeetingId = typeof req.body?.linkedMeetingId === 'string' && req.body.linkedMeetingId ? req.body.linkedMeetingId : undefined;

      const existingSameName = (project.files || []).filter(
        (f) => f.folder === folder && f.filename.toLowerCase() === req.file!.originalname.toLowerCase()
      );
      const nextVersion = existingSameName.reduce((m, f) => Math.max(m, f.version), 0) + 1;

      const id = `pf-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const storedPath = await persistUploadedFile(req.file, checked.detectedMime);
      const projectFile: ProjectFile = {
        id,
        folder,
        filename: req.file.originalname,
        mimeType: checked.detectedMime,
        size: req.file.size,
        version: nextVersion,
        description,
        url: `/api/v1/files/${id}`,
        uploadedBy: req.user!.id,
        uploadedAt: nowIso,
        status: 'draft',
        linkedRequirementId,
        linkedMeetingId,
      };

      await db.saveFileRecord(
        {
          id,
          scope: 'project_file',
          projectId: project.id,
          entityId: folder,
          filename: req.file.originalname,
          storedPath,
          mimeType: checked.detectedMime,
          size: req.file.size,
          uploadedBy: req.user!.id,
          uploadedAt: nowIso,
        },
        userOrgId(req.user)
      );

      const saved = await saveProjectWithLock(req, res, {
        ...project,
        files: [projectFile, ...(project.files || [])],
        requirements: linkedRequirementId
          ? (project.requirements || []).map((r) =>
              r.id === linkedRequirementId ? { ...r, linkedFileIds: [...(r.linkedFileIds || []), id] } : r
            )
          : project.requirements,
      });
      if (!saved) return;
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: 'uploaded project document',
          target: `${projectFile.filename} (v${nextVersion} • ${folder})`,
          project: project.name,
          projectId: project.id,
          category: 'doc',
        },
        userOrgId(req.user)
      );
      notifyWorkspaceUpdated(req.user!.id, 'file_uploaded', project.id);
      res.status(201).json({ file: projectFile, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.patch('/api/v1/projects/:projectId/files/:fileId', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const fileId = String(req.params.fileId);
    const existing = (project.files || []).find((f) => f.id === fileId);
    if (!existing) {
      res.status(404).json({ error: 'Project file not found' });
      return;
    }
    const parsed = z.object({
      status: z.enum(['draft', 'in_review', 'approved', 'rejected']).optional(),
      description: z.string().trim().max(300).optional(),
      folder: z.enum(['Requirements', 'Design', 'Contracts', 'Meeting Packs', 'Other']).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid file update' });
      return;
    }
    if ((parsed.data.status === 'approved' || parsed.data.status === 'rejected') && !req.perms!.canApproveRequirements) {
      res.status(403).json({ error: 'Only Admin or PM can approve or reject documents' });
      return;
    }
    const nowIso = new Date().toISOString();
    const updatedFile: ProjectFile = {
      ...existing,
      ...parsed.data,
      ...(parsed.data.status === 'approved' || parsed.data.status === 'rejected'
        ? { approvedBy: req.user!.id, approvedAt: nowIso }
        : {}),
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      files: (project.files || []).map((f) => (f.id === fileId ? updatedFile : f)),
    });
    if (!saved) return;
    if (parsed.data.status && parsed.data.status !== existing.status) {
      if (existing.uploadedBy !== req.user!.id) {
        await db.addNotification(
          {
            userId: existing.uploadedBy,
            type: 'approval',
            title: `Document ${parsed.data.status}: ${existing.filename}`,
            body: `${req.user!.name} marked "${existing.filename}" as ${parsed.data.status} in ${project.name}.`,
            projectId: project.id,
            targetTab: 'docs',
            targetEntityId: existing.id,
          },
          userOrgId(req.user)
        );
      }
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: `marked document ${parsed.data.status}`,
          target: `${existing.filename} (v${existing.version})`,
          project: project.name,
          projectId: project.id,
          category: 'doc',
        },
        userOrgId(req.user)
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'file_updated', project.id);
    res.json({ file: updatedFile, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/files/:fileId', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const fileId = String(req.params.fileId);
    const rec = await db.getFileRecordById(fileId, userOrgId(req.user));
    if (rec && rec.projectId === project.id) {
      await storage.remove(rec.storedPath);
      await db.deleteFileRecord(fileId);
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      files: (project.files || []).filter((f) => f.id !== fileId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'file_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // Safe authenticated download endpoint for task attachments, project vault files, and meeting recordings
  const serveStoredFile = async (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.fileId || req.params.attId);
    const rec = await db.getFileRecordById(id, userOrgId(req.user));
    if (!rec) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    if (!userCanAccessProject(req.user!, rec.projectId)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    await storage.streamToResponse(res, rec.storedPath, rec.filename, rec.mimeType, forceDownload);
  };
  app.get('/api/v1/files/:fileId', requireAuth, serveStoredFile);
  app.get('/api/v1/attachments/:attId', requireAuth, serveStoredFile);

  const issueLinkSchema = z.object({
    type: z.enum(['blocks', 'is_blocked_by', 'relates_to', 'duplicates']),
    taskKey: z.string().trim().min(1).max(30),
  });

  // --- Tasks (Strict Zod Allowlist on PATCH!) ---
  const createTaskSchema = z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).default(''),
    columnId: z.string().min(1),
    issueType: z.enum(['task', 'story', 'bug', 'epic']).default('task'),
    epicId: z.string().optional(),
    sprintId: z.string().optional(),
    requirementId: z.string().optional(),
    fixVersionId: z.string().optional(),
    reporterId: z.string().optional(),
    priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
    assigneeId: z.string().min(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    storyPoints: z.number().int().min(0).max(100).default(3),
    estimateHours: z.number().min(0).max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(30)).default([]),
    linkedIssues: z.array(issueLinkSchema).default([]),
    recurrence: z.object({ frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly']) }).optional(),
    subtasks: z.array(z.object({ id: z.string(), text: z.string().min(1), done: z.boolean() })).optional(),
  });

  const patchTaskSchema = z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().max(10_000).optional(),
      columnId: z.string().min(1).optional(),
      issueType: z.enum(['task', 'story', 'bug', 'epic']).optional(),
      epicId: z.string().nullable().optional(),
      sprintId: z.string().nullable().optional(),
      requirementId: z.string().nullable().optional(),
      fixVersionId: z.string().nullable().optional(),
      reporterId: z.string().nullable().optional(),
      priority: z.enum(['urgent', 'high', 'medium', 'low']).optional(),
      assigneeId: z.string().min(1).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      storyPoints: z.number().int().min(0).max(100).optional(),
      estimateHours: z.number().min(0).max(1000).optional(),
      tags: z.array(z.string().trim().min(1).max(30)).optional(),
      blockedBy: z.array(z.string().trim().min(1)).optional(),
      linkedIssues: z.array(issueLinkSchema).optional(),
      subtasks: z.array(z.object({ id: z.string(), text: z.string().min(1), done: z.boolean() })).optional(),
      watchers: z.array(z.string()).optional(),
      customFields: z.record(z.string(), z.string()).optional(),
      recurrence: z.object({ frequency: z.enum(['daily', 'weekly', 'biweekly', 'monthly']) }).nullable().optional(),
    })
    .strict();

  function applyStatusTimingAndRecurrence(
    project: Project,
    prevTask: Task,
    nextTask: Task,
    actorId: string
  ): { project: Project; nextTask: Task; spawnedTask?: Task } {
    const nowIso = new Date().toISOString();
    const prevColId = prevTask.columnId;
    const nextColId = nextTask.columnId;
    let timedTask = nextTask;

    if (prevColId !== nextColId) {
      const enteredMs = prevTask.statusChangedAt ? Date.parse(prevTask.statusChangedAt) : Date.now();
      const elapsed = Number.isNaN(enteredMs) ? 0 : Math.max(0, Date.now() - enteredMs);
      const durations = { ...(prevTask.statusDurationsMs || {}) };
      durations[prevColId] = (durations[prevColId] || 0) + elapsed;
      timedTask = {
        ...nextTask,
        statusChangedAt: nowIso,
        statusDurationsMs: durations,
      };
    }

    const movingToDone = prevColId !== nextColId && isDoneColumnId(project, nextColId);
    if (movingToDone && timedTask.recurrence && !timedTask.recurrence.spawnedNext) {
      const freq = timedTask.recurrence.frequency;
      const todoCol = project.columns.find((c) => c.category === 'todo') || project.columns[0];
      const nextKey = `${project.key}-${project.nextSeq}`;
      const nextStart = shiftDateByFrequency(timedTask.startDate, freq);
      const nextDue = shiftDateByFrequency(timedTask.dueDate, freq);
      const spawned: Task = {
        ...timedTask,
        id: `t-rec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        key: nextKey,
        columnId: todoCol.id,
        position: 0,
        startDate: nextStart,
        dueDate: nextDue,
        completedAt: undefined,
        statusChangedAt: nowIso,
        statusDurationsMs: {},
        recurrence: { frequency: freq, spawnedNext: false },
        subtasks: (timedTask.subtasks || []).map((s, idx) => ({ ...s, id: `sub-rec-${Date.now()}-${idx}`, done: false })),
        timeLogs: [],
        comments: [],
        attachments: [],
        activity: [{ id: `act-rec-${Date.now()}`, userId: actorId, text: `Auto-created (${freq} recurrence from ${timedTask.key})`, createdAt: nowIso }],
      };
      const markedDone: Task = {
        ...timedTask,
        recurrence: { ...timedTask.recurrence, spawnedNext: true },
      };
      return {
        project: {
          ...project,
          nextSeq: project.nextSeq + 1,
          tasks: [spawned, ...project.tasks.map((t) => (t.id === markedDone.id ? markedDone : t))],
        },
        nextTask: markedDone,
        spawnedTask: spawned,
      };
    }

    return {
      project: {
        ...project,
        tasks: project.tasks.map((t) => (t.id === timedTask.id ? timedTask : t)),
      },
      nextTask: timedTask,
    };
  }

  // --- CSV / Jira CSV Task Importer ---
  app.post('/api/v1/projects/:projectId/tasks/import', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const itemSchema = z.object({
      title: z.string().trim().min(1).max(200),
      description: z.string().max(10_000).default(''),
      issueType: z.enum(['task', 'story', 'bug', 'epic']).default('task'),
      priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
      status: z.string().trim().max(60).optional(),
      storyPoints: z.number().int().min(0).max(100).default(3),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      tags: z.array(z.string().trim().min(1).max(30)).default([]),
      sprintId: z.string().optional(),
    });
    const parsed = z.object({ tasks: z.array(itemSchema).min(1).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Provide 1–200 valid tasks to import' });
      return;
    }

    const resolveCol = (statusLabel?: string): string => {
      if (statusLabel) {
        const norm = statusLabel.trim().toLowerCase();
        const byName = project.columns.find((c) => c.name.toLowerCase() === norm || c.category === norm);
        if (byName) return byName.id;
        if (norm.includes('done') || norm.includes('closed') || norm.includes('resolved')) {
          const doneCol = project.columns.find((c) => c.category === 'done');
          if (doneCol) return doneCol.id;
        }
        if (norm.includes('progress') || norm.includes('doing')) {
          const ipCol = project.columns.find((c) => c.category === 'in_progress');
          if (ipCol) return ipCol.id;
        }
        if (norm.includes('review') || norm.includes('qa')) {
          const revCol = project.columns.find((c) => c.category === 'review');
          if (revCol) return revCol.id;
        }
        if (norm.includes('backlog')) {
          const blCol = project.columns.find((c) => c.category === 'backlog');
          if (blCol) return blCol.id;
        }
      }
      return (project.columns.find((c) => c.category === 'todo') ?? project.columns[0]).id;
    };

    const nowIso = new Date().toISOString();
    const today = relDate(0);
    const defaultDue = relDate(7);
    let seq = project.nextSeq;
    const imported: Task[] = parsed.data.tasks.map((item, idx) => {
      const colId = resolveCol(item.status);
      const startDate = item.startDate || today;
      const dueDate = item.dueDate && diffCalendarDays(startDate, item.dueDate) >= 0 ? item.dueDate : defaultDue;
      const key = `${project.key}-${seq++}`;
      return {
        id: `t-imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        key,
        columnId: colId,
        position: idx,
        issueType: item.issueType,
        sprintId: item.sprintId || undefined,
        title: item.title,
        description: item.description,
        priority: item.priority,
        assigneeId: req.user!.id,
        reporterId: req.user!.id,
        startDate,
        dueDate,
        completedAt: isDoneColumnId(project, colId) ? today : undefined,
        storyPoints: item.storyPoints,
        tags: item.tags,
        blockedBy: [],
        linkedIssues: [],
        watchers: [req.user!.id],
        customFields: {},
        subtasks: [],
        timeLogs: [],
        comments: [],
        attachments: [],
        activity: [{ id: `act-${Date.now()}-${idx}`, userId: req.user!.id, text: `Imported ${key} via CSV`, createdAt: nowIso }],
      };
    });

    const saved = await saveProjectWithLock(req, res, {
      ...project,
      nextSeq: seq,
      tasks: [...imported, ...project.tasks],
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: `imported ${imported.length} task(s)`,
        target: `${project.name} (${project.key})`,
        project: project.name,
        projectId: project.id,
        category: 'task',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'tasks_imported', project.id);
    res.status(201).json({ importedCount: imported.length, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const orgId = userOrgId(req.user);
    const assignee = await db.getUserById(parsed.data.assigneeId);
    if (!assignee || userOrgId(assignee) !== orgId || assignee.role === 'viewer') {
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
      reporterId: parsed.data.reporterId || req.user!.id,
      completedAt: isDoneColumnId(project, parsed.data.columnId) ? relDate(0) : undefined,
      statusChangedAt: nowIso,
      statusDurationsMs: {},
      blockedBy: [],
      watchers: [req.user!.id, parsed.data.assigneeId].filter((v, i, a) => a.indexOf(v) === i),
      customFields: {},
      subtasks: parsed.data.subtasks || [],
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
    const outcome = evaluateAutomations(withTask, { trigger: 'task_created', taskId: newTask.id, actorId: req.user!.id }, await db.getUsers(orgId));
    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);

    if (parsed.data.assigneeId !== req.user!.id) {
      await db.addNotification(
        {
          userId: parsed.data.assigneeId,
          type: 'assignment',
          title: `Assigned ${key}`,
          body: `${req.user!.name} assigned "${newTask.title}" to you.`,
          projectId: project.id,
          taskId: newTask.id,
          targetTab: 'board',
        },
        orgId
      );
    }
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'created task',
        target: `${key}: ${newTask.title}`,
        project: project.name,
        projectId: project.id,
        category: 'task',
      },
      orgId
    );
    notifyWorkspaceUpdated(req.user!.id, 'task_created', project.id);
    res.status(201).json({ task: newTask, triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/tasks/:taskId', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const existing = project.tasks.find((t) => t.id === taskId);
    if (!existing) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    // Remove optimistic lock and override fields before strict allowlist validation
    const bodyCopy = { ...(req.body as Record<string, unknown>) };
    const overrideGuardrails = bodyCopy.overrideGuardrails === true;
    delete bodyCopy.expectedRevision;
    delete bodyCopy.overrideGuardrails;
    const parsed = patchTaskSchema.safeParse(bodyCopy);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid or disallowed task fields' });
      return;
    }
    const patch = parsed.data;
    const nextStart = patch.startDate ?? existing.startDate;
    const nextDue = patch.dueDate ?? existing.dueDate;
    if (nextStart && nextDue && diffCalendarDays(nextStart, nextDue) < 0) {
      res.status(400).json({ error: 'Due date cannot be earlier than start date' });
      return;
    }
    const orgId = userOrgId(req.user);
    if (patch.assigneeId && patch.assigneeId !== existing.assigneeId) {
      const targetUser = await db.getUserById(patch.assigneeId);
      if (!targetUser || userOrgId(targetUser) !== orgId || targetUser.role === 'viewer') {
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

    const nextColId = patch.columnId ?? existing.columnId;
    const wasDone = isDoneColumnId(project, existing.columnId);
    const isNowDone = isDoneColumnId(project, nextColId);
    const merged: Task = {
      ...existing,
      ...patch,
      completedAt: isNowDone ? (existing.completedAt || relDate(0)) : wasDone ? undefined : existing.completedAt,
      epicId: patch.epicId === null ? undefined : (patch.epicId ?? existing.epicId),
      sprintId: patch.sprintId === null ? undefined : (patch.sprintId ?? existing.sprintId),
      requirementId: patch.requirementId === null ? undefined : (patch.requirementId ?? existing.requirementId),
      fixVersionId: patch.fixVersionId === null ? undefined : (patch.fixVersionId ?? existing.fixVersionId),
      reporterId: patch.reporterId === null ? undefined : (patch.reporterId ?? existing.reporterId),
      recurrence: patch.recurrence === null ? undefined : (patch.recurrence ?? existing.recurrence),
      id: existing.id,
      key: existing.key,
    };

    const columnChanged = patch.columnId && patch.columnId !== existing.columnId;
    const timingResult = applyStatusTimingAndRecurrence(project, existing, merged, req.user!.id);
    let updatedProject: Project = timingResult.project;
    let triggered: string[] = [];
    let guardrailOverridden = false;
    if (columnChanged) {
      const targetCol = project.columns.find((c) => c.id === patch.columnId);
      if (targetCol) {
        const transition = evaluateTaskTransition(project, merged, targetCol, req.user!.role, overrideGuardrails);
        if (!transition.allowed) {
          res.status(422).json({
            error: transition.violations[0] || 'Workflow guardrail blocked this transition',
            code: 'WORKFLOW_GUARDRAIL',
            violations: transition.violations,
            canOverride: transition.canOverride,
          });
          return;
        }
        guardrailOverridden = transition.overridden;
        if (targetCol.wipLimit > 0 && targetCol.wipStrict) {
          const count = project.tasks.filter((t) => t.columnId === targetCol.id && t.id !== taskId).length;
          if (count >= targetCol.wipLimit) {
            res.status(400).json({ error: `Strict WIP limit (${targetCol.wipLimit}) reached in "${targetCol.name}"` });
            return;
          }
        }
      }
      const outcome = applyTaskMoveAutomations(updatedProject, taskId, patch.columnId!, await db.getUsers(orgId));
      updatedProject = outcome.project;
      triggered = outcome.triggered;
      await dispatchAutomationSideEffects(updatedProject, outcome, req.user!.id, orgId);
    }

    const saved = await saveProjectWithLock(req, res, updatedProject);
    if (!saved) return;
    if (guardrailOverridden) {
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: 'overrode workflow guardrail',
          target: existing.key,
          project: project.name,
          projectId: project.id,
          category: 'task',
          details: 'PM/Admin overrode column transition guardrail',
        },
        orgId
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'task_updated', project.id);
    res.json({ task: saved.tasks.find((t) => t.id === taskId), triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks/:taskId/move', requireAuth, requirePerm('canDragTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const parsed = z
      .object({
        targetColId: z.string().min(1),
        position: z.number().int().min(0).optional(),
        overrideGuardrails: z.boolean().optional(),
      })
      .safeParse(req.body);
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
    let guardrailOverridden = false;
    if (task.columnId !== targetCol.id) {
      const transition = evaluateTaskTransition(project, task, targetCol, req.user!.role, Boolean(parsed.data.overrideGuardrails));
      if (!transition.allowed) {
        res.status(422).json({
          error: transition.violations[0] || 'Workflow guardrail blocked this move',
          code: 'WORKFLOW_GUARDRAIL',
          violations: transition.violations,
          canOverride: transition.canOverride,
        });
        return;
      }
      guardrailOverridden = transition.overridden;
      if (targetCol.wipLimit > 0 && targetCol.wipStrict) {
        const colCount = project.tasks.filter((t) => t.columnId === targetCol.id).length;
        if (colCount >= targetCol.wipLimit) {
          res.status(400).json({ error: `Strict WIP limit (${targetCol.wipLimit}) reached in "${targetCol.name}"` });
          return;
        }
      }
    }

    const colTasks = project.tasks.filter((t) => t.columnId === targetCol.id && t.id !== taskId).sort((a, b) => a.position - b.position);
    const insertAt = Math.min(parsed.data.position ?? colTasks.length, colTasks.length);
    const movedToDone = targetCol.category === 'done';
    const movedTask: Task = {
      ...task,
      columnId: targetCol.id,
      completedAt: movedToDone ? (task.completedAt || relDate(0)) : undefined,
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

    const baseUpdatedProject: Project = {
      ...project,
      tasks: project.tasks.map((t) => {
        if (t.id === taskId) return { ...movedTask, position: posMap.get(t.id) ?? 0 };
        if (posMap.has(t.id)) return { ...t, position: posMap.get(t.id)! };
        return t;
      }),
    };
    const timingMove = applyStatusTimingAndRecurrence(
      baseUpdatedProject,
      task,
      { ...movedTask, position: posMap.get(taskId) ?? 0 },
      req.user!.id
    );
    const updatedProject = timingMove.project;

    const orgId = userOrgId(req.user);
    const outcome =
      task.columnId !== targetCol.id
        ? applyTaskMoveAutomations(updatedProject, taskId, targetCol.id, await db.getUsers(orgId))
        : { project: updatedProject, triggered: [], notifications: [], webhooks: [] };

    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);
    if (task.columnId !== targetCol.id) {
      await db.appendAudit(
        {
          userId: req.user!.id,
          action: guardrailOverridden ? 'moved task (guardrail override)' : 'moved task',
          target: `${task.key} → ${targetCol.name}`,
          project: project.name,
          projectId: project.id,
          category: 'task',
          details: guardrailOverridden ? 'PM/Admin overrode transition guardrail' : undefined,
        },
        orgId
      );
    }
    notifyWorkspaceUpdated(req.user!.id, 'task_moved', project.id);
    res.json({ triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks/bulk', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
          const movingToDone = isDoneColumnId(project, parsed.data.value);
          nextTasks = project.tasks.map((t) =>
            idSet.has(t.id)
              ? { ...t, columnId: parsed.data.value!, completedAt: movingToDone ? (t.completedAt || relDate(0)) : undefined }
              : t
          );
        }
        break;
      case 'priority':
        if (parsed.data.value) {
          if (!['urgent', 'high', 'medium', 'low'].includes(parsed.data.value)) {
            res.status(400).json({ error: 'Invalid priority value' });
            return;
          }
          nextTasks = project.tasks.map((t) => (idSet.has(t.id) ? { ...t, priority: parsed.data.value as Task['priority'] } : t));
        }
        break;
      case 'assignee':
        if (parsed.data.value) {
          const u = await db.getUserById(parsed.data.value);
          if (!u || userOrgId(u) !== userOrgId(req.user) || u.role === 'viewer') {
            res.status(400).json({ error: 'Cannot bulk assign to a Viewer' });
            return;
          }
          nextTasks = project.tasks.map((t) => (idSet.has(t.id) ? { ...t, assigneeId: u.id } : t));
        }
        break;
      case 'sprint':
        nextTasks = project.tasks.map((t) => (idSet.has(t.id) ? { ...t, sprintId: parsed.data.value || undefined } : t));
        break;
    }
    const saved = await saveProjectWithLock(req, res, { ...project, tasks: nextTasks });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'tasks_bulk', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/tasks/:taskId', requireAuth, requirePerm('canDeleteTask'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const task = project.tasks.find((t) => t.id === taskId);
    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      tasks: project.tasks
        .filter((t) => t.id !== taskId)
        .map((t) => ({ ...t, blockedBy: (t.blockedBy || []).filter((k) => k !== task.key) })),
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'deleted task',
        target: `${task.key}: ${task.title}`,
        project: project.name,
        projectId: project.id,
        category: 'task',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'task_deleted', project.id);
    res.json({ ok: true, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/tasks/:taskId/clone', requireAuth, requirePerm('canEditTasks'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const source = project.tasks.find((t) => t.id === taskId);
    if (!source) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    const key = `${project.key}-${project.nextSeq}`;
    const todoCol = project.columns.find((c) => c.category === 'todo') ?? project.columns[0];
    const nowIso = new Date().toISOString();
    const cloned: Task = {
      ...source,
      id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      key,
      columnId: todoCol.id,
      position: 0,
      title: `CLONE - ${source.title}`,
      reporterId: req.user!.id,
      completedAt: undefined,
      subtasks: source.subtasks.map((s, idx) => ({ id: `sub-${Date.now()}-${idx}`, text: s.text, done: false })),
      timeLogs: [],
      comments: [],
      attachments: [],
      linkedIssues: [{ type: 'relates_to', taskKey: source.key }],
      activity: [{ id: `act-${Date.now()}`, userId: req.user!.id, text: `Cloned from ${source.key}`, createdAt: nowIso }],
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      nextSeq: project.nextSeq + 1,
      tasks: [cloned, ...project.tasks.map((t) => (t.columnId === cloned.columnId ? { ...t, position: t.position + 1 } : t))],
    });
    if (!saved) return;
    await db.appendAudit(
      {
        userId: req.user!.id,
        action: 'cloned task',
        target: `${source.key} → ${cloned.key}`,
        project: project.name,
        projectId: project.id,
        category: 'task',
      },
      userOrgId(req.user)
    );
    notifyWorkspaceUpdated(req.user!.id, 'task_cloned', project.id);
    res.status(201).json({ task: cloned, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Comments, Time Logs, Task Attachments ---
  app.post('/api/v1/projects/:projectId/tasks/:taskId/comments', requireAuth, requirePerm('canComment'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const comment = { id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, authorId: req.user!.id, text, createdAt: new Date().toISOString() };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      tasks: project.tasks.map((t) => (t.id === taskId ? { ...t, comments: [...t.comments, comment] } : t)),
    });
    if (!saved) return;

    const orgId = userOrgId(req.user);
    const allUsers = await db.getUsers(orgId);
    for (const u of allUsers) {
      if (u.status !== 'active' || !userCanAccessProject(u, project.id)) continue;
      const firstName = u.name.split(' ')[0].toLowerCase();
      if (text.toLowerCase().includes(`@${firstName}`) && u.id !== req.user!.id) {
        await db.addNotification(
          {
            userId: u.id,
            type: 'mention',
            title: `${req.user!.name} mentioned you on ${task.key}`,
            body: text.slice(0, 140),
            projectId: project.id,
            taskId: task.id,
            targetTab: 'board',
          },
          orgId
        );
      }
    }
    notifyWorkspaceUpdated(req.user!.id, 'comment_created', project.id);
    res.status(201).json({ comment, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post(
    '/api/v1/projects/:projectId/tasks/:taskId/comments/:commentId/reactions',
    requireAuth,
    requirePerm('canComment'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const taskId = String(req.params.taskId);
      const commentId = String(req.params.commentId);
      const parsed = z.object({ emoji: z.enum(['👍', '🎉', '👀', '🚀', '❤️']) }).safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Unsupported reaction emoji' });
        return;
      }
      const task = project.tasks.find((t) => t.id === taskId);
      const comment = task?.comments.find((c) => c.id === commentId);
      if (!task || !comment) {
        res.status(404).json({ error: 'Comment not found' });
        return;
      }
      const uid = req.user!.id;
      const currentReactions = { ...(comment.reactions || {}) };
      const existingUsers = currentReactions[parsed.data.emoji] || [];
      const nextUsers = existingUsers.includes(uid)
        ? existingUsers.filter((id) => id !== uid)
        : [...existingUsers, uid];
      if (nextUsers.length === 0) {
        delete currentReactions[parsed.data.emoji];
      } else {
        currentReactions[parsed.data.emoji] = nextUsers;
      }
      const saved = await saveProjectWithLock(req, res, {
        ...project,
        tasks: project.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                comments: t.comments.map((c) => (c.id === commentId ? { ...c, reactions: currentReactions } : c)),
              }
            : t
        ),
      });
      if (!saved) return;
      notifyWorkspaceUpdated(req.user!.id, 'comment_reaction', project.id);
      res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.post('/api/v1/projects/:projectId/tasks/:taskId/time-logs', requireAuth, requirePerm('canLogTime'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const orgId = userOrgId(req.user);
    const outcome = applyBudgetAutomations(updatedProject, await db.getUsers(orgId), 'time_logged');
    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'timelog_created', project.id);
    res.status(201).json({ timeLog: log, triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/tasks/:taskId/time-logs/:logId', requireAuth, requirePerm('canApproveTimesheets'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const taskId = String(req.params.taskId);
    const logId = String(req.params.logId);
    const parsed = z.object({ status: z.enum(['submitted', 'approved', 'rejected']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid timesheet status' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      tasks: project.tasks.map((t) =>
        t.id === taskId
          ? { ...t, timeLogs: t.timeLogs.map((l) => (l.id === logId ? { ...l, status: parsed.data.status } : l)) }
          : t
      ),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'timelog_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post(
    '/api/v1/projects/:projectId/tasks/:taskId/attachments',
    requireAuth,
    requirePerm('canEditTasks'),
    taskUpload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const taskId = String(req.params.taskId);
      const task = project.tasks.find((t) => t.id === taskId);
      if (!task || !req.file) {
        res.status(400).json({ error: 'Task and file upload are required' });
        return;
      }
      const checked = validateUploadedBuffer(req.file.buffer, req.file.originalname, 'any');
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const id = `att-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const storedPath = await persistUploadedFile(req.file, checked.detectedMime);
      const attachment = {
        id,
        filename: req.file.originalname,
        mimeType: checked.detectedMime,
        size: req.file.size,
        url: `/api/v1/attachments/${id}`,
        uploadedBy: req.user!.id,
        uploadedAt: nowIso,
      };
      await db.saveFileRecord(
        {
          id,
          scope: 'task',
          projectId: project.id,
          entityId: task.id,
          filename: req.file.originalname,
          storedPath,
          mimeType: checked.detectedMime,
          size: req.file.size,
          uploadedBy: req.user!.id,
          uploadedAt: nowIso,
        },
        userOrgId(req.user)
      );
      const saved = await saveProjectWithLock(req, res, {
        ...project,
        tasks: project.tasks.map((t) =>
          t.id === taskId ? { ...t, attachments: [...(t.attachments || []), attachment] } : t
        ),
      });
      if (!saved) return;
      notifyWorkspaceUpdated(req.user!.id, 'attachment_uploaded', project.id);
      res.status(201).json({ attachment, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  // --- Issues ---
  app.post('/api/v1/projects/:projectId/issues', requireAuth, requirePerm('canManageIssues'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const orgId = userOrgId(req.user);
    const issueAssignee = await db.getUserById(parsed.data.assigneeId);
    if (!issueAssignee || userOrgId(issueAssignee) !== orgId) {
      res.status(400).json({ error: 'Issue assignee must belong to your workspace' });
      return;
    }
    const prefix = parsed.data.type === 'Risk' ? 'RSK' : 'ISS';
    const seq = project.nextIssueSeq || 100 + project.issues.length + 1;
    const newIssue: Issue = { id: `iss-${Date.now()}`, key: `${prefix}-${seq}`, status: 'Open', createdAt: new Date().toISOString(), ...parsed.data };
    const withIssue: Project = { ...project, nextIssueSeq: seq + 1, issues: [newIssue, ...project.issues] };
    const outcome = applyIssueAutomations(withIssue, newIssue, await db.getUsers(orgId));
    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);
    await db.appendAudit({ userId: req.user!.id, action: 'logged issue', target: `${newIssue.key}: ${newIssue.title}`, project: project.name, projectId: project.id, category: 'issue' }, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'issue_created', project.id);
    res.status(201).json({ issue: newIssue, triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/issues/:issueId', requireAuth, requirePerm('canManageIssues'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const issueId = String(req.params.issueId);
    const existing = project.issues.find((i) => i.id === issueId);
    if (!existing) {
      res.status(404).json({ error: 'Issue not found' });
      return;
    }
    if ((existing.type === 'Security' || existing.type === 'Blocker') && req.body?.status === 'Resolved' && !req.perms!.canResolveSecurityIssues) {
      res.status(403).json({ error: 'Only Admin or PM can resolve Security or Blocker issues' });
      return;
    }
    const parsed = z.object({
      status: z.enum(['Open', 'Investigating', 'Mitigated', 'Resolved']).optional(),
      mitigationPlan: z.string().max(1000).optional(),
      severity: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid issue update' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      issues: project.issues.map((i) => (i.id === issueId ? { ...i, ...parsed.data } : i)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'issue_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/issues/:issueId', requireAuth, requirePerm('canDeleteTask'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const issueId = String(req.params.issueId);
    const saved = await saveProjectWithLock(req, res, { ...project, issues: project.issues.filter((i) => i.id !== issueId) });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'issue_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Docs Wiki ---
  app.post('/api/v1/projects/:projectId/docs', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, { ...project, docs: [doc, ...project.docs] });
    if (!saved) return;
    await db.appendAudit({ userId: req.user!.id, action: 'created doc', target: `${doc.title} (${doc.version})`, project: project.name, projectId: project.id, category: 'doc' }, userOrgId(req.user));
    notifyWorkspaceUpdated(req.user!.id, 'doc_created', project.id);
    res.status(201).json({ doc, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.put('/api/v1/projects/:projectId/docs/:docId', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const snapshot = { version: existing.version, title: existing.title, content: existing.content, authorId: existing.authorId, createdAt: existing.updatedAt };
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
    const saved = await saveProjectWithLock(req, res, { ...project, docs: project.docs.map((d) => (d.id === docId ? updatedDoc : d)) });
    if (!saved) return;
    await db.appendAudit({ userId: req.user!.id, action: 'published doc', target: `${updatedDoc.title} (${updatedDoc.version})`, project: project.name, projectId: project.id, category: 'doc' }, userOrgId(req.user));
    notifyWorkspaceUpdated(req.user!.id, 'doc_updated', project.id);
    res.json({ doc: updatedDoc, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/docs/:docId/restore', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const docId = String(req.params.docId);
    const existing = project.docs.find((d) => d.id === docId);
    const versionStr = typeof req.body?.version === 'string' ? req.body.version : '';
    const target = existing?.versions?.find((v) => v.version === versionStr);
    if (!existing || !target) {
      res.status(404).json({ error: 'Document version not found' });
      return;
    }
    const snapshot = { version: existing.version, title: existing.title, content: existing.content, authorId: existing.authorId, createdAt: existing.updatedAt };
    const restored: ProjectDoc = {
      ...existing,
      title: target.title,
      content: target.content,
      version: bumpDocVersion(existing.version),
      authorId: req.user!.id,
      updatedAt: new Date().toISOString(),
      versions: [snapshot, ...existing.versions].slice(0, 25),
    };
    const saved = await saveProjectWithLock(req, res, { ...project, docs: project.docs.map((d) => (d.id === docId ? restored : d)) });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'doc_restored', project.id);
    res.json({ doc: restored, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/docs/:docId', requireAuth, requirePerm('canEditDocs'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const docId = String(req.params.docId);
    const doc = project.docs.find((d) => d.id === docId);
    const saved = await saveProjectWithLock(req, res, { ...project, docs: project.docs.filter((d) => d.id !== docId) });
    if (!saved) return;
    if (doc) {
      await db.appendAudit({ userId: req.user!.id, action: 'deleted doc', target: doc.title, project: project.name, projectId: project.id, category: 'doc' }, userOrgId(req.user));
    }
    notifyWorkspaceUpdated(req.user!.id, 'doc_deleted', project.id);
    res.json({ ok: true, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Budget & Expenses (Deep-linked to Budget Tab!) ---
  app.post('/api/v1/projects/:projectId/expenses', requireAuth, requirePerm('canAddExpense'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, { ...project, expenses: [newExp, ...project.expenses] });
    if (!saved) return;

    const orgId = userOrgId(req.user);
    const approvers = (await db.getUsers(orgId)).filter(
        (u) =>
          u.status === 'active' &&
          (u.role === 'admin' || u.role === 'pm') &&
          u.id !== req.user!.id &&
          userCanAccessProject(u, project.id)
      );
    for (const appr of approvers) {
      await db.addNotification(
        {
          userId: appr.id,
          type: 'approval',
          title: 'Expense approval requested',
          body: `${req.user!.name} submitted "${newExp.title}" ($${newExp.amount.toFixed(2)}) in ${project.name}.`,
          projectId: project.id,
          targetTab: 'budget',
          targetEntityId: newExp.id,
        },
        orgId
      );
    }
    await db.appendAudit({ userId: req.user!.id, action: 'submitted expense', target: `${newExp.title} ($${newExp.amount.toFixed(2)})`, project: project.name, projectId: project.id, category: 'budget' }, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'expense_created', project.id);
    res.status(201).json({ expense: newExp, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/expenses/:expId', requireAuth, requirePerm('canApproveBudget'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const expId = String(req.params.expId);
    const exp = project.expenses.find((e) => e.id === expId);
    if (!exp) {
      res.status(404).json({ error: 'Expense not found' });
      return;
    }
    const parsed = z.object({ status: z.enum(['Approved', 'Rejected']), rejectionReason: z.string().max(300).optional() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid expense decision' });
      return;
    }
    const orgId = userOrgId(req.user);
    const otherApprovers = (await db.getUsers(orgId)).filter(
        (u) =>
          u.status === 'active' &&
          (u.role === 'admin' || u.role === 'pm') &&
          u.id !== exp.submittedBy &&
          userCanAccessProject(u, project.id)
      );
    if (exp.submittedBy === req.user!.id && otherApprovers.length > 0 && parsed.data.status === 'Approved') {
      res.status(403).json({ error: 'Separation of duties: another Admin or PM must approve an expense you submitted.' });
      return;
    }

    const updated: Project = {
      ...project,
      expenses: project.expenses.map((e) =>
        e.id === expId ? { ...e, status: parsed.data.status, approvedBy: req.user!.id, approvedAt: new Date().toISOString(), rejectionReason: parsed.data.rejectionReason } : e
      ),
    };
    const outcome = parsed.data.status === 'Approved' ? applyBudgetAutomations(updated, await db.getUsers(orgId), 'expense_approved') : { project: updated, triggered: [], notifications: [], webhooks: [] };
    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);
    await db.appendAudit({ userId: req.user!.id, action: `${parsed.data.status.toLowerCase()} expense`, target: `${exp.title} ($${exp.amount.toFixed(2)})`, project: project.name, projectId: project.id, category: 'budget' }, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'expense_decided', project.id);
    res.json({ triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Phase 3: Real Meetings CRUD, Recording Upload, .ics Download ---
  app.post('/api/v1/projects/:projectId/meetings', requireAuth, requirePerm('canManageMeetings'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      title: z.string().trim().min(2).max(160),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).default('14:00'),
      timezone: z.string().trim().min(2).max(50).default('UTC'),
      durationSec: z.number().int().min(60).max(14400).default(1800),
      meetingUrl: z.string().trim().max(500).optional(),
      agenda: z.string().trim().max(3000).optional(),
      status: z.enum(['Recorded', 'Upcoming']).default('Upcoming'),
      attendees: z.array(z.string()).default([]),
      transcript: z.string().max(20_000).default(''),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid meeting data' });
      return;
    }
    const mins = Math.floor(parsed.data.durationSec / 60);
    const secs = parsed.data.durationSec % 60;
    const attendeeIds = parsed.data.attendees.length > 0 ? parsed.data.attendees : [req.user!.id];
    const meeting: Meeting = {
      id: `mt-${Date.now()}`,
      title: parsed.data.title,
      date: parsed.data.date,
      startTime: parsed.data.startTime,
      timezone: parsed.data.timezone,
      durationSec: parsed.data.durationSec,
      duration: `${mins}:${String(secs).padStart(2, '0')}`,
      meetingUrl: parsed.data.meetingUrl && /^https?:\/\//i.test(parsed.data.meetingUrl) ? parsed.data.meetingUrl : undefined,
      agenda: parsed.data.agenda,
      hostId: req.user!.id,
      attendees: attendeeIds,
      status: parsed.data.status,
      chapters: [],
      transcript: parsed.data.transcript || parsed.data.agenda || '',
      actionItems: [],
    };
    const saved = await saveProjectWithLock(req, res, { ...project, meetings: [meeting, ...project.meetings] });
    if (!saved) return;

    const orgId = userOrgId(req.user);
    const usersById = new Map((await db.getUsers(orgId)).map((u) => [u.id, u]));
    for (const uid of attendeeIds) {
      if (uid === req.user!.id) continue;
      const member = usersById.get(uid);
      if (!member || member.status !== 'active' || !userCanAccessProject(member, project.id)) continue;
      await db.addNotification(
        {
          userId: uid,
          type: 'meeting',
          title: `Invited to "${meeting.title}"`,
          body: `${meeting.date} at ${meeting.startTime} (${meeting.timezone}) in ${project.name}.`,
          projectId: project.id,
          targetTab: 'meetings',
          targetEntityId: meeting.id,
        },
        orgId
      );
    }
    await db.appendAudit({ userId: req.user!.id, action: 'scheduled meeting', target: meeting.title, project: project.name, projectId: project.id, category: 'meeting' }, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'meeting_created', project.id);
    res.status(201).json({ meeting, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/meetings/:meetingId', requireAuth, requirePerm('canManageMeetings'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const meetingId = String(req.params.meetingId);
    const parsed = z.object({
      title: z.string().trim().min(2).max(160).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      timezone: z.string().trim().max(50).optional(),
      meetingUrl: z.string().trim().max(500).optional(),
      agenda: z.string().max(3000).optional(),
      transcript: z.string().max(20_000).optional(),
      attendees: z.array(z.string()).optional(),
      chapters: z.array(z.object({ time: z.string(), seconds: z.number().min(0), label: z.string().min(1) })).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid meeting update' });
      return;
    }
    if (parsed.data.meetingUrl && !/^https?:\/\//i.test(parsed.data.meetingUrl)) {
      res.status(400).json({ error: 'Meeting URL must start with http:// or https://' });
      return;
    }
    const patchMeeting = {
      ...parsed.data,
      ...(parsed.data.meetingUrl !== undefined
        ? { meetingUrl: parsed.data.meetingUrl ? parsed.data.meetingUrl : undefined }
        : {}),
    };
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      meetings: project.meetings.map((m) => (m.id === meetingId ? { ...m, ...patchMeeting } : m)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'meeting_updated', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/meetings/:meetingId', requireAuth, requirePerm('canManageMeetings'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const meetingId = String(req.params.meetingId);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      meetings: project.meetings.filter((m) => m.id !== meetingId),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'meeting_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post(
    '/api/v1/projects/:projectId/meetings/:meetingId/recording',
    requireAuth,
    requirePerm('canManageMeetings'),
    vaultUpload.single('recording'),
    async (req: AuthenticatedRequest, res) => {
      const project = await getAuthorizedProject(req, res);
      if (!project) return;
      const meetingId = String(req.params.meetingId);
      const meeting = project.meetings.find((m) => m.id === meetingId);
      if (!meeting || !req.file) {
        res.status(400).json({ error: 'Meeting and audio/video recording file are required' });
        return;
      }
      const checked = validateUploadedBuffer(req.file.buffer, req.file.originalname, 'media');
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const id = `rec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const storedPath = await persistUploadedFile(req.file, checked.detectedMime);
      await db.saveFileRecord(
        {
          id,
          scope: 'meeting_media',
          projectId: project.id,
          entityId: meetingId,
          filename: req.file.originalname,
          storedPath,
          mimeType: checked.detectedMime,
          size: req.file.size,
          uploadedBy: req.user!.id,
          uploadedAt: nowIso,
        },
        userOrgId(req.user)
      );

      const saved = await saveProjectWithLock(req, res, {
        ...project,
        meetings: project.meetings.map((m) =>
          m.id === meetingId
            ? { ...m, status: 'Recorded' as const, audioUrl: `/api/v1/files/${id}`, mediaMimeType: checked.detectedMime }
            : m
        ),
      });
      if (!saved) return;
      notifyWorkspaceUpdated(req.user!.id, 'meeting_recording_uploaded', project.id);
      res.status(201).json({ audioUrl: `/api/v1/files/${id}`, workspace: await buildSanitizedWorkspace(req.user!) });
    }
  );

  app.get('/api/v1/projects/:projectId/meetings/:meetingId/ics', requireAuth, async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const meeting = project.meetings.find((m) => m.id === String(req.params.meetingId));
    if (!meeting) {
      res.status(404).json({ error: 'Meeting not found' });
      return;
    }
    const ics = buildMeetingIcs(meeting, project.name);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${meeting.id}.ics"`);
    res.send(ics);
  });

  app.post('/api/v1/projects/:projectId/meetings/:meetingId/action-items', requireAuth, requirePerm('canConvertActionItems'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const meetingId = String(req.params.meetingId);
    const parsed = z.object({
      text: z.string().trim().min(2).max(200),
      assigneeId: z.string().min(1),
      linkedRequirementId: z.string().optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Action item text and assignee are required' });
      return;
    }
    const actionAssignee = await db.getUserById(parsed.data.assigneeId);
    if (!actionAssignee || userOrgId(actionAssignee) !== userOrgId(req.user)) {
      res.status(400).json({ error: 'Action item assignee must belong to your workspace' });
      return;
    }
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      meetings: project.meetings.map((m) =>
        m.id === meetingId
          ? {
              ...m,
              actionItems: [
                ...m.actionItems,
                {
                  id: `ai-${Date.now()}`,
                  text: parsed.data.text,
                  assigneeId: parsed.data.assigneeId,
                  converted: false,
                  linkedRequirementId: parsed.data.linkedRequirementId || undefined,
                },
              ],
            }
          : m
      ),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'meeting_updated', project.id);
    res.status(201).json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/meetings/:meetingId/action-items/:itemId/convert', requireAuth, requirePerm('canConvertActionItems'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const activeSprint = project.sprints.find((s) => s.status === 'active');
    const newTaskId = `t-${Date.now()}`;
    const newTask: Task = {
      id: newTaskId,
      key: newKey,
      columnId: todoCol.id,
      position: 0,
      issueType: 'task',
      sprintId: activeSprint?.id,
      requirementId: item.linkedRequirementId,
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
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      nextSeq: project.nextSeq + 1,
      tasks: [newTask, ...project.tasks],
      meetings: project.meetings.map((m) =>
        m.id === meetingId
          ? { ...m, actionItems: m.actionItems.map((ai) => (ai.id === itemId ? { ...ai, converted: true, convertedTaskId: newTaskId } : ai)) }
          : m
      ),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'action_item_converted', project.id);
    res.status(201).json({ task: newTask, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Phase 5: Honest Repository Settings & Signed GitHub/GitLab Webhooks ---
  app.patch('/api/v1/projects/:projectId/repo/config', requireAuth, requirePerm('canConfigureRepo'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const parsed = z.object({
      provider: z.enum(['github', 'gitlab']).optional(),
      name: z.string().trim().min(3).max(120).optional(),
      branch: z.string().trim().min(1).max(60).optional(),
      cloneUrl: z.string().trim().max(300).optional(),
      connected: z.boolean().optional(),
      webhookSecret: z.string().trim().min(8).max(128).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid repository configuration' });
      return;
    }
    if (parsed.data.cloneUrl && !/^(https?:\/\/|git@)/i.test(parsed.data.cloneUrl)) {
      res.status(400).json({ error: 'Repository clone URL must use https://, http://, or git@' });
      return;
    }
    if (parsed.data.webhookSecret) {
      await db.setProjectWebhookSecret(project.id, parsed.data.webhookSecret);
    }
    const nextRepo: Repository = {
      ...project.repo,
      provider: parsed.data.provider ?? project.repo.provider,
      name: parsed.data.name ?? project.repo.name,
      branch: parsed.data.branch ?? project.repo.branch,
      cloneUrl: parsed.data.cloneUrl ?? project.repo.cloneUrl,
      connected: parsed.data.connected ?? project.repo.connected,
      hasWebhookSecret: Boolean(await db.getProjectWebhookSecret(project.id)),
    };
    const saved = await saveProjectWithLock(req, res, { ...project, repo: nextRepo });
    if (!saved) return;
    await db.appendAudit({ userId: req.user!.id, action: 'configured repository remote', target: `${nextRepo.provider}:${nextRepo.name}`, project: project.name, projectId: project.id, category: 'repo' }, userOrgId(req.user));
    notifyWorkspaceUpdated(req.user!.id, 'repo_configured', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/repo/prs', requireAuth, requirePerm('canManageRepo'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const inferredKey = parsed.data.linkedTask || extractTaskKey(`${parsed.data.title} ${parsed.data.branch}`, project.key);
    const pr: PullRequest = {
      id: `pr-${Date.now()}`,
      number: maxNum + 1,
      title: parsed.data.title,
      authorId: req.user!.id,
      branch: parsed.data.branch,
      status: 'Open',
      linkedTask: inferredKey,
      approvals: 0,
      createdAt: new Date().toISOString(),
    };
    const saved = await saveProjectWithLock(req, res, { ...project, repo: { ...project.repo, prs: [pr, ...project.repo.prs] } });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'pr_created', project.id);
    res.status(201).json({ pr, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.post('/api/v1/projects/:projectId/repo/prs/:prId/merge', requireAuth, requirePerm('canMergePR'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const prId = String(req.params.prId);
    const pr = project.repo.prs.find((p) => p.id === prId);
    if (!pr) {
      res.status(404).json({ error: 'Pull request not found' });
      return;
    }
    const nowIso = new Date().toISOString();
    const commitHash = crypto.randomBytes(4).toString('hex').slice(0, 7);
    const nextRepo: Repository = {
      ...project.repo,
      prs: project.repo.prs.map((p) => (p.id === prId ? { ...p, status: 'Merged', mergedAt: nowIso } : p)),
      commits: [
        { id: `cm-${Date.now()}`, hash: commitHash, message: `Merge PR #${pr.number}: ${pr.title}`, authorId: req.user!.id, timestamp: nowIso },
        ...project.repo.commits,
      ].slice(0, 30),
    };
    // Recompute honest DORA (remains null if no real deployments recorded!)
    nextRepo.dora = computeRealDora(nextRepo);

    const orgId = userOrgId(req.user);
    const withMerge: Project = { ...project, repo: nextRepo };
    const outcome = applyPRMergeAutomations(withMerge, { ...pr, status: 'Merged', mergedAt: nowIso }, await db.getUsers(orgId));
    const saved = await saveProjectWithLock(req, res, outcome.project);
    if (!saved) return;
    await dispatchAutomationSideEffects(saved, outcome, req.user!.id, orgId);
    await db.appendAudit({ userId: req.user!.id, action: `merged PR #${pr.number}`, target: pr.title, project: project.name, projectId: project.id, category: 'repo' }, orgId);
    notifyWorkspaceUpdated(req.user!.id, 'pr_merged', project.id);
    res.json({ triggered: outcome.triggered, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // Strict Signed GitHub / GitLab Webhook Receiver — REJECTS unsigned calls (401)!
  app.post('/api/v1/webhooks/git/:projectId', async (req: Request, res: Response) => {
    const projectId = String(req.params.projectId);
    const project = await db.getProjectById(projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found' });
      return;
    }

    const secret = await db.getProjectWebhookSecret(projectId) || process.env.GIT_WEBHOOK_SECRET || '';
    if (!secret) {
      res.status(401).json({ error: 'Webhook secret is not configured for this project. Unsigned webhooks are rejected.' });
      return;
    }

    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody ?? Buffer.from(JSON.stringify(req.body || {}));
    const ghSig = String(req.headers['x-hub-signature-256'] || '');
    const glToken = String(req.headers['x-gitlab-token'] || '');

    let verified = false;
    if (ghSig) {
      const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
      if (ghSig.length === expected.length && crypto.timingSafeEqual(Buffer.from(ghSig), Buffer.from(expected))) {
        verified = true;
      }
    } else if (glToken) {
      if (glToken.length === secret.length && crypto.timingSafeEqual(Buffer.from(glToken), Buffer.from(secret))) {
        verified = true;
      }
    }

    if (!verified) {
      res.status(401).json({ error: 'Invalid or missing webhook signature' });
      return;
    }

    const users = await db.getUsers();
    const resolveAuthor = (email?: string, name?: string): { id: string; authorName: string } => {
      const byEmail = email ? users.find((u) => u.email.toLowerCase() === email.toLowerCase()) : undefined;
      if (byEmail) return { id: byEmail.id, authorName: byEmail.name };
      const byName = name ? users.find((u) => u.name.toLowerCase() === name.toLowerCase()) : undefined;
      if (byName) return { id: byName.id, authorName: byName.name };
      return { id: 'external', authorName: name || email || 'External Contributor' };
    };

    const ghEvent = String(req.headers['x-github-event'] || '').toLowerCase();
    const glEvent = String(req.headers['x-gitlab-event'] || '').toLowerCase();
    const payload = req.body as Record<string, unknown>;
    const nowIso = new Date().toISOString();
    let nextProject: Project = { ...project, repo: { ...project.repo, connected: true } };

    // 1. GitHub push / GitLab Push Hook
    if (ghEvent === 'push' || glEvent === 'push hook') {
      const commits = Array.isArray(payload.commits) ? (payload.commits as Array<Record<string, unknown>>) : [];
      const mapped = commits.map((c) => {
        const authorObj = (c.author || {}) as { email?: string; name?: string };
        const resolved = resolveAuthor(authorObj.email, authorObj.name);
        return {
          id: `cm-wh-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          hash: String(c.id || '').slice(0, 7) || 'unknown',
          message: String(c.message || 'Commit').split('\n')[0],
          authorId: resolved.id,
          authorName: resolved.authorName,
          timestamp: String(c.timestamp || nowIso),
          url: typeof c.url === 'string' ? c.url : undefined,
        };
      });
      nextProject = {
        ...nextProject,
        repo: { ...nextProject.repo, commits: [...mapped.reverse(), ...nextProject.repo.commits].slice(0, 40) },
      };
    }
    // 2. GitHub pull_request
    else if (ghEvent === 'pull_request' && payload.pull_request && typeof payload.pull_request === 'object') {
      const prObj = payload.pull_request as Record<string, unknown>;
      const num = Number(prObj.number || 0);
      const title = String(prObj.title || `PR #${num}`);
      const head = (prObj.head || {}) as { ref?: string };
      const branch = String(head.ref || 'branch');
      const userObj = (prObj.user || {}) as { login?: string; email?: string };
      const resolved = resolveAuthor(userObj.email, userObj.login);
      const merged = Boolean(prObj.merged);
      const state = String(prObj.state || 'open').toLowerCase();
      const status: PullRequest['status'] = merged ? 'Merged' : state === 'closed' ? 'Closed' : 'Open';
      const linkedTask = extractTaskKey(`${title} ${branch}`, project.key);

      const exists = nextProject.repo.prs.some((p) => p.number === num);
      const prRecord: PullRequest = {
        id: exists ? nextProject.repo.prs.find((p) => p.number === num)!.id : `pr-wh-${num}-${Date.now()}`,
        number: num,
        title,
        authorId: resolved.id,
        authorName: resolved.authorName,
        branch,
        status,
        linkedTask,
        approvals: 0,
        url: typeof prObj.html_url === 'string' ? prObj.html_url : undefined,
        createdAt: String(prObj.created_at || nowIso),
        mergedAt: merged ? String(prObj.merged_at || nowIso) : undefined,
      };
      const updatedPrs = exists
        ? nextProject.repo.prs.map((p) => (p.number === num ? prRecord : p))
        : [prRecord, ...nextProject.repo.prs];

      nextProject = { ...nextProject, repo: { ...nextProject.repo, prs: updatedPrs } };
      if (merged) {
        const outcome = applyPRMergeAutomations(nextProject, prRecord, users);
        nextProject = outcome.project;
        await dispatchAutomationSideEffects(nextProject, outcome, resolved.id);
      }
    }
    // 3. GitHub check_run
    else if (ghEvent === 'check_run' && payload.check_run && typeof payload.check_run === 'object') {
      const cr = payload.check_run as { status?: string; conclusion?: string };
      const ciStatus: Repository['ciStatus'] =
        cr.status !== 'completed'
          ? 'Running'
          : cr.conclusion === 'success'
          ? 'Passing'
          : 'Failed';
      nextProject = {
        ...nextProject,
        repo: { ...nextProject.repo, ciStatus, lastBuildTime: nowIso },
      };
    }
    // 4. GitHub deployment_status
    else if (ghEvent === 'deployment_status' && payload.deployment_status && typeof payload.deployment_status === 'object') {
      const ds = payload.deployment_status as { state?: string; environment?: string };
      const dep = (payload.deployment || {}) as { sha?: string; environment?: string; ref?: string };
      const status = ds.state === 'success' ? 'Healthy' : ds.state === 'pending' || ds.state === 'in_progress' ? 'Building' : 'Failed';
      const newDep = {
        id: `dep-wh-${Date.now()}`,
        env: String(ds.environment || dep.environment || 'Production'),
        version: String(dep.ref || (dep.sha ? dep.sha.slice(0, 7) : 'release')),
        status: status as 'Healthy' | 'Building' | 'Failed',
        timestamp: nowIso,
      };
      const nextRepo: Repository = {
        ...nextProject.repo,
        deployments: [newDep, ...nextProject.repo.deployments].slice(0, 30),
      };
      nextRepo.dora = computeRealDora(nextRepo);
      nextProject = { ...nextProject, repo: nextRepo };
    }

    await db.saveProject(nextProject);
    notifyWorkspaceUpdated('webhook', `git_${ghEvent || glEvent || 'event'}`, project.id);
    res.json({ accepted: true, event: ghEvent || glEvent || 'generic' });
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

  app.post('/api/v1/projects/:projectId/automations', requireAuth, requirePerm('canManageAutomations'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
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
    const saved = await saveProjectWithLock(req, res, { ...project, automations: [rule, ...project.automations] });
    if (!saved) return;
    await db.appendAudit({ userId: req.user!.id, action: 'created automation rule', target: rule.name, project: project.name, projectId: project.id, category: 'automation' }, userOrgId(req.user));
    notifyWorkspaceUpdated(req.user!.id, 'automation_created', project.id);
    res.status(201).json({ rule, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/projects/:projectId/automations/:ruleId', requireAuth, requirePerm('canManageAutomations'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const ruleId = String(req.params.ruleId);
    const enabled = Boolean(req.body?.enabled);
    const saved = await saveProjectWithLock(req, res, {
      ...project,
      automations: project.automations.map((a) => (a.id === ruleId ? { ...a, enabled } : a)),
    });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'automation_toggled', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.delete('/api/v1/projects/:projectId/automations/:ruleId', requireAuth, requirePerm('canManageAutomations'), async (req: AuthenticatedRequest, res) => {
    const project = await getAuthorizedProject(req, res);
    if (!project) return;
    const ruleId = String(req.params.ruleId);
    const saved = await saveProjectWithLock(req, res, { ...project, automations: project.automations.filter((a) => a.id !== ruleId) });
    if (!saved) return;
    notifyWorkspaceUpdated(req.user!.id, 'automation_deleted', project.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Phase 4: Notifications, Preferences & Reminder Trigger ---
  app.patch('/api/v1/notifications/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = z.object({
      inApp: z.boolean(),
      email: z.boolean(),
      browserPush: z.boolean(),
      digestHour: z.number().int().min(0).max(23),
      events: z.object({
        assignment: z.boolean(),
        mention: z.boolean(),
        dueSoon: z.boolean(),
        sprint: z.boolean(),
        meeting: z.boolean(),
        approval: z.boolean(),
        requirement: z.boolean(),
      }),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid notification preferences' });
      return;
    }
    const updated = (await db.updateUser(req.user!.id, { notificationPrefs: parsed.data }))!;
    res.json({ user: updated, workspace: await buildSanitizedWorkspace(updated) });
  });

  app.post('/api/v1/reminders/run', requireAuth, async (req: AuthenticatedRequest, res) => {
    const count = await runReminderSweep(db, emailTransport, userOrgId(req.user));
    res.json({ created: count, workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res) => {
    await db.markAllNotificationsRead(req.user!.id);
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  app.patch('/api/v1/notifications/:notifId/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const ok = await db.markNotificationRead(String(req.params.notifId), req.user!.id);
    if (!ok) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json({ workspace: await buildSanitizedWorkspace(req.user!) });
  });

  // --- Static Frontend Serving (Production) ---
  if (options.serveStaticDir && fs.existsSync(options.serveStaticDir)) {
    app.use(express.static(options.serveStaticDir));
    app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
      res.sendFile(path.join(options.serveStaticDir!, 'index.html'));
    });
  }

  // Global Express 5 error boundary (never leak stack traces in production)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const code = (err as { code?: string })?.code;
    if (code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size limit.' });
      return;
    }
    console.error('[api] Unhandled error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return { app, server, db, wss };
}
