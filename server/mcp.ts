import { getPermissions } from '../src/constants/rbac.js';
import type { Permissions, PriorityId, Project, Task, TaskIssueType, User } from '../src/types/index.js';
import { relDate } from '../src/utils/dates.js';
import { evaluateReleaseReadiness } from '../src/utils/delivery.js';
import { getProjectFinancials, isDoneColumnId } from '../src/utils/financials.js';
import { userCanAccessProject } from './auth.js';
import type { FlowBoardStore } from './store.js';

interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredPerm?: keyof Permissions;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'list_projects',
    description: 'List all projects accessible to the authenticated user in their workspace.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_project_summary',
    description: 'Get delivery health, active sprint progress, requirements stats, open risks, and (if permitted) EVM financials for a project.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string', description: 'Project ID or project key (e.g. FLW)' } },
      required: ['projectId'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks in a project with optional priority, column/status, or keyword filters.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        priority: { type: 'string', enum: ['urgent', 'high', 'medium', 'low'] },
        status: { type: 'string', description: 'Column name or category (todo, in_progress, review, done)' },
        query: { type: 'string', description: 'Substring match on task key or title' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'create_task',
    description: 'Create a new task inside an authorized project (requires edit permission).',
    requiredPerm: 'canEditTasks',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        issueType: { type: 'string', enum: ['task', 'story', 'bug', 'epic'] },
        priority: { type: 'string', enum: ['urgent', 'high', 'medium', 'low'] },
        storyPoints: { type: 'number' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['projectId', 'title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update an existing task title, priority, status column, story points, or due date.',
    requiredPerm: 'canEditTasks',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        taskKeyOrId: { type: 'string', description: 'Task ID or key (e.g. FLW-101)' },
        title: { type: 'string' },
        priority: { type: 'string', enum: ['urgent', 'high', 'medium', 'low'] },
        status: { type: 'string', description: 'Target column name or category' },
        storyPoints: { type: 'number' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['projectId', 'taskKeyOrId'],
    },
  },
  {
    name: 'list_requirements',
    description: 'List traceable requirements and acceptance criteria verification progress for a project.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'get_raid_risks',
    description: 'List RAID issues and risks sorted by risk score (likelihood * impact).',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'get_evm_financials',
    description: 'Get Earned Value Management metrics (CPI, SPI, EAC, burn rate) and expense totals. Requires Budget permission.',
    requiredPerm: 'canViewBudget',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'get_release_readiness',
    description: 'Evaluate the Release-Readiness Gate (open issues, RAID blockers, requirements AC sign-off, PRs/CI, and traceability matrix) for a release or all releases in a project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        releaseId: { type: 'string', description: 'Optional release ID or name (e.g. v2.0.0)' },
      },
      required: ['projectId'],
    },
  },
];

function okResult(id: McpJsonRpcRequest['id'], result: unknown) {
  return { jsonrpc: '2.0', id: id ?? null, result };
}

function errResult(id: McpJsonRpcRequest['id'], code: number, message: string) {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } };
}

function toolText(id: McpJsonRpcRequest['id'], payload: unknown, isError = false) {
  return okResult(id, {
    content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : {}),
  });
}

async function resolveProject(db: FlowBoardStore, user: User, projectIdOrKey: string): Promise<Project | null> {
  const orgId = user.orgId || db.orgId;
  const projects = await db.getProjects(orgId);
  const needle = projectIdOrKey.trim().toLowerCase();
  const found = projects.find((p) => p.id.toLowerCase() === needle || p.key.toLowerCase() === needle);
  if (!found || !userCanAccessProject(user, found.id)) return null;
  return found;
}

export async function handleMcpRequest(
  body: McpJsonRpcRequest,
  user: User,
  db: FlowBoardStore
): Promise<{ status: number; payload?: Record<string, unknown> }> {
  const method = body?.method;
  const id = body?.id;
  const perms = getPermissions(user.role);
  const orgId = user.orgId || db.orgId;

  if (method === 'notifications/initialized') {
    return { status: 202 };
  }
  if (method === 'ping') {
    return { status: 200, payload: okResult(id, {}) };
  }
  if (method === 'initialize') {
    return {
      status: 200,
      payload: okResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'flowboard-enterprise', version: '5.0.0' },
      }),
    };
  }
  if (method === 'tools/list') {
    const allowed = MCP_TOOLS.filter((t) => !t.requiredPerm || perms[t.requiredPerm]).map(
      ({ name, description, inputSchema }) => ({ name, description, inputSchema })
    );
    return { status: 200, payload: okResult(id, { tools: allowed }) };
  }
  if (method !== 'tools/call') {
    return { status: 200, payload: errResult(id, -32601, `Method not found: ${String(method)}`) };
  }

  const toolName = String(body.params?.name || '');
  const args = (body.params?.arguments && typeof body.params.arguments === 'object'
    ? body.params.arguments
    : {}) as Record<string, unknown>;

  const def = MCP_TOOLS.find((t) => t.name === toolName);
  if (!def) {
    return { status: 200, payload: errResult(id, -32602, `Unknown tool: ${toolName}`) };
  }
  if (def.requiredPerm && !perms[def.requiredPerm]) {
    return {
      status: 200,
      payload: toolText(id, `Permission denied: role "${user.role}" lacks ${def.requiredPerm}`, true),
    };
  }

  if (toolName === 'list_projects') {
    const projects = (await db.getProjects(orgId)).filter((p) => userCanAccessProject(user, p.id));
    return {
      status: 200,
      payload: toolText(
        id,
        projects.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          health: p.health,
          taskCount: p.tasks.length,
          openTasks: p.tasks.filter((t) => !isDoneColumnId(p, t.columnId)).length,
          activeSprint: p.sprints.find((s) => s.status === 'active')?.name ?? null,
          ...(perms.canViewBudget ? { totalBudget: p.totalBudget, currency: p.currency || 'USD' } : {}),
        }))
      ),
    };
  }

  const projectRef = String(args.projectId || '');
  const project = projectRef ? await resolveProject(db, user, projectRef) : null;
  if (!project) {
    return { status: 200, payload: toolText(id, 'Project not found or access denied', true) };
  }

  if (toolName === 'get_project_summary') {
    const users = await db.getUsers(orgId);
    const doneCount = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
    const activeSprint = project.sprints.find((s) => s.status === 'active');
    const summary: Record<string, unknown> = {
      id: project.id,
      key: project.key,
      name: project.name,
      health: project.health,
      charter: project.charter,
      tasks: { total: project.tasks.length, done: doneCount, open: project.tasks.length - doneCount },
      activeSprint: activeSprint ? { name: activeSprint.name, goal: activeSprint.goal, endDate: activeSprint.endDate } : null,
      requirements: {
        total: (project.requirements || []).length,
        approved: (project.requirements || []).filter((r) => r.status === 'approved' || r.status === 'done').length,
      },
      openRisks: project.issues.filter((i) => i.status !== 'Resolved').length,
    };
    if (perms.canViewBudget) {
      summary.financials = getProjectFinancials(project, users);
    }
    return { status: 200, payload: toolText(id, summary) };
  }

  if (toolName === 'list_tasks') {
    const colMap = new Map(project.columns.map((c) => [c.id, c]));
    const prio = typeof args.priority === 'string' ? args.priority.toLowerCase() : '';
    const status = typeof args.status === 'string' ? args.status.toLowerCase() : '';
    const query = typeof args.query === 'string' ? args.query.toLowerCase() : '';
    const matched = project.tasks
      .filter((t) => {
        if (prio && t.priority !== prio) return false;
        if (status) {
          const col = colMap.get(t.columnId);
          if (!col || (col.name.toLowerCase() !== status && col.category !== status)) return false;
        }
        if (query && !t.title.toLowerCase().includes(query) && !t.key.toLowerCase().includes(query)) return false;
        return true;
      })
      .slice(0, 100)
      .map((t) => ({
        id: t.id,
        key: t.key,
        title: t.title,
        issueType: t.issueType || 'task',
        priority: t.priority,
        status: colMap.get(t.columnId)?.name || t.columnId,
        storyPoints: t.storyPoints,
        dueDate: t.dueDate,
        tags: t.tags,
        customFields: t.customFields || {},
      }));
    return { status: 200, payload: toolText(id, matched) };
  }

  if (toolName === 'create_task') {
    const title = String(args.title || '').trim().slice(0, 200);
    if (!title) return { status: 200, payload: toolText(id, 'Task title is required', true) };
    const todoCol = project.columns.find((c) => c.category === 'todo') ?? project.columns[0];
    const activeSprint = project.sprints.find((s) => s.status === 'active');
    const key = `${project.key}-${project.nextSeq}`;
    const today = relDate(0);
    const dueDate = typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : relDate(7);
    const priority = (['urgent', 'high', 'medium', 'low'].includes(String(args.priority)) ? args.priority : 'medium') as PriorityId;
    const issueType = (['task', 'story', 'bug', 'epic'].includes(String(args.issueType)) ? args.issueType : 'task') as TaskIssueType;
    const pts = typeof args.storyPoints === 'number' && args.storyPoints >= 0 && args.storyPoints <= 100 ? Math.round(args.storyPoints) : 3;
    const tags = Array.isArray(args.tags) ? args.tags.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
    const nowIso = new Date().toISOString();
    const newTask: Task = {
      id: `t-mcp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      key,
      columnId: todoCol.id,
      position: 0,
      issueType,
      sprintId: activeSprint?.id,
      title,
      description: typeof args.description === 'string' ? args.description.slice(0, 10_000) : '',
      priority,
      assigneeId: user.id,
      reporterId: user.id,
      startDate: today,
      dueDate,
      storyPoints: pts,
      tags,
      blockedBy: [],
      linkedIssues: [],
      watchers: [user.id],
      customFields: {},
      subtasks: [],
      timeLogs: [],
      comments: [],
      attachments: [],
      activity: [{ id: `act-${Date.now()}`, userId: user.id, text: `Created ${key} via MCP`, createdAt: nowIso }],
    };
    await db.saveProject({ ...project, nextSeq: project.nextSeq + 1, tasks: [newTask, ...project.tasks] }, undefined, orgId);
    await db.appendAudit(
      { userId: user.id, action: 'created task (MCP)', target: `${key}: ${title}`, project: project.name, projectId: project.id, category: 'task' },
      orgId
    );
    return { status: 200, payload: toolText(id, { id: newTask.id, key: newTask.key, title: newTask.title, status: todoCol.name }) };
  }

  if (toolName === 'update_task') {
    const ref = String(args.taskKeyOrId || '').trim().toLowerCase();
    const target = project.tasks.find((t) => t.id.toLowerCase() === ref || t.key.toLowerCase() === ref);
    if (!target) return { status: 200, payload: toolText(id, `Task not found: ${ref}`, true) };
    let nextColId = target.columnId;
    if (typeof args.status === 'string' && args.status.trim()) {
      const sNorm = args.status.trim().toLowerCase();
      const matchedCol = project.columns.find((c) => c.name.toLowerCase() === sNorm || c.category === sNorm);
      if (matchedCol) nextColId = matchedCol.id;
    }
    const updatedTask: Task = {
      ...target,
      title: typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 200) : target.title,
      priority: (['urgent', 'high', 'medium', 'low'].includes(String(args.priority)) ? args.priority : target.priority) as PriorityId,
      columnId: nextColId,
      completedAt: isDoneColumnId(project, nextColId) ? (target.completedAt || relDate(0)) : undefined,
      storyPoints:
        typeof args.storyPoints === 'number' && args.storyPoints >= 0 && args.storyPoints <= 100
          ? Math.round(args.storyPoints)
          : target.storyPoints,
      dueDate: typeof args.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dueDate) ? args.dueDate : target.dueDate,
    };
    await db.saveProject(
      { ...project, tasks: project.tasks.map((t) => (t.id === target.id ? updatedTask : t)) },
      undefined,
      orgId
    );
    await db.appendAudit(
      { userId: user.id, action: 'updated task (MCP)', target: `${target.key}: ${updatedTask.title}`, project: project.name, projectId: project.id, category: 'task' },
      orgId
    );
    return { status: 200, payload: toolText(id, { key: updatedTask.key, title: updatedTask.title, priority: updatedTask.priority }) };
  }

  if (toolName === 'list_requirements') {
    return {
      status: 200,
      payload: toolText(
        id,
        (project.requirements || []).map((r) => ({
          id: r.id,
          key: r.key,
          title: r.title,
          type: r.type,
          priority: r.priority,
          status: r.status,
          verifiedCriteria: r.acceptanceCriteria.filter((c) => c.verified).length,
          totalCriteria: r.acceptanceCriteria.length,
        }))
      ),
    };
  }

  if (toolName === 'get_raid_risks') {
    const scored = [...project.issues]
      .map((i) => ({
        key: i.key,
        title: i.title,
        type: i.type,
        severity: i.severity,
        status: i.status,
        riskScore: (i.likelihood || 3) * (i.impact || 3),
        mitigationPlan: i.mitigationPlan,
      }))
      .sort((a, b) => b.riskScore - a.riskScore);
    return { status: 200, payload: toolText(id, scored) };
  }

  if (toolName === 'get_evm_financials') {
    const users = await db.getUsers(orgId);
    const fin = getProjectFinancials(project, users);
    return {
      status: 200,
      payload: toolText(id, {
        project: project.name,
        currency: project.currency || 'USD',
        totalBudget: project.totalBudget,
        ...fin,
        pendingExpenses: project.expenses.filter((e) => e.status === 'Pending').length,
      }),
    };
  }

  if (toolName === 'get_release_readiness') {
    const relArg = typeof args.releaseId === 'string' ? args.releaseId.trim().toLowerCase() : '';
    const releases = project.releases || [];
    const targetReleases = relArg
      ? releases.filter((r) => r.id.toLowerCase() === relArg || r.name.toLowerCase() === relArg)
      : releases;
    const reports = targetReleases.map((r) => ({
      name: r.name,
      status: r.status,
      releaseDate: r.releaseDate,
      ...evaluateReleaseReadiness(project, r.id),
    }));
    return { status: 200, payload: toolText(id, reports) };
  }

  return { status: 200, payload: errResult(id, -32602, `Unhandled tool: ${toolName}`) };
}
