import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Eye, EyeOff, KeyRound, Lock, MailCheck, ShieldCheck } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { AuthUser, Locale, ThemeId } from '../types';
import { apiClient, setAuthToken } from '../lib/apiClient';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  evaluatePasswordStrength,
  validateNewPassword,
} from '../utils/password';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemePalettePicker } from './ThemePalettePicker';

interface AuthGateProps {
  initialized: boolean;
  statusLoading?: boolean;
  adminLoginId: string;
  initialResetToken?: string | null;
  onClearResetToken?: () => void;
  locale: Locale;
  onChangeLocale: (l: Locale) => void;
  theme: ThemeId;
  onChangeTheme: (t: ThemeId) => void;
  t: TranslationDict;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthMode = 'login' | 'forgot' | 'reset';

const LOCALES: Locale[] = ['ko', 'en', 'id'];

export const AuthGate: React.FC<AuthGateProps> = ({
  initialized,
  statusLoading = false,
  adminLoginId,
  initialResetToken = null,
  onClearResetToken,
  locale,
  onChangeLocale,
  theme,
  onChangeTheme,
  t,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>(() => (initialized && initialResetToken ? 'reset' : 'login'));
  const [loginId, setLoginId] = useState(initialized ? '' : (adminLoginId ?? ''));
  const [password, setPassword] = useState('');
  const [setupSecret, setSetupSecret] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Forgot & Reset Password state
  const [forgotLoginId, setForgotLoginId] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);

  const [resetToken, setResetToken] = useState(initialResetToken ?? '');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetNew, setShowResetNew] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetCompletedLoginId, setResetCompletedLoginId] = useState<string | null>(null);

  useEffect(() => {
    if (!initialized && adminLoginId) {
      setLoginId(adminLoginId);
      setMode('login');
    }
  }, [initialized, adminLoginId]);

  useEffect(() => {
    if (initialized && initialResetToken) {
      setResetToken(initialResetToken);
      setResetCompletedLoginId(null);
      setError('');
      setMode('reset');
    }
  }, [initialized, initialResetToken]);

  const resetStrength = useMemo(() => evaluatePasswordStrength(resetNewPassword), [resetNewPassword]);
  const resetStrengthLabel = useMemo(() => {
    if (resetStrength.score <= 1) return t.auth.strengthWeak;
    if (resetStrength.score === 2) return t.auth.strengthFair;
    if (resetStrength.score === 3) return t.auth.strengthGood;
    return t.auth.strengthStrong;
  }, [resetStrength.score, t.auth]);

  const resetStrengthTone =
    resetStrength.score <= 1
      ? 'bg-[var(--kcn-danger)]'
      : resetStrength.score === 2
      ? 'bg-amber-500'
      : 'bg-[var(--kcn-ok)]';

  const switchToMode = (nextMode: AuthMode) => {
    setError('');
    if (nextMode === 'forgot') {
      if (!forgotLoginId && loginId.trim()) {
        setForgotLoginId(loginId.trim());
      }
      setForgotSent(false);
    }
    if (nextMode === 'reset') {
      setResetCompletedLoginId(null);
    }
    if (nextMode === 'login') {
      onClearResetToken?.();
    }
    setMode(nextMode);
  };

  const handleSubmitLoginOrBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!initialized) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(t.auth.passwordMinLength);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.auth.passwordMismatch);
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiClient.bootstrapAdmin(password, setupSecret);
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : t.auth.invalidCredentials);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!loginId.trim() || !password) {
      setError(t.auth.invalidCredentials);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.login(loginId.trim(), password);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.invalidCredentials);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedLogin = forgotLoginId.trim();
    const trimmedEmail = forgotEmail.trim();

    if (!trimmedLogin) {
      setError(t.auth.invalidCredentials);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError(t.auth.invalidEmailFormat);
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.forgotPassword(trimmedLogin, trimmedEmail);
      setForgotSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.invalidEmailFormat);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedToken = resetToken.trim();
    if (!trimmedToken) {
      setError(t.auth.resetCodeRequired);
      return;
    }

    const validation = validateNewPassword(resetNewPassword);
    if (!validation.ok) {
      setError(validation.code === 'max_length' ? t.auth.passwordMaxLength : t.auth.passwordMinLength);
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError(t.auth.passwordMismatch);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.resetPassword(trimmedToken, resetNewPassword);
      setResetCompletedLoginId(res.loginId);
      setResetToken('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      onClearResetToken?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.invalidCredentials);
    } finally {
      setSubmitting(false);
    }
  };

  const effectiveMode: AuthMode = initialized ? mode : 'login';

  return (
    <div className="min-h-screen bg-[var(--kcn-bg)] text-[var(--kcn-text)] flex flex-col">
      {/* Minimal Top Bar */}
      <header className="w-full border-b border-[var(--kcn-border)] px-4 sm:px-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 sm:py-4 flex items-center justify-end gap-3 sm:gap-4">
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap justify-end">
          <div className="flex items-center gap-1 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1">
            {LOCALES.map((loc) => (
              <button
                key={loc}
                type="button"
                onClick={() => onChangeLocale(loc)}
                className={`px-2.5 py-1.5 sm:py-1 text-sm font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  locale === loc
                    ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-semibold'
                    : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                }`}
              >
                {loc.toUpperCase()}
              </button>
            ))}
          </div>

          <ThemePalettePicker
            theme={theme ?? 'dark'}
            locale={locale}
            onChangeTheme={onChangeTheme}
            ariaLabel="Theme"
            compact
          />

          <PWAInstallButton label={t.common.installApp} compact />
        </div>
      </header>

      {/* Main Two-Column Centered Enterprise Layout */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-10 sm:py-10">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Institutional Brief */}
          <section className="lg:col-span-7 space-y-6 sm:space-y-7">
            <div className="space-y-4">
              <p className="text-sm sm:text-base font-mono font-medium text-[var(--kcn-text-muted)] break-words">
                {t.brandName} · {t.brandDomain}
              </p>
              <h1 className="text-[28px] leading-[38px] sm:h-[130px] sm:text-[40px] sm:leading-[56px] font-bold tracking-tight text-[var(--kcn-text)]">
                Korean Center Global Network
                <br />
                Membership Portal
              </h1>
              <p className="text-base sm:text-lg leading-relaxed text-[var(--kcn-text-muted)] max-w-xl">
                {t.auth.portalSubtitle}
              </p>
            </div>

            <div className="border-t border-[var(--kcn-border)] pt-5 sm:pt-6 space-y-3.5 text-sm sm:text-[15px] leading-relaxed text-[var(--kcn-text-muted)]">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[var(--kcn-accent)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t.auth.noCookiesNote}</span>
              </div>
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-[var(--kcn-accent)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t.auth.adminIssuedHint}</span>
              </div>
            </div>
          </section>

          {/* Right Form Surface */}
          <section className="lg:col-span-5 rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-5 sm:p-9">
            {effectiveMode === 'login' && (
              <>
                <h2 className="text-2xl font-bold tracking-tight text-[var(--kcn-text)]">
                  {initialized ? t.auth.loginHeading : t.auth.setupHeading}
                </h2>

                {!initialized && (
                  <p className="mt-2.5 text-sm sm:text-[15px] leading-relaxed text-[var(--kcn-text-muted)]">
                    {t.auth.setupNotice}
                  </p>
                )}

                <form onSubmit={handleSubmitLoginOrBootstrap} className="mt-7 space-y-5">
                  {!initialized && (
                    <div>
                      <label htmlFor="kcn-setup-secret" className="block text-sm font-semibold text-[var(--kcn-text)] mb-2">
                        {t.auth.setupSecretLabel}
                      </label>
                      <input
                        id="kcn-setup-secret"
                        type="password"
                        autoComplete="off"
                        value={setupSecret}
                        onChange={(e) => setSetupSecret(e.target.value)}
                        required
                        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-3 text-base text-[var(--kcn-text)] focus:outline-none focus:border-[var(--kcn-accent)]"
                      />
                    </div>
                  )}
                  <div>
                    <label
                      htmlFor="kcn-login-id"
                      className="block text-sm font-semibold text-[var(--kcn-text)] mb-2"
                    >
                      {t.auth.loginIdLabel}
                    </label>
                    <input
                      id="kcn-login-id"
                      type="text"
                      autoComplete="username"
                      value={(initialized ? loginId : adminLoginId) ?? ''}
                      readOnly={!initialized}
                      onChange={(e) => setLoginId(e.target.value)}
                      placeholder={t.auth.loginIdPlaceholder}
                      required
                      className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-3 text-base font-mono text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40 read-only:opacity-90"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <label
                        htmlFor="kcn-password"
                        className="block text-sm font-semibold text-[var(--kcn-text)]"
                      >
                        {t.auth.passwordLabel}
                      </label>
                      {initialized && (
                        <button
                          type="button"
                          onClick={() => switchToMode('forgot')}
                          className="text-xs sm:text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                        >
                          {t.auth.forgotPasswordLink}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="kcn-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={initialized ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={initialized ? 1 : MIN_PASSWORD_LENGTH}
                        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-4 pr-12 py-3 text-base text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? t.auth.hidePassword : t.auth.showPassword}
                        aria-pressed={showPassword}
                        className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)] transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <Eye className="w-5 h-5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {!initialized && (
                    <div>
                      <label
                        htmlFor="kcn-password-confirm"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-2"
                      >
                        {t.auth.confirmPasswordLabel}
                      </label>
                      <div className="relative">
                        <input
                          id="kcn-password-confirm"
                          type={showConfirmPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-4 pr-12 py-3 text-base text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? t.auth.hidePassword : t.auth.showPassword}
                          aria-pressed={showConfirmPassword}
                          className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)] transition-colors cursor-pointer"
                        >
                          {showConfirmPassword ? (
                            <EyeOff className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Eye className="w-5 h-5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {error && (
                    <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || statusLoading}
                    className="w-full rounded-lg bg-[var(--kcn-accent)] px-5 py-3.5 text-base font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {submitting || statusLoading
                      ? t.common.loading
                      : initialized
                      ? t.auth.loginBtn
                      : t.auth.setupBtn}
                  </button>
                </form>
              </>
            )}

            {effectiveMode === 'forgot' && (
              <>
                <button
                  type="button"
                  aria-label={t.auth.backToLoginBtn}
                  title={t.auth.backToLoginBtn}
                  onClick={() => switchToMode('login')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer mb-4"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>

                <h2 className="text-2xl font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.auth.forgotHeading}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--kcn-text-muted)]">
                  {t.auth.forgotDesc}
                </p>

                {forgotSent ? (
                  <div className="mt-6 space-y-5">
                    <div
                      role="status"
                      className="rounded-lg border border-[var(--kcn-ok)]/40 bg-[var(--kcn-ok)]/10 p-4 space-y-2"
                    >
                      <div className="flex items-center gap-2 text-sm font-bold text-[var(--kcn-ok)]">
                        <MailCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>{t.auth.forgotSentTitle}</span>
                      </div>
                      <p className="text-sm leading-relaxed text-[var(--kcn-text)]">
                        {t.auth.forgotSentDesc}
                      </p>
                    </div>

                    <p className="text-xs leading-relaxed text-[var(--kcn-text-muted)]">
                      {t.auth.forgotAdminFallback}
                    </p>

                    <div className="flex items-center justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={() => switchToMode('login')}
                        className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
                      >
                        {t.auth.backToLoginBtn}
                      </button>

                      <button
                        type="button"
                        aria-label={t.auth.haveResetCodeBtn}
                        title={t.auth.haveResetCodeBtn}
                        onClick={() => switchToMode('reset')}
                        className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitForgot} className="mt-6 space-y-4">
                    <div>
                      <label
                        htmlFor="kcn-forgot-login-id"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
                      >
                        {t.auth.loginIdLabel}
                      </label>
                      <input
                        id="kcn-forgot-login-id"
                        type="text"
                        autoComplete="username"
                        value={forgotLoginId}
                        onChange={(e) => setForgotLoginId(e.target.value)}
                        placeholder={t.auth.loginIdPlaceholder}
                        required
                        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-3 text-base font-mono text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="kcn-forgot-email"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
                      >
                        {t.auth.registeredEmailLabel}
                      </label>
                      <input
                        id="kcn-forgot-email"
                        type="email"
                        autoComplete="email"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        placeholder={t.auth.registeredEmailPlaceholder}
                        required
                        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-3 text-base text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                      />
                    </div>

                    {error && (
                      <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[var(--kcn-accent)] px-5 py-3.5 text-base font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitting ? t.common.loading : t.auth.sendResetBtn}
                    </button>

                    <div className="pt-2 border-t border-[var(--kcn-border)] space-y-2.5">
                      <button
                        type="button"
                        onClick={() => switchToMode('reset')}
                        className="w-full text-center text-sm font-semibold text-[var(--kcn-accent)] hover:underline cursor-pointer"
                      >
                        {t.auth.haveResetCodeBtn}
                      </button>
                      <p className="text-xs leading-relaxed text-[var(--kcn-text-muted)]">
                        {t.auth.forgotAdminFallback}
                      </p>
                    </div>
                  </form>
                )}
              </>
            )}

            {effectiveMode === 'reset' && (
              <>
                <button
                  type="button"
                  aria-label={t.auth.backToLoginBtn}
                  title={t.auth.backToLoginBtn}
                  onClick={() => switchToMode('login')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer mb-4"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>

                <h2 className="text-2xl font-bold tracking-tight text-[var(--kcn-text)]">
                  {t.auth.resetHeading}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--kcn-text-muted)]">
                  {t.auth.resetDesc}
                </p>

                {resetCompletedLoginId ? (
                  <div className="mt-6 space-y-5">
                    <div
                      role="status"
                      className="rounded-lg border border-[var(--kcn-ok)]/40 bg-[var(--kcn-ok)]/10 p-4 space-y-2"
                    >
                      <div className="flex items-center gap-2 text-sm font-bold text-[var(--kcn-ok)]">
                        <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
                        <span>{t.auth.resetSuccessTitle}</span>
                      </div>
                      <p className="text-sm leading-relaxed text-[var(--kcn-text)]">
                        {t.auth.resetSuccessDesc}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setLoginId(resetCompletedLoginId);
                        setPassword('');
                        setResetCompletedLoginId(null);
                        switchToMode('login');
                      }}
                      className="w-full rounded-lg bg-[var(--kcn-accent)] px-5 py-3.5 text-base font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer"
                    >
                      {t.auth.goToLoginBtn}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitReset} className="mt-6 space-y-4">
                    <div>
                      <label
                        htmlFor="kcn-reset-code"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
                      >
                        {t.auth.resetCodeLabel}
                      </label>
                      <input
                        id="kcn-reset-code"
                        type="text"
                        autoComplete="one-time-code"
                        value={resetToken}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder={t.auth.resetCodePlaceholder}
                        required
                        className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-3 text-sm font-mono text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="kcn-reset-new-password"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
                      >
                        {t.auth.newPasswordLabel}
                      </label>
                      <div className="relative">
                        <input
                          id="kcn-reset-new-password"
                          type={showResetNew ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetNewPassword}
                          onChange={(e) => setResetNewPassword(e.target.value)}
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          maxLength={MAX_PASSWORD_LENGTH}
                          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-4 pr-12 py-3 text-base text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetNew((prev) => !prev)}
                          aria-label={showResetNew ? t.auth.hidePassword : t.auth.showPassword}
                          aria-pressed={showResetNew}
                          className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                        >
                          {showResetNew ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="kcn-reset-confirm-password"
                        className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
                      >
                        {t.auth.confirmNewPasswordLabel}
                      </label>
                      <div className="relative">
                        <input
                          id="kcn-reset-confirm-password"
                          type={showResetConfirm ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={resetConfirmPassword}
                          onChange={(e) => setResetConfirmPassword(e.target.value)}
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          maxLength={MAX_PASSWORD_LENGTH}
                          className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-4 pr-12 py-3 text-base text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetConfirm((prev) => !prev)}
                          aria-label={showResetConfirm ? t.auth.hidePassword : t.auth.showPassword}
                          aria-pressed={showResetConfirm}
                          className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                        >
                          {showResetConfirm ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>

                    {resetNewPassword.length > 0 && (
                      <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3.5 py-2.5 space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[var(--kcn-text-muted)]">{t.auth.passwordStrengthLabel}</span>
                          <span className="font-semibold text-[var(--kcn-text)]">{resetStrengthLabel}</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
                          {[1, 2, 3, 4].map((step) => (
                            <div
                              key={step}
                              className={`h-1.5 rounded-full transition-colors ${
                                resetStrength.score >= step ? resetStrengthTone : 'bg-[var(--kcn-border-strong)]'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              resetNewPassword.length >= MIN_PASSWORD_LENGTH
                                ? 'text-[var(--kcn-ok)] font-medium'
                                : 'text-[var(--kcn-text-muted)]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            {t.auth.passwordRuleMinLength}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 ${
                              resetConfirmPassword.length > 0 && resetNewPassword === resetConfirmPassword
                                ? 'text-[var(--kcn-ok)] font-medium'
                                : 'text-[var(--kcn-text-muted)]'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            {t.auth.passwordRuleMatch}
                          </span>
                        </div>
                      </div>
                    )}

                    {error && (
                      <p role="alert" className="text-sm font-medium text-[var(--kcn-danger)]">
                        {error}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full rounded-lg bg-[var(--kcn-accent)] px-5 py-3.5 text-base font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitting ? t.common.loading : t.auth.resetSubmitBtn}
                    </button>
                  </form>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
