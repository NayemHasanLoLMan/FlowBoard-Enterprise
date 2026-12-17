import React, { useEffect, useId, useState } from 'react';
import { Ban, Check, CheckCircle2, Copy, KeyRound, Link2, Lock, Monitor, Plus, Shield, Trash2, UserPlus } from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { api, type SessionInfo } from '../../services/api';
import type { Project, RoleId, User } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { PageHeader } from '../common/UIPrimitives';

interface TeamPermissionsViewProps {
  users: User[];
  projects: Project[];
  currentUserId: string;
  canManage: boolean;
  onUpdateUser: (
    userId: string,
    patch: Partial<Pick<User, 'role' | 'status' | 'projectIds' | 'hourlyRate' | 'weeklyCapacity'>>
  ) => Promise<void>;
  onInviteUser: (payload: {
    name: string;
    email: string;
    role: RoleId;
    title: string;
    department: string;
    hourlyRate: number;
    weeklyCapacity: number;
    projectIds: string[];
  }) => Promise<{ inviteToken?: string; user?: User } | void>;
  onDeleteUser: (userId: string) => Promise<void>;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export function TeamPermissionsView({
  users,
  projects,
  currentUserId,
  canManage,
  onUpdateUser,
  onInviteUser,
  onDeleteUser,
  onToast,
}: TeamPermissionsViewProps) {
  const [showInvite, setShowInvite] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [role, setRole] = useState<RoleId>('dev');
  const [hourlyRate, setHourlyRate] = useState('130');
  const [weeklyCapacity, setWeeklyCapacity] = useState('40');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>(() => projects.slice(0, 1).map((p) => p.id));

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPw, setChangingPw] = useState(false);
  const [issuedInvite, setIssuedInvite] = useState<{ name: string; email: string; role: RoleId; token: string } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [issuedResetToken, setIssuedResetToken] = useState<{ email: string; token: string } | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);

  const nameId = useId();
  const emailId = useId();
  const titleId = useId();
  const roleId = useId();

  useEffect(() => {
    void (async () => {
      try {
        const res = await api.listSessions();
        setSessions(res.sessions);
        setCurrentSessionId(res.currentSessionId);
      } catch {
        // ignore
      }
    })();
  }, []);

  const toggleInviteProject = (projectId: string) => {
    setSelectedProjectIds((prev) =>
      prev.includes(projectId) ? prev.filter((id) => id !== projectId) : [...prev, projectId]
    );
  };

  const buildInviteLink = (token: string) =>
    typeof window !== 'undefined' ? `${window.location.origin}/?invite=${encodeURIComponent(token)}` : token;

  const copyLink = async (token: string, kind: 'invite' | 'reset') => {
    try {
      await navigator.clipboard.writeText(buildInviteLink(token));
      if (kind === 'invite') setCopiedInvite(true);
      else setCopiedReset(true);
      onToast(kind === 'invite' ? 'Invite link copied to clipboard' : 'Reset link copied to clipboard', 'success');
    } catch {
      onToast('Copy failed — copy the link manually below', 'error');
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    const assignedProjects =
      role === 'admin'
        ? projects.map((p) => p.id)
        : selectedProjectIds.length > 0
        ? selectedProjectIds
        : projects.slice(0, 1).map((p) => p.id);
    const res = await onInviteUser({
      name: name.trim(),
      email: email.trim(),
      title: title.trim() || 'Team Member',
      department: 'Engineering',
      role,
      hourlyRate: Math.max(0, Number(hourlyRate) || 0),
      weeklyCapacity: Math.max(1, Number(weeklyCapacity) || 40),
      projectIds: assignedProjects,
    });
    if (res?.inviteToken) {
      setIssuedInvite({ name: name.trim(), email: email.trim(), role, token: res.inviteToken });
      setCopiedInvite(false);
    }
    setName('');
    setEmail('');
    setTitle('');
    setShowInvite(false);
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await api.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      onToast('Session revoked', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke session', 'error');
    }
  };

  const handleRevokeOtherSessions = async () => {
    try {
      const res = await api.revokeOtherSessions();
      setSessions((prev) => prev.filter((s) => s.id === currentSessionId));
      onToast(`Signed out ${res.revoked} other session(s)`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke sessions', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (changingPw || newPassword.length < 8) return;
    setChangingPw(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setSessions((prev) => prev.filter((s) => s.id === currentSessionId));
      onToast('Password updated and other sessions revoked', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to change password', 'error');
    } finally {
      setChangingPw(false);
    }
  };

  const handleResetUserPassword = async (user: User) => {
    try {
      const res = await api.resetUserPassword(user.id);
      setIssuedResetToken({ email: user.email, token: res.resetToken });
      onToast(`Generated single-use reset token for ${user.name}`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate reset token', 'error');
    }
  };

  const adminCount = users.filter((u) => u.role === 'admin' && u.status === 'active').length;

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker="Workspace security"
        title="Team & access control"
        subtitle={`Server-enforced roles, hourly rates, capacities, and project membership${!canManage ? ' (Read-only access)' : ''}`}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() =>
                setShowInvite((v) => {
                  const next = !v;
                  if (next) {
                    setSelectedProjectIds((prev) => {
                      const valid = prev.filter((id) => projects.some((p) => p.id === id));
                      return valid.length > 0 ? valid : projects.slice(0, 1).map((p) => p.id);
                    });
                  }
                  return next;
                })
              }
              className="fb-btn-primary"
            >
              <UserPlus className="w-3.5 h-3.5" strokeWidth={1.6} aria-hidden="true" />
              Invite member
            </button>
          ) : undefined
        }
      />

      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-500" strokeWidth={1.6} aria-hidden="true" />
            Directory ({users.length})
          </h3>
        </div>

        {showInvite && canManage && (
          <form
            onSubmit={handleInviteSubmit}
            className="mb-5 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            <div>
              <label htmlFor={nameId} className="block text-[11px] font-semibold text-slate-500 mb-1">Full Name</label>
              <input
                id={nameId}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jordan Lee"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label htmlFor={emailId} className="block text-[11px] font-semibold text-slate-500 mb-1">Work Email</label>
              <input
                id={emailId}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jordan@flowboard.io"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label htmlFor={titleId} className="block text-[11px] font-semibold text-slate-500 mb-1">Title</label>
              <input
                id={titleId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Backend Engineer"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label htmlFor={roleId} className="block text-[11px] font-semibold text-slate-500 mb-1">Role</label>
              <select
                id={roleId}
                value={role}
                onChange={(e) => setRole(e.target.value as RoleId)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                {Object.values(ROLES).map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Rate ($/hr)</label>
                <input
                  type="number"
                  min={0}
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Cap (h/wk)</label>
                <input
                  type="number"
                  min={1}
                  max={80}
                  value={weeklyCapacity}
                  onChange={(e) => setWeeklyCapacity(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Generate Invite Link
              </button>
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Cancel
              </button>
            </div>
            {projects.length > 0 && role !== 'admin' && (
              <div className="sm:col-span-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5">
                  Project access ({selectedProjectIds.length} selected)
                </div>
                <div className="flex flex-wrap gap-2">
                  {projects.map((p) => {
                    const checked = selectedProjectIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleInviteProject(p.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                          checked
                            ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        <span className="font-mono mr-1">{p.key}</span>
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </form>
        )}

        {issuedInvite && (
          <div className="mb-4 p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="min-w-0 space-y-1">
              <div className="font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5" />
                Share this one-click invite link with {issuedInvite.name} ({ROLES[issuedInvite.role].label})
              </div>
              <code className="block font-mono text-[11px] break-all text-emerald-800 dark:text-emerald-300">
                {buildInviteLink(issuedInvite.token)}
              </code>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copyLink(issuedInvite.token, 'invite')}
                className="fb-btn-primary !h-8 !px-3 !text-xs"
              >
                {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedInvite ? 'Copied' : 'Copy invite link'}
              </button>
              <button
                type="button"
                onClick={() => setIssuedInvite(null)}
                className="px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200 font-semibold"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {issuedResetToken && (
          <div className="mb-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Single-use reset link for {issuedResetToken.email} (valid 72h, existing sessions revoked)
              </div>
              <code className="block mt-1 font-mono text-[11px] break-all text-amber-800 dark:text-amber-300">
                {buildInviteLink(issuedResetToken.token)}
              </code>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void copyLink(issuedResetToken.token, 'reset')}
                className="fb-btn-primary !h-8 !px-3 !text-xs"
              >
                {copiedReset ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedReset ? 'Copied' : 'Copy link'}
              </button>
              <button
                type="button"
                onClick={() => setIssuedResetToken(null)}
                className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-200 font-semibold"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-400">
                <th className="py-3 pr-4 font-medium">Member</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Rate &amp; capacity</th>
                {projects.map((p) => (
                  <th key={p.id} className="py-3 px-3 text-center font-mono text-[11px] font-medium">{p.key}</th>
                ))}
                {canManage && <th className="py-3 pl-3 text-right font-medium">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {users.map((u) => {
                const isLastAdmin = u.role === 'admin' && adminCount <= 1;
                return (
                  <tr key={u.id}>
                    <td className="py-3.5 pr-4">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>
                          {u.initials}
                        </span>
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{u.name}</span>
                            {u.status !== 'active' && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 capitalize">
                                {u.status}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">{u.email} • {u.title}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <select
                        aria-label={`Role for ${u.name}`}
                        disabled={!canManage || isLastAdmin}
                        title={isLastAdmin ? 'Cannot demote the last active Admin' : undefined}
                        value={u.role}
                        onChange={(e) => void onUpdateUser(u.id, { role: e.target.value as RoleId })}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                      >
                        {Object.values(ROLES).map((r) => (
                          <option key={r.id} value={r.id}>{r.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {u.hourlyRate !== null ? `$${u.hourlyRate}/h` : '—'} • {u.weeklyCapacity}h/wk
                    </td>
                    {projects.map((p) => {
                      const has = u.role === 'admin' || (u.projectIds || []).includes(p.id);
                      return (
                        <td key={p.id} className="py-3.5 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={has}
                            disabled={!canManage || u.role === 'admin'}
                            onChange={() => {
                              const nextIds = has
                                ? (u.projectIds || []).filter((id) => id !== p.id)
                                : [...(u.projectIds || []), p.id];
                              void onUpdateUser(u.id, { projectIds: nextIds });
                            }}
                            aria-label={`${u.name} access to ${p.name}`}
                            className="w-4 h-4 rounded accent-indigo-600 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>
                      );
                    })}
                    {canManage && (
                      <td className="py-3.5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {u.id !== currentUserId && (
                            <button
                              type="button"
                              onClick={() => void handleResetUserPassword(u)}
                              title={`Generate password reset token for ${u.name}`}
                              aria-label={`Reset password for ${u.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {u.id !== currentUserId && !isLastAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                void onUpdateUser(u.id, { status: u.status === 'disabled' ? 'active' : 'disabled' })
                              }
                              title={u.status === 'disabled' ? `Re-enable ${u.name}` : `Disable ${u.name}`}
                              aria-label={u.status === 'disabled' ? `Re-enable ${u.name}` : `Disable ${u.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                            >
                              {u.status === 'disabled' ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Ban className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                          {u.id !== currentUserId && !isLastAdmin && (
                            <button
                              type="button"
                              onClick={() => void onDeleteUser(u.id)}
                              aria-label={`Remove ${u.name}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Role Definitions & Active Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.values(ROLES).map((r) => (
            <div key={r.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full border mb-2 ${r.badge}`}>
                {r.label}
              </span>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{r.desc}</p>
            </div>
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Monitor className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                Your Active Sessions ({sessions.length})
              </h3>
              {sessions.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleRevokeOtherSessions()}
                  className="text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Sign out other devices
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold flex items-center gap-2">
                      <span className="truncate">{s.ipAddress || 'Local'}</span>
                      {s.id === currentSessionId && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      Started {formatRelativeTime(s.createdAt)} • {s.userAgent || 'Browser'}
                    </div>
                  </div>
                  {s.id !== currentSessionId && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 shrink-0"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleChangePassword} className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <h4 className="text-xs font-bold flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              Change Password
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                autoComplete="current-password"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (8+ chars)"
                autoComplete="new-password"
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={changingPw || newPassword.length < 8}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold"
            >
              {changingPw ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
