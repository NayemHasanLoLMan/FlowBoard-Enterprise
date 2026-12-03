import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Menu, Plus, Search, Wifi, WifiOff } from 'lucide-react';
import { HEALTH_META, ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { api } from '../../services/api';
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
    openTaskInProject,
    setActiveProjectId,
    setNavMode,
    setProjectTab,
  } = useWorkspace();

  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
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
    } catch {
      // ignore
    }
  };

  const handleClickNotif = async (n: (typeof data.notifications)[number]) => {
    if (!n.read) {
      try {
        const res = await api.markNotificationRead(n.id);
        applyWorkspace(res.workspace);
      } catch {
        // ignore
      }
    }
    if (n.projectId && n.taskId) {
      openTaskInProject(n.projectId, n.taskId);
    } else if (n.projectId) {
      setActiveProjectId(n.projectId);
      setNavMode('project');
      setProjectTab('overview');
    }
    setNotifOpen(false);
  };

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

        {navMode === 'portfolio' && <h1 className="text-base font-bold truncate">Executive Portfolio Dashboard</h1>}
        {navMode === 'mywork' && <h1 className="text-base font-bold truncate">My Work &amp; Weekly Timesheets</h1>}
        {navMode === 'team' && <h1 className="text-base font-bold truncate">Team, Sessions &amp; RBAC Matrix</h1>}
        {navMode === 'project' && activeProject && (
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeProject.color }} aria-hidden="true" />
            <h1 className="text-base font-bold truncate">{activeProject.name}</h1>
            <span
              className={`hidden sm:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${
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
        {/* Real-time WebSocket status indicator */}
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

        {/* Mobile + Desktop Command Palette trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open global command palette"
          className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-xs text-slate-500 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
        >
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Search...</span>
          <kbd className="hidden sm:inline text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
            {isMac ? '⌘ K' : 'Ctrl K'}
          </kbd>
        </button>

        {/* Notification Center */}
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
              className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-xs font-bold">Notifications</span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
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
                      <div className="text-[10px] text-slate-400 mt-1">{formatRelativeTime(n.createdAt)}</div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <span
          className={`hidden md:inline-flex text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
            ROLES[currentUser.role].badge
          }`}
        >
          {ROLES[currentUser.role].label}
        </span>

        {navMode === 'project' && activeProject && perms.canEditTasks && (
          <button
            type="button"
            onClick={onNewTask}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Task</span>
          </button>
        )}
      </div>
    </header>
  );
}
