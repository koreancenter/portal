import React, { forwardRef } from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode;
  helperText?: React.ReactNode;
  error?: React.ReactNode;
  containerClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      error,
      containerClassName = '',
      className = '',
      disabled,
      id,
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
        <input
          ref={ref}
          id={id}
          disabled={disabled}
          className={`w-full rounded-md border bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--kcn-accent)] disabled:opacity-50 disabled:cursor-not-allowed ${
            error
              ? 'border-[var(--kcn-danger)] focus-visible:border-[var(--kcn-danger)]'
              : 'border-[var(--kcn-border)] focus-visible:border-[var(--kcn-accent)]'
          } ${className}`}
          {...props}
        />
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

Input.displayName = 'Input';
