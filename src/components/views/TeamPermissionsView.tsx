import React, { useEffect, useId, useState } from 'react';
import {
  Ban,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Lock,
  Monitor,
  Plus,
  Shield,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { api, type SessionInfo } from '../../services/api';
import type { PersonalApiToken, Project, RoleId, User, WorkspaceData } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { PageHeader } from '../common/UIPrimitives';

interface TeamPermissionsViewProps {
  users: User[];
  projects: Project[];
  currentUserId: string;
  currentUser?: User;
  canViewDirectory?: boolean;
  canManage: boolean;
  onWorkspaceUpdated?: (ws: WorkspaceData) => void;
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
  currentUser,
  canViewDirectory = true,
  canManage,
  onWorkspaceUpdated,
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

  // TOTP 2FA state
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpAuthUri: string; recoveryCodes: string[]; setupToken: string } | null>(null);
  const [totpEnablePw, setTotpEnablePw] = useState('');
  const [totpConfirmCode, setTotpConfirmCode] = useState('');
  const [totpDisablePw, setTotpDisablePw] = useState('');
  const [totpDisableCode, setTotpDisableCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);

  // Personal API Tokens & MCP state
  const [apiTokens, setApiTokens] = useState<PersonalApiToken[]>([]);
  const [newTokenName, setNewTokenName] = useState('');
  const [newTokenDays, setNewTokenDays] = useState('90');
  const [issuedPat, setIssuedPat] = useState<{ name: string; token: string } | null>(null);
  const [patBusy, setPatBusy] = useState(false);

  const nameId = useId();
  const emailId = useId();
  const titleId = useId();
  const roleId = useId();

  useEffect(() => {
    void (async () => {
      try {
        const [sessRes, tokRes] = await Promise.all([api.listSessions(), api.listApiTokens()]);
        setSessions(sessRes.sessions);
        setCurrentSessionId(sessRes.currentSessionId);
        setApiTokens(tokRes.tokens);
      } catch {
        // ignore
      }
    })();
  }, []);

  const handleStart2faSetup = async () => {
    setTotpBusy(true);
    try {
      const res = await api.setup2fa();
      setTotpSetup(res);
      setTotpEnablePw('');
      setTotpConfirmCode('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to initialize 2FA', 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpSetup || totpBusy) return;
    setTotpBusy(true);
    try {
      const res = await api.enable2fa({
        currentPassword: totpEnablePw,
        setupToken: totpSetup.setupToken,
        code: totpConfirmCode.trim(),
      });
      onWorkspaceUpdated?.(res.workspace);
      setTotpSetup(null);
      setTotpEnablePw('');
      setTotpConfirmCode('');
      onToast('Two-factor authentication enabled', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid 2FA code', 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpDisablePw || !totpDisableCode.trim() || totpBusy) return;
    setTotpBusy(true);
    try {
      const res = await api.disable2fa({
        currentPassword: totpDisablePw,
        code: totpDisableCode.trim(),
      });
      onWorkspaceUpdated?.(res.workspace);
      setTotpDisablePw('');
      setTotpDisableCode('');
      onToast('Two-factor authentication disabled', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to disable 2FA', 'error');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleCreatePat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenName.trim() || patBusy) return;
    setPatBusy(true);
    try {
      const days = newTokenDays === 'never' ? null : Number(newTokenDays) || 90;
      const res = await api.createApiToken(newTokenName.trim(), days);
      setApiTokens((prev) => [res.record, ...prev]);
      setIssuedPat({ name: res.record.name, token: res.token });
      setNewTokenName('');
      onToast('Personal API token created — copy it now', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create API token', 'error');
    } finally {
      setPatBusy(false);
    }
  };

  const handleRevokePat = async (tokenId: string) => {
    try {
      await api.revokeApiToken(tokenId);
      setApiTokens((prev) => prev.filter((t) => t.id !== tokenId));
      onToast('API token revoked', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to revoke token', 'error');
    }
  };

  const copyPlainText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`${label} copied to clipboard`, 'success');
    } catch {
      onToast(`Copy failed — copy ${label} manually`, 'error');
    }
  };

  const mcpEndpoint =
    typeof window !== 'undefined' ? `${window.location.origin}/api/v1/mcp` : 'https://flow-board-enterprise.vercel.app/api/v1/mcp';
  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        flowboard: {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${issuedPat?.token || 'fb_pat_YOUR_TOKEN_HERE'}`,
          },
        },
      },
    },
    null,
    2
  );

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
      if (res.resetToken) {
        setIssuedResetToken({ email: user.email, token: res.resetToken });
        onToast(`Generated single-use reset token for ${user.name}`, 'success');
      } else {
        onToast(`Password reset instructions emailed to ${user.name}`, 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to generate reset token', 'error');
    }
  };

  const adminCount = users.filter((u) => u.role === 'admin' && u.status === 'active').length;

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker="Workspace security"
        title={canViewDirectory ? 'Team & access control' : 'Account security & API'}
        subtitle={
          canViewDirectory
            ? `Server-enforced roles, 2FA, Personal API Tokens, MCP access, and project membership${!canManage ? ' (Read-only directory)' : ''}`
            : 'Manage your active sessions, password, two-factor authentication, and Personal API Tokens for MCP & integrations.'
        }
        actions={
          canViewDirectory && canManage ? (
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

      {canViewDirectory && (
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
              <label htmlFor={nameId} className="block text-xs font-semibold text-slate-500 mb-1">Full Name</label>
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
              <label htmlFor={emailId} className="block text-xs font-semibold text-slate-500 mb-1">Work Email</label>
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
              <label htmlFor={titleId} className="block text-xs font-semibold text-slate-500 mb-1">Title</label>
              <input
                id={titleId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Backend Engineer"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
            <div>
              <label htmlFor={roleId} className="block text-xs font-semibold text-slate-500 mb-1">Role</label>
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
                <label className="block text-xs font-semibold text-slate-500 mb-1">Rate ($/hr)</label>
                <input
                  type="number"
                  min={0}
                  value={hourlyRate}
                  onChange={(e) => setHourlyRate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">Cap (h/wk)</label>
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
                <div className="text-xs font-semibold text-slate-500 mb-1.5">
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
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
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
              <code className="block font-mono text-xs break-all text-emerald-800 dark:text-emerald-300">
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
              <code className="block mt-1 font-mono text-xs break-all text-amber-800 dark:text-amber-300">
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
                  <th key={p.id} className="py-3 px-3 text-center font-mono text-xs font-medium">{p.key}</th>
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
                              <span className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 capitalize">
                                {u.status}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400">{u.email} • {u.title}</div>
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
      )}

      {/* Two-Factor Authentication (2FA) & Personal API Tokens / MCP Server */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* TOTP 2FA Card */}
        <div className="fb-glass bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                <Smartphone className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                Two-Factor Authentication (TOTP 2FA)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Protect your account with Google Authenticator, 1Password, Authy, or Apple Passwords plus 8 single-use recovery codes.
              </p>
            </div>
            <span
              className={`text-xs font-medium px-2.5 py-1 rounded-full shrink-0 ${
                currentUser?.totpEnabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-white/8 text-slate-500 dark:text-slate-400'
              }`}
            >
              {currentUser?.totpEnabled ? 'Enabled' : 'Not enabled'}
            </span>
          </div>

          {!currentUser?.totpEnabled && !totpSetup && (
            <button
              type="button"
              disabled={totpBusy}
              onClick={() => void handleStart2faSetup()}
              className="fb-btn-primary !h-10 !px-4 !text-xs"
            >
              <ShieldCheck className="w-4 h-4" /> Set up 2FA Authenticator
            </button>
          )}

          {totpSetup && (
            <form onSubmit={handleEnable2fa} className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-100">1. Add this setup key to your Authenticator app</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 p-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-white/10 font-mono text-xs break-all">
                    {totpSetup.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyPlainText(totpSetup.secret, '2FA Secret')}
                    className="fb-btn-glass !h-8 !px-2.5 !text-xs shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" /> Key
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyPlainText(totpSetup.otpAuthUri, 'otpauth URI')}
                    className="fb-btn-glass !h-8 !px-2.5 !text-xs shrink-0"
                  >
                    URI
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">2. Save your 8 single-use recovery codes</span>
                  <button
                    type="button"
                    onClick={() => void copyPlainText(totpSetup.recoveryCodes.join('\n'), 'Recovery codes')}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                  >
                    Copy all
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-xs">
                  {totpSetup.recoveryCodes.map((c) => (
                    <span key={c} className="px-2 py-1 rounded bg-white dark:bg-slate-950 border border-slate-200 dark:border-white/10 text-center">
                      {c}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-100">3. Confirm password and enter the 6-digit code to activate</div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    required
                    value={totpEnablePw}
                    onChange={(e) => setTotpEnablePw(e.target.value)}
                    placeholder="Current password"
                    autoComplete="current-password"
                    className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 text-xs"
                  />
                  <input
                    type="text"
                    required
                    minLength={6}
                    maxLength={8}
                    value={totpConfirmCode}
                    onChange={(e) => setTotpConfirmCode(e.target.value)}
                    placeholder="123456"
                    className="w-32 h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 font-mono text-xs"
                  />
                  <button type="submit" disabled={totpBusy} className="fb-btn-primary !h-9 !px-4 !text-xs">
                    Verify &amp; Enable
                  </button>
                  <button type="button" onClick={() => setTotpSetup(null)} className="fb-btn-glass !h-9 !px-3 !text-xs">
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}

          {currentUser?.totpEnabled && (
            <form onSubmit={handleDisable2fa} className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10">
              <input
                type="password"
                required
                value={totpDisablePw}
                onChange={(e) => setTotpDisablePw(e.target.value)}
                placeholder="Current password"
                autoComplete="current-password"
                className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 text-xs"
              />
              <input
                type="text"
                required
                minLength={6}
                maxLength={24}
                value={totpDisableCode}
                onChange={(e) => setTotpDisableCode(e.target.value)}
                placeholder="6-digit or recovery code"
                className="flex-1 min-w-[160px] h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 font-mono text-xs"
              />
              <button
                type="submit"
                disabled={totpBusy}
                className="px-3.5 h-9 rounded-lg border border-rose-300 dark:border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-semibold"
              >
                Disable 2FA
              </button>
            </form>
          )}
        </div>

        {/* Personal API Tokens & Built-in MCP Server Card */}
        <div className="fb-glass bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <Bot className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Personal API Tokens &amp; MCP Server
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Connect Claude, Cursor, Antigravity, CI scripts, or Zapier via <code className="font-mono">/api/v1/mcp</code> under your exact RBAC role.
            </p>
          </div>

          <form onSubmit={handleCreatePat} className="flex flex-wrap gap-2">
            <input
              required
              minLength={2}
              maxLength={60}
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              placeholder="Token name (e.g. Claude MCP, GitHub Actions)"
              className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 text-xs"
            />
            <select
              aria-label="Token expiry"
              value={newTokenDays}
              onChange={(e) => setNewTokenDays(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950 text-xs"
            >
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
              <option value="never">No expiry</option>
            </select>
            <button type="submit" disabled={patBusy} className="fb-btn-primary !h-9 !px-3.5 !text-xs">
              <Plus className="w-3.5 h-3.5" /> Create Token
            </button>
          </form>

          {issuedPat && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-1.5 text-xs">
              <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                Copy token for "{issuedPat.name}" now — it will never be shown again:
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 font-mono text-xs break-all text-emerald-800 dark:text-emerald-300">
                  {issuedPat.token}
                </code>
                <button
                  type="button"
                  onClick={() => void copyPlainText(issuedPat.token, 'API token')}
                  className="fb-btn-primary !h-8 !px-3 !text-xs shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
            </div>
          )}

          {apiTokens.length > 0 && (
            <div className="space-y-1.5 max-h-36 overflow-y-auto">
              {apiTokens.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/8 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {t.name}{' '}
                      <span className="font-mono text-slate-400 font-normal">({t.prefix}…)</span>
                    </div>
                    <div className="text-xs text-slate-400">
                      {t.lastUsedAt ? `Used ${formatRelativeTime(t.lastUsedAt)}` : 'Never used'}
                      {t.expiresAt ? ` • Expires ${t.expiresAt.slice(0, 10)}` : ' • No expiry'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevokePat(t.id)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 shrink-0"
                  >
                    Revoke
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">MCP Client Configuration (JSON)</span>
              <button
                type="button"
                onClick={() => void copyPlainText(mcpSnippet, 'MCP config')}
                className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
              >
                <Copy className="w-3 h-3" /> Copy config
              </button>
            </div>
            <pre className="p-2.5 rounded-xl bg-slate-950 text-slate-200 font-mono text-xs overflow-x-auto leading-relaxed">
              {mcpSnippet}
            </pre>
          </div>
        </div>
      </div>

      {/* Role Definitions & Active Sessions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.values(ROLES).map((r) => (
            <div key={r.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border mb-2 ${r.badge}`}>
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
                  className="text-xs font-semibold text-rose-600 hover:underline"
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
                        <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 truncate">
                      Started {formatRelativeTime(s.createdAt)} • {s.userAgent || 'Browser'}
                    </div>
                  </div>
                  {s.id !== currentSessionId && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeSession(s.id)}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 shrink-0"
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
