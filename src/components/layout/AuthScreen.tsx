import React, { useId, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarRange,
  Kanban,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Shield,
  Sun,
  UserPlus,
} from 'lucide-react';
import { ROLES } from '../../constants/rbac';
import { useWorkspace } from '../../context/WorkspaceContext';
import { api } from '../../services/api';
import { FlowBoardMark } from '../common/FlowBoardMark';
import { SegmentedControl } from '../common/UIPrimitives';

type PreviewTab = 'board' | 'timeline' | 'metrics';

function getInitialInviteFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (new URLSearchParams(window.location.search).get('invite') || '').trim();
  } catch {
    return '';
  }
}

interface AuthScreenProps {
  initialMode?: 'login' | 'register' | 'invite';
  onBackToOverview?: () => void;
}

export function AuthScreen({ initialMode, onBackToOverview }: AuthScreenProps = {}) {
  const {
    data,
    toggleTheme,
    allowDemoLogin,
    allowPublicRegistration,
    demoUsers,
    login,
    verify2fa,
    register,
    acceptInvite,
    demoLogin,
    addToast,
  } = useWorkspace();
  const initialInvite = getInitialInviteFromUrl();
  const [mode, setMode] = useState<'login' | 'invite' | 'register' | 'forgot' | 'totp'>(() =>
    initialInvite ? 'invite' : initialMode || 'login'
  );
  const [previewTab, setPreviewTab] = useState<PreviewTab>('board');
  const [orgName, setOrgName] = useState('');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [inviteToken, setInviteToken] = useState(initialInvite);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpChallenge, setTotpChallenge] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');

  const orgNameId = useId();
  const nameId = useId();
  const titleId = useId();
  const inviteId = useId();
  const emailId = useId();
  const passwordId = useId();
  const totpId = useId();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await login(email, password);
        if (res.requiresTotp && res.challengeToken) {
          setTotpChallenge(res.challengeToken);
          setTotpCode('');
          setMode('totp');
        }
      } else if (mode === 'totp') {
        await verify2fa(totpChallenge, totpCode.trim());
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email.trim());
        setRecoveryNotice(res.message);
        addToast('Recovery instructions dispatched', 'success');
      } else if (mode === 'invite') {
        const res = await acceptInvite(inviteToken.trim(), password);
        if (res.requiresTotp && res.challengeToken) {
          setTotpChallenge(res.challengeToken);
          setTotpCode('');
          setMode('totp');
        }
      } else {
        await register({
          name,
          email,
          password,
          title: title.trim() || undefined,
          orgName: orgName.trim() || undefined,
        });
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Request failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const authModeOptions = allowPublicRegistration
    ? ([
        { value: 'login', label: 'Sign in' },
        { value: 'invite', label: 'Accept invite', icon: KeyRound },
        { value: 'register', label: 'Register', icon: UserPlus },
      ] as const)
    : ([
        { value: 'login', label: 'Sign in' },
        { value: 'invite', label: 'Accept invite', icon: KeyRound },
      ] as const);

  return (
    <div className="min-h-screen w-full fb-ambient-shell flex flex-col lg:flex-row">
      {/* Left Warm Drafting Studio Showcase with Real Lighting, Frosted Glass & Interactive Preview */}
      <div className="lg:w-[58%] bg-[#121110] text-[#efebe4] p-7 sm:p-10 lg:p-14 flex flex-col justify-between relative overflow-hidden border-b lg:border-b-0 lg:border-r border-white/10">
        {/* Studio prism & ruler artwork warmly tinted to Terracotta Amber */}
        <img
          src="/assets/obsidian-hero.jpg"
          alt="Anodized black architectural ruler and smoked-glass prism refracting a warm terracotta light line"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-right opacity-90 pointer-events-none select-none"
          style={{ filter: 'sepia(0.32) hue-rotate(-195deg) saturate(1.25) contrast(1.04)' }}
        />
        {/* Ambient breathing studio light */}
        <div
          aria-hidden="true"
          className="fb-ambient-orb pointer-events-none absolute -top-24 -left-20 w-[420px] h-[420px] rounded-full blur-3xl"
          style={{ background: 'radial-gradient(circle, rgba(200,82,37,0.22) 0%, rgba(200,82,37,0) 70%)' }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(102deg, rgba(18,17,16,0.92) 0%, rgba(18,17,16,0.62) 48%, rgba(18,17,16,0.14) 100%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, rgba(18,17,16,0.45) 0%, rgba(18,17,16,0.08) 45%, rgba(18,17,16,0.88) 100%)',
          }}
        />

        {/* Brand Row */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <FlowBoardMark size={30} />
            <div className="flex items-baseline gap-2.5">
              <span className="font-display text-[17px] font-semibold tracking-[-0.02em] text-white">FlowBoard</span>
              <span className="font-mono text-xs text-slate-400">v5.0</span>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-xs text-slate-300 px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/10 backdrop-blur-xs">
            <Shield className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.6} aria-hidden="true" />
            Postgres + Server RBAC
          </span>
        </div>

        {/* Hero Headline + Interactive Frosted Glass Preview */}
        <div className="relative z-10 my-10 lg:my-0 space-y-7 max-w-xl fb-enter">
          <div className="space-y-3.5">
            <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-normal leading-[1.06] tracking-[-0.025em] text-[#efebe4]">
              Plan sprints, schedules, and budgets from one record
            </h1>
            <p className="text-sm sm:text-[15px] text-[#aba69c] max-w-md leading-relaxed">
              Unite sprint boards, critical-path timelines, requirements, budgets, and release tracking inside one
              fluid workspace.
            </p>
          </div>

          {/* Interactive Frosted-Glass Mini-Workspace Showcase with Cursor Spotlight */}
          <div className="fb-spotlight fb-card-interactive bg-[#181716]/76 border border-white/12 rounded-2xl p-5 backdrop-blur-2xl shadow-[0_28px_70px_rgba(0,0,0,0.55)]">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/8">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-500" aria-hidden="true" />
                <span className="text-xs font-medium text-white">Sprint 04 — Core Platform</span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">78%</span>
              </div>
              <div className="dark">
                <SegmentedControl
                  ariaLabel="Preview workspace view"
                  value={previewTab}
                  onChange={setPreviewTab}
                  options={[
                    { value: 'board', label: 'Board', icon: Kanban },
                    { value: 'timeline', label: 'Timeline', icon: CalendarRange },
                    { value: 'metrics', label: 'Metrics', icon: BarChart3 },
                  ]}
                />
              </div>
            </div>

            <div key={previewTab} className="pt-3.5 fb-view-enter min-h-[148px]">
              {previewTab === 'board' && (
                <div className="divide-y divide-white/6">
                  {[
                    { key: 'FB-14', title: 'Postgres optimistic lock & session store', state: 'In review', pts: '5p', active: true },
                    { key: 'FB-19', title: 'Critical-path dependency solver for Q3', state: 'In progress', pts: '3p', active: false },
                    { key: 'FB-22', title: 'Two-step expense approval audit ledger', state: 'Done', pts: '6p', active: false },
                  ].map((row) => (
                    <div key={row.key} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs text-slate-400 w-11 shrink-0 tabular-nums">{row.key}</span>
                        <span className="text-slate-100 truncate">{row.title}</span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`text-xs px-2 py-0.5 rounded-md border ${
                            row.active
                              ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                              : row.state === 'Done'
                              ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                              : 'bg-white/6 text-slate-300 border-white/10'
                          }`}
                        >
                          {row.state}
                        </span>
                        <span className="font-mono text-xs text-slate-400 tabular-nums w-6 text-right">{row.pts}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {previewTab === 'timeline' && (
                <div className="space-y-3 text-xs">
                  {[
                    { label: 'API Auth & Schema', start: '4%', width: '44%', critical: true },
                    { label: 'Sprint Board & JQL', start: '24%', width: '48%', critical: false },
                    { label: 'Release v5.0 Cutover', start: '58%', width: '36%', critical: true },
                  ].map((bar) => (
                    <div key={bar.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-200">{bar.label}</span>
                        <span className="font-mono text-slate-400">{bar.critical ? 'Critical path' : 'On track'}</span>
                      </div>
                      <div className="h-5 rounded-md bg-white/[0.04] border border-white/6 relative overflow-hidden">
                        <div
                          className={`absolute top-1 bottom-1 rounded-sm fb-progress-fill ${
                            bar.critical ? 'bg-indigo-500' : 'bg-slate-500/70'
                          }`}
                          style={{ left: bar.start, width: bar.width }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {previewTab === 'metrics' && (
                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/8">
                    <div className="text-xs text-slate-400">Sprint progress</div>
                    <div className="text-xl font-semibold tabular-nums text-white mt-1">14 / 18</div>
                    <div className="h-1.5 rounded-full bg-white/10 mt-2.5 overflow-hidden">
                      <div className="h-full w-[78%] rounded-full bg-indigo-500" />
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/8">
                    <div className="text-xs text-slate-400">Cost efficiency</div>
                    <div className="text-xl font-semibold tabular-nums text-emerald-400 mt-1">1.04</div>
                    <div className="text-xs text-slate-400 mt-2 font-mono">CPI on budget</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/8">
                    <div className="text-xs text-slate-400">Schedule index</div>
                    <div className="text-xl font-semibold tabular-nums text-white mt-1">0.98</div>
                    <div className="text-xs text-slate-400 mt-2 font-mono">SPI steady</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Meta */}
        <div className="relative z-10 pt-5 border-t border-white/8 flex items-center justify-between text-xs text-slate-400">
          <span>Scrypt auth • HTTP-only sessions • Field-level masking</span>
          <span className="font-mono text-xs text-slate-300">Production</span>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:w-[42%] flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between gap-2">
          {onBackToOverview ? (
            <button
              type="button"
              onClick={onBackToOverview}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.6} aria-hidden="true" />
              Product overview
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => void toggleTheme()}
            aria-label={data.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="fb-btn-glass !h-10 !px-4 !text-xs"
          >
            {data.theme === 'dark' ? <Sun className="w-4 h-4" strokeWidth={1.6} /> : <Moon className="w-4 h-4" strokeWidth={1.6} />}
            <span>{data.theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>

        <div className="w-full max-w-[420px] mx-auto space-y-6 my-8 fb-enter">
          <div className="space-y-1.5">
            <h2 className="font-display text-3xl sm:text-4xl font-normal tracking-[-0.02em] text-slate-900 dark:text-slate-50">
              {mode === 'login'
                ? 'Sign in'
                : mode === 'totp'
                ? 'Two-factor verification'
                : mode === 'forgot'
                ? 'Recover password'
                : mode === 'invite'
                ? 'Accept workspace invite'
                : 'Create account'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Enter your workspace credentials to continue'
                : mode === 'totp'
                ? 'Enter the 6-digit code from your authenticator app or a recovery code'
                : mode === 'forgot'
                ? 'Enter your work email to receive a single-use password reset link'
                : mode === 'invite'
                ? 'Set your password to activate your team invitation'
                : 'Create your own isolated team workspace and invite members'}
            </p>
          </div>

          <SegmentedControl
            ariaLabel="Authentication mode"
            value={mode === 'forgot' || mode === 'totp' ? 'login' : mode}
            onChange={(v) => {
              setRecoveryNotice('');
              setMode(v);
            }}
            options={authModeOptions}
            size="md"
            fullWidth
          />

          <form
            onSubmit={handleSubmit}
            className="fb-spotlight fb-glass space-y-4 p-6 sm:p-7 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.22)] dark:shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55)]"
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
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            )}

            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor={orgNameId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Team / Workspace name
                  </label>
                  <input
                    id={orgNameId}
                    type="text"
                    minLength={2}
                    maxLength={80}
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="Acme Product Studio"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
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
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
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
                    placeholder="Workspace Owner"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                </div>
              </>
            )}

            {mode === 'totp' && (
              <div>
                <label htmlFor={totpId} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Authenticator or recovery code
                </label>
                <input
                  id={totpId}
                  type="text"
                  required
                  autoFocus
                  autoComplete="one-time-code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456 or XXXX-XXXX"
                  className="w-full h-11 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base font-mono tracking-widest text-center text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            )}

            {mode !== 'invite' && mode !== 'totp' && (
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
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            )}

            {mode !== 'forgot' && mode !== 'totp' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor={passwordId} className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {mode === 'login' ? 'Password' : 'Set password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryNotice('');
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id={passwordId}
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors"
                />
                {mode === 'login' && allowDemoLogin && (
                  <p className="text-xs text-slate-500 mt-2 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                    Local seed password: <code className="font-mono text-slate-700 dark:text-slate-300">FlowBoard2026!</code>
                  </p>
                )}
              </div>
            )}

            {mode === 'forgot' && recoveryNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200">
                {recoveryNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="fb-btn-primary w-full !h-12 !text-[15px]"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
              )}
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign in'
                : mode === 'totp'
                ? 'Verify & Sign in'
                : mode === 'forgot'
                ? 'Send recovery link'
                : mode === 'invite'
                ? 'Activate account'
                : 'Create account'}
            </button>

            {(mode === 'forgot' || mode === 'totp') && (
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Back to sign in
              </button>
            )}
          </form>

          {allowDemoLogin && demoUsers.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">Local development accounts</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto pr-1">
                {demoUsers.map((u) => {
                  const roleMeta = ROLES[u.role];
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => void demoLogin(u.id)}
                      className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 fb-card-interactive text-left group"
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
                            <span className="font-mono text-xs text-slate-400">{roleMeta.label}</span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {u.email} • {u.title}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0 ml-2 transition-colors"
                        strokeWidth={1.6}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="text-center text-xs text-slate-400 font-mono">
          FlowBoard Enterprise • Encrypted workspace session
        </div>
      </div>
    </div>
  );
}
