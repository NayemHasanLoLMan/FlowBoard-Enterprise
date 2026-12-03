import type { Project, ProjectFinancials, User } from '../types';

export function getProjectFinancials(project: Project, users: User[]): ProjectFinancials {
  const rateById = new Map(users.map((u) => [u.id, u.hourlyRate]));
  let laborSpend = 0;
  let totalHours = 0;

  for (const task of project.tasks) {
    for (const log of task.timeLogs || []) {
      const rate = rateById.get(log.userId) ?? 120;
      laborSpend += log.hours * rate;
      totalHours += log.hours;
    }
  }

  let approvedExpenses = 0;
  let pendingExpenses = 0;
  for (const expense of project.expenses || []) {
    if (expense.status === 'Approved') approvedExpenses += expense.amount;
    else if (expense.status === 'Pending') pendingExpenses += expense.amount;
  }

  const roundedLabor = Math.round(laborSpend);
  const actualSpend = roundedLabor + approvedExpenses;
  const remaining = project.totalBudget - actualSpend;
  const burnRate = project.totalBudget > 0 ? Math.round((actualSpend / project.totalBudget) * 100) : 0;

  return {
    laborSpend: roundedLabor,
    approvedExpenses,
    pendingExpenses,
    actualSpend,
    remaining,
    burnRate,
    totalHours: Number(totalHours.toFixed(2)),
  };
}
