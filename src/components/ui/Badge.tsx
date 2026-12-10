import React from 'react';

export type BadgeVariant = 'default' | 'accent' | 'ok' | 'warn' | 'danger';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children?: React.ReactNode;
}

const variantClasses: Record<BadgeVariant, string> = {
  default:
    'bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)] border border-[var(--kcn-border)]',
  accent:
    'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] border border-[var(--kcn-accent)]',
  ok: 'bg-[var(--kcn-ok)]/15 text-[var(--kcn-ok)] border border-[var(--kcn-ok)]/30',
  warn: 'bg-[var(--kcn-warn)]/15 text-[var(--kcn-warn)] border border-[var(--kcn-warn)]/30',
  danger:
    'bg-[var(--kcn-danger)]/15 text-[var(--kcn-danger)] border border-[var(--kcn-danger)]/30',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'default',
  children,
  className = '',
  ...props
}) => {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${variantClasses[variant]} ${className}`}
      {...props}
    >
      {children}
    </span>
  );
};

Badge.displayName = 'Badge';
