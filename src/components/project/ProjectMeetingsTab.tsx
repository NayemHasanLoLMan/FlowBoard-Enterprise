import React, { useId, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Plus,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type { ActionItem, Permissions, Project, User } from '../../types';
import { formatDateShort, relDate } from '../../utils/dates';
import { EmptyState, PageHeader } from '../common/UIPrimitives';

interface ProjectMeetingsTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  focusedId?: string | null;
  onCreateMeeting: (payload: {
    title: string;
    date: string;
    startTime: string;
    timezone: string;
    durationSec: number;
    meetingUrl?: string;
    agenda?: string;
    status: 'Recorded' | 'Upcoming';
    attendees: string[];
    transcript: string;
  }) => Promise<void>;
  onDeleteMeeting: (meetingId: string) => void;
  onUploadRecording: (meetingId: string, file: File) => Promise<void>;
  onAddActionItem: (meetingId: string, text: string, assigneeId: string, linkedRequirementId?: string) => Promise<void>;
  onConvertActionItem: (meetingId: string, item: ActionItem) => void;
  onOpenTask: (taskId: string) => void;
}

export function ProjectMeetingsTab({
  project,
  users,
  perms,
  focusedId,
  onCreateMeeting,
  onDeleteMeeting,
  onUploadRecording,
  onAddActionItem,
  onConvertActionItem,
  onOpenTask,
}: ProjectMeetingsTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    focusedId && focusedId !== '__new__' ? focusedId : project.meetings[0]?.id || null
  );
  const [playbackRate, setPlaybackRate] = useState(1);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const [showCreate, setShowCreate] = useState(focusedId === '__new__' && perms.canManageMeetings);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => relDate(1));
  const [newTime, setNewTime] = useState('14:00');
  const [newTz, setNewTz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [newMinutes, setNewMinutes] = useState('30');
  const [newUrl, setNewUrl] = useState('');
  const [newAgenda, setNewAgenda] = useState('');
  const [selectedAttendees, setSelectedAttendees] = useState<string[]>(() =>
    users.slice(0, 2).map((u) => u.id)
  );

  const [aiText, setAiText] = useState('');
  const [aiAssignee, setAiAssignee] = useState(users.find((u) => u.role !== 'viewer')?.id || users[0]?.id || '');
  const [aiReqId, setAiReqId] = useState('');

  const mTitleId = useId();
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const reqMap = useMemo(() => new Map((project.requirements || []).map((r) => [r.id, r])), [project.requirements]);
  const assignable = useMemo(() => users.filter((u) => u.role !== 'viewer'), [users]);

  const activeMeeting = project.meetings.find((m) => m.id === selectedId) || project.meetings[0];

  const handleSpeedChange = () => {
    const next = playbackRate === 1 ? 1.25 : playbackRate === 1.25 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(next);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = next;
    }
  };

  const seekChapter = (seconds: number) => {
    if (mediaRef.current) {
      mediaRef.current.currentTime = seconds;
      void mediaRef.current.play();
    }
  };

  const toggleAttendee = (uid: string) => {
    setSelectedAttendees((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateMeeting({
      title: newTitle.trim(),
      date: newDate,
      startTime: newTime,
      timezone: newTz.trim() || 'UTC',
      durationSec: Math.max(60, (parseInt(newMinutes, 10) || 30) * 60),
      meetingUrl: newUrl.trim() || undefined,
      agenda: newAgenda.trim() || undefined,
      status: 'Upcoming',
      attendees: selectedAttendees,
      transcript: newAgenda.trim() || 'Meeting agenda & notes.',
    });
    setNewTitle('');
    setNewUrl('');
    setNewAgenda('');
    setShowCreate(false);
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeMeeting) return;
    setUploadingMedia(true);
    try {
      await onUploadRecording(activeMeeting.id, file);
    } finally {
      setUploadingMedia(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const handleAddActionItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMeeting || !aiText.trim()) return;
    await onAddActionItem(activeMeeting.id, aiText.trim(), aiAssignee, aiReqId || undefined);
    setAiText('');
    setAiReqId('');
  };

  const isVideo = Boolean(activeMeeting?.mediaMimeType?.startsWith('video/'));

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Ceremonies & recordings`}
        title={`Meetings (${project.meetings.length})`}
        subtitle="Schedule reviews, attach audio/video recordings, export .ics invites, and convert action items to tasks"
        actions={
          perms.canManageMeetings ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-medium transition-[background-color,transform]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Schedule meeting
            </button>
          ) : undefined
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left List & Scheduler */}
      <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-slate-400">
            Session log ({project.meetings.length})
          </h3>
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
              <input
                type="time"
                aria-label="Start time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Timezone"
                value={newTz}
                onChange={(e) => setNewTz(e.target.value)}
                placeholder="UTC"
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="number"
                min={5}
                max={240}
                aria-label="Duration minutes"
                value={newMinutes}
                onChange={(e) => setNewMinutes(e.target.value)}
                placeholder="Mins"
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <input
              type="url"
              aria-label="Meeting join URL"
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://meet.google.com/... or Zoom URL"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div>
              <div className="text-[11px] font-semibold text-slate-500 mb-1">Select Attendees</div>
              <div className="flex flex-wrap gap-1.5">
                {users.map((u) => {
                  const active = selectedAttendees.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => toggleAttendee(u.id)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {u.name.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>
            <textarea
              aria-label="Agenda"
              value={newAgenda}
              onChange={(e) => setNewAgenda(e.target.value)}
              rows={2}
              placeholder="Agenda & pre-read links..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => setShowCreate(false)} className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                Cancel
              </button>
              <button type="submit" className="px-3 py-1 rounded-lg bg-indigo-600 text-white font-semibold">
                Schedule &amp; Notify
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
              onClick={() => setSelectedId(m.id)}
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
                    m.audioUrl
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : m.status === 'Upcoming'
                      ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {m.audioUrl ? 'Media Ready' : m.status}
                </span>
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                {formatDateShort(m.date, true)} • {m.startTime || '14:00'} {m.timezone || 'UTC'} ({m.duration})
              </div>
            </button>
          ))
        )}
      </div>

      {/* Right Detail Pane */}
      <div className="lg:col-span-8 space-y-5">
        {activeMeeting ? (
          <>
            {/* Meeting Header + Real Media Player / Upload Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatDateShort(activeMeeting.date, true)} • {activeMeeting.startTime || '14:00'}{' '}
                    {activeMeeting.timezone || 'UTC'} ({activeMeeting.duration})
                  </div>
                  <h3 className="text-base font-bold mt-1">{activeMeeting.title}</h3>
                  <div className="text-xs text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    Host: {userMap.get(activeMeeting.hostId)?.name || 'Unknown'} • Attendees:{' '}
                    {activeMeeting.attendees.map((id) => userMap.get(id)?.name?.split(' ')[0]).filter(Boolean).join(', ')}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeMeeting.meetingUrl && (
                    <a
                      href={activeMeeting.meetingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      Join Room <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <a
                    href={`/api/v1/projects/${encodeURIComponent(project.id)}/meetings/${encodeURIComponent(activeMeeting.id)}/ics`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> .ics Invite
                  </a>
                  {perms.canManageMeetings && (
                    <button
                      type="button"
                      onClick={() => onDeleteMeeting(activeMeeting.id)}
                      aria-label={`Delete meeting ${activeMeeting.title}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Real HTML5 Audio / Video Recording Player (ZERO fake timer!) */}
              {activeMeeting.audioUrl ? (
                <div className="p-4 rounded-xl bg-slate-900 text-white space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-400">Recorded Media Attached</span>
                    <button
                      type="button"
                      onClick={handleSpeedChange}
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 font-mono text-[11px]"
                    >
                      Speed: {playbackRate}x
                    </button>
                  </div>
                  {isVideo ? (
                    <video
                      ref={(el) => {
                        mediaRef.current = el;
                      }}
                      src={activeMeeting.audioUrl}
                      controls
                      className="w-full max-h-80 rounded-lg bg-black"
                    />
                  ) : (
                    <audio
                      ref={(el) => {
                        mediaRef.current = el;
                      }}
                      src={activeMeeting.audioUrl}
                      controls
                      className="w-full"
                    />
                  )}
                  {activeMeeting.chapters.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                      {activeMeeting.chapters.map((ch) => (
                        <button
                          key={`${ch.time}-${ch.label}`}
                          type="button"
                          onClick={() => seekChapter(ch.seconds)}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-indigo-500/40"
                        >
                          <span className="font-mono text-indigo-300 mr-1.5">{ch.time}</span>
                          {ch.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-slate-500">
                    No audio or video recording uploaded for this session yet.
                  </div>
                  {perms.canManageMeetings && (
                    <>
                      <input
                        ref={uploadInputRef}
                        type="file"
                        accept="audio/*,video/*"
                        onChange={handleMediaUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingMedia}
                        onClick={() => uploadInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingMedia ? 'Uploading...' : 'Upload Audio / Video'}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Action Items (with Requirement Link + Task Conversion) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-bold">Action Items ({activeMeeting.actionItems.length})</h4>
              {activeMeeting.actionItems.length === 0 ? (
                <div className="text-xs text-slate-400">No action items captured yet.</div>
              ) : (
                activeMeeting.actionItems.map((ai) => {
                  const owner = userMap.get(ai.assigneeId);
                  const linkedReq = ai.linkedRequirementId ? reqMap.get(ai.linkedRequirementId) : undefined;
                  return (
                    <div
                      key={ai.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium flex items-center gap-2 flex-wrap">
                          <span>{ai.text}</span>
                          {linkedReq && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                              {linkedReq.key}
                            </span>
                          )}
                        </div>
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
                    placeholder="Capture action item..."
                    className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <select
                    aria-label="Action item owner"
                    value={aiAssignee}
                    onChange={(e) => setAiAssignee(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    {assignable.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                  <select
                    aria-label="Link requirement"
                    value={aiReqId}
                    onChange={(e) => setAiReqId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="">Link REQ (optional)</option>
                    {(project.requirements || []).map((r) => (
                      <option key={r.id} value={r.id}>{r.key}</option>
                    ))}
                  </select>
                  <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold">
                    Add
                  </button>
                </form>
              )}
            </div>

            {/* Agenda & Transcript */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              {activeMeeting.agenda && (
                <div>
                  <h4 className="text-xs font-medium text-slate-400 mb-1">Agenda</h4>
                  <p className="text-xs text-slate-700 dark:text-slate-300">{activeMeeting.agenda}</p>
                </div>
              )}
              <div>
                <h4 className="text-sm font-bold mb-1.5">Notes &amp; Transcript</h4>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeMeeting.transcript}
                </pre>
              </div>
            </div>
          </>
        ) : (
          <EmptyState
            illustration="meetings"
            title="Select or schedule a meeting"
            description="Review agendas, upload recordings with chapter markers, and turn meeting action items directly into tasks."
          />
        )}
      </div>
      </div>
    </div>
  );
}
