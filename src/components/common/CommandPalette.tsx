import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import { useWorkspace } from '../../context/WorkspaceContext';

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sublabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const {
    data,
    accessibleProjects,
    setNavMode,
    setActiveProjectId,
    setProjectTab,
    openTaskInProject,
    toggleTheme,
  } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'nav-portfolio',
        group: 'Navigation',
        label: 'Executive Portfolio Dashboard',
        icon: LayoutDashboard,
        onSelect: () => setNavMode('portfolio'),
      },
      {
        id: 'nav-mywork',
        group: 'Navigation',
        label: 'My Work & Weekly Timesheets',
        icon: CheckSquare,
        onSelect: () => setNavMode('mywork'),
      },
      {
        id: 'act-theme',
        group: 'Actions',
        label: `Switch to ${data.theme === 'dark' ? 'Light' : 'Dark'} Mode`,
        icon: data.theme === 'dark' ? Sun : Moon,
        onSelect: toggleTheme,
      },
    ];

    for (const project of accessibleProjects) {
      list.push({
        id: `proj-${project.id}`,
        group: 'Projects',
        label: project.name,
        sublabel: `${project.key} • ${project.tasks.length} tasks`,
        icon: FolderKanban,
        onSelect: () => {
          setActiveProjectId(project.id);
          setNavMode('project');
          setProjectTab('overview');
        },
      });

      for (const task of project.tasks) {
        list.push({
          id: `task-${task.id}`,
          group: 'Tasks',
          label: `${task.key}: ${task.title}`,
          sublabel: project.name,
          icon: CheckSquare,
          onSelect: () => openTaskInProject(project.id, task.id),
        });
      }

      for (const issue of project.issues) {
        list.push({
          id: `iss-${issue.id}`,
          group: 'Issues & Risks',
          label: `${issue.key}: ${issue.title}`,
          sublabel: `${project.name} • ${issue.status}`,
          icon: AlertTriangle,
          onSelect: () => {
            setActiveProjectId(project.id);
            setNavMode('project');
            setProjectTab('issues');
          },
        });
      }

      for (const doc of project.docs) {
        list.push({
          id: `doc-${doc.id}`,
          group: 'Docs',
          label: doc.title,
          sublabel: `${project.name} • ${doc.category} ${doc.version}`,
          icon: FileText,
          onSelect: () => {
            setActiveProjectId(project.id);
            setNavMode('project');
            setProjectTab('docs');
          },
        });
      }
    }

    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 12);
    return list
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.sublabel && item.sublabel.toLowerCase().includes(q)) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [accessibleProjects, data.theme, query, setNavMode, setActiveProjectId, setProjectTab, openTaskInProject, toggleTheme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center pt-[12vh] px-4" role="dialog" aria-modal="true" aria-label="Command Palette">
      <div onClick={onClose} className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs" />
      <div
        onKeyDown={handleKeyDown}
        className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, projects, docs, issues, or actions..."
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 dark:bg-slate-800 text-slate-500">ESC</kbd>
        </div>

        <div className="max-h-80 overflow-y-auto py-2">
          {items.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">No matching results.</p>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0 opacity-75" />
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{item.label}</p>
                      {item.sublabel && <p className="text-[11px] text-slate-400 truncate">{item.sublabel}</p>}
                    </div>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-slate-400 shrink-0">{item.group}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
