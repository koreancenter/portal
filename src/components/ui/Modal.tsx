import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

interface ModalProps {
  isOpen: boolean;
  size?: ModalSize;
  title?: React.ReactNode;
  titleId?: string;
  closeIcon?: React.ReactNode;
  closeLabel?: string;
  closeDisabled?: boolean;
  onClose: () => void;
  onBackdropClick?: boolean;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  overlayClassName?: string;
  backdropClassName?: string;
}

const sizeClasses: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  size = 'md',
  title,
  titleId,
  closeIcon = <X className="w-5 h-5" aria-hidden="true" />,
  closeLabel = 'Close modal',
  closeDisabled = false,
  onClose,
  onBackdropClick = true,
  children,
  footer,
  className = '',
  overlayClassName = '',
  backdropClassName = '',
}) => {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${overlayClassName}`}
    >
      <div
        className={`fixed inset-0 bg-black/65 ${backdropClassName}`}
        onClick={onBackdropClick ? onClose : undefined}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 w-full ${sizeClasses[size]} max-h-[min(90vh,600px)] flex flex-col overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] shadow-2xl ${className}`}
      >
        {title && (
          <div className="shrink-0 flex items-center justify-between gap-4 border-b border-[var(--kcn-border)] px-6 py-4">
            <h2
              id={titleId}
              className="text-lg font-bold tracking-tight text-[var(--kcn-text)]"
            >
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              disabled={closeDisabled}
              className="p-1 text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--kcn-accent)] disabled:opacity-50 disabled:cursor-not-allowed"
              aria-label={closeLabel}
            >
              {closeIcon}
            </button>
          </div>
        )}
        <div className="overflow-y-auto flex-1 px-6 py-4">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-6 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

Modal.displayName = 'Modal';
