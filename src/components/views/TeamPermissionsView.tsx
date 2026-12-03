import { ROLES } from '../../constants/rbac';
import type { Project, RoleId, User } from '../../types';

interface TeamPermissionsViewProps {
  users: User[];
  projects: Project[];
  canManage: boolean;
  onUpdateUserRole: (userId: string, newRole: RoleId) => void;
  onToggleUserProject: (userId: string, projectId: string) => void;
}

export function TeamPermissionsView({
  users,
  projects,
  canManage,
  onUpdateUserRole,
  onToggleUserProject,
}: TeamPermissionsViewProps) {
  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">User Roles & Project Access Matrix</h2>
            <p className="text-xs text-slate-500">
              Control workspace roles and per-project visibility. {!canManage && '(Read-only for PM)'}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold uppercase text-slate-500">
                <th className="px-5 py-3">Member</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Rate / Cap</th>
                {projects.map((p) => (
                  <th key={p.id} className="px-4 py-3 text-center">
                    {p.key}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center`}
                      >
                        {u.initials}
                      </span>
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
                        <p className="text-[11px] text-slate-400">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <select
                      disabled={!canManage}
                      value={u.role}
                      onChange={(e) => onUpdateUserRole(u.id, e.target.value as RoleId)}
                      className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none disabled:opacity-60"
                    >
                      {Object.values(ROLES).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-5 py-3.5 text-slate-500">
                    ${u.hourlyRate}/hr • {u.weeklyCapacity}h
                  </td>
                  {projects.map((p) => {
                    const hasAccess = u.role === 'admin' || (u.projectIds || []).includes(p.id);
                    return (
                      <td key={p.id} className="px-4 py-3.5 text-center">
                        <input
                          type="checkbox"
                          checked={hasAccess}
                          disabled={!canManage || u.role === 'admin'}
                          onChange={() => onToggleUserProject(u.id, p.id)}
                          aria-label={`Access for ${u.name} to ${p.name}`}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
