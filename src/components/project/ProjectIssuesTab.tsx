import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { IssueStatus, Permissions, Project, User } from '../../types';

interface ProjectIssuesTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onNewIssue: () => void;
  onUpdateStatus: (issueId: string, status: IssueStatus) => void;
}

export function ProjectIssuesTab({
  project,
  users,
  perms,
  onNewIssue,
  onUpdateStatus,
}: ProjectIssuesTabProps) {
  const [filterType, setFilterType] = useState('All');
  const items = project.issues.filter((i) => filterType === 'All' || i.type === filterType);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {['All', 'Bug', 'Risk', 'Security', 'Blocker'].map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                filterType === t
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        {perms.canManageIssues && (
          <button
            onClick={onNewIssue}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700"
          >
            <Plus className="w-3.5 h-3.5" /> Report Issue / Risk
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">No issues or risks logged.</p>
          ) : (
            items.map((i) => {
              const u = users.find((x) => x.id === i.assigneeId) || users[0];
              return (
                <div
                  key={i.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-bold text-slate-500">{i.key}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          i.type === 'Risk'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                      >
                        {i.type}
                      </span>
                      <span className="text-[11px] font-semibold capitalize text-slate-500">
                        Severity: {i.severity}
                      </span>
                      {i.linkedTaskKey && (
                        <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">
                          #{i.linkedTaskKey}
                        </span>
                      )}
                    </div>
                    <h4 className="text-sm font-bold">{i.title}</h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{i.notes}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-slate-500">{u.name}</span>
                    <select
                      disabled={!perms.canManageIssues}
                      value={i.status}
                      onChange={(e) => onUpdateStatus(i.id, e.target.value as IssueStatus)}
                      className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 rounded-lg px-2.5 py-1.5 outline-none"
                    >
                      <option>Open</option>
                      <option>Investigating</option>
                      <option>Mitigated</option>
                      <option>Resolved</option>
                    </select>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
