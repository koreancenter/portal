import React from 'react';

interface SectionCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children?: React.ReactNode;
}

export const SectionCard: React.FC<SectionCardProps> = ({
  children,
  className = '',
  ...props
}) => (
  <div
    className={`divide-y divide-[var(--kcn-border)] overflow-hidden rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] ${className}`}
    {...props}
  >
    {children}
  </div>
);

SectionCard.displayName = 'SectionCard';
