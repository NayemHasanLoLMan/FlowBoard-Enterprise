import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Menu, Plus, Search, SlidersHorizontal, Wifi, WifiOff } from 'lucide-react';
import { HEALTH_META, ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { api } from '../../services/api';
import type { NotificationPreferences } from '../../types';
import { formatRelativeTime } from '../../utils/dates';

interface TopbarProps {
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onNewTask: () => void;
}

export function Topbar({ onOpenMobileMenu, onOpenCommandPalette, onNewTask }: TopbarProps) {
  const {
    data,
    wsConnected,
    currentUser,
    perms,
    navMode,
    activeProject,
    applyWorkspace,
    addToast,
    openTaskInProject,
    navigateToProjectTab,
  } = useWorkspace();

  const [notifOpen, setNotifOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setShowPrefs(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setShowPrefs(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [notifOpen]);

  if (!currentUser) return null;

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  const unreadCount = data.notifications.filter((n) => !n.read).length;

  const handleMarkAllRead = async () => {
    try {
      const res = await api.markAllNotificationsRead();
      applyWorkspace(res.workspace);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to mark notifications as read', 'error');
    }
  };

  const handleClickNotif = async (n: (typeof data.notifications)[number]) => {
    if (!n.read) {
      try {
        const res = await api.markNotificationRead(n.id);
        applyWorkspace(res.workspace);
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to update notification state', 'error');
      }
    }
    if (n.projectId && n.taskId) {
      openTaskInProject(n.projectId, n.taskId);
    } else if (n.projectId) {
      navigateToProjectTab(n.projectId, n.targetTab || 'overview', n.targetEntityId);
    }
    setNotifOpen(false);
  };

  const savePrefs = async (next: NotificationPreferences) => {
    try {
      const res = await api.updateNotificationPrefs(next);
      applyWorkspace(res.workspace);
      addToast('Notification preferences saved', 'success');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update preferences', 'error');
    }
  };

  const prefs = currentUser.notificationPrefs;

  return (
    <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
        >
          <Menu className="w-5 h-5" />
        </button>

        {navMode === 'today' && <h1 className="text-base font-bold truncate">Today Command Home</h1>}
        {navMode === 'calendar' && <h1 className="text-base font-bold truncate">Workspace Calendar</h1>}
        {navMode === 'portfolio' && <h1 className="text-base font-bold truncate">Executive Portfolio Dashboard</h1>}
        {navMode === 'mywork' && <h1 className="text-base font-bold truncate">My Work &amp; Weekly Timesheets</h1>}
        {navMode === 'team' && <h1 className="text-base font-bold truncate">Team, Sessions &amp; RBAC Matrix</h1>}
        {navMode === 'project' && activeProject && (
          <div className="flex items-center gap-2 min-w-0">
            <span className="hidden sm:inline text-xs text-slate-400">Projects /</span>
            <span
              className="w-5 h-5 rounded-[3px] text-white text-[9px] font-bold flex items-center justify-center shrink-0"
              style={{ backgroundColor: activeProject.color }}
              aria-hidden="true"
            >
              {activeProject.key.slice(0, 2)}
            </span>
            <h1 className="text-sm font-bold truncate">{activeProject.name}</h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-[3px] border ${
                HEALTH_META[activeProject.health].badge
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[activeProject.health].dot}`} aria-hidden="true" />
              {HEALTH_META[activeProject.health].label}
            </span>
          </div>
        )}
        {navMode === 'project' && !activeProject && (
          <h1 className="text-base font-bold truncate">No Accessible Projects</h1>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          title={wsConnected ? 'Real-time WebSocket connected' : 'Reconnecting to real-time sync...'}
          className={`hidden md:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg border ${
            wsConnected
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30'
              : 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
          }`}
        >
          {wsConnected ? <Wifi className="w-3 h-3" aria-hidden="true" /> : <WifiOff className="w-3 h-3" aria-hidden="true" />}
          <span>{wsConnected ? 'Live' : 'Syncing'}</span>
        </span>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open global command palette"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[3px] bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs text-slate-400 dark:text-slate-300 border border-slate-200 dark:border-slate-700 w-36 sm:w-56 justify-between"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Search issues...</span>
          </span>
          <kbd className="hidden sm:inline text-[10px] font-mono px-1 py-0.2 rounded-[3px] bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {isMac ? '⌘K' : 'Ctrl K'}
          </kbd>
        </button>

        {activeProject && perms.canEditTasks && (
          <button
            type="button"
            onClick={onNewTask}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create</span>
          </button>
        )}

        {/* Notification Center + Preferences */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((o) => !o)}
            aria-label={`Notifications (${unreadCount} unread)`}
            aria-expanded={notifOpen}
            className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <Bell className="w-4 h-4" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div
              role="dialog"
              aria-label="Notifications"
              className="absolute right-0 mt-2 w-88 max-w-[92vw] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs font-bold">{showPrefs ? 'Notification Settings' : 'Notifications'}</span>
                <div className="flex items-center gap-2">
                  {!showPrefs && unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <CheckCheck className="w-3.5 h-3.5" /> Read all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPrefs((s) => !s)}
                    aria-label="Toggle notification preferences"
                    className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {showPrefs && prefs ? (
                <div className="p-4 space-y-3 text-xs">
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Channels</div>
                    {(
                      [
                        ['inApp', 'In-app bell alerts'],
                        ['email', 'Email notifications (requires provider env)'],
                        ['browserPush', 'Browser push alerts'],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="flex items-center justify-between cursor-pointer">
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={prefs[k]}
                          onChange={(e) => void savePrefs({ ...prefs, [k]: e.target.checked })}
                          className="rounded accent-indigo-600"
                        />
                      </label>
                    ))}
                    <div className="flex items-center justify-between pt-1">
                      <span>Daily digest hour (UTC)</span>
                      <select
                        aria-label="Daily digest hour"
                        value={prefs.digestHour}
                        onChange={(e) => void savePrefs({ ...prefs, digestHour: Number(e.target.value) })}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        {Array.from({ length: 24 }).map((_, h) => (
                          <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Event Reminders</div>
                    {(
                      [
                        ['assignment', 'Task assigned to you'],
                        ['mention', '@mentions in comments'],
                        ['dueSoon', 'Due in 24h & overdue reminders'],
                        ['sprint', 'Sprint starting / ending'],
                        ['meeting', 'Meeting invites & reminders'],
                        ['approval', 'Expense approvals'],
                        ['requirement', 'Requirement sign-offs'],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="flex items-center justify-between cursor-pointer">
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={prefs.events[k]}
                          onChange={(e) =>
                            void savePrefs({ ...prefs, events: { ...prefs.events, [k]: e.target.checked } })
                          }
                          className="rounded accent-indigo-600"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {data.notifications.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">You&apos;re all caught up.</div>
                  ) : (
                    data.notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => void handleClickNotif(n)}
                        className={`w-full text-left p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                          !n.read ? 'bg-indigo-50/40 dark:bg-indigo-500/5' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</span>
                          {!n.read && <span className="w-2 h-2 rounded-full bg-indigo-500 mt-1 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.body}</p>
                        <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-2">
                          <span>{formatRelativeTime(n.createdAt)}</span>
                          {n.targetTab && (
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 capitalize">
                              → {n.targetTab}
                            </span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <span className={`hidden md:inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-[3px] border ${ROLES[currentUser.role].badge}`}>
          {ROLES[currentUser.role].label}
        </span>
      </div>
    </header>
  );
}
