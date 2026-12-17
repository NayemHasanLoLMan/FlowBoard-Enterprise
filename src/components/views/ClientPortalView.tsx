import React, { useEffect, useId, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Flag,
  Inbox,
  PackageCheck,
  Rocket,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { HEALTH_META } from '../../constants/rbac';
import { api } from '../../services/api';
import type { IntakeCategory } from '../../types';
import { formatDateShort, formatRelativeTime } from '../../utils/dates';

type PublicPortalData = Awaited<ReturnType<typeof api.getPublicPortal>>;

interface ClientPortalViewProps {
  token: string;
}

export function ClientPortalView({ token }: ClientPortalViewProps) {
  const [portalData, setPortalData] = useState<PublicPortalData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loading = !portalData && !error;

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<IntakeCategory>('feature');
  const [urgency, setUrgency] = useState<'low' | 'medium' | 'high'>('medium');
  const [requesterName, setRequesterName] = useState('');
  const [requesterEmail, setRequesterEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const ids = {
    name: useId(),
    email: useId(),
    category: useId(),
    urgency: useId(),
    title: useId(),
    details: useId(),
  };

  useEffect(() => {
    let active = true;
    api
      .getPublicPortal(token)
      .then((res) => {
        if (active) {
          setError(null);
          setPortalData(res);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load portal');
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmitIntake = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await api.submitPortalIntake(token, {
        title: title.trim(),
        description: description.trim(),
        category,
        urgency,
        requesterName: requesterName.trim(),
        requesterEmail: requesterEmail.trim(),
      });
      setSubmittedRef(res.intake.key);
      setTitle('');
      setDescription('');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not submit request');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500 dark:text-slate-400">Loading stakeholder portal...</div>
      </div>
    );
  }

  if (error || !portalData) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-3">
          <ShieldCheck className="w-8 h-8 text-amber-500 dark:text-amber-400 mx-auto" />
          <h1 className="text-base font-bold">Portal Link Unavailable</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">{error || 'This link may have expired or been rotated by the project team.'}</p>
          <a
            href="/?auth=login"
            className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
          >
            Go to FlowBoard Sign In
          </a>
        </div>
      </div>
    );
  }

  const accent = portalData.portal.accentColor || '#4f46e5';
  const healthMeta = HEALTH_META[portalData.health];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Branded Header */}
      <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-9 h-9 rounded-xl text-white font-mono font-bold text-xs flex items-center justify-center shrink-0 shadow-sm"
              style={{ backgroundColor: accent }}
            >
              {portalData.projectKey}
            </span>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {portalData.organizationName} • Stakeholder Portal
              </div>
              <h1 className="text-base font-bold truncate">{portalData.portal.brandTitle || portalData.projectName}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 font-semibold">
              <span className={`w-2 h-2 rounded-full ${healthMeta.dot}`} />
              {healthMeta.label}
            </span>
            <span className="text-slate-400 hidden sm:inline">Updated {formatRelativeTime(portalData.updatedAt)}</span>
            {portalData.portal.expiresAt && (
              <span className="text-slate-400 hidden md:inline font-mono">
                • Expires {formatDateShort(portalData.portal.expiresAt.slice(0, 10), true)}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 py-8 space-y-6">
        {/* Welcome & Live Progress */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          {portalData.portal.welcomeMessage && (
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{portalData.portal.welcomeMessage}</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500">Overall Completion</div>
              <div className="text-2xl font-bold font-mono mt-1">{portalData.progress.pct}%</div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden mt-2">
                <div className="h-full rounded-full" style={{ width: `${portalData.progress.pct}%`, backgroundColor: accent }} />
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500">Work Breakdown</div>
              <div className="text-sm font-semibold mt-1.5 space-y-1">
                <div className="text-emerald-600 dark:text-emerald-400">{portalData.progress.doneTasks} completed</div>
                <div className="text-indigo-600 dark:text-indigo-400">{portalData.progress.inProgressTasks} in progress</div>
                <div className="text-slate-500">{portalData.progress.totalTasks} total tracked items</div>
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
              <div className="text-xs text-slate-500">Active Sprint</div>
              {portalData.activeSprint ? (
                <div className="mt-1 space-y-1">
                  <div className="text-sm font-bold">{portalData.activeSprint.name}</div>
                  <div className="text-xs text-slate-500 line-clamp-2">{portalData.activeSprint.goal}</div>
                  <div className="text-xs text-slate-400 flex items-center gap-1 pt-0.5">
                    <Clock className="w-3 h-3" />
                    {formatDateShort(portalData.activeSprint.startDate, true)} → {formatDateShort(portalData.activeSprint.endDate, true)}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-400 mt-2">Between sprints</div>
              )}
            </div>
          </div>
        </section>

        {/* Milestones & Deliverables */}
        {(portalData.portal.showMilestones || portalData.portal.showDeliverables) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {portalData.portal.showMilestones && (
              <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Flag className="w-4 h-4" style={{ color: accent }} />
                  Milestones ({portalData.milestones.length})
                </h2>
                {portalData.milestones.length === 0 ? (
                  <p className="text-xs text-slate-400">No milestones scheduled yet.</p>
                ) : (
                  <div className="space-y-2">
                    {portalData.milestones.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                        <span className={`font-medium flex items-center gap-2 ${m.completed ? 'line-through text-slate-400' : ''}`}>
                          <CheckCircle2 className={`w-3.5 h-3.5 ${m.completed ? 'text-emerald-500' : 'text-slate-300'}`} />
                          {m.title}
                        </span>
                        <span className="font-mono text-slate-400 shrink-0">{formatDateShort(m.dueDate, true)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {portalData.portal.showDeliverables && (
              <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <PackageCheck className="w-4 h-4" style={{ color: accent }} />
                  Deliverables ({portalData.deliverables.length})
                </h2>
                {portalData.deliverables.length === 0 ? (
                  <p className="text-xs text-slate-400">No deliverables published yet.</p>
                ) : (
                  <div className="space-y-2">
                    {portalData.deliverables.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{d.name}</div>
                          <div className="text-slate-400">{formatDateShort(d.dueDate, true)}</div>
                        </div>
                        <span className="uppercase font-bold px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 shrink-0">
                          {d.status.replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* Releases */}
        {portalData.portal.showReleases && portalData.releases.length > 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Rocket className="w-4 h-4" style={{ color: accent }} />
              Release Versions ({portalData.releases.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {portalData.releases.map((r) => (
                <div key={r.id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm">{r.name}</span>
                    <span className="uppercase font-semibold px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700">{r.status}</span>
                  </div>
                  {r.description && <p className="text-slate-500">{r.description}</p>}
                  <div className="text-slate-400">
                    Target {formatDateShort(r.releaseDate, true)} • {r.doneIssues}/{r.totalIssues} items done
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Anonymized Public Roadmap */}
        {portalData.portal.showRoadmap && portalData.roadmapItems.length > 0 && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 text-sm font-bold">
              Delivery Roadmap ({portalData.roadmapItems.length})
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {portalData.roadmapItems.map((item) => (
                <div key={item.key} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-slate-400 shrink-0">{item.key}</span>
                    <span className="font-medium truncate">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">{item.statusName}</span>
                    {item.dueDate && <span className="font-mono text-slate-400 hidden sm:inline">{formatDateShort(item.dueDate, true)}</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Stakeholder Request / Intake Form */}
        {portalData.portal.allowIntake && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Inbox className="w-4 h-4" style={{ color: accent }} />
                Submit a Request or Issue
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Requests go straight to the project team&apos;s Intake Triage Queue for review and scheduling.
              </p>
            </div>

            {submittedRef ? (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs space-y-2">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">
                  Request received — Reference {submittedRef}
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  The delivery team has been notified and will triage your submission shortly.
                </p>
                <button
                  type="button"
                  onClick={() => setSubmittedRef(null)}
                  className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                >
                  Submit another request
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmitIntake(e)} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={ids.name} className="block font-semibold text-slate-500 mb-1">Your Name</label>
                    <input
                      id={ids.name}
                      required
                      value={requesterName}
                      onChange={(e) => setRequesterName(e.target.value)}
                      placeholder="Jordan Blake"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label htmlFor={ids.email} className="block font-semibold text-slate-500 mb-1">Work Email</label>
                    <input
                      id={ids.email}
                      required
                      type="email"
                      value={requesterEmail}
                      onChange={(e) => setRequesterEmail(e.target.value)}
                      placeholder="jordan@clientcorp.com"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label htmlFor={ids.category} className="block font-semibold text-slate-500 mb-1">Category</label>
                    <select
                      id={ids.category}
                      value={category}
                      onChange={(e) => setCategory(e.target.value as IntakeCategory)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="feature">Feature / Enhancement</option>
                      <option value="bug">Bug / Defect</option>
                      <option value="question">Question / Change</option>
                    </select>
                  </div>
                  <div className="sm:col-span-1">
                    <label htmlFor={ids.urgency} className="block font-semibold text-slate-500 mb-1">Urgency</label>
                    <select
                      id={ids.urgency}
                      value={urgency}
                      onChange={(e) => setUrgency(e.target.value as 'low' | 'medium' | 'high')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </div>
                  <div className="sm:col-span-1">
                    <label htmlFor={ids.title} className="block font-semibold text-slate-500 mb-1">Summary</label>
                    <input
                      id={ids.title}
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Short request title"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor={ids.details} className="block font-semibold text-slate-500 mb-1">Details</label>
                  <textarea
                    id={ids.details}
                    required
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe expected outcome, context, or steps to reproduce..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>

                {submitError && <div className="text-rose-600 font-medium">{submitError}</div>}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white font-semibold disabled:opacity-50"
                    style={{ backgroundColor: accent }}
                  >
                    <Send className="w-3.5 h-3.5" />
                    {submitting ? 'Submitting...' : 'Submit Request'}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
