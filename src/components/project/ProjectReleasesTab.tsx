import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, Rocket, Trash2 } from 'lucide-react';
import type { Permissions, Project, Release, ReleaseStatus, User } from '../../types';
import { formatDateShort, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { IssueTypeIcon, StatusLozenge } from '../common/JiraPrimitives';

interface ProjectReleasesTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onCreateRelease: (payload: { name: string; description?: string; releaseDate: string }) => Promise<void>;
  onUpdateRelease: (releaseId: string, patch: { status?: ReleaseStatus; name?: string; releaseDate?: string }) => Promise<void>;
  onDeleteRelease: (releaseId: string) => void;
  onOpenTask: (taskId: string) => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const RELEASE_BADGE: Record<ReleaseStatus, string> = {
  unreleased: 'bg-indigo-50 text-[#0055CC] dark:bg-indigo-950/60 dark:text-indigo-400',
  released: 'bg-[#DCFFF1] text-[#216E4E] dark:bg-[#1C3329] dark:text-[#4BCE97]',
  archived: 'bg-[#DFE1E6] text-slate-500 dark:bg-[#2C333A] dark:text-slate-400',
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
    await onCreateRelease({ name: name.trim(), description: desc.trim(), releaseDate });
    setName('');
    setDesc('');
    setShowCreate(false);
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
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Rocket className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            Releases &amp; Fix Versions ({project.releases?.length || 0})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track version ship readiness, assign issues to Fix Versions, and export Markdown release notes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-[#DCDFE4] dark:border-[#38414A] overflow-hidden text-xs">
            {(['all', 'unreleased', 'released', 'archived'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 capitalize font-semibold ${
                  statusFilter === st
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          {perms.canManageSprints && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Create Version
            </button>
          )}
        </div>
      </div>

      {showCreate && perms.canManageSprints && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs"
        >
          <input
            required
            aria-label="Version name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Version name (e.g. v2.1.0)"
            className="sm:col-span-3 px-2.5 py-1.5 rounded-md border border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950 font-mono"
          />
          <input
            aria-label="Release description"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Release summary..."
            className="sm:col-span-5 px-2.5 py-1.5 rounded-md border border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950"
          />
          <input
            type="date"
            required
            aria-label="Target release date"
            value={releaseDate}
            onChange={(e) => setReleaseDate(e.target.value)}
            className="sm:col-span-2 px-2.5 py-1.5 rounded-md border border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950"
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
        <div className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-12 text-center text-xs text-slate-400">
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

            return (
              <div
                key={rel.id}
                className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] overflow-hidden"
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
                      <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-md ${RELEASE_BADGE[rel.status]}`}>
                        {rel.status}
                      </span>
                      <span className="text-xs text-slate-400">Target: {formatDateShort(rel.releaseDate, true)}</span>
                    </div>
                    {rel.description && <p className="text-xs text-slate-500">{rel.description}</p>}

                    {/* Jira 3-Segment Progress Bar (Done green / In Progress blue / To Do grey) */}
                    <div className="max-w-md space-y-1 pt-1">
                      <div className="h-2 rounded-full bg-[#DFE1E6] dark:bg-[#2C333A] overflow-hidden flex">
                        <div className="h-full bg-emerald-600" style={{ width: `${(doneCount / total) * 100}%` }} />
                        <div className="h-full bg-indigo-600" style={{ width: `${(inProgCount / total) * 100}%` }} />
                      </div>
                      <div className="text-[11px] text-slate-400 flex items-center gap-3">
                        <span><strong>{relTasks.length}</strong> issues</span>
                        <span className="text-[#216E4E] dark:text-[#4BCE97]">{doneCount} done</span>
                        <span className="text-[#0055CC] dark:text-indigo-400">{inProgCount} in progress</span>
                        <span>{todoCount} to do</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyReleaseNotes(rel)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DCDFE4] dark:border-[#38414A] hover:bg-slate-100/80 dark:hover:bg-slate-800 font-semibold"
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
                        className="px-2.5 py-1.5 rounded-md border border-[#DCDFE4] dark:border-[#38414A] text-slate-500 font-semibold"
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
                  <div className="border-t border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950 p-3">
                    {relTasks.length === 0 ? (
                      <div className="text-xs text-slate-400 py-3 text-center">
                        No issues assigned to {rel.name} yet. Open any issue and set its Fix Version.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#EBECF0] dark:divide-[#2C333A] bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-md">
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
                                <span className="text-[11px] text-slate-400">{assignee?.name.split(' ')[0]}</span>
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
