import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Calendar,
  CheckSquare,
  ClipboardList,
  Crown,
  FileText,
  FolderKanban,
  Moon,
  Search,
  Shield,
  Sun,
  Sunrise,
  X,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  if (!open) return null;
  return <CommandPaletteDialog onClose={onClose} />;
}

function CommandPaletteDialog({ onClose }: { onClose: () => void }) {
  const {
    data,
    currentUser,
    perms,
    accessibleProjects,
    setNavMode,
    setActiveProjectId,
    setProjectTab,
    openTaskInProject,
    toggleTheme,
  } = useWorkspace();

  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 0);

    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onWindowKey);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onWindowKey);
      prevFocus?.focus?.();
    };
  }, []);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [
      {
        id: 'nav-today',
        group: 'Navigation',
        label: 'Today Command Home',
        sub: 'Overdue tasks, due this week, meetings & approvals',
        icon: Sunrise,
        action: () => setNavMode('today'),
      },
      {
        id: 'nav-calendar',
        group: 'Navigation',
        label: 'Workspace Calendar',
        sub: 'Tasks, sprints, milestones, meetings & PTO grid',
        icon: Calendar,
        action: () => setNavMode('calendar'),
      },
      {
        id: 'nav-portfolio',
        group: 'Navigation',
        label: 'Portfolio Dashboard',
        sub: 'Executive KPIs, health & audit logs',
        icon: Briefcase,
        action: () => setNavMode('portfolio'),
      },
      {
        id: 'nav-mywork',
        group: 'Navigation',
        label: 'My Work & Timesheets',
        sub: 'Assigned tasks and weekly logged hours',
        icon: CheckSquare,
        action: () => setNavMode('mywork'),
      },
      {
        id: 'nav-team',
        group: 'Navigation',
        label: perms.canViewUsers ? 'Team & RBAC Permissions' : 'Account Security & API',
        sub: perms.canViewUsers
          ? 'Manage roles, project access, and invitations'
          : 'Manage password, 2FA, sessions, and API tokens',
        icon: Shield,
        action: () => setNavMode('team'),
      },
      ...(currentUser?.isSuperAdmin
        ? [
            {
              id: 'nav-superadmin',
              group: 'Navigation',
              label: 'Platform Admin Console',
              sub: 'Inspect all accounts, workspaces, sessions & signup policy',
              icon: Crown,
              action: () => setNavMode('superadmin'),
            },
          ]
        : []),
      {
        id: 'act-theme',
        group: 'Actions',
        label: data.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        sub: 'Toggle workspace appearance',
        icon: data.theme === 'dark' ? Sun : Moon,
        action: () => {
          void toggleTheme();
        },
      },
    ];

    for (const p of accessibleProjects) {
      list.push({
        id: `proj-${p.id}`,
        group: 'Projects',
        label: p.name,
        sub: `${p.key} • ${p.tasks.length} tasks`,
        icon: FolderKanban,
        action: () => {
          setActiveProjectId(p.id);
          setNavMode('project');
          setProjectTab('overview');
        },
      });
      for (const r of p.requirements || []) {
        list.push({
          id: `req-${r.id}`,
          group: 'Requirements',
          label: `${r.key}: ${r.title}`,
          sub: `${p.name} • ${r.status.replace('_', ' ').toUpperCase()}`,
          icon: ClipboardList,
          action: () => {
            setActiveProjectId(p.id);
            setNavMode('project');
            setProjectTab('requirements');
          },
        });
      }
      for (const t of p.tasks) {
        list.push({
          id: `task-${t.id}`,
          group: 'Tasks',
          label: `${t.key}: ${t.title}`,
          sub: `${p.name} • ${t.priority.toUpperCase()}`,
          icon: CheckSquare,
          action: () => openTaskInProject(p.id, t.id),
        });
      }
      for (const i of p.issues) {
        list.push({
          id: `iss-${i.id}`,
          group: 'Issues & Risks',
          label: `${i.key}: ${i.title}`,
          sub: `${p.name} • ${i.type} (${i.severity})`,
          icon: AlertTriangle,
          action: () => {
            setActiveProjectId(p.id);
            setNavMode('project');
            setProjectTab('issues');
          },
        });
      }
      for (const d of p.docs) {
        list.push({
          id: `doc-${d.id}`,
          group: 'Docs',
          label: d.title,
          sub: `${p.name} • ${d.category} (${d.version})`,
          icon: FileText,
          action: () => {
            setActiveProjectId(p.id);
            setNavMode('project');
            setProjectTab('docs');
          },
        });
      }
    }

    if (!q) return list.slice(0, 14);
    return list
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          item.sub.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [
    query,
    data.theme,
    currentUser?.isSuperAdmin,
    perms.canViewUsers,
    accessibleProjects,
    setNavMode,
    setActiveProjectId,
    setProjectTab,
    openTaskInProject,
    toggleTheme,
  ]);

  useEffect(() => {
    const el = itemRefs.current[activeIdx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx]);

  const runItem = (item: CommandItem) => {
    item.action();
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIdx]) {
      e.preventDefault();
      runItem(items[activeIdx]);
    }
  };

  const activeItem = items[activeIdx];

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] px-4">
      <div
        className="fb-modal-backdrop absolute inset-0 bg-slate-950/60 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Command Palette"
        onKeyDown={handleKeyDown}
        className="fb-modal-enter fb-glass relative w-full max-w-xl border border-slate-200/80 dark:border-white/12 rounded-2xl shadow-[0_32px_90px_rgba(0,0,0,0.55)] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls={listboxId}
            aria-activedescendant={activeItem ? `cmd-opt-${activeItem.id}` : undefined}
            aria-label="Search projects, tasks, issues, docs, or actions"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Jump to project, task, issue, doc, or action..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div id={listboxId} role="listbox" className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No matching results for &ldquo;{query}&rdquo;.</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  id={`cmd-opt-${item.id}`}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runItem(item)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    isSelected
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0 opacity-75" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{item.label}</div>
                    <div className="text-xs text-slate-400 truncate">{item.sub}</div>
                  </div>
                  <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                    {item.group}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="fb-keycap">↑↓</kbd> Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="fb-keycap">↵</kbd> Open
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="fb-keycap">Esc</kbd> Close
            </span>
          </div>
          <span className="font-mono tabular-nums">{items.length} results</span>
        </div>
      </div>
    </div>
  );
}
