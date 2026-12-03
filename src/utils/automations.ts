import type { Issue, Project, User } from '../types';
import { getProjectFinancials } from './financials';

export interface AutomationOutcome {
  project: Project;
  triggered: string[];
}

export function applyTaskMoveAutomations(
  project: Project,
  taskId: string,
  targetColId: string
): AutomationOutcome {
  const targetCol = project.columns.find((c) => c.id === targetColId);
  const isDone = targetCol?.name.toLowerCase() === 'done';
  const triggered: string[] = [];

  const doneRule = isDone
    ? project.automations.find(
        (a) => a.enabled && a.trigger.toLowerCase().includes('done') && a.action.toLowerCase().includes('subtask')
      )
    : undefined;

  const updatedTasks = project.tasks.map((t) => {
    if (t.id !== taskId) return t;
    const hasOpenSubtasks = (t.subtasks || []).some((s) => !s.done);
    if (doneRule && hasOpenSubtasks) {
      triggered.push(doneRule.name);
      return {
        ...t,
        columnId: targetColId,
        subtasks: t.subtasks.map((s) => ({ ...s, done: true })),
      };
    }
    return { ...t, columnId: targetColId };
  });

  const updatedAutomations = project.automations.map((a) =>
    doneRule && a.id === doneRule.id && triggered.length > 0 ? { ...a, runs: a.runs + 1 } : a
  );

  return {
    project: { ...project, tasks: updatedTasks, automations: updatedAutomations },
    triggered,
  };
}

export function applyIssueAutomations(project: Project, issue: Issue): AutomationOutcome {
  if (issue.severity !== 'critical') {
    return { project, triggered: [] };
  }

  const rule = project.automations.find(
    (a) => a.enabled && a.trigger.toLowerCase().includes('critical')
  );
  if (!rule) return { project, triggered: [] };

  return {
    project: {
      ...project,
      automations: project.automations.map((a) =>
        a.id === rule.id ? { ...a, runs: a.runs + 1 } : a
      ),
    },
    triggered: [rule.name],
  };
}

export function applyBudgetAutomations(project: Project, users: User[]): AutomationOutcome {
  const fin = getProjectFinancials(project, users);
  if (fin.burnRate <= 85) return { project, triggered: [] };

  const rule = project.automations.find(
    (a) => a.enabled && a.trigger.toLowerCase().includes('budget')
  );
  if (!rule) return { project, triggered: [] };

  return {
    project: {
      ...project,
      health: project.health === 'off-track' ? 'off-track' : 'at-risk',
      automations: project.automations.map((a) =>
        a.id === rule.id ? { ...a, runs: a.runs + 1 } : a
      ),
    },
    triggered: [rule.name],
  };
}
