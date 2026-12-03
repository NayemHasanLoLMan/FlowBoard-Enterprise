import { Flag } from 'lucide-react';
import type { Project, User } from '../../types';
import { formatDateShort, relDate } from '../../utils/dates';

interface ProjectTimelineTabProps {
  project: Project;
  users: User[];
  onOpenTask: (taskId: string) => void;
}

export function ProjectTimelineTab({ project, users, onOpenTask }: ProjectTimelineTabProps) {
  const daysRange = 30;
  const startBase = new Date();
  startBase.setDate(startBase.getDate() - 10);

  const getOffsetPct = (dateStr?: string): number => {
    if (!dateStr) return 30;
    const d = new Date(dateStr);
    const diff = (d.getTime() - startBase.getTime()) / (1000 * 60 * 60 * 24);
    return Math.max(0, Math.min(96, (diff / daysRange) * 100));
  };

  const todayPct = getOffsetPct(relDate(0));
  const axisTicks = [-10, -5, 0, 5, 10, 15, 20].map((offset) => ({
    label: offset === 0 ? 'Today' : formatDateShort(relDate(offset)),
    pct: getOffsetPct(relDate(offset)),
    isToday: offset === 0,
  }));

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold">Interactive Project Timeline (30-Day Window)</h2>
          <span className="text-xs text-slate-400">Click any task bar to inspect details</span>
        </div>

        <div className="p-6 space-y-4 overflow-x-auto">
          <div className="flex items-center gap-4 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="w-52 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Item
            </div>
            <div className="flex-1 h-5 relative min-w-[420px]">
              {axisTicks.map((tick) => (
                <span
                  key={tick.label}
                  style={{ left: `${tick.pct}%` }}
                  className={`absolute -translate-x-1/2 text-[10px] font-mono ${
                    tick.isToday ? 'text-indigo-600 dark:text-indigo-400 font-bold' : 'text-slate-400'
                  }`}
                >
                  {tick.label}
                </span>
              ))}
            </div>
          </div>

          {project.milestones.map((m) => {
            const left = getOffsetPct(m.dueDate);
            return (
              <div key={m.id} className="flex items-center gap-4">
                <div className="w-52 shrink-0 text-xs font-semibold truncate flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                  <Flag className="w-3.5 h-3.5 shrink-0" /> {m.title}
                </div>
                <div className="flex-1 h-7 bg-slate-50 dark:bg-slate-800/40 rounded-lg relative min-w-[420px]">
                  <div style={{ left: `${todayPct}%` }} className="absolute inset-y-0 w-px bg-indigo-400/50" />
                  <div
                    style={{ left: `${left}%` }}
                    title={`Milestone: ${m.dueDate}`}
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rotate-45 bg-amber-500 border-2 border-white dark:border-slate-900 shadow-xs"
                  />
                </div>
              </div>
            );
          })}

          {project.tasks.map((t) => {
            const left = getOffsetPct(t.startDate || relDate(-2));
            const right = getOffsetPct(t.dueDate || relDate(4));
            const width = Math.max(8, right - left);
            const u = users.find((x) => x.id === t.assigneeId) || users[0];
            return (
              <div key={t.id} className="flex items-center gap-4">
                <div className="w-52 shrink-0 text-xs truncate">
                  <span className="font-mono text-slate-400 mr-1.5">{t.key}</span>
                  <span className="font-medium">{t.title}</span>
                </div>
                <div className="flex-1 h-8 bg-slate-50 dark:bg-slate-800/40 rounded-lg relative min-w-[420px]">
                  <div style={{ left: `${todayPct}%` }} className="absolute inset-y-0 w-px bg-indigo-400/50" />
                  <button
                    onClick={() => onOpenTask(t.id)}
                    style={{ left: `${left}%`, width: `${width}%`, backgroundColor: project.color }}
                    className="absolute top-1 bottom-1 rounded-lg px-2 flex items-center justify-between text-[10px] font-semibold text-white shadow-xs hover:brightness-110 transition-all overflow-hidden"
                  >
                    <span className="truncate">{t.title}</span>
                    <span className="ml-1 opacity-80 shrink-0">{u.initials}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
