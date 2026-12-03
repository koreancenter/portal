import React from 'react';
import { KeyRound, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { AuthUser } from '../types';
import { ChangePasswordForm } from './ChangePasswordForm';

interface ChangePasswordModalProps {
  t: TranslationDict;
  user: AuthUser;
  required?: boolean;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onClose: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  t,
  user,
  required = false,
  onChangePassword,
  onClose,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kcn-change-password-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div className="fixed inset-0 bg-black/65" onClick={required ? undefined : onClose} />
      <div className="relative z-10 w-full max-w-lg h-[min(560px,88vh)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl">
        <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[var(--kcn-border)] px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="kcn-change-password-modal-title"
                className="text-lg font-bold tracking-tight text-[var(--kcn-text)]"
              >
                {t.auth.changePasswordHeading}
              </h2>
              <p className="mt-0.5 text-xs font-mono text-[var(--kcn-text-muted)]">
                {user.fullName} · {user.loginId}
              </p>
            </div>
          </div>
          {!required && (
            <button
              type="button"
              aria-label={t.common.close}
              title={t.common.close}
              onClick={onClose}
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-4">
          <p className="text-sm text-[var(--kcn-text-muted)] leading-relaxed">
            {t.auth.changePasswordDesc}
          </p>

          <ChangePasswordForm
            t={t}
            user={user}
            idPrefix="kcn-modal-cp"
            onChangePassword={onChangePassword}
            onCancel={required ? undefined : onClose}
          />
        </div>
      </div>
    </div>
  );
};
