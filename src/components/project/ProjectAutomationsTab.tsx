import { Activity, Plus, Trash2 } from 'lucide-react';
import type { AutomationAction, AutomationTrigger, Permissions, Project } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { EmptyState, PageHeader } from '../common/UIPrimitives';

interface ProjectAutomationsTabProps {
  project: Project;
  perms: Permissions;
  onToggleRule: (ruleId: string, enabled: boolean) => void;
  onDeleteRule: (ruleId: string) => void;
  onNewRule: () => void;
}

const TRIGGER_LABEL: Record<AutomationTrigger, string> = {
  task_moved: 'When task moved across columns',
  task_created: 'When task created',
  issue_created: 'When issue / risk logged',
  time_logged: 'When time logged on task',
  expense_approved: 'When expense approved',
  pr_merged: 'When Pull Request merged',
};

function formatAction(a: AutomationAction): string {
  switch (a.type) {
    case 'complete_subtasks':
      return 'Complete all open subtasks';
    case 'move_linked_task_done':
      return 'Move linked task to Done';
    case 'set_priority':
      return `Set priority → ${a.value || 'urgent'}`;
    case 'assign_user':
      return `Assign to ${a.value || 'lead'}`;
    case 'set_project_health':
      return `Set project health → ${a.value || 'at-risk'}`;
    case 'create_followup_task':
      return 'Create follow-up task';
    case 'add_task_comment':
      return `Post comment: "${a.value || ''}"`;
    case 'notify_leads':
      return 'Notify project leads';
    case 'webhook':
      return `Webhook → ${a.value || ''}`;
  }
}

export function ProjectAutomationsTab({
  project,
  perms,
  onToggleRule,
  onDeleteRule,
  onNewRule,
}: ProjectAutomationsTabProps) {
  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Workflow rules`}
        title={`Automations (${project.automations.length})`}
        subtitle="Server-executed Trigger → Condition → Action rules evaluated on task, issue, time, budget, and PR events"
        actions={
          perms.canManageAutomations ? (
            <button
              type="button"
              onClick={onNewRule}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-medium transition-[background-color,transform]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New rule
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 fb-stagger">
        {project.automations.length === 0 ? (
          <div className="md:col-span-2">
            <EmptyState
              illustration="general"
              title="No automation rules yet"
              description="Create a Trigger → Condition → Action workflow to automate handoffs, notifications, and approvals."
              action={
                perms.canManageAutomations ? (
                  <button
                    type="button"
                    onClick={onNewRule}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Create first rule
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          project.automations.map((a) => (
            <div
              key={a.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="font-bold text-sm">{a.name}</div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={a.enabled}
                      aria-label={`Toggle ${a.name}`}
                      disabled={!perms.canManageAutomations}
                      onClick={() => onToggleRule(a.id, !a.enabled)}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 disabled:opacity-50 ${
                        a.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded-full bg-white transition-transform ${a.enabled ? 'translate-x-5' : ''}`} />
                    </button>
                    {perms.canManageAutomations && (
                      <button
                        type="button"
                        aria-label={`Delete rule ${a.name}`}
                        onClick={() => onDeleteRule(a.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl space-y-1.5 border border-slate-200/70 dark:border-slate-800">
                  <div>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">WHEN:</span>{' '}
                    {TRIGGER_LABEL[a.trigger]}
                  </div>
                  {a.conditions.length > 0 && (
                    <div>
                      <span className="font-bold text-amber-600 dark:text-amber-400">IF:</span>{' '}
                      {a.conditions.map((c) => `${c.field} ${c.operator} "${c.value}"`).join(' AND ')}
                    </div>
                  )}
                  <div>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">THEN:</span>{' '}
                    {a.actions.map(formatAction).join(' • ')}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span>{a.enabled ? 'Active' : 'Paused'}</span>
                <span>
                  Executed <strong className="text-slate-700 dark:text-slate-200">{a.runs}</strong> times
                  {a.lastRunAt && ` • Last ${formatRelativeTime(a.lastRunAt)}`}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Automation Run History Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <h4 className="text-sm font-bold flex items-center gap-2 mb-3">
          <Activity className="w-4 h-4 text-indigo-500" aria-hidden="true" />
          Execution Run Log ({project.automationLogs?.length || 0})
        </h4>
        {(!project.automationLogs || project.automationLogs.length === 0) ? (
          <div className="text-xs text-slate-400 py-4">No automation runs recorded yet. Move a task to Done or merge a PR to see live executions.</div>
        ) : (
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {project.automationLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs"
              >
                <div>
                  <span className="font-semibold">{log.ruleName}</span>
                  <span className="text-slate-500 ml-2">{log.summary}</span>
                </div>
                <span className="text-[11px] text-slate-400">{formatRelativeTime(log.ranAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
