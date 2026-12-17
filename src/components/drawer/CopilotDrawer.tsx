import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileText,
  Layers,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import type { Permissions, Project } from '../../types';

type CopilotMode = 'exec_brief' | 'sprint_plan' | 'meeting_actions' | 'req_criteria';
type CopilotResponse = Awaited<ReturnType<typeof api.runCopilot>>;

interface CopilotDrawerProps {
  project: Project;
  perms: Permissions;
  onClose: () => void;
  onApplySprintPlan: (taskIds: string[], sprintId: string) => Promise<void>;
  onImportProposedTasks: (tasks: NonNullable<CopilotResponse['proposedTasks']>) => Promise<void>;
  onAppendCriteria: (reqId: string, criteria: string[]) => Promise<void>;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const MODES: Array<{ id: CopilotMode; label: string; icon: typeof Sparkles; hint: string }> = [
  { id: 'exec_brief', label: 'Exec Brief', icon: FileText, hint: 'Health, progress, blockers, and (if permitted) EVM governance digest' },
  { id: 'sprint_plan', label: 'Sprint Plan', icon: Layers, hint: 'Capacity-fit unblocked backlog proposal prioritized by urgency' },
  { id: 'meeting_actions', label: 'Meeting → Tasks', icon: Video, hint: 'Extract actionable tasks from meeting notes or transcripts' },
  { id: 'req_criteria', label: 'Req Criteria', icon: ClipboardCheck, hint: 'Generate testable acceptance criteria for a requirement' },
];

export function CopilotDrawer({
  project,
  perms,
  onClose,
  onApplySprintPlan,
  onImportProposedTasks,
  onAppendCriteria,
  onToast,
}: CopilotDrawerProps) {
  const [mode, setMode] = useState<CopilotMode>('exec_brief');
  const [prompt, setPrompt] = useState('');
  const [meetingId, setMeetingId] = useState(project.meetings[0]?.id || '');
  const [requirementId, setRequirementId] = useState((project.requirements || [])[0]?.id || '');
  const [capacity, setCapacity] = useState(project.sprints.find((s) => s.status === 'active')?.capacityPoints || 24);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [result, setResult] = useState<CopilotResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeSprint = project.sprints.find((s) => s.status === 'active');

  const handleRun = async () => {
    setLoading(true);
    try {
      const res = await api.runCopilot(project.id, {
        mode,
        prompt: prompt.trim() || undefined,
        meetingId: mode === 'meeting_actions' && meetingId ? meetingId : undefined,
        requirementId: mode === 'req_criteria' && requirementId ? requirementId : undefined,
        sprintCapacity: mode === 'sprint_plan' ? capacity : undefined,
      });
      setResult(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Copilot request failed', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px] fb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="AI Delivery Copilot"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">AI Delivery Copilot</h2>
              <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                {project.key}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              RBAC-scoped proposals only — nothing changes until you explicitly click Apply.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Copilot"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher & Inputs */}
        <div className="p-5 border-b border-slate-200/80 dark:border-slate-800 space-y-3 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {MODES.map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setResult(null);
                  }}
                  className={`px-2.5 py-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{m.label}</span>
                </button>
              );
            })}
          </div>

          <p className="text-slate-500">{MODES.find((m) => m.id === mode)?.hint}</p>

          {mode === 'sprint_plan' && (
            <div className="flex items-center gap-2">
              <label htmlFor="copilot-cap" className="font-semibold text-slate-600 dark:text-slate-300">
                Target capacity (pts):
              </label>
              <input
                id="copilot-cap"
                type="number"
                min={5}
                max={200}
                value={capacity}
                onChange={(e) => setCapacity(Math.max(5, Number(e.target.value) || 24))}
                className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>
          )}

          {mode === 'meeting_actions' && (
            <div className="space-y-2">
              {project.meetings.length > 0 && (
                <select
                  aria-label="Select meeting source"
                  value={meetingId}
                  onChange={(e) => setMeetingId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="">Use pasted notes below...</option>
                  {project.meetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.date} — {m.title}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Paste raw meeting notes or action bullets (optional if a meeting is selected above)..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 resize-none"
              />
            </div>
          )}

          {mode === 'req_criteria' && (
            <div className="space-y-2">
              {(project.requirements || []).length > 0 && (
                <select
                  aria-label="Select requirement"
                  value={requirementId}
                  onChange={(e) => setRequirementId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="">Use custom specification below...</option>
                  {(project.requirements || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.key} — {r.title}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Optional extra constraints or custom specification statement..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 resize-none"
              />
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleRun()}
            className="w-full fb-btn-primary !h-10 !text-xs justify-center disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {loading ? 'Analyzing project telemetry...' : `Generate ${MODES.find((m) => m.id === mode)?.label}`}
          </button>
        </div>

        {/* Result Output */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {!result ? (
            <div className="p-8 text-center text-slate-400 space-y-1">
              <Sparkles className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" />
              <p>Choose a mode above and click Generate to analyze live {project.name} delivery data.</p>
            </div>
          ) : (
            <>
              <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-500/25 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono uppercase text-xs font-bold text-indigo-700 dark:text-indigo-300">
                    {result.engine === 'gemini' ? 'Gemini AI' : 'Local Delivery Engine'}
                  </span>
                  {result.markdownBrief && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          ?.writeText(result.markdownBrief!)
                          .then(() => {
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1800);
                            onToast('Executive brief copied as Markdown', 'success');
                          })
                          .catch(() => onToast('Clipboard copy failed', 'error'));
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold"
                    >
                      {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      Copy MD
                    </button>
                  )}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{result.headline}</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{result.summary}</p>
              </div>

              {result.highlights.length > 0 && (
                <div className="space-y-2">
                  <div className="font-bold uppercase tracking-wider text-slate-500">Key Findings &amp; Proposals</div>
                  <div className="space-y-1.5">
                    {result.highlights.map((h, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span className="text-slate-700 dark:text-slate-200">{h}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.risks.length > 0 && (
                <div className="space-y-2">
                  <div className="font-bold uppercase tracking-wider text-slate-500">Risks &amp; Blockers</div>
                  <div className="space-y-1.5">
                    {result.risks.map((r, i) => (
                      <div key={i} className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span className="text-slate-700 dark:text-slate-200">{r}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Explicit Human-in-the-Loop Apply Controls */}
              {result.mode === 'sprint_plan' &&
                perms.canManageSprints &&
                activeSprint &&
                result.recommendedSprintTaskIds &&
                result.recommendedSprintTaskIds.length > 0 && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={async () => {
                      setApplying(true);
                      try {
                        await onApplySprintPlan(result.recommendedSprintTaskIds!, activeSprint.id);
                      } finally {
                        setApplying(false);
                      }
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                  >
                    {applying
                      ? 'Scheduling...'
                      : `Apply: Assign ${result.recommendedSprintTaskIds.length} task(s) to ${activeSprint.name}`}
                  </button>
                )}

              {result.mode === 'meeting_actions' &&
                perms.canEditTasks &&
                result.proposedTasks &&
                result.proposedTasks.length > 0 && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={async () => {
                      setApplying(true);
                      try {
                        await onImportProposedTasks(result.proposedTasks!);
                      } finally {
                        setApplying(false);
                      }
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                  >
                    {applying
                      ? 'Importing...'
                      : `Apply: Import ${result.proposedTasks.length} Proposed Task(s) to Board`}
                  </button>
                )}

              {result.mode === 'req_criteria' &&
                perms.canManageRequirements &&
                requirementId &&
                result.proposedCriteria &&
                result.proposedCriteria.length > 0 && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={async () => {
                      setApplying(true);
                      try {
                        await onAppendCriteria(requirementId, result.proposedCriteria!);
                      } finally {
                        setApplying(false);
                      }
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50"
                  >
                    {applying
                      ? 'Appending...'
                      : `Apply: Append ${result.proposedCriteria.length} Criteria to Requirement`}
                  </button>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
