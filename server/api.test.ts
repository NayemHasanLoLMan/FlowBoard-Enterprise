import crypto from 'node:crypto';
import http from 'node:http';
import { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServerApp } from './app';
import { DEFAULT_SEED_PASSWORD } from './db';
import { buildSafeContentDisposition } from './storage';

interface InjectResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Record<string, unknown>;
}

/**
 * In-memory Express dispatcher: runs the full HTTP middleware chain
 * (Helmet, cookie-parser, express.json, RBAC, Zod, SQLite) with zero TCP sockets.
 */
function injectRequest(
  app: Express,
  options: { method: string; url: string; headers?: Record<string, string>; body?: unknown }
): Promise<InjectResponse> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    const req = new http.IncomingMessage(socket);
    req.method = options.method;
    req.url = options.url;
    const rawBody = options.body !== undefined ? JSON.stringify(options.body) : '';
    req.headers = {
      host: 'localhost:4000',
      ...(rawBody ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(rawBody)) } : {}),
      ...Object.fromEntries(Object.entries(options.headers || {}).map(([k, v]) => [k.toLowerCase(), v])),
    };

    const res = new http.ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return true;
    }) as typeof res.write;

    res.end = ((chunk?: unknown) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const text = Buffer.concat(chunks).toString('utf8');
      let parsed: Record<string, unknown> = {};
      if (text) {
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          parsed = { raw: text };
        }
      }
      resolve({
        status: res.statusCode,
        headers: res.getHeaders() as Record<string, string | string[] | undefined>,
        body: parsed,
      });
      return res;
    }) as typeof res.end;

    // Avoid unused references warnings
    void origWrite;
    void origEnd;

    const listener = app as unknown as (
      request: http.IncomingMessage,
      response: http.ServerResponse,
      next: (err?: unknown) => void
    ) => void;
    listener(req, res, (err: unknown) => {
      if (err) reject(err);
    });

    if (rawBody) {
      req.push(rawBody);
    }
    req.push(null);
  });
}

describe('FlowBoard Enterprise Backend API & RBAC Integration Suite', () => {
  let app: Express;
  let cleanup: () => void;

  beforeAll(() => {
    const tmpUploads = path.join(os.tmpdir(), `flowboard-test-uploads-${Date.now()}`);
    const instance = createServerApp({
      dbPath: ':memory:',
      uploadsDir: tmpUploads,
      allowDemoLogin: true,
    });
    app = instance.app;
    cleanup = () => {
      instance.wss.close();
      instance.db.close();
    };
  });

  afterAll(() => {
    cleanup();
  });

  async function loginAs(email: string, password = DEFAULT_SEED_PASSWORD) {
    const res = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/auth/login',
      body: { email, password },
    });
    const rawCookie = res.headers['set-cookie'];
    const cookieStr = Array.isArray(rawCookie) ? rawCookie[0] : String(rawCookie || '');
    return { status: res.status, cookie: cookieStr.split(';')[0], setCookie: cookieStr, body: res.body };
  }

  it('rejects wrong password and authenticates valid scrypt password with HTTP-only cookie', async () => {
    const bad = await loginAs('alex@flowboard.io', 'WrongPassword!');
    expect(bad.status).toBe(401);

    const good = await loginAs('alex@flowboard.io');
    expect(good.status).toBe(200);
    expect(good.setCookie).toContain('flowboard_sid=');
    expect(good.setCookie).toContain('HttpOnly');
  });

  it('enforces server-side RBAC field masking and project isolation for Client Viewer', async () => {
    const { cookie } = await loginAs('elena@clientcorp.com');
    const wsRes = await injectRequest(app, {
      method: 'GET',
      url: '/api/v1/workspace',
      headers: { Cookie: cookie },
    });
    expect(wsRes.status).toBe(200);
    const ws = wsRes.body as unknown as {
      users: Array<{ hourlyRate: number | null }>;
      projects: Array<{ id: string; totalBudget: number; expenses: unknown[]; repo: { prs: unknown[] }; automations: unknown[] }>;
      auditLog: Array<{ projectId: string | null; category: string }>;
    };

    // Viewer only assigned to p1 and p3 — p2 must NOT exist in payload
    expect(ws.projects.map((p) => p.id)).toEqual(['p1', 'p3']);
    // Hourly rates MUST be masked to null on the wire
    expect(ws.users.every((u) => u.hourlyRate === null)).toBe(true);
    // Budgets, expenses, repo, and automations MUST be stripped
    expect(ws.projects.every((p) => p.totalBudget === 0 && p.expenses.length === 0)).toBe(true);
    expect(ws.projects.every((p) => p.repo.prs.length === 0 && p.automations.length === 0)).toBe(true);
    // Unauthorized p2 budget audit log MUST NOT leak
    expect(ws.auditLog.some((a) => a.projectId === 'p2' || a.category === 'budget')).toBe(false);

    // Viewer blocked from creating tasks or resetting workspace
    const denyTask = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/tasks',
      headers: { Cookie: cookie },
      body: { title: 'Hack', columnId: 'p1-todo', assigneeId: 'u3', startDate: '2026-06-01', dueDate: '2026-06-05' },
    });
    expect(denyTask.status).toBe(403);

    const denyReset = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/workspace/reset',
      headers: { Cookie: cookie },
    });
    expect(denyReset.status).toBe(403);

    // Viewer IS allowed to post a comment on an assigned project task
    const okComment = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/tasks/t1/comments',
      headers: { Cookie: cookie },
      body: { text: '@Marcus looking forward to testing!' },
    });
    expect(okComment.status).toBe(201);
  });

  it('enforces separation of duties on expense approvals and prevents last-admin demotion', async () => {
    const admin = await loginAs('alex@flowboard.io');
    const pm = await loginAs('sarah@flowboard.io');

    const createRes = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/expenses',
      headers: { Cookie: admin.cookie },
      body: { title: 'Security Scanner', category: 'Security', amount: 1499.99, capex: false },
    });
    expect(createRes.status).toBe(201);
    const { expense } = createRes.body as unknown as { expense: { id: string; status: string; amount: number } };
    expect(expense.status).toBe('Pending');
    expect(expense.amount).toBe(1499.99);

    // Admin CANNOT self-approve while another approver (PM) exists
    const selfApprove = await injectRequest(app, {
      method: 'PATCH',
      url: `/api/v1/projects/p1/expenses/${expense.id}`,
      headers: { Cookie: admin.cookie },
      body: { status: 'Approved' },
    });
    expect(selfApprove.status).toBe(403);

    // PM CAN approve Admin's expense
    const pmApprove = await injectRequest(app, {
      method: 'PATCH',
      url: `/api/v1/projects/p1/expenses/${expense.id}`,
      headers: { Cookie: pm.cookie },
      body: { status: 'Approved' },
    });
    expect(pmApprove.status).toBe(200);

    // Last admin cannot demote themselves
    const demoteSelf = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/users/u1',
      headers: { Cookie: admin.cookie },
      body: { role: 'viewer' },
    });
    expect(demoteSelf.status).toBe(400);
  });

  it('creates persisted document version snapshots and restores prior versions cleanly', async () => {
    const admin = await loginAs('alex@flowboard.io');
    const updRes = await injectRequest(app, {
      method: 'PUT',
      url: '/api/v1/projects/p1/docs/d1',
      headers: { Cookie: admin.cookie },
      body: { title: 'Updated RFC', category: 'Architecture', content: '# Updated Body' },
    });
    expect(updRes.status).toBe(200);
    const { doc } = updRes.body as unknown as { doc: { version: string; versions: Array<{ version: string }> } };
    expect(doc.version).toBe('v2.5');
    expect(doc.versions[0].version).toBe('v2.4');

    const restoreRes = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/docs/d1/restore',
      headers: { Cookie: admin.cookie },
      body: { version: 'v2.4' },
    });
    expect(restoreRes.status).toBe(200);
    const restored = restoreRes.body as unknown as { doc: { version: string; title: string } };
    expect(restored.doc.version).toBe('v2.6');
    expect(restored.doc.title).toBe('System Architecture & Concurrency RFC');
  });

  it('rejects circular task dependencies and auto-closes linked tasks on PR merge', async () => {
    const dev = await loginAs('marcus@flowboard.io');

    const cycleRes = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/projects/p1/tasks/t1',
      headers: { Cookie: dev.cookie },
      body: { blockedBy: ['FLW-102'] },
    });
    expect(cycleRes.status).toBe(400);

    const mergeRes = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/repo/prs/pr1/merge',
      headers: { Cookie: dev.cookie },
    });
    expect(mergeRes.status).toBe(200);
    const mergeBody = mergeRes.body as unknown as { triggered: string[] };
    expect(mergeBody.triggered).toContain('Auto-Close Linked Task on PR Merge');
  });

  it('enforces optimistic locking (409), strict task PATCH allowlist, and safe file headers', async () => {
    const admin = await loginAs('alex@flowboard.io');

    // Stale revision must be rejected with 409 Conflict
    const conflict = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/projects/p1',
      headers: { Cookie: admin.cookie, 'X-Expected-Revision': '999' },
      body: { health: 'at-risk' },
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe('OPTIMISTIC_LOCK_CONFLICT');

    // Mass-assignment of protected timeLogs via PATCH /tasks must be rejected (400)
    const massAssign = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/projects/p1/tasks/t1',
      headers: { Cookie: admin.cookie },
      body: { timeLogs: [{ id: 'hack', userId: 'u1', hours: 99, date: '2026-01-01', note: 'fake', billable: true, status: 'approved' }] },
    });
    expect(massAssign.status).toBe(400);

    // Unsafe MIME types forced to attachment & CRLF stripped
    const htmlDisp = buildSafeContentDisposition('evil\r\n"xss.html', 'text/html');
    expect(htmlDisp.startsWith('attachment;')).toBe(true);
    expect(htmlDisp).not.toContain('\r');
    expect(htmlDisp).not.toContain('\n');
    const pdfDisp = buildSafeContentDisposition('spec.pdf', 'application/pdf');
    expect(pdfDisp.startsWith('inline;')).toBe(true);
  });

  it('supports Requirements Register lifecycle, Sprint confirmation, real invite tokens, and signed GitHub webhooks', async () => {
    const admin = await loginAs('alex@flowboard.io');
    const dev = await loginAs('marcus@flowboard.io');

    // 1. Create Requirement + enforce PM/Admin approval + create linked task
    const reqCreate = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/projects/p1/requirements',
      headers: { Cookie: dev.cookie },
      body: {
        title: 'Export signed audit CSV',
        statement: 'Admins can export CSV with UTC timestamps.',
        type: 'functional',
        priority: 'high',
        acceptanceCriteria: ['Contains ISO timestamps'],
      },
    });
    expect(reqCreate.status).toBe(201);
    const reqObj = reqCreate.body.requirement as { id: string; key: string };

    // Dev cannot approve requirement (403)
    const devApprove = await injectRequest(app, {
      method: 'PATCH',
      url: `/api/v1/projects/p1/requirements/${reqObj.id}`,
      headers: { Cookie: dev.cookie },
      body: { status: 'approved' },
    });
    expect(devApprove.status).toBe(403);

    // Admin approves & creates linked task
    const adminApprove = await injectRequest(app, {
      method: 'PATCH',
      url: `/api/v1/projects/p1/requirements/${reqObj.id}`,
      headers: { Cookie: admin.cookie },
      body: { status: 'approved' },
    });
    expect(adminApprove.status).toBe(200);

    const taskFromReq = await injectRequest(app, {
      method: 'POST',
      url: `/api/v1/projects/p1/requirements/${reqObj.id}/create-task`,
      headers: { Cookie: admin.cookie },
    });
    expect(taskFromReq.status).toBe(201);

    // 2. Starting planned sprint while another is active requires confirmation (409)
    const startWithoutConfirm = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/projects/p1/sprints/sp3',
      headers: { Cookie: admin.cookie },
      body: { status: 'active' },
    });
    expect(startWithoutConfirm.status).toBe(409);
    expect(startWithoutConfirm.body.code).toBe('ACTIVE_SPRINT_EXISTS');

    // 3. Unsigned Git webhook rejected (401), then signed deployment_status computes real DORA
    const unsignedWh = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/webhooks/git/p1',
      headers: { 'X-GitHub-Event': 'deployment_status' },
      body: { deployment_status: { state: 'success', environment: 'Production' } },
    });
    expect(unsignedWh.status).toBe(401);

    const secret = 'super-secret-gh-token-2026';
    const cfgRes = await injectRequest(app, {
      method: 'PATCH',
      url: '/api/v1/projects/p1/repo/config',
      headers: { Cookie: admin.cookie },
      body: { provider: 'github', name: 'flowboard/real-repo', branch: 'main', connected: true, webhookSecret: secret },
    });
    expect(cfgRes.status).toBe(200);

    const payload = {
      deployment_status: { state: 'success', environment: 'Production' },
      deployment: { ref: 'v5.0.0', environment: 'Production' },
    };
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex')}`;
    const signedWh = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/webhooks/git/p1',
      headers: { 'X-GitHub-Event': 'deployment_status', 'X-Hub-Signature-256': sig },
      body: payload,
    });
    expect(signedWh.status).toBe(200);

    const wsAfter = await injectRequest(app, { method: 'GET', url: '/api/v1/workspace', headers: { Cookie: admin.cookie } });
    const p1 = (wsAfter.body.projects as Array<{ id: string; repo: { dora: { sampleSize: number } | null } }>).find((p) => p.id === 'p1')!;
    expect(p1.repo.dora?.sampleSize).toBe(1);

    // 4. Invite user creates status 'invited' with single-use token (not default password!)
    const inv = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/users',
      headers: { Cookie: admin.cookie },
      body: { name: 'Taylor Quinn', email: 'taylor@flowboard.io', role: 'dev', title: 'QA Engineer' },
    });
    expect(inv.status).toBe(201);
    expect((inv.body.user as { status: string }).status).toBe('invited');
    expect(typeof inv.body.inviteToken).toBe('string');

    // Default password does NOT work for invited user
    const tryDefault = await loginAs('taylor@flowboard.io', DEFAULT_SEED_PASSWORD);
    expect(tryDefault.status).toBe(401);

    // Accepting invite with token sets real password and activates account
    const accept = await injectRequest(app, {
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      body: { token: inv.body.inviteToken, password: 'NewStrongPassword!9' },
    });
    expect(accept.status).toBe(200);
    expect((accept.body.user as { status: string }).status).toBe('active');

    // 5. Workspace .ics calendar feed returns valid VCALENDAR
    const icsRes = await injectRequest(app, { method: 'GET', url: '/api/v1/calendar.ics', headers: { Cookie: admin.cookie } });
    expect(icsRes.status).toBe(200);
    expect(String(icsRes.body.raw || '')).toContain('BEGIN:VCALENDAR');
  });
});
