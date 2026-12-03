import React, { useState } from 'react';
import { Download, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  label: string;
  compact?: boolean;
  alwaysShowGuide?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  label,
  compact = false,
  alwaysShowGuide = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={install}
        className={`inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors shrink-0 cursor-pointer ${
          compact ? 'w-10 h-10 sm:w-9 sm:h-9' : 'w-10 h-10'
        }`}
      >
        <Download className="w-4 h-4" aria-hidden="true" />
      </button>
    );
  }

  if (isIOS || alwaysShowGuide) {
    return (
      <>
        <button
          type="button"
          aria-label={label}
          title={label}
          onClick={() => setShowGuide(true)}
          className={`inline-flex items-center justify-center rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors shrink-0 cursor-pointer ${
            compact ? 'w-10 h-10 sm:w-9 sm:h-9' : 'w-10 h-10'
          }`}
        >
          <Download className="w-4 h-4" aria-hidden="true" />
        </button>

        {showGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={label}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
          >
            <div className="w-full max-w-md h-[min(300px,80vh)] flex flex-col justify-between overflow-hidden rounded-xl border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)] p-6 text-[var(--kcn-text)] shadow-2xl">
              <div className="shrink-0">
                <h3 className="text-lg font-bold">PWA · portal.koreancenter.net</h3>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto py-3.5 space-y-2.5 text-sm sm:text-[15px] leading-relaxed text-[var(--kcn-text-muted)]">
                {isIOS ? (
                  <>
                    <p>1. Safari 하단의 공유(Share) 버튼을 누르세요.</p>
                    <p>2. &ldquo;홈 화면에 추가(Add to Home Screen)&rdquo;를 선택하세요.</p>
                  </>
                ) : (
                  <>
                    <p>1. 브라우저 주소창 우측의 설치 아이콘 또는 메뉴를 여세요.</p>
                    <p>2. &ldquo;앱 설치 / Install KCN Portal&rdquo;을 선택하면 오프라인 우선 데스크탑·모바일 앱으로 실행됩니다.</p>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="shrink-0 w-full rounded-lg bg-[var(--kcn-accent)] py-2.5 text-sm font-bold text-[var(--kcn-accent-fg)] hover:bg-[var(--kcn-accent-hover)] transition-colors cursor-pointer"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{ message: string }> = ({ message }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-50 flex items-center gap-2.5 rounded-lg border border-[var(--kcn-warn)] bg-[var(--kcn-surface)] px-4 py-3 text-sm font-medium text-[var(--kcn-text)]"
    >
      <WifiOff className="w-4 h-4 text-[var(--kcn-warn)] shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
};
