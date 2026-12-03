import React, { useEffect, useId, useState } from 'react';
import { Monitor, Plus, Shield, Trash2, UserPlus } from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { api, type SessionInfo } from '../../services/api';
import type { Project, RoleId, User } from '../../types';
import { formatRelativeTime } from '../../utils/dates';

interface TeamPermissionsViewProps {
  users: User[];
  projects: Project[];
  currentUserId: string;
  canManage: boolean;
  onUpdateUser: (
    userId: string,
    patch: Partial<Pick<User, 'role' | 'projectIds' | 'hourlyRate' | 'weeklyCapacity'>>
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
  }) => Promise<void>;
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

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string>('');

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

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    await onInviteUser({
      name: name.trim(),
      email: email.trim(),
      title: title.trim() || 'Team Member',
      department: 'Engineering',
      role,
      hourlyRate: Math.max(0, Number(hourlyRate) || 0),
      weeklyCapacity: Math.max(1, Number(weeklyCapacity) || 40),
      projectIds: projects.slice(0, 1).map((p) => p.id),
    });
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

  const adminCount = users.filter((u) => u.role === 'admin' && u.status === 'active').length;

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Role-Based Access Control (RBAC) Matrix
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Server-enforced roles, hourly rates, capacities, and project membership.{' '}
              {!canManage && '(Read-only access)'}
            </p>
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowInvite((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              Invite Member
            </button>
          )}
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
                <Plus className="w-3.5 h-3.5" /> Create User
              </button>
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-3 pr-4">Member</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Rate &amp; Cap</th>
                {projects.map((p) => (
                  <th key={p.id} className="py-3 px-3 text-center">{p.key}</th>
                ))}
                {canManage && <th className="py-3 pl-3 text-right">Actions</th>}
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
                          <div className="font-semibold text-slate-900 dark:text-white">{u.name}</div>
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

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
            <Monitor className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Your Active Sessions ({sessions.length})
          </h3>
          <div className="space-y-2 max-h-52 overflow-y-auto">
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
      </div>
    </div>
  );
}
