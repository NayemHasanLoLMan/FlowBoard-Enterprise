import type { Project, ProjectFinancials, User } from '../types/index.js';
import { diffCalendarDays, relDate } from './dates.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function isDoneColumnId(project: Project, columnId: string): boolean {
  const col = project.columns.find((c) => c.id === columnId);
  if (!col) return false;
  return col.category === 'done' || col.name.trim().toLowerCase() === 'done';
}

export function getProjectFinancials(project: Project, users: User[]): ProjectFinancials {
  const rateById = new Map(
    users.map((u) => [u.id, typeof u.hourlyRate === 'number' && Number.isFinite(u.hourlyRate) ? Math.max(0, u.hourlyRate) : 0])
  );

  let laborSpend = 0;
  let billableLabor = 0;
  let totalHours = 0;

  for (const task of project.tasks) {
    for (const log of task.timeLogs || []) {
      const hours = Number.isFinite(log.hours) ? Math.max(0, log.hours) : 0;
      const rate = rateById.get(log.userId) ?? 0;
      const cost = hours * rate;
      laborSpend += cost;
      if (log.billable !== false) {
        billableLabor += cost;
      }
      totalHours += hours;
    }
  }

  let approvedExpenses = 0;
  let pendingExpenses = 0;
  for (const exp of project.expenses) {
    const amount = Number.isFinite(exp.amount) ? Math.max(0, exp.amount) : 0;
    if (exp.status === 'Approved') approvedExpenses += amount;
    if (exp.status === 'Pending') pendingExpenses += amount;
  }

  const totalBudget = Number.isFinite(project.totalBudget) ? Math.max(0, project.totalBudget) : 0;
  const actualSpend = round2(laborSpend + approvedExpenses);
  const remaining = round2(totalBudget - actualSpend);
  const burnRate =
    totalBudget > 0
      ? Math.round((actualSpend / totalBudget) * 100)
      : actualSpend > 0
      ? 100
      : 0;

  // Earned Value Management (EVM)
  const totalPoints = project.tasks.reduce((sum, t) => sum + Math.max(1, t.storyPoints || 1), 0);
  const completedPoints = project.tasks
    .filter((t) => isDoneColumnId(project, t.columnId))
    .reduce((sum, t) => sum + Math.max(1, t.storyPoints || 1), 0);

  const today = relDate(0);
  const plannedPoints = project.tasks
    .filter((t) => t.dueDate && diffCalendarDays(t.dueDate, today) >= 0)
    .reduce((sum, t) => sum + Math.max(1, t.storyPoints || 1), 0);

  const pctComplete = totalPoints > 0 ? completedPoints / totalPoints : 0;
  const pctPlanned = totalPoints > 0 ? Math.max(0.05, plannedPoints / totalPoints) : 0;

  const earnedValue = round2(totalBudget * pctComplete);
  const plannedValue = round2(totalBudget * pctPlanned);
  const cpi = actualSpend > 0 ? round2(earnedValue / actualSpend) : 1;
  const spi = plannedValue > 0 ? round2(earnedValue / plannedValue) : 1;
  const eac = cpi > 0 ? round2(totalBudget / cpi) : totalBudget;

  const budgetStatus: ProjectFinancials['budgetStatus'] =
    burnRate >= 100 ? 'over' : burnRate >= 85 ? 'warning' : 'healthy';

  return {
    laborSpend: round2(laborSpend),
    billableLabor: round2(billableLabor),
    approvedExpenses: round2(approvedExpenses),
    pendingExpenses: round2(pendingExpenses),
    actualSpend,
    remaining,
    burnRate,
    totalHours: round2(totalHours),
    plannedValue,
    earnedValue,
    cpi,
    spi,
    eac,
    budgetStatus,
  };
}
