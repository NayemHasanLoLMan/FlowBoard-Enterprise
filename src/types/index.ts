export type RoleId = 'admin' | 'pm' | 'dev' | 'viewer';
export type PriorityId = 'urgent' | 'high' | 'medium' | 'low';
export type HealthStatus = 'on-track' | 'at-risk' | 'off-track';
export type ThemeMode = 'light' | 'dark';
export type NavMode = 'portfolio' | 'mywork' | 'team' | 'project';
export type BoardSubView = 'kanban' | 'list';
export type ProjectTabId =
  | 'overview'
  | 'board'
  | 'timeline'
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
export type PRStatus = 'Open' | 'Review Needed' | 'Merged';

export interface Permissions {
  canManageUsers: boolean;
  canViewUsers: boolean;
  canCreateProject: boolean;
  canDeleteProject: boolean;
  canEditTasks: boolean;
  canDragTasks: boolean;
  canLogTime: boolean;
  canComment: boolean;
  canEditDocs: boolean;
  canManageIssues: boolean;
  canViewBudget: boolean;
  canApproveBudget: boolean;
  canAddExpense: boolean;
  canViewRepo: boolean;
  canManageRepo: boolean;
  canManageAutomations: boolean;
  canConvertActionItems: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: RoleId;
  title: string;
  initials: string;
  color: string;
  hourlyRate: number;
  weeklyCapacity: number;
  projectIds: string[];
}

export interface AuditEntry {
  id: string;
  userId: string;
  action: string;
  target: string;
  project: string;
  time: string;
}

export interface BoardColumn {
  id: string;
  name: string;
  color: string;
  wipLimit: number;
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
}

export interface Comment {
  id: string;
  authorId: string;
  text: string;
  createdAt: string;
}

export interface Task {
  id: string;
  key: string;
  columnId: string;
  title: string;
  description: string;
  priority: PriorityId;
  assigneeId: string;
  startDate: string;
  dueDate: string;
  storyPoints: number;
  tags: string[];
  blockedBy: string[];
  subtasks: Subtask[];
  timeLogs: TimeLog[];
  comments: Comment[];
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
  notes: string;
}

export interface ProjectDoc {
  id: string;
  title: string;
  category: string;
  version: string;
  authorId: string;
  updatedAt: string;
  content: string;
}

export interface Expense {
  id: string;
  title: string;
  category: string;
  amount: number;
  date: string;
  submittedBy: string;
  status: ExpenseStatus;
}

export interface MeetingChapter {
  time: string;
  pct: number;
  label: string;
}

export interface ActionItem {
  id: string;
  text: string;
  assigneeId: string;
  converted: boolean;
}

export interface Meeting {
  id: string;
  title: string;
  date: string;
  duration: string;
  hostId: string;
  attendees: string[];
  status: 'Recorded' | 'Upcoming';
  chapters: MeetingChapter[];
  transcript: string;
  actionItems: ActionItem[];
}

export interface PullRequest {
  id: string;
  number: number;
  title: string;
  authorId: string;
  branch: string;
  status: PRStatus;
  linkedTask: string;
}

export interface Commit {
  id: string;
  hash: string;
  message: string;
  authorId: string;
  time: string;
}

export interface Deployment {
  env: string;
  version: string;
  status: string;
  time: string;
}

export interface Repository {
  name: string;
  branch: string;
  cloneUrl: string;
  ciStatus: 'Passing' | 'Running' | 'Failed';
  lastBuildTime: string;
  prs: PullRequest[];
  commits: Commit[];
  deployments: Deployment[];
}

export interface AutomationRule {
  id: string;
  name: string;
  trigger: string;
  action: string;
  enabled: boolean;
  runs: number;
}

export interface Project {
  id: string;
  name: string;
  key: string;
  color: string;
  health: HealthStatus;
  charter: string;
  totalBudget: number;
  nextSeq: number;
  columns: BoardColumn[];
  milestones: Milestone[];
  tasks: Task[];
  issues: Issue[];
  docs: ProjectDoc[];
  expenses: Expense[];
  meetings: Meeting[];
  repo: Repository;
  automations: AutomationRule[];
}

export interface WorkspaceData {
  schemaVersion: number;
  theme: ThemeMode;
  users: User[];
  auditLog: AuditEntry[];
  projects: Project[];
}

export interface ProjectFinancials {
  laborSpend: number;
  approvedExpenses: number;
  pendingExpenses: number;
  actualSpend: number;
  remaining: number;
  burnRate: number;
  totalHours: number;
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
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
}
