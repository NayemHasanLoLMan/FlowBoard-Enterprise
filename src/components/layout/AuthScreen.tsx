import React, { useId, useState } from 'react';
import { ArrowRight, KeyRound, Lock, Shield, UserPlus } from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { FlowBoardMark } from '../common/FlowBoardMark';

export function AuthScreen() {
  const { allowDemoLogin, allowPublicRegistration, demoUsers, login, register, acceptInvite, demoLogin } = useWorkspace();
  const [mode, setMode] = useState<'login' | 'invite' | 'register'>('login');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [email, setEmail] = useState('');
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
      {/* Left Editorial Drafting Studio Panel */}
      <div className="lg:w-[54%] bg-[#141413] text-[#efebe4] p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden border-b lg:border-b-0 lg:border-r border-white/8">
        {/* Bespoke studio still-life artwork blended seamlessly into #141413 canvas */}
        <img
          src="/assets/drafting-studio-hero.svg"
          alt="Architectural drafting construction lines, critical-path schedule plates, and precision scale ruler"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-right opacity-75 pointer-events-none select-none"
          style={{
            maskImage: 'linear-gradient(110deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.5) 48%, rgba(0,0,0,0.92) 100%)',
            WebkitMaskImage:
              'linear-gradient(110deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.5) 48%, rgba(0,0,0,0.92) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(20,20,19,0.72) 0%, rgba(20,20,19,0.28) 45%, rgba(20,20,19,0.92) 100%)',
          }}
        />

        {/* Brand Row */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <FlowBoardMark size={30} />
            <div className="flex items-baseline gap-2.5">
              <span className="text-[17px] font-medium tracking-[-0.01em] text-[#efebe4]">FlowBoard</span>
              <span className="font-mono text-[11px] text-[#847f76]">v5.0</span>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[11px] text-[#a8a399]">
            <Shield className="w-3.5 h-3.5 text-[#4cc38a]" strokeWidth={1.5} aria-hidden="true" />
            Server RBAC &amp; Postgres
          </span>
        </div>

        {/* Editorial Headline & Live Product Moment */}
        <div className="relative z-10 my-12 lg:my-0 space-y-8 max-w-xl fb-enter">
          <div className="space-y-4">
            <h1 className="font-display text-4xl lg:text-[52px] font-normal leading-[1.06] tracking-[-0.025em] text-[#efebe4]">
              Plan sprints, schedules, and budgets from one record
            </h1>
            <p className="text-[15px] lg:text-base text-[#a8a399] max-w-md leading-relaxed">
              Delivery software for engineering and product teams — uniting sprint boards, critical-path timelines,
              earned-value tracking, and versioned specs.
            </p>
          </div>

          {/* Coded Product Moment: Live Sprint & Delivery Ledger */}
          <div className="bg-[#191817]/92 border border-white/10 rounded-2xl p-5 backdrop-blur-[2px] shadow-[0_16px_40px_rgba(0,0,0,0.35)]">
            <div className="flex items-center justify-between gap-4 pb-3.5 border-b border-white/8">
              <div className="flex items-center gap-2.5">
                <span className="w-2 h-2 rounded-full bg-[#c85225]" aria-hidden="true" />
                <span className="text-[13px] font-medium text-[#efebe4]">Sprint 04 — Core Platform</span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-[#a8a399]">
                <span>14 / 18 pts</span>
                <span className="text-[#4cc38a]">CPI 1.04</span>
              </div>
            </div>

            <div className="divide-y divide-white/6 mt-1">
              {[
                { key: 'FB-14', title: 'Postgres session store & optimistic locking', meta: 'In review', pts: '5 pts', accent: true },
                { key: 'FB-19', title: 'Critical-path dependency solver for Q3 release', meta: 'In progress', pts: '3 pts', accent: false },
                { key: 'FB-22', title: 'Two-step expense approval audit ledger', meta: 'Done', pts: '6 pts', accent: false },
              ].map((row) => (
                <div key={row.key} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono text-[11px] text-[#847f76] w-12 shrink-0 tabular-nums">{row.key}</span>
                    <span className="text-[#efebe4]/90 truncate">{row.title}</span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`text-[11px] ${row.accent ? 'text-[#dd774d]' : 'text-[#847f76]'}`}>{row.meta}</span>
                    <span className="font-mono text-[11px] text-[#847f76] tabular-nums w-10 text-right">{row.pts}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 pt-3 border-t border-white/8 flex items-center gap-3">
              <div className="flex-1 h-1.5 rounded-full bg-white/8 overflow-hidden">
                <div className="h-full w-[78%] rounded-full bg-[#c85225]" />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#a8a399]">78%</span>
            </div>
          </div>
        </div>

        {/* Footer Meta */}
        <div className="relative z-10 pt-5 border-t border-white/8 flex items-center justify-between text-xs text-[#847f76]">
          <span>Scrypt authentication • HTTP-only sessions • Field-level masking</span>
          <span className="font-mono text-[11px]">Production</span>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:w-[46%] flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-slate-50 dark:bg-slate-950">
        <div className="w-full max-w-[400px] space-y-6 fb-enter">
          <div className="space-y-1.5">
            <h2 className="font-display text-3xl font-normal tracking-[-0.02em] text-slate-900 dark:text-slate-100">
              {mode === 'login' ? 'Sign in' : mode === 'invite' ? 'Accept workspace invite' : 'Create account'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Enter your workspace credentials to continue'
                : mode === 'invite'
                ? 'Paste the single-use invitation token from your administrator'
                : 'Register a team account with password authentication'}
            </p>
          </div>

          <div className="flex rounded-lg bg-slate-100 dark:bg-slate-900 p-1 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex-1 h-8 text-xs font-medium rounded-md transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setMode('invite')}
              className={`flex-1 h-8 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                mode === 'invite'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
              Accept invite
            </button>
            {allowPublicRegistration && (
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`flex-1 h-8 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
                Register
              </button>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="space-y-4 bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
          >
            {mode === 'invite' && (
              <div>
                <label htmlFor={inviteId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Invitation token
                </label>
                <input
                  id={inviteId}
                  type="text"
                  required
                  minLength={10}
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste invite token"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
                />
              </div>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor={nameId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Full name
                  </label>
                  <input
                    id={nameId}
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Jordan Taylor"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
                  />
                </div>
                <div>
                  <label htmlFor={titleId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Job title
                  </label>
                  <input
                    id={titleId}
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Senior Software Engineer"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </>
            )}

            {mode !== 'invite' && (
              <div>
                <label htmlFor={emailId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Work email
                </label>
                <input
                  id={emailId}
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
                />
              </div>
            )}

            <div>
              <label htmlFor={passwordId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {mode === 'login' ? 'Password' : 'Set password'}
              </label>
              <input
                id={passwordId}
                type="password"
                required
                minLength={mode === 'login' ? 1 : 8}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
              />
              {mode === 'login' && allowDemoLogin && (
                <p className="text-xs text-slate-500 mt-2 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                  Local seed password: <code className="font-mono text-slate-700 dark:text-slate-300">FlowBoard2026!</code>
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition-[background-color,transform]"
            >
              <Lock className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" />
              {submitting
                ? 'Authenticating'
                : mode === 'login'
                ? 'Sign in'
                : mode === 'invite'
                ? 'Activate account'
                : 'Create account'}
            </button>
          </form>

          {allowDemoLogin && demoUsers.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">Local development accounts</span>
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
                      className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors text-left group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-medium flex items-center justify-center shrink-0`}
                        >
                          {u.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{u.name}</span>
                            <span className="font-mono text-[11px] text-slate-400">{roleMeta.label}</span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {u.email} • {u.title}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        className="w-4 h-4 text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 shrink-0 ml-2 transition-colors"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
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
