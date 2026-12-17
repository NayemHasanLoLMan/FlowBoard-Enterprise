import type {
  AuditEntry,
  BoardColumn,
  ChangeRequestImpact,
  Objective,
  Project,
  ProjectFinancials,
  RecurrenceFrequency,
  Requirement,
  RoleId,
  Task,
  User,
  WorkflowGuardrails,
} from '../types/index.js';
import { diffCalendarDays, parseLocalDate, relDate } from './dates.js';
import { getProjectFinancials, isDoneColumnId } from './financials.js';

export const DEFAULT_WORKFLOW_GUARDRAILS: WorkflowGuardrails = {
  requireAssigneeForInProgress: false,
  requireNoOpenBlockersForDone: false,
  requireSubtasksDoneForDone: false,
  requireLinkedPrMergedForDone: false,
  requireReleaseGateToShip: false,
  allowPmOverride: true,
};

export function getWorkflowGuardrails(project: Project): WorkflowGuardrails {
  return { ...DEFAULT_WORKFLOW_GUARDRAILS, ...(project.workflowRules || {}) };
}

export interface TransitionEvaluation {
  allowed: boolean;
  violations: string[];
  canOverride: boolean;
  overridden: boolean;
}

export function evaluateTaskTransition(
  project: Project,
  task: Task,
  targetCol: BoardColumn,
  actorRole: RoleId,
  override = false
): TransitionEvaluation {
  const rules = getWorkflowGuardrails(project);
  const violations: string[] = [];

  if (task.columnId === targetCol.id) {
    return { allowed: true, violations: [], canOverride: false, overridden: false };
  }

  if (rules.requireAssigneeForInProgress && (targetCol.category === 'in_progress' || targetCol.category === 'review')) {
    if (!task.assigneeId || !task.assigneeId.trim()) {
      violations.push('Assignee is required before moving work into In Progress or Review.');
    }
  }

  if (targetCol.category === 'done') {
    if (rules.requireNoOpenBlockersForDone) {
      const openDepKeys = (task.blockedBy || []).filter((key) => {
        const dep = project.tasks.find((t) => t.key === key);
        return dep && !isDoneColumnId(project, dep.columnId);
      });
      if (openDepKeys.length > 0) {
        violations.push(`Blocked by open dependencies: ${openDepKeys.join(', ')}.`);
      }
      const openBlockers = project.issues.filter(
        (iss) =>
          iss.linkedTaskKey === task.key &&
          iss.status !== 'Resolved' &&
          iss.status !== 'Mitigated' &&
          (iss.type === 'Blocker' || (iss.type === 'Security' && iss.severity === 'critical'))
      );
      if (openBlockers.length > 0) {
        violations.push(`Linked open blocker/security issue: ${openBlockers.map((i) => i.key).join(', ')}.`);
      }
    }

    if (rules.requireSubtasksDoneForDone) {
      const remaining = (task.subtasks || []).filter((s) => !s.done).length;
      if (remaining > 0) {
        violations.push(`${remaining} subtask${remaining > 1 ? 's' : ''} must be completed before Done.`);
      }
    }

    if (rules.requireLinkedPrMergedForDone) {
      const prs = (project.repo?.prs || []).filter((pr) => pr.linkedTask === task.key);
      const hasMerged = prs.some((pr) => pr.status === 'Merged');
      if (!hasMerged) {
        violations.push(`A merged Pull Request linked to ${task.key} is required before Done.`);
      }
    }
  }

  if (violations.length === 0) {
    return { allowed: true, violations: [], canOverride: false, overridden: false };
  }

  const canOverride = rules.allowPmOverride && (actorRole === 'admin' || actorRole === 'pm');
  if (override && canOverride) {
    return { allowed: true, violations, canOverride, overridden: true };
  }
  return { allowed: false, violations, canOverride, overridden: false };
}

export interface TraceabilityRow {
  requirementId: string;
  key: string;
  title: string;
  status: Requirement['status'];
  priority: Requirement['priority'];
  acTotal: number;
  acVerified: number;
  tasks: { id: string; key: string; title: string; done: boolean; fixVersionId?: string }[];
  prs: { number: number; title: string; status: string }[];
  openRisks: { key: string; severity: string; type: string }[];
  deliverablesApproved: number;
  deliverablesTotal: number;
  coverage: 'complete' | 'in_progress' | 'gap';
}

function linkedTasksForRequirement(project: Project, req: Requirement): Task[] {
  const idSet = new Set(req.linkedTaskIds || []);
  return project.tasks.filter((t) => idSet.has(t.id) || t.requirementId === req.id);
}

export function buildTraceabilityMatrix(project: Project, releaseId?: string): TraceabilityRow[] {
  const releaseTaskIds = releaseId
    ? new Set(project.tasks.filter((t) => t.fixVersionId === releaseId).map((t) => t.id))
    : null;

  const rows: TraceabilityRow[] = [];
  for (const req of project.requirements || []) {
    const allLinked = linkedTasksForRequirement(project, req);
    const scopedTasks = releaseTaskIds ? allLinked.filter((t) => releaseTaskIds.has(t.id)) : allLinked;
    if (releaseTaskIds && scopedTasks.length === 0) continue;

    const taskKeys = new Set(scopedTasks.map((t) => t.key));
    const prs = (project.repo?.prs || [])
      .filter((pr) => taskKeys.has(pr.linkedTask))
      .map((pr) => ({ number: pr.number, title: pr.title, status: pr.status }));
    const openRisks = (project.issues || [])
      .filter((i) => taskKeys.has(i.linkedTaskKey) && i.status !== 'Resolved' && i.status !== 'Mitigated')
      .map((i) => ({ key: i.key, severity: i.severity, type: i.type }));
    const deliverables = (project.deliverables || []).filter(
      (d) => d.requirementId === req.id || (d.taskId && scopedTasks.some((t) => t.id === d.taskId))
    );
    const deliverablesApproved = deliverables.filter((d) => d.status === 'approved').length;
    const acTotal = req.acceptanceCriteria.length;
    const acVerified = req.acceptanceCriteria.filter((a) => a.verified).length;
    const tasksSummary = scopedTasks.map((t) => ({
      id: t.id,
      key: t.key,
      title: t.title,
      done: isDoneColumnId(project, t.columnId),
      fixVersionId: t.fixVersionId,
    }));

    const allTasksDone = tasksSummary.length > 0 && tasksSummary.every((t) => t.done);
    const acDone = acTotal === 0 || acVerified === acTotal;
    const approved = req.status === 'approved' || req.status === 'in_sprint' || req.status === 'done';
    const deliverablesDone = deliverables.length === 0 || deliverablesApproved === deliverables.length;
    const coverage: TraceabilityRow['coverage'] =
      tasksSummary.length === 0
        ? 'gap'
        : allTasksDone && acDone && approved && openRisks.length === 0 && deliverablesDone
          ? 'complete'
          : 'in_progress';

    rows.push({
      requirementId: req.id,
      key: req.key,
      title: req.title,
      status: req.status,
      priority: req.priority,
      acTotal,
      acVerified,
      tasks: tasksSummary,
      prs,
      openRisks,
      deliverablesApproved,
      deliverablesTotal: deliverables.length,
      coverage,
    });
  }
  return rows;
}

export interface ReadinessCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: 'blocker' | 'warning';
  detail: string;
}

export interface ReleaseReadinessReport {
  releaseId: string;
  ready: boolean;
  score: number;
  blockerCount: number;
  checks: ReadinessCheck[];
  traceability: TraceabilityRow[];
}

export function evaluateReleaseReadiness(project: Project, releaseId: string): ReleaseReadinessReport {
  const relTasks = project.tasks.filter((t) => t.fixVersionId === releaseId);
  const relTaskIds = new Set(relTasks.map((t) => t.id));
  const relTaskKeys = new Set(relTasks.map((t) => t.key));
  const traceability = buildTraceabilityMatrix(project, releaseId);

  const openTasks = relTasks.filter((t) => !isDoneColumnId(project, t.columnId));
  const openBlockers = (project.issues || []).filter(
    (i) =>
      i.status !== 'Resolved' &&
      i.status !== 'Mitigated' &&
      ((relTaskKeys.has(i.linkedTaskKey) && (i.severity === 'critical' || i.severity === 'high' || i.type === 'Blocker')) ||
        (i.type === 'Security' && i.severity === 'critical'))
  );

  const unverifiedReqs = traceability.filter(
    (r) => r.status === 'draft' || r.status === 'in_review' || (r.acTotal > 0 && r.acVerified < r.acTotal)
  );

  const relDeliverables = (project.deliverables || []).filter(
    (d) =>
      (d.taskId && relTaskIds.has(d.taskId)) ||
      (d.requirementId && traceability.some((r) => r.requirementId === d.requirementId))
  );
  const pendingDeliverables = relDeliverables.filter((d) => d.status !== 'approved');
  const rejectedDeliverables = relDeliverables.filter((d) => d.status === 'rejected');

  const openPrs = (project.repo?.prs || []).filter(
    (pr) => relTaskKeys.has(pr.linkedTask) && (pr.status === 'Open' || pr.status === 'Review Needed')
  );
  const repoConnected = Boolean(project.repo?.connected);
  const ciStatus = project.repo?.ciStatus || 'Unknown';
  const ciFailed = repoConnected && ciStatus === 'Failed';
  const ciPending = repoConnected && ciStatus === 'Running';
  const ciUnknown = repoConnected && ciStatus !== 'Passing' && !ciFailed && !ciPending;

  const checks: ReadinessCheck[] = [
    {
      id: 'tasks_done',
      label: 'Scoped issues completed',
      passed: relTasks.length > 0 && openTasks.length === 0,
      severity: 'blocker',
      detail:
        relTasks.length === 0
          ? 'No issues are assigned to this release yet.'
          : openTasks.length === 0
            ? `All ${relTasks.length} scoped issues are in Done.`
            : `${openTasks.length} of ${relTasks.length} scoped issues remain open (${openTasks.slice(0, 3).map((t) => t.key).join(', ')}).`,
    },
    {
      id: 'raid_clear',
      label: 'Zero open blockers & critical security risks',
      passed: openBlockers.length === 0,
      severity: 'blocker',
      detail:
        openBlockers.length === 0
          ? 'No unresolved blockers or critical security findings.'
          : `${openBlockers.length} unresolved blocker/security item(s): ${openBlockers.slice(0, 3).map((i) => i.key).join(', ')}.`,
    },
    {
      id: 'requirements_signed',
      label: 'Requirements approved & acceptance criteria verified',
      passed: unverifiedReqs.length === 0,
      severity: 'blocker',
      detail:
        traceability.length === 0
          ? 'No linked requirements scoped to this release.'
          : unverifiedReqs.length === 0
            ? `All ${traceability.length} linked requirements are approved and verified.`
            : `${unverifiedReqs.length} requirement(s) pending sign-off or AC verification (${unverifiedReqs.slice(0, 3).map((r) => r.key).join(', ')}).`,
    },
    {
      id: 'deliverables_approved',
      label: 'Deliverables formally approved',
      passed: pendingDeliverables.length === 0,
      severity: rejectedDeliverables.length > 0 ? 'blocker' : 'warning',
      detail:
        relDeliverables.length === 0
          ? 'No formal deliverables linked to this release.'
          : pendingDeliverables.length === 0
            ? `All ${relDeliverables.length} deliverables approved.`
            : rejectedDeliverables.length > 0
              ? `${rejectedDeliverables.length} deliverable(s) rejected (${pendingDeliverables.length} unapproved total).`
              : `${pendingDeliverables.length} deliverable(s) awaiting approval.`,
    },
    {
      id: 'prs_and_ci',
      label: 'Linked PRs merged & CI passing',
      passed: openPrs.length === 0 && !ciFailed && !ciPending && !ciUnknown,
      severity: openPrs.length > 0 || ciFailed ? 'blocker' : 'warning',
      detail: (() => {
        const parts: string[] = [];
        if (ciFailed) parts.push('Connected repository CI pipeline is currently Failed.');
        else if (ciPending) parts.push('Connected repository CI pipeline is currently Running.');
        else if (ciUnknown) parts.push('Connected repository CI status is Unknown (no passing check yet).');
        if (openPrs.length > 0) parts.push(`${openPrs.length} linked PR(s) still unmerged (#${openPrs.map((p) => p.number).join(', #')}).`);
        if (parts.length > 0) return parts.join(' ');
        return repoConnected ? 'All linked PRs are merged and CI is passing.' : 'No open linked PRs (repository CI not connected).';
      })(),
    },
  ];

  const blockerCount = checks.filter((c) => !c.passed && c.severity === 'blocker').length;
  const passedCount = checks.filter((c) => c.passed).length;
  const score = relTasks.length === 0 ? 0 : Math.round((passedCount / checks.length) * 100);

  return {
    releaseId,
    ready: blockerCount === 0,
    score,
    blockerCount,
    checks,
    traceability,
  };
}

export function analyzeRequirementChangeImpact(
  project: Project,
  requirementId: string,
  users: User[],
  proposedDeltaPoints = 0,
  includeCost = true
): ChangeRequestImpact {
  const req = (project.requirements || []).find((r) => r.id === requirementId);
  if (!req) {
    return {
      directTaskIds: [],
      downstreamTaskIds: [],
      impactedSprintNames: [],
      impactedReleaseNames: [],
      openRiskKeys: [],
      impactedPoints: 0,
      proposedDeltaPoints,
      estimatedHoursDelta: 0,
      estimatedCostDelta: includeCost ? 0 : null,
      riskLevel: 'low',
    };
  }

  const directTasks = linkedTasksForRequirement(project, req);
  const directIds = new Set(directTasks.map((t) => t.id));
  const visitedKeys = new Set(directTasks.map((t) => t.key));
  const downstreamTasks: Task[] = [];

  // BFS across task.blockedBy to capture transitive downstream dependencies
  const queue = [...visitedKeys];
  while (queue.length > 0) {
    const curKey = queue.shift()!;
    for (const candidate of project.tasks) {
      if (!visitedKeys.has(candidate.key) && (candidate.blockedBy || []).includes(curKey)) {
        visitedKeys.add(candidate.key);
        downstreamTasks.push(candidate);
        queue.push(candidate.key);
      }
    }
  }

  const allImpacted = [...directTasks, ...downstreamTasks];
  const sprintIds = new Set(allImpacted.map((t) => t.sprintId).filter(Boolean) as string[]);
  if (req.sprintId) sprintIds.add(req.sprintId);
  const impactedSprintNames = project.sprints
    .filter((s) => sprintIds.has(s.id) && s.status !== 'completed')
    .map((s) => s.name);

  const releaseIds = new Set(allImpacted.map((t) => t.fixVersionId).filter(Boolean) as string[]);
  const impactedReleaseNames = (project.releases || [])
    .filter((r) => releaseIds.has(r.id) && r.status !== 'archived')
    .map((r) => r.name);

  const openRiskKeys = (project.issues || [])
    .filter((i) => visitedKeys.has(i.linkedTaskKey) && i.status !== 'Resolved' && i.status !== 'Mitigated')
    .map((i) => i.key);

  const impactedPoints = allImpacted.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
  const safeDelta = Number.isFinite(proposedDeltaPoints) ? Math.max(0, Math.round(proposedDeltaPoints)) : 0;
  // 4 engineering hours per story point is a standard estimation multiplier when task hours aren't specified
  const estimatedHoursDelta = safeDelta > 0 ? safeDelta * 4 : Math.round(impactedPoints * 1.5);

  let estimatedCostDelta: number | null = null;
  if (includeCost) {
    const rates = users
      .filter((u) => u.status === 'active' && u.role !== 'viewer' && (u.role === 'admin' || (u.projectIds || []).includes(project.id)))
      .map((u) => u.hourlyRate)
      .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r > 0);
    const blendedRate = rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 120;
    estimatedCostDelta = Math.round(estimatedHoursDelta * blendedRate);
  }

  const touchesActiveSprint = project.sprints.some((s) => sprintIds.has(s.id) && s.status === 'active');
  const riskLevel: ChangeRequestImpact['riskLevel'] =
    downstreamTasks.length >= 2 || openRiskKeys.length > 0 || safeDelta >= 8 || (touchesActiveSprint && safeDelta >= 5)
      ? 'high'
      : touchesActiveSprint || impactedReleaseNames.length > 0 || safeDelta >= 3
        ? 'medium'
        : 'low';

  return {
    directTaskIds: Array.from(directIds),
    downstreamTaskIds: downstreamTasks.map((t) => t.id),
    impactedSprintNames,
    impactedReleaseNames,
    openRiskKeys,
    impactedPoints,
    proposedDeltaPoints: safeDelta,
    estimatedHoursDelta,
    estimatedCostDelta,
    riskLevel,
  };
}

export interface ComplianceExportPack {
  generatedAt: string;
  project: {
    id: string;
    key: string;
    name: string;
    health: Project['health'];
    charter: string;
    currency: string;
    revision: number;
    workflowRules: WorkflowGuardrails;
  };
  summary: {
    totalTasks: number;
    doneTasks: number;
    totalRequirements: number;
    approvedRequirements: number;
    openRisks: number;
    totalReleases: number;
    changeRequestsCount: number;
  };
  financials: ProjectFinancials | null;
  expenses: Array<{
    title: string;
    category: string;
    amount: number;
    currency: string;
    date: string;
    status: string;
    submittedBy: string;
    approvedBy?: string;
  }> | null;
  traceabilityMatrix: TraceabilityRow[];
  releaseGates: Array<{
    name: string;
    releaseDate: string;
    status: string;
    ready: boolean;
    score: number;
    blockerCount: number;
    checks: ReadinessCheck[];
  }>;
  changeRequests: Array<{
    key: string;
    title: string;
    status: string;
    reason: string;
    proposedDeltaPoints: number;
    riskLevel: string;
    estimatedHoursDelta: number;
    estimatedCostDelta: number | null;
    createdAt: string;
  }>;
  raidRegister: Array<{
    key: string;
    title: string;
    type: string;
    severity: string;
    status: string;
    score: number;
    mitigationPlan: string;
  }>;
  auditTrail: Array<{
    timestamp: string;
    actor: string;
    category: string;
    action: string;
    target: string;
    details?: string;
  }>;
}

export function buildComplianceExportPack(
  project: Project,
  users: User[],
  auditLog: AuditEntry[],
  includeFinancials: boolean
): ComplianceExportPack {
  const userName = (id?: string) => (id ? users.find((u) => u.id === id)?.name || id : '');
  const doneTasks = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
  const approvedReqs = (project.requirements || []).filter(
    (r) => r.status === 'approved' || r.status === 'in_sprint' || r.status === 'done'
  ).length;
  const openRisks = (project.issues || []).filter((i) => i.status !== 'Resolved' && i.status !== 'Mitigated').length;

  const traceabilityMatrix = buildTraceabilityMatrix(project);
  const releaseGates = (project.releases || []).map((rel) => {
    const gate = evaluateReleaseReadiness(project, rel.id);
    return {
      name: rel.name,
      releaseDate: rel.releaseDate,
      status: rel.status,
      ready: gate.ready,
      score: gate.score,
      blockerCount: gate.blockerCount,
      checks: gate.checks,
    };
  });

  const changeRequests = (project.changeRequests || []).map((cr) => ({
    key: cr.key,
    title: cr.title,
    status: cr.status,
    reason: cr.reason,
    proposedDeltaPoints: cr.proposedDeltaPoints,
    riskLevel: cr.impact.riskLevel,
    estimatedHoursDelta: cr.impact.estimatedHoursDelta,
    estimatedCostDelta: includeFinancials ? cr.impact.estimatedCostDelta : null,
    createdAt: cr.createdAt,
  }));

  const raidRegister = [...(project.issues || [])]
    .sort((a, b) => b.likelihood * b.impact - a.likelihood * a.impact)
    .map((i) => ({
      key: i.key,
      title: i.title,
      type: i.type,
      severity: i.severity,
      status: i.status,
      score: i.likelihood * i.impact,
      mitigationPlan: i.mitigationPlan,
    }));

  const scopedAudit = auditLog
    .filter((a) => a.projectId === project.id)
    .slice(0, 100)
    .map((a) => ({
      timestamp: a.timestamp,
      actor: userName(a.userId),
      category: a.category,
      action: a.action,
      target: a.target,
      details: a.details,
    }));

  return {
    generatedAt: new Date().toISOString(),
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      health: project.health,
      charter: project.charter,
      currency: project.currency,
      revision: project.revision,
      workflowRules: getWorkflowGuardrails(project),
    },
    summary: {
      totalTasks: project.tasks.length,
      doneTasks,
      totalRequirements: (project.requirements || []).length,
      approvedRequirements: approvedReqs,
      openRisks,
      totalReleases: (project.releases || []).length,
      changeRequestsCount: changeRequests.length,
    },
    financials: includeFinancials ? getProjectFinancials(project, users) : null,
    expenses: includeFinancials
      ? (project.expenses || []).map((e) => ({
          title: e.title,
          category: e.category,
          amount: e.amount,
          currency: e.currency,
          date: e.date,
          status: e.status,
          submittedBy: userName(e.submittedBy),
          approvedBy: e.approvedBy ? userName(e.approvedBy) : undefined,
        }))
      : null,
    traceabilityMatrix,
    releaseGates,
    changeRequests,
    raidRegister,
    auditTrail: scopedAudit,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderComplianceHtml(pack: ComplianceExportPack): string {
  const finSection = pack.financials
    ? `<section><h2>Earned Value &amp; Financial Governance (${escapeHtml(pack.project.currency)})</h2>
        <div class="grid">
          <div class="card"><span>Actual Spend</span><strong>${escapeHtml(pack.financials.actualSpend.toLocaleString())}</strong></div>
          <div class="card"><span>Burn Rate</span><strong>${escapeHtml(pack.financials.burnRate)}%</strong></div>
          <div class="card"><span>CPI / SPI</span><strong>${escapeHtml(pack.financials.cpi)} / ${escapeHtml(pack.financials.spi)}</strong></div>
          <div class="card"><span>EAC</span><strong>${escapeHtml(pack.financials.eac.toLocaleString())}</strong></div>
        </div>
      </section>`
    : `<section><h2>Financial Governance</h2><p class="muted">Financial metrics redacted per role access policy.</p></section>`;

  const traceRows =
    pack.traceabilityMatrix.length === 0
      ? `<tr><td colspan="6" class="muted">No requirements registered.</td></tr>`
      : pack.traceabilityMatrix
          .map(
            (r) => `<tr>
              <td><code>${escapeHtml(r.key)}</code></td>
              <td>${escapeHtml(r.title)}</td>
              <td>${escapeHtml(r.status)}</td>
              <td>${r.acVerified}/${r.acTotal}</td>
              <td>${escapeHtml(r.tasks.map((t) => `${t.key}${t.done ? ' ✓' : ''}`).join(', ') || '—')}</td>
              <td>${escapeHtml(r.coverage)}</td>
            </tr>`
          )
          .join('');

  const gateRows =
    pack.releaseGates.length === 0
      ? `<tr><td colspan="5" class="muted">No releases configured.</td></tr>`
      : pack.releaseGates
          .map(
            (g) => `<tr>
              <td><code>${escapeHtml(g.name)}</code></td>
              <td>${escapeHtml(g.releaseDate)}</td>
              <td>${escapeHtml(g.status)}</td>
              <td>${g.ready ? 'READY' : `BLOCKED (${g.blockerCount})`}</td>
              <td>${g.score}%</td>
            </tr>`
          )
          .join('');

  const raidRows =
    pack.raidRegister.length === 0
      ? `<tr><td colspan="6" class="muted">No RAID items logged.</td></tr>`
      : pack.raidRegister
          .map(
            (i) => `<tr>
              <td><code>${escapeHtml(i.key)}</code></td>
              <td>${escapeHtml(i.title)}</td>
              <td>${escapeHtml(i.type)}</td>
              <td>${escapeHtml(i.severity)}</td>
              <td>${escapeHtml(i.status)}</td>
              <td>${i.score}/25</td>
            </tr>`
          )
          .join('');

  const auditRows =
    pack.auditTrail.length === 0
      ? `<tr><td colspan="5" class="muted">No audit events recorded.</td></tr>`
      : pack.auditTrail
          .slice(0, 50)
          .map(
            (a) => `<tr>
              <td>${escapeHtml(a.timestamp)}</td>
              <td>${escapeHtml(a.actor)}</td>
              <td>${escapeHtml(a.category)}</td>
              <td>${escapeHtml(a.action)}</td>
              <td>${escapeHtml(a.target)}</td>
            </tr>`
          )
          .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(pack.project.key)} Compliance &amp; Governance Pack</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 1040px; margin: 32px auto; padding: 0 24px; line-height: 1.5; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 28px 0 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  .meta { color: #64748b; font-size: 12px; margin-bottom: 20px; }
  .muted { color: #64748b; font-size: 12px; }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
  .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; background: #f8fafc; }
  .card span { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; }
  .card strong { font-size: 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #e2e8f0; padding: 7px 10px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; font-weight: 600; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; background: #f1f5f9; padding: 1px 4px; border-radius: 4px; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
  <h1>${escapeHtml(pack.project.name)} (${escapeHtml(pack.project.key)}) — Compliance &amp; Audit Pack</h1>
  <div class="meta">Generated ${escapeHtml(pack.generatedAt)} UTC • Health: ${escapeHtml(pack.project.health)} • Revision v${pack.project.revision}</div>
  <div class="grid">
    <div class="card"><span>Issues Completed</span><strong>${pack.summary.doneTasks} / ${pack.summary.totalTasks}</strong></div>
    <div class="card"><span>Requirements Approved</span><strong>${pack.summary.approvedRequirements} / ${pack.summary.totalRequirements}</strong></div>
    <div class="card"><span>Open RAID Items</span><strong>${pack.summary.openRisks}</strong></div>
    <div class="card"><span>Change Requests</span><strong>${pack.summary.changeRequestsCount}</strong></div>
  </div>
  ${finSection}
  <section><h2>Requirements Traceability Matrix</h2>
    <table><thead><tr><th>Key</th><th>Requirement</th><th>Status</th><th>AC Verified</th><th>Linked Issues</th><th>Coverage</th></tr></thead><tbody>${traceRows}</tbody></table>
  </section>
  <section><h2>Release-Readiness Gates</h2>
    <table><thead><tr><th>Version</th><th>Target Date</th><th>Status</th><th>Gate</th><th>Score</th></tr></thead><tbody>${gateRows}</tbody></table>
  </section>
  <section><h2>RAID Risk &amp; Security Register</h2>
    <table><thead><tr><th>Key</th><th>Title</th><th>Type</th><th>Severity</th><th>Status</th><th>Score</th></tr></thead><tbody>${raidRows}</tbody></table>
  </section>
  <section><h2>Scoped Governance Audit Trail (Latest 50)</h2>
    <table><thead><tr><th>Timestamp (UTC)</th><th>Actor</th><th>Category</th><th>Action</th><th>Target</th></tr></thead><tbody>${auditRows}</tbody></table>
  </section>
</body>
</html>`;
}

export function shiftDateByFrequency(dateStr: string | undefined, frequency: RecurrenceFrequency): string {
  const parsed = parseLocalDate(dateStr);
  const year = parsed ? parsed.getFullYear() : new Date().getUTCFullYear();
  const month = parsed ? parsed.getMonth() : new Date().getUTCMonth();
  const day = parsed ? parsed.getDate() : new Date().getUTCDate();
  const base = new Date(Date.UTC(year, month, day, 12, 0, 0));
  if (frequency === 'daily') {
    base.setUTCDate(base.getUTCDate() + 1);
  } else if (frequency === 'weekly') {
    base.setUTCDate(base.getUTCDate() + 7);
  } else if (frequency === 'biweekly') {
    base.setUTCDate(base.getUTCDate() + 14);
  } else {
    const targetMonth = month + 1;
    const maxDay = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
    return new Date(Date.UTC(year, targetMonth, Math.min(day, maxDay), 12, 0, 0)).toISOString().slice(0, 10);
  }
  return base.toISOString().slice(0, 10);
}

export function computeObjectiveProgress(obj: Objective): number {
  if (!obj.keyResults || obj.keyResults.length === 0) return obj.status === 'achieved' ? 100 : 0;
  const sum = obj.keyResults.reduce((acc, kr) => {
    const target = kr.target > 0 ? kr.target : 1;
    return acc + Math.max(0, Math.min(1, kr.current / target));
  }, 0);
  return Math.round((sum / obj.keyResults.length) * 100);
}

export interface CycleTimeAnalytics {
  avgCycleDays: number;
  completedSample: number;
  columns: Array<{
    columnId: string;
    name: string;
    category: BoardColumn['category'];
    avgDays: number;
    taskCount: number;
  }>;
  bottleneckColumn: string | null;
}

export function computeCycleTimeAnalytics(project: Project): CycleTimeAnalytics {
  const today = relDate(0);
  const nowMs = Date.now();
  const completedDurations: number[] = [];

  for (const t of project.tasks) {
    if (isDoneColumnId(project, t.columnId) && t.startDate) {
      const end = t.completedAt || t.dueDate || today;
      const days = Math.max(1, diffCalendarDays(t.startDate, end));
      completedDurations.push(days);
    }
  }

  const avgCycleDays =
    completedDurations.length > 0
      ? Math.round((completedDurations.reduce((a, b) => a + b, 0) / completedDurations.length) * 10) / 10
      : 0;

  const colStats = project.columns
    .filter((c) => c.category !== 'done')
    .map((col) => {
      const durationsDays: number[] = [];
      let currentCount = 0;
      for (const t of project.tasks) {
        if (t.columnId === col.id) currentCount++;
        const recordedMs = t.statusDurationsMs?.[col.id] || 0;
        let totalMs = recordedMs;
        if (t.columnId === col.id) {
          const enteredMs = t.statusChangedAt ? Date.parse(t.statusChangedAt) : t.startDate ? Date.parse(`${t.startDate}T09:00:00Z`) : nowMs;
          if (!Number.isNaN(enteredMs) && nowMs > enteredMs) {
            totalMs += Math.min(nowMs - enteredMs, 90 * 86_400_000);
          }
        }
        if (totalMs > 0) {
          durationsDays.push(totalMs / 86_400_000);
        }
      }
      const avgDays =
        durationsDays.length > 0
          ? Math.round((durationsDays.reduce((a, b) => a + b, 0) / durationsDays.length) * 10) / 10
          : 0;
      return {
        columnId: col.id,
        name: col.name,
        category: col.category,
        avgDays,
        taskCount: currentCount,
      };
    });

  const activeBottleneck = [...colStats]
    .filter((c) => c.category !== 'backlog' && c.avgDays > 0)
    .sort((a, b) => b.avgDays - a.avgDays)[0];

  return {
    avgCycleDays,
    completedSample: completedDurations.length,
    columns: colStats,
    bottleneckColumn: activeBottleneck ? activeBottleneck.name : null,
  };
}
