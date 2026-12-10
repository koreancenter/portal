import React from 'react';

interface PageHeaderProps {
  title: string;
  badge?: React.ReactNode;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  badge,
  subtitle,
  actions,
}) => (
  <div className="flex flex-col gap-3 border-b border-(--kcn-border) pb-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
    <div className="min-w-0">
      <div className="flex items-center gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--kcn-text)] truncate">
          {title}
        </h1>
        {badge}
      </div>
      {subtitle && (
        <p className="mt-1 text-sm leading-relaxed text-[var(--kcn-text-muted)]">
          {subtitle}
        </p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap sm:justify-end">{actions}</div>}
  </div>
);

PageHeader.displayName = 'PageHeader';
