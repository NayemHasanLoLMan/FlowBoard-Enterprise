import { useMemo } from 'react';
import { BarChart3, Check, Download, Plus, ShieldCheck, X } from 'lucide-react';
import type { Permissions, Project, ProjectFinancials, User } from '../../types';
import { formatCurrency, formatDateShort } from '../../utils/dates';
import { exportAsCSV } from '../../utils/export';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectBudgetTabProps {
  project: Project;
  users: User[];
  currentUserId: string;
  financials: ProjectFinancials;
  perms: Permissions;
  onAddExpense: () => void;
  onExpenseDecision: (expId: string, status: 'Approved' | 'Rejected') => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export function ProjectBudgetTab({
  project,
  users,
  currentUserId,
  financials,
  perms,
  onAddExpense,
  onExpenseDecision,
  onToast,
}: ProjectBudgetTabProps) {
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const currency = project.currency || 'USD';

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of project.expenses) {
      if (e.status === 'Approved') {
        map.set(e.category, (map.get(e.category) || 0) + e.amount);
      }
    }
    if (financials.laborSpend > 0) {
      map.set('Labor (Logged Hours)', financials.laborSpend);
    }
    return Array.from(map.entries())
      .map(([cat, amount]) => ({ cat, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [project.expenses, financials.laborSpend]);

  const handleExportCSV = () => {
    if (project.expenses.length === 0) {
      onToast('No expenses to export', 'info');
      return;
    }
    const rows = project.expenses.map((e) => ({
      Title: e.title,
      Category: e.category,
      Type: e.capex ? 'CapEx' : 'OpEx',
      Amount: e.amount.toFixed(2),
      Currency: e.currency || currency,
      Date: e.date,
      SubmittedBy: userMap.get(e.submittedBy)?.name || 'Unknown',
      Status: e.status,
      ApprovedBy: e.approvedBy ? userMap.get(e.approvedBy)?.name || 'Unknown' : '',
    }));
    exportAsCSV(rows, `${project.key.toLowerCase()}-expenses.csv`);
    onToast(`Exported ${rows.length} expenses safely`, 'success');
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Earned value & spend`}
        title="Budget & expenses"
        subtitle="Track actual spend, labor vs expense burn, CPI/SPI indices, and two-step approvals"
        actions={
          <>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.6} aria-hidden="true" /> Export CSV
            </button>
            {perms.canAddExpense && (
              <button
                type="button"
                onClick={onAddExpense}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-medium transition-[background-color,transform]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Log expense
              </button>
            )}
          </>
        }
      />
      {/* Primary Financial KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 fb-stagger">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500">Total Budget</div>
          <div className="text-2xl font-bold mt-1">{formatCurrency(project.totalBudget, currency)}</div>
          <div className="text-xs text-slate-400 mt-1">EAC Forecast: {formatCurrency(financials.eac, currency)}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500">Actual Spend (AC)</div>
          <div className="text-2xl font-bold mt-1 text-indigo-600 dark:text-indigo-400">
            {formatCurrency(financials.actualSpend, currency, true)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Labor {formatCurrency(financials.laborSpend, currency)} + Exp {formatCurrency(financials.approvedExpenses, currency)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500">Remaining Budget</div>
          <div className={`text-2xl font-bold mt-1 ${financials.remaining < 0 ? 'text-rose-500' : 'text-emerald-600'}`}>
            {formatCurrency(financials.remaining, currency, true)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Pending approval: {formatCurrency(financials.pendingExpenses, currency, true)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500">Utilization &amp; EVM Health</div>
          <div className={`text-2xl font-bold mt-1 ${financials.burnRate >= 85 ? 'text-rose-500' : ''}`}>
            {financials.burnRate}%
          </div>
          <div className="text-xs text-slate-400 mt-1">
            CPI: <strong className={financials.cpi < 0.9 ? 'text-rose-500' : 'text-emerald-600'}>{financials.cpi.toFixed(2)}</strong> • SPI:{' '}
            <strong className={financials.spi < 0.9 ? 'text-amber-500' : 'text-emerald-600'}>{financials.spi.toFixed(2)}</strong>
          </div>
        </div>
      </div>

      {/* Category Spend Breakdown */}
      {categoryBreakdown.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
            <BarChart3 className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Spend Allocation Breakdown
          </h3>
          <div className="space-y-2.5">
            {categoryBreakdown.map((item) => {
              const pct = financials.actualSpend > 0 ? Math.round((item.amount / financials.actualSpend) * 100) : 0;
              return (
                <div key={item.cat} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{item.cat}</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {formatCurrency(item.amount, currency, true)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Expense Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">Expense Ledger &amp; Two-Step Approvals</h3>
            <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
              Separation of duties enforced server-side • CSV formula injection protected
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Export CSV
            </button>
            {perms.canAddExpense && (
              <button
                type="button"
                onClick={onAddExpense}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Expense
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {project.expenses.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No expenses logged for this project.</div>
          ) : (
            project.expenses.map((e) => {
              const submitter = userMap.get(e.submittedBy);
              const approver = e.approvedBy ? userMap.get(e.approvedBy) : undefined;
              const isSelfSubmitted = e.submittedBy === currentUserId;
              return (
                <div key={e.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-sm flex items-center gap-2">
                      <span>{e.title}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                        {e.capex ? 'CapEx' : 'OpEx'}
                      </span>
                    </div>
                    <div className="text-slate-400 mt-0.5">
                      {e.category} • {formatDateShort(e.date, true)} • Submitted by {submitter?.name || 'Unknown'}
                      {approver && ` • Decided by ${approver.name}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-bold text-sm">
                      {formatCurrency(e.amount, e.currency || currency, true)}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                        e.status === 'Approved'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                          : e.status === 'Rejected'
                          ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                      }`}
                    >
                      {e.status}
                    </span>
                    {e.status === 'Pending' && perms.canApproveBudget && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onExpenseDecision(e.id, 'Approved')}
                          aria-label={`Approve expense ${e.title}`}
                          title={isSelfSubmitted ? 'Separation of duties: requires another approver' : 'Approve Expense'}
                          className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onExpenseDecision(e.id, 'Rejected')}
                          aria-label={`Reject expense ${e.title}`}
                          title="Reject Expense"
                          className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
