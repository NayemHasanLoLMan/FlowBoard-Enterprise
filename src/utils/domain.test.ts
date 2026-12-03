import { describe, expect, it } from 'vitest';
import { getPermissions } from '../constants/rbac';
import { getInitialData } from '../data/seed';
import {
  applyBudgetAutomations,
  applyIssueAutomations,
  applyTaskMoveAutomations,
} from './automations';
import { formatCurrency, formatDateShort, formatTimer, isOverdue } from './dates';
import { toCSV } from './export';
import { getProjectFinancials } from './financials';

describe('RBAC permissions', () => {
  it('grants admin full control and restricts viewer from edits, budget, and repo', () => {
    const admin = getPermissions('admin');
    expect(admin.canManageUsers).toBe(true);
    expect(admin.canApproveBudget).toBe(true);
    expect(admin.canDeleteProject).toBe(true);

    const viewer = getPermissions('viewer');
    expect(viewer.canEditTasks).toBe(false);
    expect(viewer.canViewBudget).toBe(false);
    expect(viewer.canViewRepo).toBe(false);
    expect(viewer.canComment).toBe(true);
  });
});

describe('Financial calculations', () => {
  it('computes labor spend, approved vs pending expenses, remaining, and burn rate', () => {
    const seed = getInitialData();
    const proj = seed.projects[0];
    const fin = getProjectFinancials(proj, seed.users);

    expect(fin.approvedExpenses).toBe(18500 + 24000);
    expect(fin.pendingExpenses).toBe(6400 + 4800);
    expect(fin.actualSpend).toBe(fin.laborSpend + fin.approvedExpenses);
    expect(fin.remaining).toBe(proj.totalBudget - fin.actualSpend);
    expect(fin.burnRate).toBe(Math.round((fin.actualSpend / proj.totalBudget) * 100));
  });
});

describe('Automation engine', () => {
  it('auto-completes subtasks and increments run counter when moving task to Done', () => {
    const seed = getInitialData();
    const proj = seed.projects[0];
    const doneCol = proj.columns.find((c) => c.name === 'Done')!;
    const initialRuns = proj.automations[0].runs;

    const outcome = applyTaskMoveAutomations(proj, 't1', doneCol.id);
    const updatedTask = outcome.project.tasks.find((t) => t.id === 't1')!;

    expect(outcome.triggered).toEqual(['Auto-complete subtasks on Done']);
    expect(updatedTask.subtasks.every((s) => s.done)).toBe(true);
    expect(outcome.project.automations[0].runs).toBe(initialRuns + 1);
  });

  it('escalates critical issues when rule is enabled', () => {
    const seed = getInitialData();
    const proj = seed.projects[0];
    const outcome = applyIssueAutomations(proj, {
      id: 'iss-new',
      key: 'ISS-999',
      title: 'Prod outage',
      type: 'Bug',
      severity: 'critical',
      status: 'Open',
      assigneeId: 'u1',
      linkedTaskKey: '',
      notes: '',
    });
    expect(outcome.triggered).toEqual(['Escalate Critical Issues']);
  });

  it('flags project health as at-risk when approved spend exceeds 85% of budget', () => {
    const seed = getInitialData();
    const proj = {
      ...seed.projects[0],
      health: 'on-track' as const,
      expenses: [
        ...seed.projects[0].expenses,
        {
          id: 'e-big',
          title: 'Major infra commit',
          category: 'Cloud/Infrastructure',
          amount: 140000,
          date: '2026-12-01',
          submittedBy: 'u1',
          status: 'Approved' as const,
        },
      ],
    };

    const outcome = applyBudgetAutomations(proj, seed.users);
    expect(outcome.triggered).toEqual(['Budget Burn Alert']);
    expect(outcome.project.health).toBe('at-risk');
  });
});

describe('Date, currency, and CSV utilities', () => {
  it('formats dates, timers, currency, and overdue checks accurately', () => {
    expect(formatDateShort('2026-12-03')).toBe('Dec 3');
    expect(formatDateShort('')).toBe('—');
    expect(formatTimer(3661)).toBe('01:01:01');
    expect(formatCurrency(12500)).toBe('$12,500');
    expect(isOverdue('2026-12-01', false, '2026-12-03')).toBe(true);
    expect(isOverdue('2026-12-01', true, '2026-12-03')).toBe(false);
  });

  it('escapes commas and quotes in CSV export', () => {
    const csv = toCSV([{ name: 'Alpha, "Beta"', amount: 100 }]);
    expect(csv).toBe('name,amount\n"Alpha, ""Beta""",100');
  });
});
