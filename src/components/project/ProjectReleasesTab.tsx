import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { Permissions, Project, Release, ReleaseStatus, User } from '../../types';
import { formatDateShort, relDate } from '../../utils/dates';
import { evaluateReleaseReadiness } from '../../utils/delivery';
import { isDoneColumnId } from '../../utils/financials';
import { IssueTypeIcon, StatusLozenge } from '../common/JiraPrimitives';
import { PageHeader, SegmentedControl } from '../common/UIPrimitives';

interface ProjectReleasesTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onCreateRelease: (payload: { name: string; description?: string; releaseDate: string }) => Promise<boolean | void>;
  onUpdateRelease: (
    releaseId: string,
    patch: { status?: ReleaseStatus; name?: string; releaseDate?: string; force?: boolean }
  ) => Promise<void>;
  onDeleteRelease: (releaseId: string) => void;
  onOpenTask: (taskId: string) => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const RELEASE_BADGE: Record<ReleaseStatus, string> = {
  unreleased: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400',
  released: 'bg-emerald-500/12 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  archived: 'bg-slate-200/80 text-slate-500 dark:bg-slate-800 dark:text-slate-400',
};

export function ProjectReleasesTab({
  project,
  users,
  perms,
  onCreateRelease,
  onUpdateRelease,
  onDeleteRelease,
  onOpenTask,
  onToast,
}: ProjectReleasesTabProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | ReleaseStatus>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [releaseDate, setReleaseDate] = useState(() => relDate(14));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const releases = useMemo(() => {
    const list = project.releases || [];
    return statusFilter === 'all' ? list : list.filter((r) => r.status === statusFilter);
  }, [project.releases, statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !releaseDate) return;
    const ok = await onCreateRelease({ name: name.trim(), description: desc.trim(), releaseDate });
    if (ok !== false) {
      setName('');
      setDesc('');
      setShowCreate(false);
    }
  };

  const copyReleaseNotes = async (rel: Release) => {
    const relTasks = project.tasks.filter((t) => t.fixVersionId === rel.id);
    const stories = relTasks.filter((t) => t.issueType === 'story');
    const bugs = relTasks.filter((t) => t.issueType === 'bug');
    const tasks = relTasks.filter((t) => t.issueType !== 'story' && t.issueType !== 'bug');
    const lines = [
      `# ${project.name} — Release ${rel.name} (${rel.releaseDate})`,
      rel.description ? `\n${rel.description}` : '',
      stories.length ? `\n## Features & Stories\n${stories.map((t) => `- **${t.key}** ${t.title}`).join('\n')}` : '',
      bugs.length ? `\n## Bug Fixes\n${bugs.map((t) => `- **${t.key}** ${t.title}`).join('\n')}` : '',
      tasks.length ? `\n## Tasks & Improvements\n${tasks.map((t) => `- **${t.key}** ${t.title}`).join('\n')}` : '',
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedId(rel.id);
      setTimeout(() => setCopiedId(null), 1800);
      onToast(`Copied Release Notes for ${rel.name}`, 'success');
    } catch {
      onToast('Clipboard unavailable in this browser context', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Ship readiness`}
        title={`Releases (${project.releases?.length || 0})`}
        subtitle="Track version milestones, inspect linked issues, and export Markdown release notes"
        actions={
          <>
            <SegmentedControl
              ariaLabel="Filter releases by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'unreleased', label: 'Unreleased' },
                { value: 'released', label: 'Released' },
                { value: 'archived', label: 'Archived' },
              ]}
            />
            {perms.canManageSprints && (
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="fb-btn-primary"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New version
              </button>
            )}
          </>
        }
      />

      {showCreate && perms.canManageSprints && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs"
        >
          <input
            required
            aria-label="Version name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Version name (e.g. v2.1.0)"
            className="sm:col-span-3 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 font-mono"
          />
          <input
            aria-label="Release description"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Release summary..."
            className="sm:col-span-5 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
          />
          <input
            type="date"
            required
            aria-label="Target release date"
            value={releaseDate}
            onChange={(e) => setReleaseDate(e.target.value)}
            className="sm:col-span-2 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
          />
          <div className="sm:col-span-2 flex gap-1.5">
            <button type="submit" className="flex-1 px-3 py-1.5 rounded-md bg-indigo-600 text-white font-semibold">
              Save
            </button>
            <button type="button" onClick={() => setShowCreate(false)} className="px-2 py-1.5 text-slate-500">
              Cancel
            </button>
          </div>
        </form>
      )}

      {releases.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-12 text-center text-xs text-slate-400">
          No release versions yet. Create a version (e.g. <code className="font-mono">v1.0.0</code>) and link issues via the Fix Version field.
        </div>
      ) : (
        <div className="space-y-3">
          {releases.map((rel) => {
            const relTasks = project.tasks.filter((t) => t.fixVersionId === rel.id);
            const doneCount = relTasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
            const inProgCount = relTasks.filter((t) => {
              const col = project.columns.find((c) => c.id === t.columnId);
              return col?.category === 'in_progress' || col?.category === 'review';
            }).length;
            const todoCount = Math.max(0, relTasks.length - doneCount - inProgCount);
            const total = Math.max(1, relTasks.length);
            const isExpanded = expandedId === rel.id;
            const gate = evaluateReleaseReadiness(project, rel.id);

            return (
              <div
                key={rel.id}
                className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden"
              >
                <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : rel.id)}
                        className="font-mono font-bold text-sm text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        {rel.name}
                      </button>
                      <span className={`text-xs font-bold uppercase px-1.5 py-0.5 rounded-md ${RELEASE_BADGE[rel.status]}`}>
                        {rel.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : rel.id)}
                        className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border transition-colors ${
                          gate.ready
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        }`}
                      >
                        {gate.ready ? (
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {gate.ready ? `Gate ready · ${gate.score}%` : `${gate.blockerCount} gate blocker${gate.blockerCount > 1 ? 's' : ''} · ${gate.score}%`}
                      </button>
                      <span className="text-xs text-slate-400">Target: {formatDateShort(rel.releaseDate, true)}</span>
                    </div>
                    {rel.description && <p className="text-xs text-slate-500">{rel.description}</p>}

                    {/* Jira 3-Segment Progress Bar (Done green / In Progress blue / To Do grey) */}
                    <div className="max-w-md space-y-1 pt-1">
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden flex">
                        <div className="h-full bg-emerald-600" style={{ width: `${(doneCount / total) * 100}%` }} />
                        <div className="h-full bg-indigo-600" style={{ width: `${(inProgCount / total) * 100}%` }} />
                      </div>
                      <div className="text-xs text-slate-400 flex items-center gap-3">
                        <span><strong>{relTasks.length}</strong> issues</span>
                        <span className="text-emerald-700 dark:text-emerald-300">{doneCount} done</span>
                        <span className="text-indigo-600 dark:text-indigo-400">{inProgCount} in progress</span>
                        <span>{todoCount} to do</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyReleaseNotes(rel)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/80 dark:hover:bg-slate-800 font-semibold"
                    >
                      {copiedId === rel.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      Release Notes
                    </button>
                    {perms.canManageSprints && rel.status === 'unreleased' && (
                      <button
                        type="button"
                        onClick={() => void onUpdateRelease(rel.id, { status: 'released' })}
                        className="px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-[#1F845A] text-white font-semibold"
                      >
                        Release
                      </button>
                    )}
                    {perms.canManageSprints && rel.status === 'released' && (
                      <button
                        type="button"
                        onClick={() => void onUpdateRelease(rel.id, { status: 'archived' })}
                        className="px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 text-slate-500 font-semibold"
                      >
                        Archive
                      </button>
                    )}
                    {perms.canEditProject && (
                      <button
                        type="button"
                        aria-label={`Delete release ${rel.name}`}
                        onClick={() => onDeleteRelease(rel.id)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 p-4 space-y-4">
                    {/* Release-Readiness Gate Checks */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-lg p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                          Release-Readiness Gate ({gate.score}%)
                        </h4>
                        {project.workflowRules?.requireReleaseGateToShip && (
                          <span className="text-xs px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold">
                            Enforced on ship
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {gate.checks.map((chk) => (
                          <div
                            key={chk.id}
                            className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                              chk.passed
                                ? 'bg-emerald-50/50 dark:bg-emerald-500/5 border-emerald-200/80 dark:border-emerald-500/20'
                                : chk.severity === 'blocker'
                                  ? 'bg-rose-50/60 dark:bg-rose-500/10 border-rose-200/80 dark:border-rose-500/25'
                                  : 'bg-amber-50/60 dark:bg-amber-500/10 border-amber-200/80 dark:border-amber-500/25'
                            }`}
                          >
                            {chk.passed ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                            ) : (
                              <AlertTriangle
                                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${chk.severity === 'blocker' ? 'text-rose-600' : 'text-amber-600'}`}
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 dark:text-slate-100">{chk.label}</div>
                              <div className="text-slate-500 dark:text-slate-400 mt-0.5">{chk.detail}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Linked Requirements Traceability */}
                    {gate.traceability.length > 0 && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-lg overflow-hidden">
                        <div className="px-3.5 py-2 border-b border-slate-200/80 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500">
                          Requirements Traceability ({gate.traceability.length})
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-500">
                                <th className="px-3 py-2 font-semibold">Requirement</th>
                                <th className="px-3 py-2 font-semibold">Status</th>
                                <th className="px-3 py-2 font-semibold">AC Verified</th>
                                <th className="px-3 py-2 font-semibold">Linked PRs</th>
                                <th className="px-3 py-2 font-semibold">Risks</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {gate.traceability.map((row) => (
                                <tr key={row.requirementId}>
                                  <td className="px-3 py-2">
                                    <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">{row.key}</span>
                                    <span className="text-slate-700 dark:text-slate-200">{row.title}</span>
                                  </td>
                                  <td className="px-3 py-2 uppercase font-semibold text-slate-500">{row.status.replace('_', ' ')}</td>
                                  <td className="px-3 py-2 font-mono">{row.acVerified}/{row.acTotal}</td>
                                  <td className="px-3 py-2">
                                    {row.prs.length === 0 ? '—' : row.prs.map((p) => `#${p.number} (${p.status})`).join(', ')}
                                  </td>
                                  <td className="px-3 py-2">
                                    {row.openRisks.length === 0 ? (
                                      <span className="text-emerald-600 font-semibold">Clear</span>
                                    ) : (
                                      <span className="text-rose-600 font-semibold">{row.openRisks.map((r) => r.key).join(', ')}</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {relTasks.length === 0 ? (
                      <div className="text-xs text-slate-400 py-3 text-center">
                        No issues assigned to {rel.name} yet. Open any issue and set its Fix Version.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-md">
                        {relTasks.map((t) => {
                          const col = project.columns.find((c) => c.id === t.columnId);
                          const assignee = userMap.get(t.assigneeId);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => onOpenTask(t.id)}
                              className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-100/80 dark:hover:bg-slate-800 text-left"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                                <span className="font-mono text-slate-400 shrink-0">{t.key}</span>
                                <span className="font-medium truncate">{t.title}</span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <StatusLozenge category={col?.category || 'todo'} label={col?.name || 'To Do'} />
                                <span className="text-xs text-slate-400">{assignee?.name.split(' ')[0]}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
