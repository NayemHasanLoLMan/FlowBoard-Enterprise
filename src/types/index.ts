export type RoleId = 'admin' | 'pm' | 'dev' | 'viewer';
export type PriorityId = 'urgent' | 'high' | 'medium' | 'low';
export type HealthStatus = 'on-track' | 'at-risk' | 'off-track';
export type ThemeMode = 'light' | 'dark';
export type NavMode = 'today' | 'portfolio' | 'calendar' | 'mywork' | 'team' | 'superadmin' | 'project';
export type BoardSubView = 'kanban' | 'list';
export type SwimlaneMode = 'none' | 'assignee' | 'priority' | 'epic';
export type ColumnCategory = 'backlog' | 'todo' | 'in_progress' | 'review' | 'done';
export type TaskIssueType = 'task' | 'story' | 'bug' | 'epic';

export type ProjectTabGroup = 'plan' | 'work' | 'knowledge' | 'control';

export type ProjectTabId =
  | 'overview'
  | 'requirements'
  | 'sprints'
  | 'board'
  | 'timeline'
  | 'releases'
  | 'reports'
  | 'issues'
  | 'docs'
  | 'resources'
  | 'budget'
  | 'meetings'
  | 'repo'
  | 'automations';

export type IssueType = 'Bug' | 'Risk' | 'Security' | 'Blocker';
export type IssueSeverity = 'critical' | 'high' | 'medium' | 'low';
export type IssueStatus = 'Open' | 'Investigating' | 'Mitigated' | 'Resolved';
export type ExpenseStatus = 'Pending' | 'Approved' | 'Rejected';
export type PRStatus = 'Open' | 'Review Needed' | 'Merged' | 'Closed';
export type DocumentApprovalStatus = 'draft' | 'in_review' | 'approved' | 'rejected';
export type DeliverableStatus = 'pending' | 'in_review' | 'approved' | 'rejected';
export type TimeLogStatus = 'submitted' | 'approved' | 'rejected';

export type RequirementType = 'functional' | 'non_functional' | 'constraint';
export type RequirementStatus = 'draft' | 'in_review' | 'approved' | 'in_sprint' | 'done';
export type FileFolder = 'Requirements' | 'Design' | 'Contracts' | 'Meeting Packs' | 'Other';

export interface NotificationPreferences {
  inApp: boolean;
  email: boolean;
  browserPush: boolean;
  digestHour: number;
  events: {
    assignment: boolean;
    mention: boolean;
    dueSoon: boolean;
    sprint: boolean;
    meeting: boolean;
    approval: boolean;
    requirement: boolean;
  };
}

export interface Permissions {
  canManageUsers: boolean;
  canViewUsers: boolean;
  canCreateProject: boolean;
  canEditProject: boolean;
  canDeleteProject: boolean;
  canEditTasks: boolean;
  canDeleteTask: boolean;
  canDragTasks: boolean;
  canManageSprints: boolean;
  canManageRequirements: boolean;
  canApproveRequirements: boolean;
  canLogTime: boolean;
  canApproveTimesheets: boolean;
  canComment: boolean;
  canEditDocs: boolean;
  canManageIssues: boolean;
  canResolveSecurityIssues: boolean;
  canViewBudget: boolean;
  canApproveBudget: boolean;
  canAddExpense: boolean;
  canViewRepo: boolean;
  canManageRepo: boolean;
  canConfigureRepo: boolean;
  canMergePR: boolean;
  canManageAutomations: boolean;
  canConvertActionItems: boolean;
  canManageMeetings: boolean;
  canViewAuditLog: boolean;
  canResetWorkspace: boolean;
}

export interface User {
  id: string;
  orgId?: string;
  isSuperAdmin?: boolean;
  name: string;
  email: string;
  role: RoleId;
  title: string;
  department: string;
  status: 'active' | 'invited' | 'disabled';
  initials: string;
  color: string;
  /** Masked to null on the server for roles without canViewBudget */
  hourlyRate: number | null;
  weeklyCapacity: number;
  ptoDates: string[];
  projectIds: string[];
  notificationPrefs: NotificationPreferences;
  createdAt?: string;
  lastLoginAt?: string | null;
  loginCount?: number;
  totpEnabled?: boolean;
}

export interface PersonalApiToken {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

export interface AuditEntry {
  id: string;
  userId: string;
  action: string;
  target: string;
  project: string;
  projectId: string | null;
  category:
    | 'auth'
    | 'rbac'
    | 'task'
    | 'budget'
    | 'doc'
    | 'repo'
    | 'automation'
    | 'project'
    | 'issue'
    | 'requirement'
    | 'meeting';
  /** ISO-8601 UTC timestamp */
  timestamp: string;
  details?: string;
}

export interface WorkspaceNotification {
  id: string;
  userId: string;
  type: 'mention' | 'assignment' | 'approval' | 'automation' | 'reminder' | 'meeting' | 'requirement' | 'system';
  title: string;
  body: string;
  projectId?: string;
  taskId?: string;
  targetTab?: ProjectTabId;
  targetEntityId?: string;
  read: boolean;
  createdAt: string;
}

export interface BoardColumn {
  id: string;
  name: string;
  color: string;
  category: ColumnCategory;
  position: number;
  wipLimit: number;
  wipStrict?: boolean;
}

export interface SavedBoardView {
  id: string;
  name: string;
  sprintFilter: string;
  priorityFilter: string;
  assigneeFilter: string;
  swimlane: SwimlaneMode;
  searchQuery: string;
}

export interface Sprint {
  id: string;
  name: string;
  goal: string;
  startDate: string;
  endDate: string;
  capacityPoints: number;
  status: 'planned' | 'active' | 'completed';
}

export type ReleaseStatus = 'unreleased' | 'released' | 'archived';

export interface Release {
  id: string;
  name: string;
  description: string;
  startDate?: string;
  releaseDate: string;
  status: ReleaseStatus;
  createdAt: string;
}

export type IssueLinkType = 'blocks' | 'is_blocked_by' | 'relates_to' | 'duplicates';

export interface IssueLink {
  type: IssueLinkType;
  taskKey: string;
}

export interface Epic {
  id: string;
  name: string;
  color: string;
  description: string;
  status: 'open' | 'in_progress' | 'done';
}

export interface AcceptanceCriterion {
  id: string;
  text: string;
  verified: boolean;
}

export interface Requirement {
  id: string;
  key: string;
  title: string;
  statement: string;
  type: RequirementType;
  priority: PriorityId;
  status: RequirementStatus;
  ownerId: string;
  approvedBy?: string;
  approvedAt?: string;
  acceptanceCriteria: AcceptanceCriterion[];
  epicId?: string;
  sprintId?: string;
  linkedTaskIds: string[];
  linkedDocIds: string[];
  linkedFileIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFile {
  id: string;
  folder: FileFolder;
  filename: string;
  mimeType: string;
  size: number;
  version: number;
  description: string;
  url: string;
  uploadedBy: string;
  uploadedAt: string;
  status?: DocumentApprovalStatus;
  approvedBy?: string;
  approvedAt?: string;
  linkedRequirementId?: string;
  linkedMeetingId?: string;
}

export interface Deliverable {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  dueDate: string;
  status: DeliverableStatus;
  requirementId?: string;
  taskId?: string;
  fileId?: string;
  evidence?: string;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
}

export interface Milestone {
  id: string;
  title: string;
  dueDate: string;
  completed: boolean;
}

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

export interface TimeLog {
  id: string;
  userId: string;
  hours: number;
  date: string;
  note: string;
  billable: boolean;
  status: TimeLogStatus;
  /** Snapshotted billing rate at log creation so future user rate edits don't alter history */
  hourlyRate?: number;
}

export interface Comment {
  id: string;
  authorId: string;
  text: string;
  /** ISO-8601 UTC timestamp */
  createdAt: string;
  editedAt?: string;
  reactions?: Record<string, string[]>;
}

export interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  url: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface TaskActivity {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
}

export type RecurrenceFrequency = 'daily' | 'weekly' | 'biweekly' | 'monthly';

export interface TaskRecurrence {
  frequency: RecurrenceFrequency;
  spawnedNext?: boolean;
}

export interface TaskTemplate {
  id: string;
  name: string;
  issueType: TaskIssueType;
  priority: PriorityId;
  storyPoints: number;
  description: string;
  tags: string[];
  subtasks: string[];
}

export interface KeyResult {
  id: string;
  title: string;
  current: number;
  target: number;
  unit: string;
}

export interface Objective {
  id: string;
  title: string;
  quarter: string;
  ownerId: string;
  status: 'on_track' | 'at_risk' | 'behind' | 'achieved';
  keyResults: KeyResult[];
  createdAt: string;
}

export interface Task {
  id: string;
  key: string;
  columnId: string;
  position: number;
  issueType: TaskIssueType;
  epicId?: string;
  sprintId?: string;
  requirementId?: string;
  fixVersionId?: string;
  reporterId?: string;
  title: string;
  description: string;
  priority: PriorityId;
  assigneeId: string;
  startDate: string;
  dueDate: string;
  /** YYYY-MM-DD date the task entered a Done column (used for historical sprint burndown) */
  completedAt?: string;
  /** ISO-8601 timestamp of last column change (for cycle-time analytics) */
  statusChangedAt?: string;
  /** Accumulated milliseconds spent per columnId */
  statusDurationsMs?: Record<string, number>;
  recurrence?: TaskRecurrence;
  storyPoints: number;
  estimateHours?: number;
  tags: string[];
  blockedBy: string[];
  linkedIssues?: IssueLink[];
  watchers: string[];
  customFields: Record<string, string>;
  subtasks: Subtask[];
  timeLogs: TimeLog[];
  comments: Comment[];
  attachments: Attachment[];
  activity: TaskActivity[];
}

export interface Issue {
  id: string;
  key: string;
  title: string;
  type: IssueType;
  severity: IssueSeverity;
  status: IssueStatus;
  assigneeId: string;
  linkedTaskKey: string;
  likelihood: 1 | 2 | 3 | 4 | 5;
  impact: 1 | 2 | 3 | 4 | 5;
  mitigationPlan: string;
  notes: string;
  createdAt: string;
}

export interface DocVersion {
  version: string;
  title: string;
  content: string;
  authorId: string;
  createdAt: string;
}

export interface ProjectDoc {
  id: string;
  title: string;
  category: string;
  version: string;
  authorId: string;
  /** ISO-8601 UTC timestamp */
  updatedAt: string;
  content: string;
  versions: DocVersion[];
}

export interface Expense {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency: string;
  date: string;
  submittedBy: string;
  status: ExpenseStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  capex?: boolean;
}

export interface MeetingChapter {
  time: string;
  seconds: number;
  label: string;
}

export interface ActionItem {
  id: string;
  text: string;
  assigneeId: string;
  converted: boolean;
  convertedTaskId?: string;
  linkedRequirementId?: string;
}

export interface Meeting {
  id: string;
  title: string;
  date: string;
  startTime: string;
  timezone: string;
  durationSec: number;
  duration: string;
  meetingUrl?: string;
  agenda?: string;
  hostId: string;
  attendees: string[];
  status: 'Recorded' | 'Upcoming';
  audioUrl?: string;
  mediaMimeType?: string;
  chapters: MeetingChapter[];
  transcript: string;
  actionItems: ActionItem[];
}

export interface PullRequest {
  id: string;
  number: number;
  title: string;
  authorId: string;
  authorName?: string;
  branch: string;
  status: PRStatus;
  linkedTask: string;
  approvals: number;
  url?: string;
  createdAt?: string;
  mergedAt?: string;
}

export interface Commit {
  id: string;
  hash: string;
  message: string;
  authorId: string;
  authorName?: string;
  /** ISO-8601 UTC timestamp */
  timestamp: string;
  url?: string;
}

export interface Deployment {
  id: string;
  env: string;
  version: string;
  status: 'Healthy' | 'Building' | 'Failed';
  timestamp: string;
}

export interface DoraMetrics {
  deployFreqPerWeek: number;
  leadTimeHours: number;
  changeFailurePct: number;
  mttrHours: number;
  sampleSize: number;
}

export interface Repository {
  connected: boolean;
  provider: 'github' | 'gitlab';
  name: string;
  branch: string;
  cloneUrl: string;
  hasWebhookSecret: boolean;
  ciStatus: 'Passing' | 'Running' | 'Failed' | 'Unknown';
  lastBuildTime: string;
  dora: DoraMetrics | null;
  prs: PullRequest[];
  commits: Commit[];
  deployments: Deployment[];
}

export type AutomationTrigger =
  | 'task_moved'
  | 'task_created'
  | 'issue_created'
  | 'time_logged'
  | 'expense_approved'
  | 'pr_merged';

export type AutomationConditionField =
  | 'column_category'
  | 'priority'
  | 'severity'
  | 'burn_rate_gt'
  | 'has_tag'
  | 'issue_type';

export interface AutomationCondition {
  field: AutomationConditionField;
  operator: 'eq' | 'neq' | 'gt' | 'contains';
  value: string;
}

export type AutomationActionType =
  | 'complete_subtasks'
  | 'set_priority'
  | 'assign_user'
  | 'set_project_health'
  | 'move_linked_task_done'
  | 'add_task_comment'
  | 'create_followup_task'
  | 'notify_leads'
  | 'webhook';

export interface AutomationAction {
  type: AutomationActionType;
  value?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  enabled: boolean;
  runs: number;
  lastRunAt?: string;
}

export interface AutomationRunLog {
  id: string;
  ruleId: string;
  ruleName: string;
  trigger: AutomationTrigger;
  summary: string;
  status: 'success' | 'skipped' | 'error';
  ranAt: string;
}

export interface WorkflowGuardrails {
  requireAssigneeForInProgress: boolean;
  requireNoOpenBlockersForDone: boolean;
  requireSubtasksDoneForDone: boolean;
  requireLinkedPrMergedForDone: boolean;
  requireReleaseGateToShip: boolean;
  allowPmOverride: boolean;
}

export type ChangeRequestStatus = 'proposed' | 'approved' | 'rejected';

export interface ChangeRequestImpact {
  directTaskIds: string[];
  downstreamTaskIds: string[];
  impactedSprintNames: string[];
  impactedReleaseNames: string[];
  openRiskKeys: string[];
  impactedPoints: number;
  proposedDeltaPoints: number;
  estimatedHoursDelta: number;
  /** Masked to null for roles without canViewBudget */
  estimatedCostDelta: number | null;
  riskLevel: 'low' | 'medium' | 'high';
}

export interface ChangeRequest {
  id: string;
  key: string;
  requirementId: string;
  title: string;
  reason: string;
  proposedDeltaPoints: number;
  status: ChangeRequestStatus;
  impact: ChangeRequestImpact;
  createdBy: string;
  createdAt: string;
  decidedBy?: string;
  decidedAt?: string;
}

export interface ClientPortalConfig {
  enabled: boolean;
  /** Masked to empty string for roles without canEditProject */
  token: string;
  brandTitle: string;
  welcomeMessage: string;
  accentColor: string;
  expiresAt?: string | null;
  showMilestones: boolean;
  showDeliverables: boolean;
  showReleases: boolean;
  showRoadmap: boolean;
  allowIntake: boolean;
}

export type IntakeItemStatus = 'pending' | 'accepted' | 'declined';
export type IntakeCategory = 'feature' | 'bug' | 'question';

export interface IntakeItem {
  id: string;
  key: string;
  title: string;
  description: string;
  category: IntakeCategory;
  urgency: 'low' | 'medium' | 'high';
  requesterName: string;
  requesterEmail: string;
  status: IntakeItemStatus;
  createdAt: string;
  convertedTaskId?: string;
  triagedBy?: string;
  triagedAt?: string;
}

export interface Project {
  id: string;
  name: string;
  key: string;
  color: string;
  currency: string;
  health: HealthStatus;
  charter: string;
  totalBudget: number;
  revision: number;
  updatedAt: string;
  nextSeq: number;
  nextIssueSeq: number;
  nextReqSeq: number;
  nextCrSeq?: number;
  nextIntakeSeq?: number;
  columns: BoardColumn[];
  savedViews: SavedBoardView[];
  epics: Epic[];
  sprints: Sprint[];
  releases?: Release[];
  requirements: Requirement[];
  files: ProjectFile[];
  milestones: Milestone[];
  deliverables?: Deliverable[];
  tasks: Task[];
  issues: Issue[];
  docs: ProjectDoc[];
  expenses: Expense[];
  meetings: Meeting[];
  repo: Repository;
  automations: AutomationRule[];
  automationLogs: AutomationRunLog[];
  workflowRules?: WorkflowGuardrails;
  changeRequests?: ChangeRequest[];
  portal?: ClientPortalConfig;
  intakeQueue?: IntakeItem[];
  objectives?: Objective[];
  taskTemplates?: TaskTemplate[];
}

export interface WorkspaceData {
  schemaVersion: number;
  organizationName: string;
  theme: ThemeMode;
  users: User[];
  auditLog: AuditEntry[];
  notifications: WorkspaceNotification[];
  projects: Project[];
  onlineUserIds?: string[];
  allowDemoLogin?: boolean;
}

export interface ProjectFinancials {
  laborSpend: number;
  billableLabor: number;
  approvedExpenses: number;
  pendingExpenses: number;
  actualSpend: number;
  remaining: number;
  burnRate: number;
  totalHours: number;
  plannedValue: number;
  earnedValue: number;
  cpi: number;
  spi: number;
  eac: number;
  budgetStatus: 'healthy' | 'warning' | 'over';
}

export interface ActiveTimer {
  projectId: string;
  taskId: string;
  taskKey: string;
  startedAt: number;
  elapsedSec: number;
}

export interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
}

export interface SuperAdminUserSummary {
  id: string;
  orgId: string;
  orgName: string;
  name: string;
  email: string;
  role: RoleId;
  isSuperAdmin: boolean;
  title: string;
  status: User['status'];
  initials: string;
  color: string;
  createdAt: string;
  lastLoginAt: string | null;
  loginCount: number;
  activeSessionCount: number;
  projectCount: number;
}

export interface SuperAdminOrgSummary {
  id: string;
  name: string;
  createdAt: string;
  ownerName: string;
  ownerEmail: string;
  memberCount: number;
  projectCount: number;
  taskCount: number;
  fileCount: number;
  storageBytes: number;
  lastActivityAt: string | null;
}

export interface SuperAdminAuditRow {
  id: string;
  orgId: string;
  orgName: string;
  userId: string;
  actorName: string;
  actorEmail: string;
  action: string;
  target: string;
  project: string;
  category: AuditEntry['category'];
  timestamp: string;
  details?: string;
}

export interface SuperAdminOverview {
  metrics: {
    totalUsers: number;
    activeUsers: number;
    invitedUsers: number;
    disabledUsers: number;
    totalOrganizations: number;
    activeSessions: number;
    totalProjects: number;
    totalTasks: number;
    totalFiles: number;
    totalStorageBytes: number;
    signupsLast7d: number;
    activeLogins24h: number;
  };
  settings: {
    allowPublicRegistration: boolean;
    storageEngine: 'sqlite' | 'postgres';
    blobStorageMode: 'local' | 'blob';
  };
  organizations: SuperAdminOrgSummary[];
  users: SuperAdminUserSummary[];
  recentActivity: SuperAdminAuditRow[];
}
