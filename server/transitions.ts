import type { BoardColumn, Project, RoleId, Task, User } from '../src/types/index.js';
import { applyTaskMoveAutomations, type AutomationOutcome } from '../src/utils/automations.js';
import { relDate } from '../src/utils/dates.js';
import { evaluateTaskTransition, shiftDateByFrequency } from '../src/utils/delivery.js';
import { isDoneColumnId } from '../src/utils/financials.js';
import { type FlowBoardStore, OptimisticLockError } from './store.js';

export function applyStatusTimingAndRecurrence(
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
      activity: [
        {
          id: `act-rec-${Date.now()}`,
          userId: actorId,
          text: `Auto-created (${freq} recurrence from ${timedTask.key})`,
          createdAt: nowIso,
        },
      ],
    };
    const markedDone: Task = {
      ...timedTask,
      recurrence: { ...timedTask.recurrence, spawnedNext: true },
    };
    const nextProject = syncRequirementTaskLink(
      {
        ...project,
        nextSeq: project.nextSeq + 1,
        tasks: [spawned, ...project.tasks.map((t) => (t.id === markedDone.id ? markedDone : t))],
      },
      spawned.id,
      undefined,
      spawned.requirementId
    );
    return { project: nextProject, nextTask: markedDone, spawnedTask: spawned };
  }

  return {
    project: {
      ...project,
      tasks: project.tasks.map((t) => (t.id === timedTask.id ? timedTask : t)),
    },
    nextTask: timedTask,
  };
}

export type TaskTransitionResult =
  | {
      ok: true;
      project: Project;
      task: Task;
      targetCol: BoardColumn;
      columnChanged: boolean;
      guardrailOverridden: boolean;
      outcome: AutomationOutcome;
    }
  | {
      ok: false;
      status: 400 | 404 | 422;
      error: string;
      code?: 'WORKFLOW_GUARDRAIL';
      violations?: string[];
      canOverride?: boolean;
    };

/**
 * Single authoritative task column transition handler shared by PATCH /tasks, POST /tasks/move,
 * POST /tasks/bulk (move), and MCP update_task. Caller MUST run dispatchAutomationSideEffects AFTER save.
 */
export function applyTaskTransitionInProject(params: {
  project: Project;
  prevTask: Task;
  candidateTask: Task;
  targetColId: string;
  actorId: string;
  actorRole: RoleId;
  users: User[];
  overrideGuardrails?: boolean;
  position?: number;
  recordActivity?: boolean;
}): TaskTransitionResult {
  const {
    project,
    prevTask,
    candidateTask,
    targetColId,
    actorId,
    actorRole,
    users,
    overrideGuardrails = false,
    position,
    recordActivity = true,
  } = params;

  const targetCol = project.columns.find((c) => c.id === targetColId);
  if (!targetCol) {
    return { ok: false, status: 404, error: 'Target column not found' };
  }

  const columnChanged = prevTask.columnId !== targetCol.id;
  let guardrailOverridden = false;

  if (columnChanged) {
    // Evaluate guardrails with the task's PREVIOUS columnId so evaluateTaskTransition does not short-circuit
    const transition = evaluateTaskTransition(
      project,
      { ...candidateTask, columnId: prevTask.columnId },
      targetCol,
      actorRole,
      overrideGuardrails
    );
    if (!transition.allowed) {
      return {
        ok: false,
        status: 422,
        error: transition.violations[0] || 'Workflow guardrail blocked this transition',
        code: 'WORKFLOW_GUARDRAIL',
        violations: transition.violations,
        canOverride: transition.canOverride,
      };
    }
    guardrailOverridden = transition.overridden;

    if (targetCol.wipLimit > 0 && targetCol.wipStrict) {
      const colCount = project.tasks.filter((t) => t.columnId === targetCol.id && t.id !== prevTask.id).length;
      if (colCount >= targetCol.wipLimit) {
        return {
          ok: false,
          status: 400,
          error: `Strict WIP limit (${targetCol.wipLimit}) reached in "${targetCol.name}"`,
        };
      }
    }
  }

  const isNowDone = isDoneColumnId(project, targetCol.id);
  const wasDone = isDoneColumnId(project, prevTask.columnId);
  const nextActivity =
    recordActivity && (columnChanged || position !== undefined)
      ? [
          {
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            userId: actorId,
            text: columnChanged ? `Moved to ${targetCol.name}` : `Reordered in ${targetCol.name}`,
            createdAt: new Date().toISOString(),
          },
          ...(candidateTask.activity || []).slice(0, 19),
        ]
      : candidateTask.activity;

  let nextTask: Task = {
    ...candidateTask,
    columnId: targetCol.id,
    completedAt: isNowDone ? candidateTask.completedAt || relDate(0) : wasDone ? undefined : candidateTask.completedAt,
    activity: nextActivity,
  };

  let baseProject = project;
  if (columnChanged || position !== undefined) {
    const colTasks = project.tasks
      .filter((t) => t.columnId === targetCol.id && t.id !== prevTask.id)
      .sort((a, b) => a.position - b.position);
    const insertAt = Math.min(Math.max(0, position ?? colTasks.length), colTasks.length);
    colTasks.splice(insertAt, 0, nextTask);
    const posMap = new Map(colTasks.map((t, idx) => [t.id, idx]));
    nextTask = { ...nextTask, position: posMap.get(prevTask.id) ?? 0 };
    baseProject = {
      ...project,
      tasks: project.tasks.map((t) => {
        if (t.id === prevTask.id) return nextTask;
        if (posMap.has(t.id)) return { ...t, position: posMap.get(t.id)! };
        return t;
      }),
    };
  }

  const timing = applyStatusTimingAndRecurrence(baseProject, prevTask, nextTask, actorId);
  const outcome: AutomationOutcome = columnChanged
    ? applyTaskMoveAutomations(timing.project, prevTask.id, targetCol.id, users, actorId)
    : { project: timing.project, triggered: [], notifications: [], webhooks: [] };

  const finalTask = outcome.project.tasks.find((t) => t.id === prevTask.id) ?? timing.nextTask;
  return {
    ok: true,
    project: outcome.project,
    task: finalTask,
    targetCol,
    columnChanged,
    guardrailOverridden,
    outcome,
  };
}

/** Keeps `requirement.linkedTaskIds` strictly synchronized with `task.requirementId`. */
export function syncRequirementTaskLink(
  project: Project,
  taskId: string,
  prevReqId: string | undefined,
  nextReqId: string | undefined
): Project {
  if (prevReqId === nextReqId) return project;
  return {
    ...project,
    requirements: (project.requirements || []).map((r) => {
      if (r.id === prevReqId) {
        return { ...r, linkedTaskIds: (r.linkedTaskIds || []).filter((id) => id !== taskId) };
      }
      if (r.id === nextReqId) {
        const cur = r.linkedTaskIds || [];
        return cur.includes(taskId) ? r : { ...r, linkedTaskIds: [...cur, taskId] };
      }
      return r;
    }),
  };
}

/** Removes deleted tasks and scrubs dangling IDs/keys across tasks, requirements, deliverables, issues, PRs, meetings, and intake. */
export function scrubDeletedTasks(project: Project, deletedIds: Set<string>): Project {
  const deletedKeys = new Set(project.tasks.filter((t) => deletedIds.has(t.id)).map((t) => t.key));
  if (deletedKeys.size === 0 && deletedIds.size === 0) return project;
  return {
    ...project,
    tasks: project.tasks
      .filter((t) => !deletedIds.has(t.id))
      .map((t) => ({
        ...t,
        blockedBy: (t.blockedBy || []).filter((k) => !deletedKeys.has(k)),
        linkedIssues: (t.linkedIssues || []).filter((l) => !deletedKeys.has(l.taskKey)),
      })),
    requirements: (project.requirements || []).map((r) => ({
      ...r,
      linkedTaskIds: (r.linkedTaskIds || []).filter((id) => !deletedIds.has(id)),
    })),
    deliverables: (project.deliverables || []).map((d) =>
      d.taskId && deletedIds.has(d.taskId) ? { ...d, taskId: undefined } : d
    ),
    issues: (project.issues || []).map((i) =>
      i.linkedTaskKey && deletedKeys.has(i.linkedTaskKey) ? { ...i, linkedTaskKey: '' } : i
    ),
    repo: {
      ...project.repo,
      prs: (project.repo?.prs || []).map((pr) =>
        pr.linkedTask && deletedKeys.has(pr.linkedTask) ? { ...pr, linkedTask: '' } : pr
      ),
    },
    meetings: (project.meetings || []).map((m) => ({
      ...m,
      actionItems: (m.actionItems || []).map((ai) =>
        ai.convertedTaskId && deletedIds.has(ai.convertedTaskId)
          ? { ...ai, converted: false, convertedTaskId: undefined }
          : ai
      ),
    })),
    intakeQueue: (project.intakeQueue || []).map((item) =>
      item.convertedTaskId && deletedIds.has(item.convertedTaskId)
        ? { ...item, convertedTaskId: undefined }
        : item
    ),
  };
}

/** Retries a project mutation up to `maxAttempts` times on OptimisticLockError (used by webhook, portal intake, and MCP). */
export async function saveProjectWithRetry<T>(
  db: FlowBoardStore,
  orgId: string,
  projectId: string,
  transform: (latest: Project) => { next: Project; meta: T } | null | Promise<{ next: Project; meta: T } | null>,
  maxAttempts = 3
): Promise<{ saved: Project; meta: T } | null> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const latest = await db.getProjectById(projectId, orgId);
    if (!latest) return null;
    const built = await transform(latest);
    if (!built) return null;
    try {
      const saved = await db.saveProject(built.next, latest.revision, orgId);
      return { saved, meta: built.meta };
    } catch (err) {
      if (err instanceof OptimisticLockError && attempt < maxAttempts - 1) {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}
