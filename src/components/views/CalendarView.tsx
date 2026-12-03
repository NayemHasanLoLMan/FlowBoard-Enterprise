import { useEffect, useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import type { Project, ProjectTabId, User } from '../../types';
import { relDate } from '../../utils/dates';

interface CalendarEvent {
  id: string;
  date: string;
  layer: 'tasks' | 'sprints' | 'milestones' | 'meetings' | 'pto';
  label: string;
  sub: string;
  colorClass: string;
  onClick?: () => void;
}

interface CalendarViewProps {
  projects: Project[];
  users: User[];
  onOpenTask: (projectId: string, taskId: string) => void;
  onNavigateProjectTab: (projectId: string, tab: ProjectTabId, entityId?: string) => void;
}

function fmtYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function CalendarView({ projects, users, onOpenTask, onNavigateProjectTab }: CalendarViewProps) {
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [anchorDate, setAnchorDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [layers, setLayers] = useState({
    tasks: true,
    sprints: true,
    milestones: true,
    meetings: true,
    pto: true,
  });

  // Refresh todayStr automatically if the tab stays open past local midnight
  const [todayStr, setTodayStr] = useState(() => relDate(0));
  useEffect(() => {
    const id = setInterval(() => {
      const next = relDate(0);
      setTodayStr((prev) => (prev === next ? prev : next));
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const visibleProjects = useMemo(
    () => (projectFilter === 'all' ? projects : projects.filter((p) => p.id === projectFilter)),
    [projects, projectFilter]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const push = (ev: CalendarEvent) => {
      if (!ev.date) return;
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    };

    for (const p of visibleProjects) {
      if (layers.tasks) {
        for (const t of p.tasks) {
          if (!t.dueDate) continue;
          push({
            id: `t-${t.id}`,
            date: t.dueDate,
            layer: 'tasks',
            label: `${t.key}: ${t.title}`,
            sub: p.name,
            colorClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
            onClick: () => onOpenTask(p.id, t.id),
          });
        }
      }
      if (layers.sprints) {
        for (const s of p.sprints) {
          push({
            id: `sp-start-${s.id}`,
            date: s.startDate,
            layer: 'sprints',
            label: `▶ ${s.name} starts (${p.key})`,
            sub: p.name,
            colorClass: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
            onClick: () => onNavigateProjectTab(p.id, 'sprints', s.id),
          });
          push({
            id: `sp-end-${s.id}`,
            date: s.endDate,
            layer: 'sprints',
            label: `■ ${s.name} ends (${p.key})`,
            sub: p.name,
            colorClass: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
            onClick: () => onNavigateProjectTab(p.id, 'sprints', s.id),
          });
        }
      }
      if (layers.milestones) {
        for (const m of p.milestones) {
          push({
            id: `ms-${m.id}`,
            date: m.dueDate,
            layer: 'milestones',
            label: `◆ ${m.title}`,
            sub: p.name,
            colorClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
            onClick: () => onNavigateProjectTab(p.id, 'overview'),
          });
        }
      }
      if (layers.meetings) {
        for (const mt of p.meetings) {
          push({
            id: `mt-${mt.id}`,
            date: mt.date,
            layer: 'meetings',
            label: `📹 ${mt.startTime || ''} ${mt.title}`,
            sub: p.name,
            colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
            onClick: () => onNavigateProjectTab(p.id, 'meetings', mt.id),
          });
        }
      }
    }

    if (layers.pto) {
      for (const u of users) {
        for (const d of u.ptoDates || []) {
          push({
            id: `pto-${u.id}-${d}`,
            date: d,
            layer: 'pto',
            label: `🌴 PTO: ${u.name}`,
            sub: 'Out of office',
            colorClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
          });
        }
      }
    }

    return map;
  }, [visibleProjects, users, layers, onOpenTask, onNavigateProjectTab]);

  // Align weeks to Monday–Sunday (matching getWeekBounds in src/utils/dates.ts)
  const gridDays = useMemo(() => {
    const days: { date: Date; ymd: string; inMonth: boolean }[] = [];
    if (viewMode === 'month') {
      const first = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
      const startDow = (first.getDay() + 6) % 7; // 0=Mon..6=Sun
      const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - startDow);
      for (let i = 0; i < 42; i++) {
        const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
        days.push({ date: d, ymd: fmtYMD(d), inMonth: d.getMonth() === anchorDate.getMonth() });
      }
    } else {
      const dow = (anchorDate.getDay() + 6) % 7; // 0=Mon..6=Sun
      const weekStart = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate() - dow);
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
        days.push({ date: d, ymd: fmtYMD(d), inMonth: true });
      }
    }
    return days;
  }, [anchorDate, viewMode]);

  const stepCalendar = (dir: -1 | 1) => {
    setAnchorDate((prev) =>
      viewMode === 'month'
        ? new Date(prev.getFullYear(), prev.getMonth() + dir, 1)
        : new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + dir * 7)
    );
  };

  const title = anchorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CalendarIcon className="w-5 h-5 text-indigo-500" aria-hidden="true" />
          <h2 className="text-base font-bold">{title}</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => stepCalendar(-1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(new Date())}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => stepCalendar(1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter calendar by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.key} — {p.name}</option>
            ))}
          </select>
          <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 font-semibold ${viewMode === 'month' ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1.5 font-semibold ${viewMode === 'week' ? 'bg-indigo-600 text-white' : 'text-slate-500'}`}
            >
              Week
            </button>
          </div>
          <a
            href="/api/v1/calendar.ics"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" /> Export .ics
          </a>
        </div>
      </div>

      {/* Layer Toggles */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            ['tasks', 'Tasks (Due)'],
            ['sprints', 'Sprints'],
            ['milestones', 'Milestones'],
            ['meetings', 'Meetings'],
            ['pto', 'Team PTO'],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border cursor-pointer select-none ${
              layers[key]
                ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300 font-semibold'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
            }`}
          >
            <input
              type="checkbox"
              checked={layers[key]}
              onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
              className="rounded accent-indigo-600"
            />
            {label}
          </label>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold uppercase text-slate-500">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="px-3 py-2 text-center">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
          {gridDays.map((cell) => {
            const evs = eventsByDate.get(cell.ymd) || [];
            const isToday = cell.ymd === todayStr;
            return (
              <div
                key={cell.ymd}
                className={`${viewMode === 'week' ? 'min-h-[260px]' : 'min-h-[116px]'} p-1.5 space-y-1 ${
                  !cell.inMonth ? 'bg-slate-50/70 dark:bg-slate-950/50 opacity-50' : ''
                }`}
              >
                <div className="flex items-center justify-between px-1">
                  <span
                    className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${
                      isToday ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>
                  {evs.length > 0 && <span className="text-[10px] text-slate-400">{evs.length}</span>}
                </div>
                <div className="space-y-1">
                  {evs.slice(0, viewMode === 'week' ? 12 : 3).map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      disabled={!ev.onClick}
                      onClick={ev.onClick}
                      title={`${ev.label} (${ev.sub})`}
                      className={`w-full text-left px-1.5 py-0.5 rounded border text-[10px] font-medium truncate block ${ev.colorClass} ${
                        ev.onClick ? 'hover:brightness-95 cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      {ev.label}
                    </button>
                  ))}
                  {viewMode === 'month' && evs.length > 3 && (
                    <div className="text-[10px] text-slate-400 px-1">+{evs.length - 3} more</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
