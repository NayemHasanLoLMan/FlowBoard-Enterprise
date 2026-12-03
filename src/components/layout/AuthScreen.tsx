import React, { useId, useState } from 'react';
import { ArrowRight, KeyRound, Layers, Lock, Shield, UserPlus } from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';

export function AuthScreen() {
  const { allowDemoLogin, allowPublicRegistration, demoUsers, login, register, acceptInvite, demoLogin } = useWorkspace();
  const [mode, setMode] = useState<'login' | 'invite' | 'register'>('login');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [email, setEmail] = useState('alex@flowboard.io');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const nameId = useId();
  const titleId = useId();
  const inviteId = useId();
  const emailId = useId();
  const passwordId = useId();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'invite') {
        await acceptInvite(inviteToken.trim(), password);
      } else {
        await register({ name, email, password, title });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Left Hero Panel */}
      <div className="lg:w-1/2 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white p-8 lg:p-16 flex flex-col justify-between relative overflow-hidden">
        <div
          className="absolute inset-0 opacity-20 pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #6366f1 0%, transparent 50%)' }}
        />
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-12">
            <div className="w-10 h-10 rounded-xl bg-indigo-500 flex items-center justify-center shadow-lg shadow-indigo-500/30">
              <Layers className="w-6 h-6 text-white" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight">FlowBoard Enterprise</div>
              <div className="text-xs text-indigo-300 font-medium">Full-Lifecycle Project Management Platform</div>
            </div>
          </div>

          <h1 className="text-3xl lg:text-5xl font-bold leading-tight tracking-tight mb-6">
            One unified command center for enterprise delivery.
          </h1>
          <p className="text-slate-300 text-base lg:text-lg max-w-lg leading-relaxed mb-10">
            Plan roadmaps with Critical Path Gantt scheduling, run sprints, track EVM budgets, collaborate on versioned
            docs, and automate workflows — backed by server-enforced RBAC and real-time sync.
          </p>

          <div className="grid grid-cols-2 gap-4 max-w-lg">
            {[
              ['Server-Enforced RBAC', 'Field-level budget & rate masking'],
              ['EVM Financial Engine', 'CPI, SPI, EAC & two-step approvals'],
              ['Interactive Gantt + CPM', 'Drag reschedule, resize & critical path'],
              ['AST Workflow Engine', 'Multi-condition rules & real-time WS'],
            ].map(([featTitle, desc]) => (
              <div key={featTitle} className="bg-white/5 border border-white/10 rounded-xl p-3.5 backdrop-blur-sm">
                <div className="text-sm font-semibold text-white">{featTitle}</div>
                <div className="text-xs text-slate-400 mt-0.5">{desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 mt-12 pt-6 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <span className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            Scrypt Auth • HTTP-Only Sessions • Server RBAC
          </span>
          <span>v4.0 Production</span>
        </div>
      </div>

      {/* Right Auth Panel */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 lg:p-14">
        <div className="w-full max-w-md space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                {mode === 'login' ? 'Sign in to workspace' : mode === 'invite' ? 'Accept workspace invite' : 'Create your account'}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {mode === 'login'
                  ? 'Authenticate with your verified workspace credentials.'
                  : mode === 'invite'
                  ? 'Enter the single-use invitation token provided by your admin.'
                  : 'Register a new team member account with password security.'}
              </p>
            </div>
          </div>

          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('invite')}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                mode === 'invite'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              Accept Invite
            </button>
            {allowPublicRegistration && (
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                Register
              </button>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="space-y-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm"
          >
            {mode === 'invite' && (
              <div>
                <label htmlFor={inviteId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Invitation Token
                </label>
                <input
                  id={inviteId}
                  type="text"
                  required
                  minLength={10}
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste invite token from your admin..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor={nameId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id={nameId}
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jordan Taylor"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor={titleId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Job Title
                  </label>
                  <input
                    id={titleId}
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Senior Software Engineer"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </>
            )}

            {mode !== 'invite' && (
              <div>
                <label htmlFor={emailId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <input
                  id={emailId}
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}

            <div>
              <label htmlFor={passwordId} className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {mode === 'login' ? 'Password' : 'Set Password'}
              </label>
              <input
                id={passwordId}
                type="password"
                required
                minLength={mode === 'login' ? 1 : 8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Enter your password' : 'Minimum 8 characters'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {mode === 'login' && allowDemoLogin && (
                <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
                  <KeyRound className="w-3 h-3" aria-hidden="true" />
                  Seeded local password: <code className="font-mono text-slate-600 dark:text-slate-300">FlowBoard2026!</code>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              {submitting
                ? 'Authenticating...'
                : mode === 'login'
                ? 'Sign In'
                : mode === 'invite'
                ? 'Activate Account'
                : 'Create Account'}
            </button>
          </form>

          {allowDemoLogin && demoUsers.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Local Dev Quick Sign-In (RBAC Test)
                </span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto pr-1">
                {demoUsers.map((u) => {
                  const roleMeta = ROLES[u.role];
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => void demoLogin(u.id)}
                      className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-sm transition-all text-left group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>
                          {u.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{u.name}</span>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${roleMeta.badge}`}>
                              {roleMeta.label}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{u.email} • {u.title}</div>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0 ml-2" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
