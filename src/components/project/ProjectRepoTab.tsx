import { useState } from 'react';
import { Check, Copy, GitBranch, GitCommit, GitPullRequest, Rocket } from 'lucide-react';
import type { Permissions, Project, User } from '../../types';

interface ProjectRepoTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onTriggerBuild: () => void;
  onAddPR: (title: string, branch: string, linkedTask: string) => void;
  onMergePR: (prId: string) => void;
}

export function ProjectRepoTab({
  project,
  users,
  perms,
  onTriggerBuild,
  onAddPR,
  onMergePR,
}: ProjectRepoTabProps) {
  const [prTitle, setPrTitle] = useState('');
  const [prBranch, setPrBranch] = useState('feat/new-update');
  const [copied, setCopied] = useState(false);
  const { repo } = project;

  const copyClone = () => {
    navigator.clipboard?.writeText(repo.cloneUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
            <GitBranch className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold font-mono">{repo.name}</h3>
            <p className="text-xs text-slate-400">
              Default branch: <span className="font-mono">{repo.branch}</span> • Last build: {repo.lastBuildTime}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
              repo.ciStatus === 'Passing'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
            }`}
          >
            CI/CD: {repo.ciStatus}
          </span>
          <button
            onClick={copyClone}
            className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />} Clone
          </button>
          {perms.canManageRepo && (
            <button
              onClick={onTriggerBuild}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              Trigger Build
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
          <h4 className="text-sm font-bold flex items-center gap-2">
            <GitPullRequest className="w-4 h-4 text-indigo-500" /> Pull Requests
          </h4>
          {perms.canManageRepo && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!prTitle.trim()) return;
                onAddPR(prTitle.trim(), prBranch.trim() || 'feat/update', project.tasks[0]?.key || '');
                setPrTitle('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
                placeholder="Open simulated PR title..."
                className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
              />
              <input
                value={prBranch}
                onChange={(e) => setPrBranch(e.target.value)}
                placeholder="branch"
                className="w-36 px-3 py-1.5 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
              >
                Open PR
              </button>
            </form>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {repo.prs.length === 0 ? (
              <p className="py-6 text-center text-slate-400">No pull requests yet.</p>
            ) : (
              repo.prs.map((pr) => (
                <div key={pr.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      <span className="text-slate-400 font-mono mr-1.5">#{pr.number}</span>
                      {pr.title}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {pr.branch} • {users.find((u) => u.id === pr.authorId)?.name}{' '}
                      {pr.linkedTask && `• Linked ${pr.linkedTask}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pr.status !== 'Merged' && perms.canManageRepo && (
                      <button
                        onClick={() => onMergePR(pr.id)}
                        className="px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-700 text-white text-[10px] font-semibold"
                      >
                        Merge
                      </button>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        pr.status === 'Merged'
                          ? 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      }`}
                    >
                      {pr.status}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h4 className="text-sm font-bold flex items-center gap-2 mb-3">
              <Rocket className="w-4 h-4 text-emerald-500" /> Deployments
            </h4>
            <div className="space-y-2.5 text-xs">
              {repo.deployments.map((d, i) => (
                <div key={i} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <div>
                    <p className="font-bold">{d.env}</p>
                    <p className="text-[11px] font-mono text-slate-400">{d.version}</p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{d.status}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h4 className="text-sm font-bold flex items-center gap-2 mb-3">
              <GitCommit className="w-4 h-4 text-slate-400" /> Recent Commits
            </h4>
            <div className="space-y-2.5 text-xs">
              {repo.commits.map((c) => (
                <div key={c.id}>
                  <p className="font-medium truncate">{c.message}</p>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {c.hash} • {c.time}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
