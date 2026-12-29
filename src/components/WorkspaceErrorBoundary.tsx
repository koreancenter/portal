import React from 'react';

interface WorkspaceErrorBoundaryProps {
  resetKey: string;
  children: React.ReactNode;
}

interface WorkspaceErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class WorkspaceErrorBoundary extends React.Component<
  WorkspaceErrorBoundaryProps,
  WorkspaceErrorBoundaryState
> {
  constructor(props: WorkspaceErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): WorkspaceErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error || 'Unexpected error'),
    };
  }

  componentDidUpdate(prevProps: WorkspaceErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="rounded-xl border border-[var(--kcn-danger)]/40 bg-[var(--kcn-surface)] p-6 sm:p-8 max-w-xl mx-auto my-8 space-y-4"
        >
          <h2 className="text-lg font-bold text-[var(--kcn-text)]">
            화면을 불러오는 중 오류가 발생했습니다
          </h2>
          <p className="text-sm text-[var(--kcn-text-muted)] break-words">
            {this.state.message}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] px-4 py-2 text-sm font-medium text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] cursor-pointer"
            >
              다시 시도
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof caches !== 'undefined') {
                  void caches.delete('lazy-app-chunks').finally(() => window.location.reload());
                } else {
                  window.location.reload();
                }
              }}
              className="rounded-lg bg-[var(--kcn-accent)] px-4 py-2 text-sm font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] cursor-pointer"
            >
              새로고침
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
