import React, { useEffect, useId, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ExternalLink, Pause, Play, Plus, Users, Video } from 'lucide-react';
import type { ActionItem, Permissions, Project, User } from '../../types';
import { formatDateShort, formatDurationMMSS, relDate } from '../../utils/dates';

interface ProjectMeetingsTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onCreateMeeting: (payload: {
    title: string;
    date: string;
    durationSec: number;
    status: 'Recorded' | 'Upcoming';
    attendees: string[];
    transcript: string;
  }) => Promise<void>;
  onAddActionItem: (meetingId: string, text: string, assigneeId: string) => Promise<void>;
  onConvertActionItem: (meetingId: string, item: ActionItem) => void;
  onOpenTask: (taskId: string) => void;
}

export function ProjectMeetingsTab({
  project,
  users,
  perms,
  onCreateMeeting,
  onAddActionItem,
  onConvertActionItem,
  onOpenTask,
}: ProjectMeetingsTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(project.meetings[0]?.id || null);
  const [playing, setPlaying] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [speed, setSpeed] = useState(1);

  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => relDate(2));
  const [newStatus, setNewStatus] = useState<'Upcoming' | 'Recorded'>('Upcoming');
  const [newMinutes, setNewMinutes] = useState('30');
  const [newNotes, setNewNotes] = useState('');

  const [aiText, setAiText] = useState('');
  const [aiAssignee, setAiAssignee] = useState(users.find((u) => u.role !== 'viewer')?.id || users[0]?.id || '');

  const mTitleId = useId();
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const assignable = useMemo(() => users.filter((u) => u.role !== 'viewer'), [users]);

  const activeMeeting = project.meetings.find((m) => m.id === selectedId) || project.meetings[0];
  const durationSec = activeMeeting?.durationSec || 1800;

  useEffect(() => {
    if (!playing || !activeMeeting || activeMeeting.status !== 'Recorded') return;
    const interval = setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + speed;
        if (next >= durationSec) {
          setPlaying(false);
          return durationSec;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [playing, speed, durationSec, activeMeeting]);

  const progressPct = durationSec > 0 ? Math.min(100, Math.max(0, (elapsedSec / durationSec) * 100)) : 0;

  const seekToPct = (pct: number) => {
    const clamped = Math.min(100, Math.max(0, pct));
    setElapsedSec(Math.round((clamped / 100) * durationSec));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateMeeting({
      title: newTitle.trim(),
      date: newDate,
      durationSec: Math.max(60, (parseInt(newMinutes, 10) || 30) * 60),
      status: newStatus,
      attendees: assignable.map((u) => u.id),
      transcript: newNotes.trim() || 'Agenda and meeting notes.',
    });
    setNewTitle('');
    setNewNotes('');
    setShowCreate(false);
  };

  const handleAddActionItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMeeting || !aiText.trim()) return;
    await onAddActionItem(activeMeeting.id, aiText.trim(), aiAssignee);
    setAiText('');
  };

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Meetings ({project.meetings.length})
          </h3>
          {perms.canManageMeetings && (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Schedule
            </button>
          )}
        </div>

        {showCreate && perms.canManageMeetings && (
          <form onSubmit={handleCreate} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
            <label htmlFor={mTitleId} className="sr-only">Meeting title</label>
            <input
              id={mTitleId}
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Meeting title..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Meeting date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <select
                aria-label="Meeting status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'Upcoming' | 'Recorded')}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="Upcoming">Upcoming</option>
                <option value="Recorded">Recorded</option>
              </select>
            </div>
            <input
              type="number"
              min={5}
              max={240}
              aria-label="Duration minutes"
              value={newMinutes}
              onChange={(e) => setNewMinutes(e.target.value)}
              placeholder="Duration (mins)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <textarea
              aria-label="Agenda or notes"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              rows={2}
              placeholder="Agenda / notes..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => setShowCreate(false)} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-semibold">
                Save
              </button>
            </div>
          </form>
        )}

        {project.meetings.length === 0 ? (
          <div className="text-xs text-slate-400 py-8 text-center">No meetings scheduled for this project.</div>
        ) : (
          project.meetings.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setSelectedId(m.id);
                setPlaying(false);
                setElapsedSec(0);
              }}
              className={`w-full text-left p-3 rounded-xl border transition-colors ${
                activeMeeting?.id === m.id
                  ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40'
                  : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold truncate">{m.title}</span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                    m.status === 'Recorded'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                  }`}
                >
                  {m.status}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {formatDateShort(m.date, true)} • {m.duration}
              </div>
            </button>
          ))
        )}
      </div>

      <div className="lg:col-span-8 space-y-5">
        {activeMeeting ? (
          <>
            {/* Recorded Player OR Upcoming Session Banner (no fake player on Upcoming meetings!) */}
            {activeMeeting.status === 'Recorded' ? (
              <div className="bg-slate-900 text-white rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-indigo-400 font-semibold">
                      Recorded Session • {formatDateShort(activeMeeting.date, true)}
                    </div>
                    <h3 className="text-base font-bold mt-0.5">{activeMeeting.title}</h3>
                    <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                      <Users className="w-3 h-3" aria-hidden="true" />
                      Host: {userMap.get(activeMeeting.hostId)?.name || 'Unknown'} •{' '}
                      {activeMeeting.attendees.map((id) => userMap.get(id)?.name?.split(' ')[0]).filter(Boolean).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Playback speed ${speed}x`}
                    onClick={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono"
                  >
                    {speed}x
                  </button>
                </div>

                {/* Accessible Timeline Scrubber */}
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={playing ? 'Pause playback' : 'Play recording'}
                    onClick={() => setPlaying((p) => !p)}
                    className="w-10 h-10 rounded-full bg-indigo-500 hover:bg-indigo-400 flex items-center justify-center shrink-0"
                  >
                    {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                  </button>
                  <div className="flex-1 space-y-1">
                    <div
                      role="slider"
                      tabIndex={0}
                      aria-label="Recording playback timeline"
                      aria-valuemin={0}
                      aria-valuemax={durationSec}
                      aria-valuenow={elapsedSec}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowRight') setElapsedSec((s) => Math.min(durationSec, s + 15));
                        if (e.key === 'ArrowLeft') setElapsedSec((s) => Math.max(0, s - 15));
                      }}
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        seekToPct(((e.clientX - rect.left) / rect.width) * 100);
                      }}
                      className="h-10 flex items-end gap-1 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400 rounded"
                    >
                      {Array.from({ length: 48 }).map((_, idx) => {
                        const barPct = (idx / 48) * 100;
                        const seed = (activeMeeting.id.charCodeAt(activeMeeting.id.length - 1) || 7) * 13;
                        const h = 22 + (((idx + seed) * 17) % 72);
                        return (
                          <div
                            key={idx}
                            className={`flex-1 rounded-full transition-colors ${
                              barPct <= progressPct ? 'bg-indigo-400' : 'bg-white/20'
                            }`}
                            style={{ height: `${h}%` }}
                          />
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400">
                      <span>{formatDurationMMSS(elapsedSec)}</span>
                      <span>{formatDurationMMSS(durationSec)}</span>
                    </div>
                  </div>
                </div>

                {activeMeeting.chapters.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                    {activeMeeting.chapters.map((ch) => (
                      <button
                        key={`${ch.time}-${ch.label}`}
                        type="button"
                        onClick={() => seekToPct(ch.pct)}
                        className="text-[11px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-indigo-500/40 transition-colors"
                      >
                        <span className="font-mono text-indigo-300 mr-1.5">{ch.time}</span>
                        {ch.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  <Calendar className="w-4 h-4" aria-hidden="true" />
                  Upcoming Session • {formatDateShort(activeMeeting.date, true)} ({activeMeeting.duration})
                </div>
                <h3 className="text-base font-bold">{activeMeeting.title}</h3>
                <div className="text-xs text-slate-500">
                  Host: {userMap.get(activeMeeting.hostId)?.name || 'Unknown'} • Attendees:{' '}
                  {activeMeeting.attendees.map((id) => userMap.get(id)?.name).filter(Boolean).join(', ')}
                </div>
              </div>
            )}

            {/* Action Items */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-bold">Action Items ({activeMeeting.actionItems.length})</h4>
              {activeMeeting.actionItems.length === 0 ? (
                <div className="text-xs text-slate-400">No action items captured yet.</div>
              ) : (
                activeMeeting.actionItems.map((ai) => {
                  const owner = userMap.get(ai.assigneeId);
                  return (
                    <div
                      key={ai.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium">{ai.text}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">Owner: {owner?.name || 'Unassigned'}</div>
                      </div>
                      {ai.converted ? (
                        ai.convertedTaskId ? (
                          <button
                            type="button"
                            onClick={() => onOpenTask(ai.convertedTaskId!)}
                            className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Open Task <ExternalLink className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold shrink-0">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Converted
                          </span>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={!perms.canConvertActionItems}
                          onClick={() => onConvertActionItem(activeMeeting.id, ai)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-semibold shrink-0"
                        >
                          Convert to Task
                        </button>
                      )}
                    </div>
                  );
                })
              )}

              {perms.canConvertActionItems && (
                <form onSubmit={handleAddActionItem} className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    aria-label="New action item"
                    value={aiText}
                    onChange={(e) => setAiText(e.target.value)}
                    placeholder="Capture new action item..."
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <select
                    aria-label="Action item owner"
                    value={aiAssignee}
                    onChange={(e) => setAiAssignee(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    {assignable.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold">
                    Add
                  </button>
                </form>
              )}
            </div>

            {/* Transcript / Notes */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <h4 className="text-sm font-bold mb-2">
                {activeMeeting.status === 'Recorded' ? 'Meeting Transcript' : 'Session Agenda & Notes'}
              </h4>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeMeeting.transcript}
              </pre>
            </div>
          </>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
            <Video className="w-8 h-8 mx-auto mb-2 opacity-40" aria-hidden="true" />
            Select or schedule a meeting.
          </div>
        )}
      </div>
    </div>
  );
}
