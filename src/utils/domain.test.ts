import { describe, expect, it } from 'vitest';
import { getPermissions } from '../constants/rbac';
import { getInitialData } from '../data/seed';
import {
  applyBudgetAutomations,
  applyIssueAutomations,
  applyPRMergeAutomations,
  applyTaskMoveAutomations,
} from './automations';
import {
  diffCalendarDays,
  formatCurrency,
  formatDateShort,
  formatTimer,
  isOverdue,
  parseLocalDate,
  relDate,
} from './dates';
import { parseGitHubIssuesJsonToTasks, parseTrelloJsonToTasks } from '../components/modals/ImportCsvModal';
import {
  analyzeRequirementChangeImpact,
  buildComplianceExportPack,
  computeCycleTimeAnalytics,
  computeObjectiveProgress,
  evaluateReleaseReadiness,
  evaluateTaskTransition,
  renderComplianceHtml,
  shiftDateByFrequency,
} from './delivery';
import { translate } from './i18n';
import { sanitizeCSVCell, toCSV } from './export';
import { matchesJql, parseJql } from './jql';
import { getProjectFinancials } from './financials';
import { computeCriticalPath, hasDependencyCycle, isTaskActivelyBlocked } from './scheduling';

describe('RBAC permissions (all 4 roles)', () => {
  it('grants full administrative permissions to admin', () => {
    const p = getPermissions('admin');
    expect(p.canManageUsers).toBe(true);
    expect(p.canDeleteProject).toBe(true);
    expect(p.canDeleteTask).toBe(true);
    expect(p.canApproveBudget).toBe(true);
    expect(p.canResetWorkspace).toBe(true);
    expect(p.canViewAuditLog).toBe(true);
  });

  it('grants PM delivery/budget/automation control without user management or workspace reset', () => {
    const p = getPermissions('pm');
    expect(p.canViewUsers).toBe(true);
    expect(p.canManageUsers).toBe(false);
    expect(p.canApproveBudget).toBe(true);
    expect(p.canApproveTimesheets).toBe(true);
    expect(p.canManageAutomations).toBe(true);
    expect(p.canResetWorkspace).toBe(false);
  });

  it('restricts dev from RBAC admin, automations, and budget approvals', () => {
    const p = getPermissions('dev');
    expect(p.canEditTasks).toBe(true);
    expect(p.canDeleteTask).toBe(false);
    expect(p.canViewUsers).toBe(false);
    expect(p.canManageAutomations).toBe(false);
    expect(p.canApproveBudget).toBe(false);
    expect(p.canResolveSecurityIssues).toBe(false);
  });

  it('restricts viewer strictly to read + comments', () => {
    const p = getPermissions('viewer');
    expect(p.canEditTasks).toBe(false);
    expect(p.canDragTasks).toBe(false);
    expect(p.canViewBudget).toBe(false);
    expect(p.canViewRepo).toBe(false);
    expect(p.canManageAutomations).toBe(false);
    expect(p.canViewAuditLog).toBe(false);
    expect(p.canResetWorkspace).toBe(false);
    expect(p.canComment).toBe(true);
  });
});

describe('Financial & EVM calculations', () => {
  it('computes labor spend, approved/pending expenses, and EVM metrics accurately', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const fin = getProjectFinancials(p1, data.users);

    expect(fin.laborSpend).toBeGreaterThan(0);
    expect(fin.approvedExpenses).toBe(30500);
    expect(fin.pendingExpenses).toBe(6400);
    expect(fin.actualSpend).toBeCloseTo(fin.laborSpend + 30500, 2);
    expect(fin.remaining).toBeCloseTo(p1.totalBudget - fin.actualSpend, 2);
    expect(fin.cpi).toBeGreaterThan(0);
    expect(fin.eac).toBeGreaterThan(0);
  });

  it('handles zero-budget overspend safely (100% burn instead of 0%)', () => {
    const data = getInitialData();
    const zeroProj = {
      ...data.projects[0],
      totalBudget: 0,
      expenses: [{ id: 'e1', title: 'Host', category: 'Infra', amount: 500, currency: 'USD', date: relDate(0), submittedBy: 'u1', status: 'Approved' as const }],
    };
    const fin = getProjectFinancials(zeroProj, data.users);
    expect(fin.burnRate).toBe(100);
    expect(fin.budgetStatus).toBe('over');
  });

  it('does not silently fabricate $120/hr for unknown users', () => {
    const data = getInitialData();
    const proj = {
      ...data.projects[0],
      expenses: [],
      tasks: [
        {
          ...data.projects[0].tasks[0],
          timeLogs: [{ id: 'tlx', userId: 'deleted-user', hours: 10, date: relDate(0), note: 'x', billable: true, status: 'approved' as const }],
        },
      ],
    };
    const fin = getProjectFinancials(proj, data.users);
    expect(fin.laborSpend).toBe(0);
  });
});

describe('Structured AST Automation Engine', () => {
  it('auto-completes open subtasks when task moves to a Done category column', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const doneCol = p1.columns.find((c) => c.category === 'done')!;
    const outcome = applyTaskMoveAutomations(p1, 't1', doneCol.id, data.users);

    expect(outcome.triggered).toContain('Auto-Complete Subtasks on Done');
    const updatedTask = outcome.project.tasks.find((t) => t.id === 't1')!;
    expect(updatedTask.subtasks.every((s) => s.done)).toBe(true);
    expect(outcome.project.automationLogs.length).toBeGreaterThan(p1.automationLogs.length);
  });

  it('escalates critical issues by assigning lead, creating follow-up task, and queueing notifications', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const critIssue = {
      id: 'iss-test',
      key: 'ISS-999',
      title: 'Auth outage',
      type: 'Security' as const,
      severity: 'critical' as const,
      status: 'Open' as const,
      assigneeId: 'u3',
      linkedTaskKey: '',
      likelihood: 5 as const,
      impact: 5 as const,
      mitigationPlan: '',
      notes: '',
      createdAt: new Date().toISOString(),
    };
    const outcome = applyIssueAutomations({ ...p1, issues: [critIssue, ...p1.issues] }, critIssue, data.users);
    expect(outcome.triggered).toContain('Escalate Critical Issues & Create Follow-up');
    expect(outcome.notifications.length).toBeGreaterThan(0);
    expect(outcome.project.tasks.length).toBe(p1.tasks.length + 1);
  });

  it('auto-transitions linked task to Done when PR is merged', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const pr = p1.repo.prs[0]; // linkedTask: FLW-101
    const outcome = applyPRMergeAutomations(p1, { ...pr, status: 'Merged' }, data.users);
    expect(outcome.triggered).toContain('Auto-Close Linked Task on PR Merge');
    const linked = outcome.project.tasks.find((t) => t.key === 'FLW-101')!;
    const doneCol = p1.columns.find((c) => c.category === 'done')!;
    expect(linked.columnId).toBe(doneCol.id);
  });

  it('triggers budget alert on time_logged as well as expense_approved', () => {
    const data = getInitialData();
    const p2 = { ...data.projects[1], health: 'on-track' as const, totalBudget: 10000 };
    const outcome = applyBudgetAutomations(p2, data.users, 'time_logged');
    expect(outcome.triggered).toContain('Time-Log Budget Watch (>85%)');
    expect(outcome.project.health).toBe('at-risk');
  });
});

describe('Scheduling, Dependencies & CPM', () => {
  it('detects direct and transitive dependency cycles', () => {
    const data = getInitialData();
    const tasks = data.projects[0].tasks; // FLW-102 blockedBy FLW-101, FLW-107 blockedBy FLW-104 blockedBy FLW-101
    expect(hasDependencyCycle(tasks, 'FLW-101', 'FLW-101')).toBe(true);
    expect(hasDependencyCycle(tasks, 'FLW-101', 'FLW-102')).toBe(true);
    expect(hasDependencyCycle(tasks, 'FLW-101', 'FLW-107')).toBe(true);
    expect(hasDependencyCycle(tasks, 'FLW-103', 'FLW-101')).toBe(false);
  });

  it('treats tasks blocked only by completed tasks as unblocked', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const doneCol = p1.columns.find((c) => c.category === 'done')!;
    const flw102 = p1.tasks.find((t) => t.key === 'FLW-102')!;
    expect(isTaskActivelyBlocked(p1, flw102)).toBe(true);

    const updated = {
      ...p1,
      tasks: p1.tasks.map((t) => (t.key === 'FLW-101' ? { ...t, columnId: doneCol.id } : t)),
    };
    expect(isTaskActivelyBlocked(updated, flw102)).toBe(false);
  });

  it('computes Critical Path duration and zero-slack tasks', () => {
    const data = getInitialData();
    const res = computeCriticalPath(data.projects[0].tasks);
    expect(res.projectDurationDays).toBeGreaterThan(0);
    expect(res.criticalTaskIds.size).toBeGreaterThan(0);
  });
});

describe('Security & Date Utilities', () => {
  it('neutralizes CSV formula injection payloads (=, +, -, @)', () => {
    expect(sanitizeCSVCell('=CMD|\' /C calc\'!A0')).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCSVCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCSVCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCSVCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");

    const csv = toCSV([
      { Name: '=HYPERLINK("http://evil")', Amount: 100 },
      { Name: 'Normal, "Quoted"', Amount: 200, Extra: 'yes' },
    ]);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain('Extra');
    expect(csv).toContain('"Normal, ""Quoted"""');
  });

  it('validates strict local dates and handles edge inputs cleanly', () => {
    expect(parseLocalDate('2026-02-31')).toBeNull();
    expect(formatDateShort('2026-02-99')).toBe('—');
    expect(diffCalendarDays('2026-06-01', '2026-06-05')).toBe(4);
    expect(formatTimer(NaN)).toBe('00:00:00');
    expect(formatTimer(3661)).toBe('01:01:01');
    expect(formatCurrency(1250.5, 'USD', true)).toBe('$1,250.50');
    expect(isOverdue(relDate(-2), false)).toBe(true);
    expect(isOverdue(relDate(-2), true)).toBe(false);
    expect(isOverdue(relDate(0), false)).toBe(false);
  });

  it('parses and evaluates Jira-style JQL queries cleanly', () => {
    const data = getInitialData();
    const p1 = data.projects[0];
    const userMap = new Map(data.users.map((u) => [u.id, u]));

    const parsed = parseJql('priority = urgent AND assignee = marcus');
    expect(parsed.isQuery).toBe(true);
    expect(parsed.error).toBeUndefined();
    const hits = p1.tasks.filter((t) => matchesJql(t, parsed, p1, userMap));
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((t) => t.priority === 'urgent')).toBe(true);

    const invalid = parseJql('nonexistent = foo');
    expect(invalid.error).toBeTruthy();

    const plain = parseJql('FLW-101');
    expect(plain.isQuery).toBe(false);
    expect(p1.tasks.filter((t) => matchesJql(t, plain, p1, userMap)).map((t) => t.key)).toEqual(['FLW-101']);
  });
});

describe('Batch 2 delivery engine (guardrails, release gate, CR impact, compliance pack)', () => {
  it('enforces workflow transition guardrails and PM/Admin override', () => {
    const data = getInitialData();
    const project = {
      ...data.projects[0],
      workflowRules: {
        requireAssigneeForInProgress: true,
        requireNoOpenBlockersForDone: true,
        requireSubtasksDoneForDone: true,
        requireLinkedPrMergedForDone: false,
        requireReleaseGateToShip: true,
        allowPmOverride: true,
      },
    };
    const inProgCol = project.columns.find((c) => c.category === 'in_progress')!;
    const doneCol = project.columns.find((c) => c.category === 'done')!;
    const todoCol = project.columns.find((c) => c.category === 'todo')!;

    const unassignedTask = { ...project.tasks[0], columnId: todoCol.id, assigneeId: '' };
    const blockedInProg = evaluateTaskTransition(project, unassignedTask, inProgCol, 'dev', false);
    expect(blockedInProg.allowed).toBe(false);
    expect(blockedInProg.canOverride).toBe(false);
    expect(blockedInProg.violations[0]).toContain('Assignee');

    const taskWithOpenSub = {
      ...project.tasks[0],
      columnId: inProgCol.id,
      subtasks: [{ id: 's1', text: 'Write tests', done: false }],
    };
    const devBlockedDone = evaluateTaskTransition(project, taskWithOpenSub, doneCol, 'dev', true);
    expect(devBlockedDone.allowed).toBe(false);

    const pmOverrideDone = evaluateTaskTransition(project, taskWithOpenSub, doneCol, 'pm', true);
    expect(pmOverrideDone.allowed).toBe(true);
    expect(pmOverrideDone.overridden).toBe(true);
  });

  it('computes release readiness gate, transitive CR blast radius, and HTML-escaped compliance packs', () => {
    const data = getInitialData();
    const baseProject = data.projects[0];
    const req = baseProject.requirements[0];
    const rel = {
      id: 'rel-test-1',
      name: 'v2.5.0',
      description: 'Test release',
      releaseDate: '2027-01-20',
      status: 'unreleased' as const,
      createdAt: new Date().toISOString(),
    };
    const project = {
      ...baseProject,
      releases: [rel],
      tasks: baseProject.tasks.map((t, idx) => (idx === 0 ? { ...t, fixVersionId: rel.id } : t)),
    };

    const gate = evaluateReleaseReadiness(project, rel.id);
    expect(gate.checks.length).toBe(5);
    expect(gate.score).toBeGreaterThanOrEqual(0);
    expect(gate.score).toBeLessThanOrEqual(100);

    const impactWithBudget = analyzeRequirementChangeImpact(project, req.id, data.users, 5, true);
    expect(impactWithBudget.directTaskIds.length).toBeGreaterThan(0);
    expect(impactWithBudget.estimatedHoursDelta).toBe(20);
    expect(impactWithBudget.estimatedCostDelta).toBeGreaterThan(0);

    const impactMasked = analyzeRequirementChangeImpact(project, req.id, data.users, 5, false);
    expect(impactMasked.estimatedCostDelta).toBeNull();

    const xssProject = { ...project, name: '<script>alert(1)</script> Core' };
    const packRedacted = buildComplianceExportPack(xssProject, data.users, data.auditLog, false);
    expect(packRedacted.financials).toBeNull();
    expect(packRedacted.expenses).toBeNull();
    const html = renderComplianceHtml(packRedacted);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('Batch 3: parses Trello board JSON and GitHub Issues JSON while skipping PRs and bad JSON', () => {
    const trello = parseTrelloJsonToTasks(
      JSON.stringify({
        lists: [{ id: 'l1', name: 'In Progress' }],
        cards: [
          { name: 'Build portal', desc: 'Client view', idList: 'l1', labels: [{ name: 'High' }, { name: 'Bug' }], due: '2026-12-30T10:00:00Z' },
          { name: 'Archived card', closed: true, idList: 'l1', labels: [] },
        ],
      })
    );
    expect(trello).toHaveLength(2);
    expect(trello[0].status).toBe('In Progress');
    expect(trello[0].priority).toBe('high');
    expect(trello[0].issueType).toBe('bug');
    expect(trello[0].dueDate).toBe('2026-12-30');
    expect(trello[1].status).toBe('Done');

    const gh = parseGitHubIssuesJsonToTasks(
      JSON.stringify([
        { number: 12, title: 'Fix OAuth redirect', body: 'Broken on Safari', state: 'open', labels: [{ name: 'bug' }, { name: 'urgent' }] },
        { number: 13, title: 'PR should be skipped', state: 'open', pull_request: { url: 'https://github.com/org/repo/pull/13' } },
        { number: 14, title: 'Shipped feature', state: 'closed', labels: ['feature'] },
      ])
    );
    expect(gh).toHaveLength(2);
    expect(gh[0].title).toBe('[GH-#12] Fix OAuth redirect');
    expect(gh[0].priority).toBe('urgent');
    expect(gh[0].issueType).toBe('bug');
    expect(gh[1].status).toBe('Done');
    expect(gh[1].issueType).toBe('story');

    expect(parseTrelloJsonToTasks('{bad json')).toEqual([]);
    expect(parseGitHubIssuesJsonToTasks('{bad json')).toEqual([]);
  });

  it('Batch 4: computes OKR progress, recurrence date shifts, cycle-time analytics, and EN/BN translations', () => {
    expect(shiftDateByFrequency('2026-12-01', 'daily')).toBe('2026-12-02');
    expect(shiftDateByFrequency('2026-12-01', 'weekly')).toBe('2026-12-08');
    expect(shiftDateByFrequency('2026-12-01', 'biweekly')).toBe('2026-12-15');
    expect(shiftDateByFrequency('2026-12-01', 'monthly')).toBe('2027-01-01');

    expect(
      computeObjectiveProgress({
        id: 'o1',
        title: 'Zero P0 regressions',
        quarter: 'Q4 2026',
        ownerId: 'u1',
        status: 'on_track',
        createdAt: new Date().toISOString(),
        keyResults: [
          { id: 'kr1', title: 'Test coverage', current: 50, target: 100, unit: '%' },
          { id: 'kr2', title: 'Deployments', current: 10, target: 10, unit: 'releases' },
        ],
      })
    ).toBe(75);

    const data = getInitialData();
    const cycle = computeCycleTimeAnalytics(data.projects[0]);
    expect(cycle.columns.length).toBeGreaterThan(0);
    expect(cycle.avgCycleDays).toBeGreaterThanOrEqual(0);

    expect(translate('en', 'today')).toBe('Today');
    expect(translate('bn', 'today')).toBe('আজকের কাজ');
  });

  it('Deep audit domain regressions: month clamping, rejected logs, JQL, release readiness, and CPM cycles', () => {
    expect(shiftDateByFrequency('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(shiftDateByFrequency('2024-01-31', 'monthly')).toBe('2024-02-29');

    const data = getInitialData();
    const base = structuredClone(data.projects[0]);
    base.totalBudget = 100_000;
    base.expenses = [
      { id: 'e1', title: 'Cloud', category: 'Infra', amount: 99_500, currency: 'USD', date: relDate(0), submittedBy: 'u2', status: 'Approved' },
    ];
    base.tasks = [
      {
        ...base.tasks[0],
        timeLogs: [
          { id: 'tl-rej', userId: 'u1', hours: 100, hourlyRate: 200, date: relDate(0), note: 'Oops', billable: true, status: 'rejected' },
        ],
      },
    ];
    const fin = getProjectFinancials(base, data.users);
    expect(fin.actualSpend).toBe(99_500);
    expect(fin.budgetStatus).toBe('warning');

    // JQL: exact = on points, != De Morgan fix, sprint = active, priority >= high, quoted AND
    const p1 = structuredClone(data.projects[0]);
    const inProgCol = p1.columns.find((c) => c.category === 'in_progress')!;
    const todoCol = p1.columns.find((c) => c.category === 'todo')!;
    const activeSprint = p1.sprints.find((s) => s.status === 'active')!;
    const tA = { ...p1.tasks[0], id: 'ta', title: 'Plan AND Ship', columnId: todoCol.id, sprintId: activeSprint.id, storyPoints: 1, priority: 'high' as const };
    const tB = { ...p1.tasks[0], id: 'tb', title: 'Other', columnId: inProgCol.id, sprintId: activeSprint.id, storyPoints: 10, priority: 'low' as const };
    const userMap = new Map(data.users.map((u) => [u.id, u]));
    expect(matchesJql(tA, parseJql('points = 1'), p1, userMap)).toBe(true);
    expect(matchesJql(tB, parseJql('points = 1'), p1, userMap)).toBe(false);
    expect(matchesJql(tA, parseJql(`status != "${inProgCol.name}"`), p1, userMap)).toBe(true);
    expect(matchesJql(tB, parseJql(`status != "${inProgCol.name}"`), p1, userMap)).toBe(false);
    expect(matchesJql(tA, parseJql('sprint = active AND priority >= high'), p1, userMap)).toBe(true);
    expect(matchesJql(tB, parseJql('sprint = active AND priority >= high'), p1, userMap)).toBe(false);
    expect(parseJql('title ~ "Plan AND Ship"').clauses).toHaveLength(0);
    expect(parseJql('sprint = "Sprint 1 AND 2"').clauses).toHaveLength(1);

    // Release readiness: empty release scores 0; rejected deliverable is blocker
    const emptyRel = { id: 'rel-empty', name: 'v0.0.1', description: '', releaseDate: relDate(5), status: 'unreleased' as const, createdAt: new Date().toISOString() };
    p1.releases = [...(p1.releases || []), emptyRel];
    expect(evaluateReleaseReadiness(p1, emptyRel.id).score).toBe(0);

    const rejTask = { ...tA, id: 't-rej', key: 'FLW-999', fixVersionId: 'rel-rej' };
    const rejRel = { id: 'rel-rej', name: 'v0.0.2', description: '', releaseDate: relDate(5), status: 'unreleased' as const, createdAt: new Date().toISOString() };
    p1.releases.push(rejRel);
    p1.tasks.push(rejTask);
    p1.deliverables = [
      ...(p1.deliverables || []),
      { id: 'd-rej', name: 'Signoff', description: '', ownerId: 'u1', dueDate: relDate(2), status: 'rejected', taskId: rejTask.id, createdAt: new Date().toISOString() },
    ];
    const readiness = evaluateReleaseReadiness(p1, 'rel-rej');
    expect(readiness.checks.some((c) => c.severity === 'blocker' && c.label.toLowerCase().includes('deliverable'))).toBe(true);

    // CPM cycle flag
    const cyc1 = { ...tA, id: 'c1', key: 'CYC-1', blockedBy: ['CYC-2'] };
    const cyc2 = { ...tA, id: 'c2', key: 'CYC-2', blockedBy: ['CYC-1'] };
    const cpm = computeCriticalPath([cyc1, cyc2]);
    expect(cpm.hasCycle).toBe(true);
    expect(cpm.cycleTaskIds.has('c1')).toBe(true);
  });
});
