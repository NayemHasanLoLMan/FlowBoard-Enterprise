import { Plus, Zap } from 'lucide-react';
import type { Project } from '../../types';

interface ProjectAutomationsTabProps {
  project: Project;
  onToggleRule: (ruleId: string) => void;
  onNewRule: () => void;
}

export function ProjectAutomationsTab({ project, onToggleRule, onNewRule }: ProjectAutomationsTabProps) {
  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold">Workflow Automations</h2>
          <p className="text-xs text-slate-500">Live rules executed automatically on task, issue, and budget events.</p>
        </div>
        <button
          onClick={onNewRule}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700"
        >
          <Plus className="w-3.5 h-3.5" /> Create Rule
        </button>
      </div>

      {project.automations.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-center text-xs text-slate-400">
          No automation rules configured for this project.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {project.automations.map((a) => (
            <div
              key={a.id}
              className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-amber-500" /> {a.name}
                  </h3>
                  <button
                    onClick={() => onToggleRule(a.id)}
                    aria-label={`Toggle ${a.name}`}
                    className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                      a.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white transition-transform ${a.enabled ? 'translate-x-5' : ''}`}
                    />
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">IF:</span> {a.trigger}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">THEN:</span> {a.action}
                </p>
              </div>
              <p className="text-[11px] text-slate-400">Executed {a.runs} times</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
