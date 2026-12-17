import { ModalShell } from '../common/ModalShell';

interface ShortcutsModalProps {
  onClose: () => void;
}

const GROUPS = [
  {
    title: 'Actions',
    items: [
      { keys: ['⌘', 'K'], label: 'Open command palette' },
      { keys: ['C'], label: 'Create new task in active project' },
      { keys: ['?'], label: 'Show keyboard shortcuts' },
      { keys: ['Esc'], label: 'Close active drawer or modal' },
    ],
  },
  {
    title: 'Go to (press G then key)',
    items: [
      { keys: ['G', 'T'], label: 'Go to Today home' },
      { keys: ['G', 'B'], label: 'Go to active project Board' },
      { keys: ['G', 'S'], label: 'Go to Backlog & Sprints' },
      { keys: ['G', 'C'], label: 'Go to Workspace Calendar' },
      { keys: ['G', 'P'], label: 'Go to Portfolio Dashboard' },
      { keys: ['G', 'M'], label: 'Go to My Work & Time' },
    ],
  },
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  return (
    <ModalShell title="Keyboard shortcuts" onClose={onClose} maxWidthClass="max-w-lg">
      <div className="space-y-5">
        {GROUPS.map((grp) => (
          <div key={grp.title} className="space-y-2">
            <div className="text-xs font-medium text-slate-400">{grp.title}</div>
            <div className="divide-y divide-slate-100 dark:divide-white/6">
              {grp.items.map((item) => (
                <div key={item.label} className="py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-200">{item.label}</span>
                  <div className="flex items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd key={k} className="fb-keycap">
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ModalShell>
  );
}
