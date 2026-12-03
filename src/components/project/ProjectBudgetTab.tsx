import { Download, Plus } from 'lucide-react';
import type { ExpenseStatus, Permissions, Project, ProjectFinancials, User } from '../../types';
import { formatCurrency, formatDateShort } from '../../utils/dates';
import { exportAsCSV } from '../../utils/export';

interface ProjectBudgetTabProps {
  project: Project;
  users: User[];
  financials: ProjectFinancials;
  perms: Permissions;
  onAddExpense: () => void;
  onExpenseDecision: (expenseId: string, status: ExpenseStatus) => void;
}

export function ProjectBudgetTab({
  project,
  users,
  financials,
  perms,
  onAddExpense,
  onExpenseDecision,
}: ProjectBudgetTabProps) {
  const handleExportExpenses = () => {
    exportAsCSV(
      `${project.key.toLowerCase()}-expenses.csv`,
      project.expenses.map((e) => ({
        title: e.title,
        category: e.category,
        amount: e.amount,
        date: e.date,
        submittedBy: users.find((u) => u.id === e.submittedBy)?.name || e.submittedBy,
        status: e.status,
      }))
    );
  };

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Total Budget</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(project.totalBudget)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Actual Spend (Labor + Exp)</p>
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">
            {formatCurrency(financials.actualSpend)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Labor: {formatCurrency(financials.laborSpend)} • Pending: {formatCurrency(financials.pendingExpenses)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Remaining</p>
          <p
            className={`text-2xl font-bold mt-1 ${
              financials.remaining < 0 ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {formatCurrency(financials.remaining)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Burn Rate</p>
          <p className={`text-2xl font-bold mt-1 ${financials.burnRate > 85 ? 'text-rose-600' : ''}`}>
            {financials.burnRate}%
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold">Expense Ledger</h3>
          <div className="flex items-center gap-2">
            <button
              onClick={handleExportExpenses}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
            {perms.canAddExpense && (
              <button
                onClick={onAddExpense}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700"
              >
                <Plus className="w-3.5 h-3.5" /> Add Expense
              </button>
            )}
          </div>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {project.expenses.length === 0 ? (
            <p className="p-8 text-center text-slate-400">No expenses logged yet.</p>
          ) : (
            project.expenses.map((e) => (
              <div key={e.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-sm">{e.title}</p>
                  <p className="text-slate-400">
                    {e.category} • {formatDateShort(e.date)} • By {users.find((u) => u.id === e.submittedBy)?.name}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-sm">{formatCurrency(e.amount)}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                      e.status === 'Approved'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : e.status === 'Rejected'
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                    }`}
                  >
                    {e.status}
                  </span>
                  {e.status === 'Pending' && perms.canApproveBudget && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => onExpenseDecision(e.id, 'Approved')}
                        className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold hover:bg-emerald-700"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => onExpenseDecision(e.id, 'Rejected')}
                        className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
