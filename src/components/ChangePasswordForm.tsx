import React, { useMemo, useState } from 'react';
import { Check, Eye, EyeOff, Info, KeyRound, ShieldCheck } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { AuthUser } from '../types';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  evaluatePasswordStrength,
  validateNewPassword,
} from '../utils/password';

interface ChangePasswordFormProps {
  t: TranslationDict;
  user: AuthUser;
  idPrefix?: string;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onCancel?: () => void;
  onSuccess?: () => void;
}

export const ChangePasswordForm: React.FC<ChangePasswordFormProps> = ({
  t,
  user,
  idPrefix = 'kcn-cp',
  onChangePassword,
  onCancel,
  onSuccess,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const strengthLabel = useMemo(() => {
    if (strength.score <= 1) return t.auth.strengthWeak;
    if (strength.score === 2) return t.auth.strengthFair;
    if (strength.score === 3) return t.auth.strengthGood;
    return t.auth.strengthStrong;
  }, [strength.score, t.auth]);

  const strengthTone =
    strength.score <= 1
      ? 'bg-[var(--kcn-danger)]'
      : strength.score === 2
      ? 'bg-amber-500'
      : 'bg-[var(--kcn-ok)]';

  const ruleMinLength = newPassword.length >= MIN_PASSWORD_LENGTH;
  const ruleDifferent = newPassword.length > 0 && currentPassword.length > 0 && newPassword !== currentPassword;
  const ruleMatch = newPassword.length > 0 && confirmPassword.length > 0 && newPassword === confirmPassword;

  if (user.passwordManagedByEnv) {
    return (
      <div className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] p-4 flex items-start gap-3">
        <Info className="w-5 h-5 text-[var(--kcn-accent)] shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 text-sm text-[var(--kcn-text-muted)] leading-relaxed">
          <div className="font-mono text-xs text-[var(--kcn-text)]">
            {user.fullName} ({user.loginId})
          </div>
          <p>{t.auth.envManagedPasswordNotice}</p>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!currentPassword) {
      setError(t.auth.invalidCredentials);
      return;
    }

    const validation = validateNewPassword(newPassword, currentPassword);
    if (!validation.ok) {
      if (validation.code === 'same_as_current') {
        setError(t.auth.passwordSameAsCurrent);
      } else if (validation.code === 'max_length') {
        setError(t.auth.passwordMaxLength);
      } else {
        setError(t.auth.passwordMinLength);
      }
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t.auth.passwordMismatch);
      return;
    }

    setSubmitting(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(t.auth.changePasswordSuccess);
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.auth.invalidCredentials);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4">
        <div>
          <label
            htmlFor={`${idPrefix}-current`}
            className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
          >
            {t.auth.currentPasswordLabel}
          </label>
          <div className="relative">
            <input
              id={`${idPrefix}-current`}
              type={showCurrent ? 'text' : 'password'}
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                if (error) setError('');
                if (success) setSuccess('');
              }}
              required
              className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-3.5 pr-11 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
            />
            <button
              type="button"
              onClick={() => setShowCurrent((prev) => !prev)}
              aria-label={showCurrent ? t.auth.hidePassword : t.auth.showPassword}
              aria-pressed={showCurrent}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
            >
              {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor={`${idPrefix}-new`}
              className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
            >
              {t.auth.newPasswordLabel}
            </label>
            <div className="relative">
              <input
                id={`${idPrefix}-new`}
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (error) setError('');
                  if (success) setSuccess('');
                }}
                required
                minLength={MIN_PASSWORD_LENGTH}
                maxLength={MAX_PASSWORD_LENGTH}
                className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-3.5 pr-11 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
              />
              <button
                type="button"
                onClick={() => setShowNew((prev) => !prev)}
                aria-label={showNew ? t.auth.hidePassword : t.auth.showPassword}
                aria-pressed={showNew}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-confirm`}
              className="block text-sm font-semibold text-[var(--kcn-text)] mb-1.5"
            >
              {t.auth.confirmNewPasswordLabel}
            </label>
            <div className="relative">
              <input
                id={`${idPrefix}-confirm`}
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (error) setError('');
                  if (success) setSuccess('');
                }}
                required
                minLength={MIN_PASSWORD_LENGTH}
                maxLength={MAX_PASSWORD_LENGTH}
                className="w-full rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] pl-3.5 pr-11 py-2.5 text-sm text-[var(--kcn-text)] placeholder:text-[var(--kcn-text-subtle)] focus:outline-none focus:border-[var(--kcn-accent)] focus-visible:ring-2 focus-visible:ring-[var(--kcn-accent)]/40"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={showConfirm ? t.auth.hidePassword : t.auth.showPassword}
                aria-pressed={showConfirm}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Password Strength & Rules */}
      {newPassword.length > 0 && (
        <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3.5 py-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--kcn-text-muted)]">{t.auth.passwordStrengthLabel}</span>
            <span className="font-semibold text-[var(--kcn-text)]">{strengthLabel}</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((step) => (
              <div
                key={step}
                className={`h-1.5 rounded-full transition-colors ${
                  strength.score >= step ? strengthTone : 'bg-[var(--kcn-border-strong)]'
                }`}
              />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs pt-0.5">
            <span
              className={`inline-flex items-center gap-1 ${
                ruleMinLength ? 'text-[var(--kcn-ok)] font-medium' : 'text-[var(--kcn-text-muted)]'
              }`}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              {t.auth.passwordRuleMinLength}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${
                ruleDifferent ? 'text-[var(--kcn-ok)] font-medium' : 'text-[var(--kcn-text-muted)]'
              }`}
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              {t.auth.passwordRuleDifferent}
            </span>
            <span
              className={`inline-flex items-center gap-1 ${
                ruleMatch ? 'text-[var(--kcn-ok)] font-medium' : 'text-[var(--kcn-text-muted)]'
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

      {success && (
        <div
          role="status"
          className="rounded-lg border border-[var(--kcn-ok)]/40 bg-[var(--kcn-ok)]/10 px-3.5 py-2.5 flex items-center gap-2 text-sm font-medium text-[var(--kcn-ok)]"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <div className="flex items-center justify-end gap-2.5 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
          >
            {t.common.cancel}
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          aria-label={submitting ? t.common.loading : t.auth.changePasswordSubmitBtn}
          title={submitting ? t.common.loading : t.auth.changePasswordSubmitBtn}
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] disabled:opacity-50 transition-colors cursor-pointer"
        >
          <KeyRound className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </form>
  );
};
