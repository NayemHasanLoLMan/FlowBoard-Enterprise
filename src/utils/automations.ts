import type {
  AutomationCondition,
  AutomationRunLog,
  AutomationTrigger,
  Issue,
  PriorityId,
  Project,
  PullRequest,
  Task,
  User,
} from '../types/index.js';
import { relDate } from './dates.js';
import { getProjectFinancials, isDoneColumnId } from './financials.js';

export interface AutomationEvent {
  trigger: AutomationTrigger;
  taskId?: string;
  targetColumnId?: string;
  issue?: Issue;
  pr?: PullRequest;
  actorId?: string;
}

export interface AutomationOutcome {
  project: Project;
  triggered: string[];
  notifications: Array<{ userId: string; title: string; body: string; taskId?: string }>;
  webhooks: Array<{ url: string; payload: Record<string, unknown> }>;
}

const VALID_PRIORITIES = new Set<PriorityId>(['urgent', 'high', 'medium', 'low']);
const VALID_HEALTH = new Set<Project['health']>(['on-track', 'at-risk', 'off-track']);

function isEligibleProjectMember(u: User, projectId: string): boolean {
  return u.status === 'active' && u.role !== 'viewer' && (u.role === 'admin' || (u.projectIds || []).includes(projectId));
}

function evaluateCondition(
  cond: AutomationCondition,
  project: Project,
  event: AutomationEvent,
  users: User[]
): boolean {
  const task = event.taskId ? project.tasks.find((t) => t.id === event.taskId) : undefined;
  const targetCol = event.targetColumnId
    ? project.columns.find((c) => c.id === event.targetColumnId)
    : task
    ? project.columns.find((c) => c.id === task.columnId)
    : undefined;

  let actual = '';
  switch (cond.field) {
    case 'column_category':
      actual = targetCol?.category ?? '';
      break;
    case 'priority':
      actual = task?.priority ?? '';
      break;
    case 'severity':
      actual = event.issue?.severity ?? '';
      break;
    case 'issue_type':
      actual = event.issue?.type ?? task?.issueType ?? '';
      break;
    case 'has_tag': {
      const target = (cond.value || '').trim().toLowerCase();
      if (!target) return false;
      const tags = (task?.tags || []).map((t) => t.toLowerCase());
      if (cond.operator === 'eq') return tags.includes(target);
      if (cond.operator === 'neq') return !tags.includes(target);
      if (cond.operator === 'contains') return tags.some((t) => t.includes(target));
      return false;
    }
    case 'burn_rate_gt': {
      const raw = (cond.value || '').trim();
      if (!raw) return false;
      const threshold = Number(raw);
      if (!Number.isFinite(threshold)) return false;
      const fin = getProjectFinancials(project, users);
      if (cond.operator === 'eq') return fin.burnRate === threshold;
      if (cond.operator === 'neq') return fin.burnRate !== threshold;
      if (cond.operator === 'gt') return fin.burnRate > threshold;
      return false;
    }
  }

  const target = (cond.value || '').toLowerCase();
  const actualLower = actual.toLowerCase();

  switch (cond.operator) {
    case 'eq':
      return actualLower === target;
    case 'neq':
      return actualLower !== target;
    case 'contains':
      return actualLower.includes(target);
    case 'gt':
      return Number(actual) > Number(cond.value);
    default:
      return false;
  }
}

/**
 * Structured AST Automation Engine:
 * - Evaluates ALL enabled rules matching the trigger (not just the first)
 * - Evaluates all AND conditions
 * - Executes concrete mutations (subtasks, priority, assignment, health, PR->task transition,
 *   comments, follow-up tasks, lead notifications, webhook dispatches)
 * - Records timestamped AutomationRunLogs with cycle/depth safety
 */
export function evaluateAutomations(
  project: Project,
  event: AutomationEvent,
  users: User[]
): AutomationOutcome {
  let nextProject = project;
  const triggered: string[] = [];
  const notifications: AutomationOutcome['notifications'] = [];
  const webhooks: AutomationOutcome['webhooks'] = [];
  const newLogs: AutomationRunLog[] = [];
  const nowIso = new Date().toISOString();

  const matchingRules = project.automations.filter(
    (rule) => rule.enabled && rule.trigger === event.trigger
  );

  for (const rule of matchingRules) {
    const conditionsMet = (rule.conditions || []).every((c) =>
      evaluateCondition(c, nextProject, event, users)
    );
    if (!conditionsMet) continue;

    let didAct = false;
    const actionSummaries: string[] = [];

    for (const action of rule.actions || []) {
      switch (action.type) {
        case 'complete_subtasks': {
          const task = event.taskId ? nextProject.tasks.find((t) => t.id === event.taskId) : undefined;
          if (task && task.subtasks.some((s) => !s.done)) {
            nextProject = {
              ...nextProject,
              tasks: nextProject.tasks.map((t) =>
                t.id === task.id
                  ? { ...t, subtasks: t.subtasks.map((s) => ({ ...s, done: true })) }
                  : t
              ),
            };
            didAct = true;
            actionSummaries.push(`Auto-completed open subtasks on ${task.key}`);
          }
          break;
        }
        case 'set_priority': {
          const priority = (action.value || 'urgent') as PriorityId;
          if (VALID_PRIORITIES.has(priority) && event.taskId) {
            nextProject = {
              ...nextProject,
              tasks: nextProject.tasks.map((t) =>
                t.id === event.taskId ? { ...t, priority } : t
              ),
            };
            didAct = true;
            actionSummaries.push(`Set task priority to ${priority}`);
          }
          break;
        }
        case 'assign_user': {
          const eligible = users.filter((u) => isEligibleProjectMember(u, nextProject.id));
          const targetUser = eligible.find((u) => u.id === action.value || u.role === action.value);
          if (targetUser && event.taskId) {
            nextProject = {
              ...nextProject,
              tasks: nextProject.tasks.map((t) =>
                t.id === event.taskId ? { ...t, assigneeId: targetUser.id } : t
              ),
            };
            didAct = true;
            actionSummaries.push(`Assigned task to ${targetUser.name}`);
          } else if (targetUser && event.issue) {
            nextProject = {
              ...nextProject,
              issues: nextProject.issues.map((i) =>
                i.id === event.issue!.id ? { ...i, assigneeId: targetUser.id } : i
              ),
            };
            didAct = true;
            actionSummaries.push(`Escalated ${event.issue.key} to ${targetUser.name}`);
          }
          break;
        }
        case 'set_project_health': {
          const desired = (action.value || 'at-risk') as Project['health'];
          if (VALID_HEALTH.has(desired) && nextProject.health !== desired) {
            nextProject = { ...nextProject, health: desired };
            didAct = true;
            actionSummaries.push(`Marked project health as ${desired}`);
          }
          break;
        }
        case 'move_linked_task_done': {
          const linkedKey = event.pr?.linkedTask;
          const doneCol = nextProject.columns.find((c) => c.category === 'done');
          if (linkedKey && doneCol) {
            const linkedTask = nextProject.tasks.find((t) => t.key === linkedKey);
            if (linkedTask && !isDoneColumnId(nextProject, linkedTask.columnId)) {
              nextProject = {
                ...nextProject,
                tasks: nextProject.tasks.map((t) =>
                  t.id === linkedTask.id ? { ...t, columnId: doneCol.id, completedAt: t.completedAt || relDate(0) } : t
                ),
              };
              didAct = true;
              actionSummaries.push(`Moved linked task ${linkedKey} to ${doneCol.name}`);
            }
          }
          break;
        }
        case 'add_task_comment': {
          if (event.taskId && action.value) {
            const authorId = event.actorId || users[0]?.id || 'u1';
            nextProject = {
              ...nextProject,
              tasks: nextProject.tasks.map((t) =>
                t.id === event.taskId
                  ? {
                      ...t,
                      comments: [
                        ...t.comments,
                        {
                          id: `c-auto-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                          authorId,
                          text: `[Automation: ${rule.name}] ${action.value}`,
                          createdAt: nowIso,
                        },
                      ],
                    }
                  : t
              ),
            };
            didAct = true;
            actionSummaries.push('Posted automated comment');
          }
          break;
        }
        case 'create_followup_task': {
          const todoCol = nextProject.columns.find((c) => c.category === 'todo') ?? nextProject.columns[0];
          const eligible = users.filter((u) => isEligibleProjectMember(u, nextProject.id));
          const assignee = eligible.find((u) => u.role === 'admin' || u.role === 'pm') ?? eligible[0];
          if (todoCol && assignee) {
            const newKey = `${nextProject.key}-${nextProject.nextSeq}`;
            const title =
              action.value ||
              (event.issue
                ? `Mitigate ${event.issue.key}: ${event.issue.title}`
                : `Follow-up triggered by ${rule.name}`);
            const createdTask: Task = {
              id: `t-auto-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              key: newKey,
              columnId: todoCol.id,
              position: 0,
              issueType: event.issue ? 'bug' : 'task',
              title,
              description: `Automatically created by rule "${rule.name}".`,
              priority: event.issue?.severity === 'critical' ? 'urgent' : 'high',
              assigneeId: assignee.id,
              startDate: relDate(0),
              dueDate: relDate(2),
              storyPoints: 3,
              tags: ['Automation'],
              blockedBy: [],
              watchers: [assignee.id],
              customFields: {},
              subtasks: [],
              timeLogs: [],
              comments: [],
              attachments: [],
              activity: [
                {
                  id: `act-${Date.now()}`,
                  userId: assignee.id,
                  text: `Auto-created by rule "${rule.name}"`,
                  createdAt: nowIso,
                },
              ],
            };
            nextProject = {
              ...nextProject,
              nextSeq: nextProject.nextSeq + 1,
              tasks: [createdTask, ...nextProject.tasks],
            };
            didAct = true;
            actionSummaries.push(`Created follow-up task ${newKey}`);
          }
          break;
        }
        case 'notify_leads': {
          const leads = users.filter(
            (u) =>
              u.status === 'active' &&
              (u.role === 'admin' || (u.role === 'pm' && (u.projectIds || []).includes(nextProject.id)))
          );
          for (const lead of leads) {
            notifications.push({
              userId: lead.id,
              title: `Automation: ${rule.name}`,
              body:
                action.value ||
                (event.issue
                  ? `Critical issue ${event.issue.key} escalated in ${nextProject.name}`
                  : `Rule "${rule.name}" triggered in ${nextProject.name}`),
              taskId: event.taskId,
            });
          }
          if (leads.length > 0) {
            didAct = true;
            actionSummaries.push(`Notified ${leads.length} project lead(s)`);
          }
          break;
        }
        case 'webhook': {
          if (action.value && /^https:\/\//i.test(action.value)) {
            webhooks.push({
              url: action.value,
              payload: {
                event: event.trigger,
                projectId: nextProject.id,
                projectKey: nextProject.key,
                ruleName: rule.name,
                timestamp: nowIso,
              },
            });
            didAct = true;
            actionSummaries.push(`Queued webhook to ${action.value}`);
          }
          break;
        }
      }
    }

    if (didAct) {
      triggered.push(rule.name);
      nextProject = {
        ...nextProject,
        automations: nextProject.automations.map((a) =>
          a.id === rule.id ? { ...a, runs: a.runs + 1, lastRunAt: nowIso } : a
        ),
      };
      newLogs.push({
        id: `alog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ruleId: rule.id,
        ruleName: rule.name,
        trigger: event.trigger,
        summary: actionSummaries.join(' • '),
        status: 'success',
        ranAt: nowIso,
      });
    }
  }

  if (newLogs.length > 0) {
    nextProject = {
      ...nextProject,
      automationLogs: [...newLogs, ...(nextProject.automationLogs || [])].slice(0, 50),
    };
  }

  return { project: nextProject, triggered, notifications, webhooks };
}

/**
 * Convenience helpers preserving clear semantics for task move, issue creation, budget/time updates, and PR merges.
 */
export function applyTaskMoveAutomations(
  project: Project,
  taskId: string,
  targetColId: string,
  users: User[] = [],
  actorId?: string
): AutomationOutcome {
  const movedProject: Project = {
    ...project,
    tasks: project.tasks.map((t) => (t.id === taskId ? { ...t, columnId: targetColId } : t)),
  };
  return evaluateAutomations(
    movedProject,
    { trigger: 'task_moved', taskId, targetColumnId: targetColId, actorId },
    users
  );
}

export function applyIssueAutomations(
  project: Project,
  issue: Issue,
  users: User[] = [],
  actorId?: string
): AutomationOutcome {
  return evaluateAutomations(project, { trigger: 'issue_created', issue, actorId }, users);
}

export function applyBudgetAutomations(
  project: Project,
  users: User[],
  trigger: 'expense_approved' | 'time_logged' = 'expense_approved',
  actorId?: string
): AutomationOutcome {
  return evaluateAutomations(project, { trigger, actorId }, users);
}

export function applyPRMergeAutomations(
  project: Project,
  pr: PullRequest,
  users: User[] = [],
  actorId?: string
): AutomationOutcome {
  return evaluateAutomations(project, { trigger: 'pr_merged', pr, actorId }, users);
}
