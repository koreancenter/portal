import React, { forwardRef } from 'react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: React.ReactNode;
  helperText?: React.ReactNode;
  error?: React.ReactNode;
  options?: Array<{ value: string; label: React.ReactNode }>;
  containerClassName?: string;
  children?: React.ReactNode;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      helperText,
      error,
      options,
      containerClassName = '',
      className = '',
      disabled,
      id,
      children,
      ...props
    },
    ref
  ) => {
    return (
      <div className={`space-y-1.5 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={id}
            className="block text-sm font-semibold text-[var(--kcn-text)]"
          >
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={id}
          disabled={disabled}
          className={`w-full rounded-lg border bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--kcn-accent)] disabled:opacity-50 disabled:cursor-not-allowed ${
            error
              ? 'border-[var(--kcn-danger)] focus-visible:border-[var(--kcn-danger)]'
              : 'border-[var(--kcn-border)] focus-visible:border-[var(--kcn-accent)]'
          } ${className}`}
          {...props}
        >
          {options?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
          {children}
        </select>
        {error && (
          <p className="text-xs text-[var(--kcn-danger)] font-medium">{error}</p>
        )}
        {helperText && !error && (
          <p className="text-xs text-[var(--kcn-text-muted)]">{helperText}</p>
        )}
      </div>
    );
  }
);

Select.displayName = 'Select';
