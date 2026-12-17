import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Clock, Menu, Plus, Rows3, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import { HEALTH_META, ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { api } from '../../services/api';
import type { NotificationPreferences } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { useLocale } from '../../utils/i18n';

const SNOOZE_STORAGE_KEY = 'flowboard_snoozed_notifs_v1';
const DENSITY_STORAGE_KEY = 'flowboard_density_v1';
export const SNOOZE_CHANGED_EVENT = 'flowboard:snooze-changed';

export function getSnoozeStorageKey(userId: string): string {
  return `${SNOOZE_STORAGE_KEY}_${userId}`;
}

export function readSnoozedMap(userId: string | null | undefined): Record<string, number> {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(getSnoozeStorageKey(userId));
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function readDensity(): 'comfortable' | 'compact' {
  try {
    return localStorage.getItem(DENSITY_STORAGE_KEY) === 'compact' ? 'compact' : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

interface TopbarProps {
  onOpenMobileMenu: () => void;
  onOpenCommandPalette: () => void;
  onNewTask: () => void;
  onOpenCopilot?: () => void;
  isBusy?: boolean;
}

export function Topbar({ onOpenMobileMenu, onOpenCommandPalette, onNewTask, onOpenCopilot, isBusy = false }: TopbarProps) {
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
  const [showSnoozed, setShowSnoozed] = useState(false);
  const currentUserId = currentUser?.id ?? null;
  const [snoozeOwnerId, setSnoozeOwnerId] = useState<string | null>(currentUserId);
  const [snoozedUntil, setSnoozedUntil] = useState<Record<string, number>>(() => readSnoozedMap(currentUserId));
  if (snoozeOwnerId !== currentUserId) {
    setSnoozeOwnerId(currentUserId);
    setSnoozedUntil(readSnoozedMap(currentUserId));
  }
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => readDensity());
  const { t } = useLocale();
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const futureExpiries = Object.values(snoozedUntil).filter((ts) => ts > nowTs);
    if (futureExpiries.length === 0) return;
    const earliest = Math.min(...futureExpiries);
    const delay = Math.min(2_147_483_000, Math.max(1000, earliest - nowTs + 250));
    const timer = setTimeout(() => {
      setNowTs(Date.now());
      window.dispatchEvent(new Event(SNOOZE_CHANGED_EVENT));
    }, delay);
    return () => clearTimeout(timer);
  }, [snoozedUntil, nowTs]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, density);
    } catch {
      // ignore storage quota errors
    }
  }, [density]);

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
  const isSnoozed = (id: string) => (snoozedUntil[id] || 0) > nowTs;
  const visibleNotifs = showSnoozed ? data.notifications : data.notifications.filter((n) => !isSnoozed(n.id));
  const snoozedCount = data.notifications.filter((n) => isSnoozed(n.id)).length;
  const unreadCount = data.notifications.filter((n) => !n.read && !isSnoozed(n.id)).length;

  const snoozeNotif = (id: string, hours: number) => {
    const now = Date.now();
    setNowTs(now);
    const next = { ...snoozedUntil, [id]: now + hours * 3_600_000 };
    setSnoozedUntil(next);
    try {
      localStorage.setItem(getSnoozeStorageKey(currentUser.id), JSON.stringify(next));
      window.dispatchEvent(new Event(SNOOZE_CHANGED_EVENT));
    } catch {
      // ignore
    }
    addToast(`Notification snoozed for ${hours}h`, 'info');
  };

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
    if (next.browserPush && !currentUser.notificationPrefs?.browserPush) {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        addToast('Browser notifications are not supported in this browser', 'error');
        return;
      }
      if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          addToast('Browser notification permission was denied', 'error');
          return;
        }
      } else if (Notification.permission === 'denied') {
        addToast('Enable notifications in browser site settings first', 'error');
        return;
      }
    }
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
    <header className="relative z-20 h-16 fb-glass border-b border-slate-200/80 dark:border-white/8 px-4 lg:px-7 flex items-center justify-between gap-3 shrink-0">
      {isBusy && (
        <div className="absolute bottom-0 inset-x-0 h-[2px] overflow-hidden pointer-events-none" aria-hidden="true">
          <div className="h-full w-1/2 bg-indigo-500 fb-topbar-loader" />
        </div>
      )}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
        >
          <Menu className="w-4 h-4" strokeWidth={1.5} />
        </button>

        {navMode === 'today' && <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{t('today')}</h1>}
        {navMode === 'calendar' && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{t('calendar')}</h1>
        )}
        {navMode === 'portfolio' && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{t('portfolio')}</h1>
        )}
        {navMode === 'mywork' && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{t('myWork')}</h1>
        )}
        {navMode === 'team' && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">
            {perms.canViewUsers ? t('teamAccess') : t('securityApi')}
          </h1>
        )}
        {navMode === 'superadmin' && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{t('platformAdmin')}</h1>
        )}
        {navMode === 'project' && activeProject && (
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="hidden sm:inline text-xs text-slate-400">Projects</span>
            <span className="hidden sm:inline text-xs text-slate-300 dark:text-slate-700">/</span>
            <span className="fb-ledger-stamp px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shrink-0">
              {activeProject.key}
            </span>
            <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">{activeProject.name}</h1>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 pl-1">
              <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[activeProject.health].dot}`} aria-hidden="true" />
              {HEALTH_META[activeProject.health].label}
            </span>
          </div>
        )}
        {navMode === 'project' && !activeProject && (
          <h1 className="text-[15px] font-medium text-slate-900 dark:text-slate-100 truncate">Projects</h1>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          title={wsConnected ? 'Real-time WebSocket connected' : 'Auto-sync polling every 15s + on focus'}
          className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-400 px-2"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-indigo-400'}`}
            aria-hidden="true"
          />
          <span className="font-mono text-xs">{wsConnected ? 'Live' : 'Auto-sync'}</span>
        </span>

        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open global command palette"
          className="fb-btn-glass !h-10 !w-10 !p-0 sm:!w-56 sm:!px-3.5 !text-xs sm:!justify-between text-slate-500 dark:text-slate-300"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <span className="hidden sm:inline truncate">Search</span>
          </span>
          <kbd className="fb-keycap hidden sm:inline-flex">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>

        {activeProject && perms.canEditTasks && onOpenCopilot && (
          <button
            type="button"
            onClick={onOpenCopilot}
            title="Open AI Delivery Copilot"
            aria-label="Open AI Delivery Copilot"
            className="fb-btn-glass !h-10 !px-3 text-xs text-indigo-600 dark:text-indigo-400 font-semibold items-center gap-1.5 inline-flex"
          >
            <Sparkles className="w-3.5 h-3.5" strokeWidth={1.7} aria-hidden="true" />
            <span className="hidden lg:inline">Copilot</span>
          </button>
        )}

        {activeProject && perms.canEditTasks && (
          <button
            type="button"
            onClick={onNewTask}
            title="Create task (C)"
            className="fb-btn-primary !h-10 !px-4 !text-[13px]"
          >
            <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
            <span>Create</span>
            <kbd className="hidden md:inline-flex font-mono text-xs opacity-80 ml-0.5 px-1 rounded bg-white/15">C</kbd>
          </button>
        )}

        {/* Notification Center + Preferences */}
        <button
          type="button"
          onClick={() => setDensity((d) => (d === 'compact' ? 'comfortable' : 'compact'))}
          title={density === 'compact' ? 'Switch to comfortable spacing' : 'Switch to compact density'}
          aria-label={`Toggle layout density (currently ${density})`}
          aria-pressed={density === 'compact'}
          className="hidden sm:inline-flex fb-btn-glass !h-10 !px-2.5 text-xs text-slate-600 dark:text-slate-300 items-center gap-1.5"
        >
          <Rows3 className="w-3.5 h-3.5" strokeWidth={1.6} aria-hidden="true" />
          <span className="hidden xl:inline capitalize">{t(density)}</span>
        </button>

        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              setNowTs(Date.now());
              setNotifOpen((o) => !o);
            }}
            aria-label={`Notifications (${unreadCount} unread)`}
            aria-expanded={notifOpen}
            className="fb-btn-glass relative !h-10 !w-10 !p-0 text-slate-600 dark:text-slate-300"
          >
            <Bell className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-indigo-500 text-white font-mono text-xs font-medium tabular-nums flex items-center justify-center shadow-[0_0_12px_rgba(200,82,37,0.65)]">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div
              role="dialog"
              aria-label="Notifications"
              className="fb-popover-enter fb-glass absolute right-0 mt-2.5 w-92 max-w-[92vw] border border-slate-200/80 dark:border-white/12 rounded-2xl shadow-[0_24px_70px_rgba(0,0,0,0.45)] z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                  {showPrefs ? 'Notification preferences' : 'Notifications'}
                </span>
                <div className="flex items-center gap-2">
                  {!showPrefs && snoozedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowSnoozed((s) => !s)}
                      className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      {showSnoozed ? 'Hide snoozed' : `Snoozed (${snoozedCount})`}
                    </button>
                  )}
                  {!showPrefs && unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <CheckCheck className="w-3.5 h-3.5" strokeWidth={1.5} /> Mark all read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPrefs((s) => !s)}
                    aria-label="Toggle notification preferences"
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>

              {showPrefs && prefs ? (
                <div className="p-4 space-y-4 text-xs">
                  <div className="space-y-2.5">
                    <div className="text-xs font-medium text-slate-400">Channels</div>
                    {(
                      [
                        ['inApp', 'In-app bell alerts'],
                        ['email', 'Email notifications'],
                        ['browserPush', 'Browser push alerts'],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={prefs[k]}
                          onChange={(e) => void savePrefs({ ...prefs, [k]: e.target.checked })}
                          className="rounded accent-indigo-600"
                        />
                      </label>
                    ))}
                    <div className="flex items-center justify-between pt-1 text-slate-700 dark:text-slate-300">
                      <span>Daily digest hour (UTC)</span>
                      <select
                        aria-label="Daily digest hour"
                        value={prefs.digestHour}
                        onChange={(e) => void savePrefs({ ...prefs, digestHour: Number(e.target.value) })}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-xs tabular-nums"
                      >
                        {Array.from({ length: 24 }).map((_, h) => (
                          <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-slate-800">
                    <div className="text-xs font-medium text-slate-400">Event reminders</div>
                    {(
                      [
                        ['assignment', 'Task assigned to you'],
                        ['mention', '@mentions in comments'],
                        ['dueSoon', 'Due in 24h & overdue'],
                        ['sprint', 'Sprint starting or ending'],
                        ['meeting', 'Meeting invites & reminders'],
                        ['approval', 'Expense approvals'],
                        ['requirement', 'Requirement sign-offs'],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="flex items-center justify-between cursor-pointer text-slate-700 dark:text-slate-300">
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
                  {visibleNotifs.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">No active notifications</div>
                  ) : (
                    visibleNotifs.map((n) => (
                      <div
                        key={n.id}
                        className={`p-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors ${
                          !n.read ? 'bg-indigo-50/40 dark:bg-indigo-500/5' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void handleClickNotif(n)}
                          className="w-full text-left"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">{n.title}</span>
                            {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 mt-1.5 shrink-0" />}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.body}</p>
                        </button>
                        <div className="font-mono text-xs text-slate-400 mt-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span>{formatRelativeTime(n.createdAt)}</span>
                            {n.targetTab && <span className="capitalize">→ {n.targetTab}</span>}
                          </div>
                          {!n.read && !isSnoozed(n.id) && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => snoozeNotif(n.id, 1)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-indigo-600 text-xs"
                                title="Snooze 1 hour"
                              >
                                <Clock className="w-3 h-3" /> 1h
                              </button>
                              <button
                                type="button"
                                onClick={() => snoozeNotif(n.id, 24)}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-indigo-600 text-xs"
                                title="Snooze until tomorrow"
                              >
                                24h
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <span className="hidden md:inline-flex font-mono text-xs text-slate-500 dark:text-slate-400 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
          {ROLES[currentUser.role].label}
        </span>
      </div>
    </header>
  );
}
