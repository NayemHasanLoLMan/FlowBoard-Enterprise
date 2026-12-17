import type { Project, Task } from '../types/index.js';
import { diffCalendarDays, relDate } from './dates.js';
import { isDoneColumnId } from './financials.js';

/**
 * Checks whether adding `blockerKey` to `taskKey.blockedBy` would create a cycle.
 */
export function hasDependencyCycle(tasks: Task[], taskKey: string, candidateBlockerKey: string): boolean {
  if (taskKey === candidateBlockerKey) return true;
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const visited = new Set<string>();
  const stack = [candidateBlockerKey];

  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === taskKey) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = byKey.get(current);
    if (node) {
      for (const dep of node.blockedBy || []) {
        stack.push(dep);
      }
    }
  }
  return false;
}

/**
 * Returns only active (not-Done and still existing) blocker task keys.
 */
export function getActiveBlockers(project: Project, task: Task): Task[] {
  if (!task.blockedBy || task.blockedBy.length === 0) return [];
  const byKey = new Map(project.tasks.map((t) => [t.key, t]));
  const active: Task[] = [];
  for (const key of task.blockedBy) {
    const blocker = byKey.get(key);
    if (blocker && !isDoneColumnId(project, blocker.columnId)) {
      active.push(blocker);
    }
  }
  return active;
}

export function isTaskActivelyBlocked(project: Project, task: Task): boolean {
  return getActiveBlockers(project, task).length > 0;
}

export interface CriticalPathResult {
  criticalTaskIds: Set<string>;
  projectDurationDays: number;
  slackByTaskId: Map<string, number>;
  hasCycle: boolean;
  cycleTaskIds: Set<string>;
}

/**
 * Computes the Critical Path Method (CPM) over tasks with dependencies & durations.
 */
export function computeCriticalPath(tasks: Task[]): CriticalPathResult {
  if (tasks.length === 0) {
    return { criticalTaskIds: new Set(), projectDurationDays: 0, slackByTaskId: new Map(), hasCycle: false, cycleTaskIds: new Set() };
  }

  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const duration = new Map<string, number>();
  for (const t of tasks) {
    const d = Math.max(1, diffCalendarDays(t.startDate || relDate(0), t.dueDate || relDate(1)) + 1);
    duration.set(t.key, d);
  }

  // Build adjacency (blocker -> dependent) and in-degrees for topological sort
  const dependents = new Map<string, string[]>();
  const predecessors = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const t of tasks) {
    dependents.set(t.key, []);
    predecessors.set(t.key, []);
    inDegree.set(t.key, 0);
  }

  for (const t of tasks) {
    for (const bKey of t.blockedBy || []) {
      if (byKey.has(bKey) && bKey !== t.key) {
        dependents.get(bKey)!.push(t.key);
        predecessors.get(t.key)!.push(bKey);
        inDegree.set(t.key, (inDegree.get(t.key) || 0) + 1);
      }
    }
  }

  // Kahn's topological order
  const queue: string[] = [];
  for (const [k, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(k);
  }
  const topo: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    topo.push(cur);
    for (const nxt of dependents.get(cur) || []) {
      const nextDeg = (inDegree.get(nxt) || 1) - 1;
      inDegree.set(nxt, nextDeg);
      if (nextDeg === 0) queue.push(nxt);
    }
  }

  // Forward pass (ES, EF)
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  let projectDurationDays = 0;

  for (const k of topo) {
    const preds = predecessors.get(k) || [];
    const start = preds.length === 0 ? 0 : Math.max(...preds.map((p) => ef.get(p) ?? 0));
    const finish = start + (duration.get(k) ?? 1);
    es.set(k, start);
    ef.set(k, finish);
    if (finish > projectDurationDays) projectDurationDays = finish;
  }

  // Backward pass (LS, LF)
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (let i = topo.length - 1; i >= 0; i--) {
    const k = topo[i];
    const succs = dependents.get(k) || [];
    const finish = succs.length === 0 ? projectDurationDays : Math.min(...succs.map((s) => ls.get(s) ?? projectDurationDays));
    const start = finish - (duration.get(k) ?? 1);
    lf.set(k, finish);
    ls.set(k, start);
  }

  const criticalTaskIds = new Set<string>();
  const slackByTaskId = new Map<string, number>();
  const cycleTaskIds = new Set<string>();

  for (const t of tasks) {
    if (!es.has(t.key) || !ls.has(t.key)) {
      cycleTaskIds.add(t.id);
      continue;
    }
    const slack = ls.get(t.key)! - es.get(t.key)!;
    slackByTaskId.set(t.id, Math.max(0, slack));
    if (slack <= 0) {
      criticalTaskIds.add(t.id);
    }
  }

  return { criticalTaskIds, projectDurationDays, slackByTaskId, hasCycle: cycleTaskIds.size > 0, cycleTaskIds };
}
