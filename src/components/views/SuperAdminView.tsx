import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Database,
  HardDrive,
  KeyRound,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { api } from '../../services/api';
import type { ConfirmDialogState, RoleId, SuperAdminOverview, SuperAdminUserSummary } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { PageHeader, SegmentedControl } from '../common/UIPrimitives';

interface SuperAdminViewProps {
  currentUserId: string;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
  onConfirm: (dialog: ConfirmDialogState) => void;
}

type AdminTab = 'accounts' | 'orgs' | 'activity';

function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateShort(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function SuperAdminView({ currentUserId, onToast, onConfirm }: SuperAdminViewProps) {
  const [overview, setOverview] = useState<SuperAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<AdminTab>('accounts');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'invited' | 'disabled'>('all');
  const [issuedReset, setIssuedReset] = useState<{ email: string; token: string } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getSuperAdminOverview();
      setOverview(data);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load platform telemetry', 'error');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    let active = true;
    void api
      .getSuperAdminOverview()
      .then((data) => {
        if (active) setOverview(data);
      })
      .catch((err) => {
        if (active) onToast(err instanceof Error ? err.message : 'Failed to load platform telemetry', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const handleToggleRegistration = async () => {
    if (!overview || busy) return;
    setBusy(true);
    try {
      const nextVal = !overview.settings.allowPublicRegistration;
      const res = await api.updatePlatformSettings({ allowPublicRegistration: nextVal });
      setOverview(res.overview);
      onToast(
        nextVal
          ? 'Public team signup enabled — new users can register their own workspaces'
          : 'Platform switched to invite-only registration',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update registration policy', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateUser = async (
    user: SuperAdminUserSummary,
    patch: Partial<{ role: RoleId; status: SuperAdminUserSummary['status']; isSuperAdmin: boolean }>
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.superAdminUpdateUser(user.id, patch);
      setOverview(res.overview);
      onToast(`Updated ${user.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update account', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSessions = async (user: SuperAdminUserSummary) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.superAdminRevokeUserSessions(user.id);
      setOverview(res.overview);
      onToast(`Revoked all active sessions for ${user.name}`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke sessions', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (user: SuperAdminUserSummary) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await api.superAdminResetUserPassword(user.id);
      setOverview(res.overview);
      if (res.resetToken) {
        setIssuedReset({ email: user.email, token: res.resetToken });
        setCopiedReset(false);
        onToast(`Generated reset link for ${user.email}`, 'success');
      } else {
        onToast(`Password reset instructions emailed to ${user.email}`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to issue password reset', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = (user: SuperAdminUserSummary) => {
    onConfirm({
      title: `Delete ${user.name}'s account?`,
      message: `This permanently deletes ${user.email} from "${user.orgName}" and revokes all sessions.`,
      confirmLabel: 'Delete Account',
      variant: 'danger',
      onConfirm: () => {
        void (async () => {
          setBusy(true);
          try {
            const res = await api.superAdminDeleteUser(user.id);
            setOverview(res.overview);
            onToast(`Deleted ${user.email}`, 'info');
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Failed to delete account', 'error');
          } finally {
            setBusy(false);
          }
        })();
      },
    });
  };

  const handleDeleteOrg = (orgId: string, orgName: string) => {
    onConfirm({
      title: `Delete workspace "${orgName}"?`,
      message: 'This permanently deletes the organization, all of its members, sessions, projects, and activity logs.',
      confirmLabel: 'Delete Workspace',
      variant: 'danger',
      onConfirm: () => {
        void (async () => {
          setBusy(true);
          try {
            const res = await api.superAdminDeleteOrg(orgId);
            setOverview(res.overview);
            onToast(`Deleted workspace "${orgName}"`, 'info');
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Failed to delete workspace', 'error');
          } finally {
            setBusy(false);
          }
        })();
      },
    });
  };

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = query.trim().toLowerCase();
    return overview.users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.orgName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [overview, query, statusFilter]);

  const resetLink =
    issuedReset && typeof window !== 'undefined'
      ? `${window.location.origin}/?invite=${encodeURIComponent(issuedReset.token)}`
      : '';

  const copyResetLink = async () => {
    if (!resetLink) return;
    try {
      await navigator.clipboard.writeText(resetLink);
      setCopiedReset(true);
      onToast('Password reset link copied to clipboard', 'success');
    } catch {
      onToast('Copy failed — copy the link manually below', 'error');
    }
  };

  if (loading && !overview) {
    return (
      <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
        <div className="h-24 rounded-2xl fb-glass animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl fb-glass animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl fb-glass animate-pulse" />
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="p-8 max-w-xl mx-auto text-center space-y-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">Unable to load Platform Admin telemetry.</p>
        <button type="button" onClick={() => void loadOverview()} className="fb-btn-primary">
          <RefreshCw className="w-4 h-4" /> Retry
        </button>
      </div>
    );
  }

  const { metrics, settings } = overview;

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker="Super Admin Console"
        title="Platform control & telemetry"
        subtitle="Inspect every registered account, team workspace, active session, storage footprint, and live platform activity."
        actions={
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadOverview()}
            className="fb-btn-glass"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.6} aria-hidden="true" />
            Refresh telemetry
          </button>
        }
      />

      {/* Top 4 KPI Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="fb-spotlight fb-card-interactive fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total accounts</span>
            <Users className="w-4 h-4 text-indigo-500" strokeWidth={1.6} />
          </div>
          <div className="mt-2 font-display text-3xl font-normal tabular-nums text-slate-900 dark:text-white">
            {metrics.totalUsers}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span className="text-emerald-600 dark:text-emerald-400">{metrics.activeUsers} active</span>
            <span>•</span>
            <span>{metrics.invitedUsers} invited</span>
            {metrics.disabledUsers > 0 && (
              <>
                <span>•</span>
                <span className="text-rose-500">{metrics.disabledUsers} suspended</span>
              </>
            )}
          </div>
        </div>

        <div className="fb-spotlight fb-card-interactive fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Teams &amp; workspaces</span>
            <Building2 className="w-4 h-4 text-indigo-500" strokeWidth={1.6} />
          </div>
          <div className="mt-2 font-display text-3xl font-normal tabular-nums text-slate-900 dark:text-white">
            {metrics.totalOrganizations}
          </div>
          <div className="mt-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            {metrics.totalProjects} projects • {metrics.totalTasks} tasks • +{metrics.signupsLast7d} (7d)
          </div>
        </div>

        <div className="fb-spotlight fb-card-interactive fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active sessions</span>
            <Activity className="w-4 h-4 text-emerald-500" strokeWidth={1.6} />
          </div>
          <div className="mt-2 font-display text-3xl font-normal tabular-nums text-slate-900 dark:text-white">
            {metrics.activeSessions}
          </div>
          <div className="mt-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            {metrics.activeLogins24h} active in last 24h
          </div>
        </div>

        <div className="fb-spotlight fb-card-interactive fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Cloud engine &amp; storage</span>
            <HardDrive className="w-4 h-4 text-indigo-500" strokeWidth={1.6} />
          </div>
          <div className="mt-2 font-display text-3xl font-normal tabular-nums text-slate-900 dark:text-white">
            {formatBytes(metrics.totalStorageBytes)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Database className="w-3 h-3" />
              {settings.storageEngine === 'postgres' ? 'Neon Postgres' : 'SQLite'}
            </span>
            <span>•</span>
            <span>{settings.blobStorageMode === 'blob' ? 'Vercel Blob' : 'Local disk'}</span>
          </div>
        </div>
      </div>

      {/* Platform Governance Bar */}
      <div className="fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-indigo-500" strokeWidth={1.6} />
          </div>
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">
              Self-service team registration
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
              {settings.allowPublicRegistration
                ? 'Open — anyone can create an account, provision their own isolated team workspace, and invite teammates.'
                : 'Invite-only — new accounts can only join via an administrator invite link or token.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleToggleRegistration()}
          className={settings.allowPublicRegistration ? 'fb-btn-glass' : 'fb-btn-primary'}
        >
          {settings.allowPublicRegistration ? 'Switch to invite-only' : 'Enable public team signup'}
        </button>
      </div>

      {issuedReset && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="min-w-0 space-y-1">
            <div className="font-semibold text-amber-900 dark:text-amber-200">
              Password reset link generated for {issuedReset.email} (valid 72h, active sessions revoked)
            </div>
            <code className="block font-mono text-xs break-all text-amber-800 dark:text-amber-300">
              {resetLink}
            </code>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => void copyResetLink()} className="fb-btn-primary !h-9 !px-3.5 !text-xs">
              {copiedReset ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedReset ? 'Copied' : 'Copy link'}
            </button>
            <button
              type="button"
              onClick={() => setIssuedReset(null)}
              className="fb-btn-glass !h-9 !px-3 !text-xs"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          ariaLabel="Platform admin section"
          value={tab}
          onChange={setTab}
          size="md"
          options={[
            { value: 'accounts', label: `Accounts (${overview.users.length})`, icon: Users },
            { value: 'orgs', label: `Teams (${overview.organizations.length})`, icon: Building2 },
            { value: 'activity', label: `Activity (${overview.recentActivity.length})`, icon: Activity },
          ]}
        />

        {tab === 'accounts' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search email, name, team..."
                className="h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 w-56 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <select
              aria-label="Filter accounts by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="invited">Invited</option>
              <option value="disabled">Suspended</option>
            </select>
          </div>
        )}
      </div>

      {/* Tab 1: Accounts Directory */}
      {tab === 'accounts' && (
        <div className="fb-glass rounded-2xl border border-slate-200/80 dark:border-white/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-white/10 text-xs font-medium text-slate-400">
                  <th className="py-3.5 px-4 font-medium">User</th>
                  <th className="py-3.5 px-3 font-medium">Team / Workspace</th>
                  <th className="py-3.5 px-3 font-medium">Role</th>
                  <th className="py-3.5 px-3 font-medium">Status</th>
                  <th className="py-3.5 px-3 font-medium">Joined</th>
                  <th className="py-3.5 px-3 font-medium">Last login</th>
                  <th className="py-3.5 px-3 font-medium text-right">Logins / Sessions</th>
                  <th className="py-3.5 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/6 text-xs">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>
                            {u.initials}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span className="truncate">{u.name}</span>
                              {u.isSuperAdmin && (
                                <span className="inline-flex items-center gap-1 text-xs font-mono px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/25">
                                  <Crown className="w-2.5 h-2.5" /> Super Admin
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400 truncate">{u.email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-medium text-slate-700 dark:text-slate-200">{u.orgName}</div>
                        <div className="font-mono text-xs text-slate-400">{u.orgId}</div>
                      </td>
                      <td className="py-3.5 px-3">
                        <select
                          aria-label={`Role for ${u.email}`}
                          disabled={busy || isSelf}
                          value={u.role}
                          onChange={(e) => void handleUpdateUser(u, { role: e.target.value as RoleId })}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-xs"
                        >
                          {Object.values(ROLES).map((r) => (
                            <option key={r.id} value={r.id}>{r.label}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium capitalize ${
                            u.status === 'active'
                              ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                              : u.status === 'invited'
                              ? 'bg-amber-500/12 text-amber-600 dark:text-amber-300'
                              : 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateShort(u.createdAt)}
                      </td>
                      <td className="py-3.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {u.lastLoginAt ? formatRelativeTime(u.lastLoginAt) : 'Never'}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {u.loginCount} <span className="text-slate-400">/</span>{' '}
                        <span className={u.activeSessionCount > 0 ? 'text-emerald-500 font-semibold' : 'text-slate-400'}>
                          {u.activeSessionCount}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            title="Generate password reset link"
                            aria-label={`Reset password for ${u.email}`}
                            onClick={() => void handleResetPassword(u)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/8 text-slate-500 dark:text-slate-300"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy || u.activeSessionCount === 0}
                            title="Force sign out all sessions"
                            aria-label={`Revoke sessions for ${u.email}`}
                            onClick={() => void handleRevokeSessions(u)}
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/8 text-slate-500 dark:text-slate-300 disabled:opacity-35"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy || isSelf}
                            title={u.status === 'disabled' ? 'Reactivate account' : 'Suspend account'}
                            aria-label={u.status === 'disabled' ? `Reactivate ${u.email}` : `Suspend ${u.email}`}
                            onClick={() =>
                              void handleUpdateUser(u, { status: u.status === 'disabled' ? 'active' : 'disabled' })
                            }
                            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/8 text-slate-500 dark:text-slate-300 disabled:opacity-35"
                          >
                            {u.status === 'disabled' ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Ban className="w-3.5 h-3.5 text-amber-500" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy || isSelf}
                            title="Delete account permanently"
                            aria-label={`Delete ${u.email}`}
                            onClick={() => handleDeleteUser(u)}
                            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 disabled:opacity-35"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-xs text-slate-400">
                      No accounts match your filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Organizations / Teams */}
      {tab === 'orgs' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {overview.organizations.map((org) => {
            const isPrimary = org.id === 'org_default';
            return (
              <div
                key={org.id}
                className="fb-spotlight fb-card-interactive fb-glass rounded-2xl p-5 border border-slate-200/80 dark:border-white/10 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">{org.name}</h3>
                      <div className="font-mono text-xs text-slate-400 truncate">{org.id}</div>
                    </div>
                    {isPrimary && (
                      <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20 shrink-0">
                        Primary
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Owner: <span className="text-slate-700 dark:text-slate-200">{org.ownerName || '—'}</span>
                    {org.ownerEmail ? ` (${org.ownerEmail})` : ''}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-200/70 dark:border-white/8 text-center">
                  <div>
                    <div className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">{org.memberCount}</div>
                    <div className="text-xs text-slate-400">Members</div>
                  </div>
                  <div>
                    <div className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">{org.projectCount}</div>
                    <div className="text-xs text-slate-400">Projects</div>
                  </div>
                  <div>
                    <div className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">{org.taskCount}</div>
                    <div className="text-xs text-slate-400">Tasks</div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/8 text-xs text-slate-400">
                  <span>
                    {formatBytes(org.storageBytes)} • Created {formatDateShort(org.createdAt)}
                  </span>
                  {!isPrimary && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDeleteOrg(org.id, org.name)}
                      className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-400 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 3: Cross-Platform Activity Log */}
      {tab === 'activity' && (
        <div className="fb-glass rounded-2xl border border-slate-200/80 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/6">
          {overview.recentActivity.map((row) => (
            <div key={row.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-slate-900 dark:text-white">{row.actorName || row.userId}</span>{' '}
                <span className="text-slate-500 dark:text-slate-400">{row.action}</span>{' '}
                <span className="font-medium text-slate-800 dark:text-slate-200">{row.target}</span>
                {row.details && <span className="text-slate-400 ml-2">({row.details})</span>}
              </div>
              <div className="flex items-center gap-2 shrink-0 text-xs font-mono text-slate-400">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/6 text-slate-600 dark:text-slate-300">
                  {row.orgName}
                </span>
                <span className="capitalize">{row.category}</span>
                <span>•</span>
                <span>{formatRelativeTime(row.timestamp)}</span>
              </div>
            </div>
          ))}
          {overview.recentActivity.length === 0 && (
            <div className="p-10 text-center text-xs text-slate-400">No platform activity recorded yet.</div>
          )}
        </div>
      )}
    </div>
  );
}
