import { useEffect, useState } from 'react';
import { CheckCircle2, Pause, Play } from 'lucide-react';
import type { ActionItem, Permissions, Project } from '../../types';
import { formatDateShort } from '../../utils/dates';

interface ProjectMeetingsTabProps {
  project: Project;
  perms: Permissions;
  onConvertActionItem: (meetingId: string, item: ActionItem) => void;
}

export function ProjectMeetingsTab({ project, perms, onConvertActionItem }: ProjectMeetingsTabProps) {
  const [selectedId, setSelectedId] = useState<string | null>(project.meetings[0]?.id || null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(28);
  const [speed, setSpeed] = useState(1);

  const activeMeeting = project.meetings.find((m) => m.id === selectedId) || project.meetings[0];

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setProgress((p) => (p >= 100 ? 0 : p + 1)), 500 / speed);
    return () => clearInterval(t);
  }, [playing, speed]);

  if (!activeMeeting) {
    return <div className="p-12 text-center text-xs text-slate-400">No meetings recorded for this project yet.</div>;
  }

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="space-y-2.5">
        {project.meetings.map((m) => (
          <button
            key={m.id}
            onClick={() => {
              setSelectedId(m.id);
              setPlaying(false);
              setProgress(0);
            }}
            className={`w-full text-left p-4 rounded-2xl border transition-all ${
              activeMeeting.id === m.id
                ? 'bg-white dark:bg-slate-900 border-indigo-500 shadow-sm'
                : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  m.status === 'Recorded'
                    ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'bg-amber-50 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                {m.status}
              </span>
              <span className="text-[11px] text-slate-400">{formatDateShort(m.date)}</span>
            </div>
            <h4 className="text-sm font-bold">{m.title}</h4>
            <p className="text-xs text-slate-400 mt-1">
              Duration: {m.duration} • {m.attendees.length} attendees
            </p>
          </button>
        ))}
      </div>

      <div className="lg:col-span-2 space-y-5">
        <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold">{activeMeeting.title}</h3>
              <p className="text-xs text-slate-400">
                Recorded {formatDateShort(activeMeeting.date)} • {activeMeeting.duration}
              </p>
            </div>
            <button
              onClick={() => setSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1))}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono font-bold"
            >
              {speed}x
            </button>
          </div>

          <div
            className="h-14 flex items-center gap-1 mb-4 cursor-pointer"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              setProgress(Math.round(((e.clientX - rect.left) / rect.width) * 100));
            }}
          >
            {Array.from({ length: 48 }).map((_, idx) => {
              const barPct = (idx / 48) * 100;
              const h = 25 + ((idx * 17) % 70);
              return (
                <div
                  key={idx}
                  style={{ height: `${h}%` }}
                  className={`flex-1 rounded-full transition-colors ${barPct <= progress ? 'bg-indigo-400' : 'bg-slate-700'}`}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold"
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {playing ? 'Pause' : 'Play Recording'}
            </button>
            <div className="flex flex-wrap gap-1.5">
              {activeMeeting.chapters.map((ch, idx) => (
                <button
                  key={idx}
                  onClick={() => setProgress(ch.pct)}
                  className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px]"
                >
                  <span className="font-mono text-indigo-300 mr-1">{ch.time}</span>
                  {ch.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              Meeting Minutes / Transcript
            </h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {activeMeeting.transcript}
            </p>
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Action Items</h4>
            <div className="space-y-2">
              {activeMeeting.actionItems.map((ai) => (
                <div
                  key={ai.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3"
                >
                  <span className="text-xs font-medium">{ai.text}</span>
                  {ai.converted ? (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" /> On Board
                    </span>
                  ) : (
                    <button
                      disabled={!perms.canConvertActionItems}
                      onClick={() => onConvertActionItem(activeMeeting.id, ai)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-semibold shrink-0"
                    >
                      Convert to Kanban Task
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
