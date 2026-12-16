import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Lock,
  Rocket,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { Permissions, Project, User } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectRepoTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onConfigureRepo: (payload: {
    provider: 'github' | 'gitlab';
    name: string;
    branch: string;
    cloneUrl: string;
    connected: boolean;
    webhookSecret?: string;
  }) => Promise<void>;
  onAddPR: (title: string, branch: string, linkedTask: string) => Promise<void>;
  onMergePR: (prId: string) => Promise<void>;
  onOpenTaskByKey: (taskKey: string) => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export function ProjectRepoTab({
  project,
  users,
  perms,
  onConfigureRepo,
  onAddPR,
  onMergePR,
  onOpenTaskByKey,
  onToast,
}: ProjectRepoTabProps) {
  const repo = project.repo;
  const [copied, setCopied] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [provider, setProvider] = useState<'github' | 'gitlab'>(repo.provider || 'github');
  const [repoName, setRepoName] = useState(repo.name);
  const [branch, setBranch] = useState(repo.branch);
  const [cloneUrl, setCloneUrl] = useState(repo.cloneUrl);
  const [webhookSecret, setWebhookSecret] = useState('');

  const [prTitle, setPrTitle] = useState('');
  const [prBranch, setPrBranch] = useState('feat/');
  const [linkedTask, setLinkedTask] = useState(project.tasks[0]?.key || '');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prTitleId = useId();
  const prBranchId = useId();
  const prTaskId = useId();
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyClone = async () => {
    if (!repo.cloneUrl) return;
    try {
      await navigator.clipboard.writeText(repo.cloneUrl);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      onToast('Clipboard access unavailable in this browser context', 'error');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfigureRepo({
      provider,
      name: repoName.trim(),
      branch: branch.trim() || 'main',
      cloneUrl: cloneUrl.trim(),
      connected: Boolean(repo.hasWebhookSecret || webhookSecret.trim()),
      ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
    });
    setWebhookSecret('');
    setShowSettings(false);
  };

  const handleCreatePR = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prTitle.trim() || !prBranch.trim()) return;
    await onAddPR(prTitle.trim(), prBranch.trim(), linkedTask);
    setPrTitle('');
    setPrBranch('feat/');
  };

  const ciBadge =
    repo.ciStatus === 'Passing'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : repo.ciStatus === 'Failed'
      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
      : repo.ciStatus === 'Running'
      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

  const webhookEndpoint = `${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/webhooks/git/${project.id}`;

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Source & CI`}
        title="Code & webhooks"
        subtitle="Signed GitHub/GitLab webhook ingestion, pull requests, commits, and DORA deployment telemetry"
      />
      {/* Connected Repo Status Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <GitBranch className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              <span className="font-mono font-bold text-sm">{repo.name}</span>
              <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {repo.provider}
              </span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                {repo.branch}
              </span>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${ciBadge}`}>
                CI: {repo.ciStatus}
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                  repo.hasWebhookSecret
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                    : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                }`}
              >
                {repo.hasWebhookSecret ? 'Signed Webhook Armed' : 'Webhook Not Configured'}
              </span>
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {repo.lastBuildTime
                ? `Last CI check_run: ${formatRelativeTime(repo.lastBuildTime)}`
                : 'CI status updates automatically from signed GitHub/GitLab check_run webhooks (no simulated builds).'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {repo.cloneUrl && (
              <button
                type="button"
                onClick={() => void copyClone()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Clone URL'}
              </button>
            )}
            {perms.canConfigureRepo && (
              <button
                type="button"
                onClick={() => setShowSettings((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
              >
                <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                Git Webhook Settings
              </button>
            )}
          </div>
        </div>

        {/* Admin/PM-only Webhook & Remote Settings Panel */}
        {showSettings && perms.canConfigureRepo && (
          <form
            onSubmit={handleSaveConfig}
            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-bold">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              Connect GitHub or GitLab Remote (HMAC-SHA256 / Token Verification Required)
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] flex items-center justify-between gap-2">
              <span className="truncate">POST {webhookEndpoint}</span>
              <span className="text-slate-400 shrink-0">Events: push, pull_request, check_run, deployment_status</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Provider</label>
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as 'github' | 'gitlab')}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="github">GitHub (X-Hub-Signature-256)</option>
                  <option value="gitlab">GitLab (X-Gitlab-Token)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Repository (owner/repo)</label>
                <input
                  required
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Default Branch</label>
                <input
                  required
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Webhook Secret {repo.hasWebhookSecret ? '(leave blank to keep)' : '(min 8 chars)'}
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder="Enter shared webhook secret"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Remote URL</label>
              <input
                value={cloneUrl}
                onChange={(e) => setCloneUrl(e.target.value)}
                placeholder="https://github.com/org/repo.git"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSettings(false)} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
                Save Remote Config
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Honest DORA Metrics (ONLY displayed when computed from real stored deployments!) */}
      {repo.dora ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-400 font-semibold">Deploy Frequency</div>
            <div className="text-xl font-bold mt-1">{repo.dora.deployFreqPerWeek} / wk</div>
            <div className="text-[10px] text-slate-400">From {repo.dora.sampleSize} deployment(s)</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-400 font-semibold">PR Lead Time</div>
            <div className="text-xl font-bold mt-1">{repo.dora.leadTimeHours}h</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-400 font-semibold">Change Failure Rate</div>
            <div className="text-xl font-bold mt-1">{repo.dora.changeFailurePct}%</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
            <div className="text-[11px] text-slate-400 font-semibold">Mean Time to Recovery</div>
            <div className="text-xl font-bold mt-1">{repo.dora.mttrHours}h</div>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-4 flex items-center gap-3 text-xs text-slate-500">
          <Lock className="w-4 h-4 text-slate-400 shrink-0" />
          <span>
            <strong>DORA metrics are hidden until real deployment events arrive.</strong> Connect a signed GitHub/GitLab{' '}
            <code className="font-mono">deployment_status</code> webhook in Git Webhook Settings to calculate live frequency, failure rate, and MTTR.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pull Requests */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <GitPullRequest className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Pull Requests ({repo.prs.length})
          </h3>

          {perms.canManageRepo && (
            <form onSubmit={handleCreatePR} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5">
                <label htmlFor={prTitleId} className="sr-only">Pull request title</label>
                <input
                  id={prTitleId}
                  required
                  value={prTitle}
                  onChange={(e) => setPrTitle(e.target.value)}
                  placeholder="PR title (or include task key)..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor={prBranchId} className="sr-only">Git branch</label>
                <input
                  id={prBranchId}
                  required
                  value={prBranch}
                  onChange={(e) => setPrBranch(e.target.value)}
                  placeholder="feat/branch"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor={prTaskId} className="sr-only">Linked task</label>
                <select
                  id={prTaskId}
                  value={linkedTask}
                  onChange={(e) => setLinkedTask(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                >
                  <option value="">Auto</option>
                  {project.tasks.map((t) => (
                    <option key={t.id} value={t.key}>{t.key}</option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
              >
                Track PR
              </button>
            </form>
          )}

          <div className="space-y-2.5">
            {repo.prs.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">No pull requests tracked yet.</div>
            ) : (
              repo.prs.map((pr) => {
                const author = userMap.get(pr.authorId);
                const prBadge =
                  pr.status === 'Merged'
                    ? 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300'
                    : pr.status === 'Closed'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                    : pr.status === 'Review Needed'
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300';
                return (
                  <div
                    key={pr.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">
                        #{pr.number} {pr.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span className="font-mono">{pr.branch}</span>
                        <span>• {author?.name || pr.authorName || 'Contributor'}</span>
                        {pr.linkedTask && (
                          <button
                            type="button"
                            onClick={() => onOpenTaskByKey(pr.linkedTask)}
                            className="font-mono text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {pr.linkedTask}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${prBadge}`}>
                        {pr.status}
                      </span>
                      {pr.status !== 'Merged' && pr.status !== 'Closed' && perms.canMergePR && (
                        <button
                          type="button"
                          onClick={() => void onMergePR(pr.id)}
                          className="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-semibold"
                        >
                          Mark Merged
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Commits & Recorded Deployments */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
              <GitCommit className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Recent Commits ({repo.commits.length})
            </h3>
            <div className="space-y-2.5 text-xs max-h-56 overflow-y-auto">
              {repo.commits.length === 0 ? (
                <div className="text-slate-400 py-4 text-center">No commits recorded yet.</div>
              ) : (
                repo.commits.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5">
                    <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 px-1.5 py-0.5 rounded shrink-0">
                      {c.hash}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{c.message}</div>
                      <div className="text-[11px] text-slate-400">
                        {userMap.get(c.authorId)?.name || c.authorName || 'External Contributor'} • {formatRelativeTime(c.timestamp)}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
              <Rocket className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Recorded Deployments ({repo.deployments.length})
            </h3>
            {repo.deployments.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                No deployments ingested yet. Send signed <code className="font-mono">deployment_status</code> webhooks to track real releases.
              </div>
            ) : (
              <div className="space-y-2">
                {repo.deployments.map((d) => {
                  const depBadge =
                    d.status === 'Healthy'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : d.status === 'Failed'
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';
                  return (
                    <div key={d.id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                      <div>
                        <span className="font-semibold">{d.env}</span>{' '}
                        <span className="font-mono text-slate-400">{d.version}</span>
                        <div className="text-[10px] text-slate-400">{formatRelativeTime(d.timestamp)}</div>
                      </div>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${depBadge}`}>
                        {d.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
