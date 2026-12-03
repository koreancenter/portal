import React from 'react';
import { KeyRound, LogOut, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { AuthUser, Locale, ThemeId } from '../types';
import { ThemePalettePicker } from './ThemePalettePicker';

export type WorkspaceTab = 'overview' | 'members' | 'documents' | 'design' | 'composer' | 'settings';

export interface WorkspaceNavItem {
  id: WorkspaceTab;
  label: string;
  icon: React.ReactNode;
}

const LOCALES: Locale[] = ['ko', 'en', 'id'];

interface WorkspaceSidebarProps {
  t: TranslationDict;
  user: AuthUser;
  locale: Locale;
  theme: ThemeId;
  activeTab: WorkspaceTab;
  navItems: WorkspaceNavItem[];
  mobileMenuOpen: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onChangeLocale: (loc: Locale) => void;
  onChangeTheme: (th: ThemeId) => void;
  onOpenChangePassword: () => void;
  onLogout: () => void;
  onCloseMobile: () => void;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  t,
  user,
  locale,
  theme,
  activeTab,
  navItems,
  mobileMenuOpen,
  onSelectTab,
  onChangeLocale,
  onChangeTheme,
  onOpenChangePassword,
  onLogout,
  onCloseMobile,
}) => {
  const renderSidebarBody = (isMobile: boolean) => (
    <>
      <nav aria-label={isMobile ? 'Mobile navigation' : 'Primary navigation'} className="flex-1 p-4 space-y-1.5">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                if (isMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-[15px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)] hover:text-[var(--kcn-text)]'
              }`}
            >
              <span aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer: Account + Locale + Theme + Logout */}
      <div className="p-4 border-t border-[var(--kcn-border)] space-y-3.5">
        <div className="text-sm">
          <div className="font-semibold text-[var(--kcn-text)] truncate">{user.fullName}</div>
          <div className="font-mono text-xs text-[var(--kcn-text-muted)] truncate mt-0.5">
            {user.loginId} · {user.branchCode}
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] p-1">
          {LOCALES.map((loc) => (
            <button
              key={loc}
              type="button"
              onClick={() => onChangeLocale(loc)}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                locale === loc
                  ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)] font-bold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {loc.toUpperCase()}
            </button>
          ))}
        </div>

        <ThemePalettePicker
          theme={theme}
          locale={locale}
          onChangeTheme={onChangeTheme}
          ariaLabel={isMobile ? 'Mobile Theme' : 'Theme'}
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-label={t.auth.changePasswordBtn}
            title={t.auth.changePasswordBtn}
            onClick={() => {
              onOpenChangePassword();
              if (isMobile) onCloseMobile();
            }}
            className="inline-flex items-center justify-center h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-label={t.auth.logoutBtn}
            title={t.auth.logoutBtn}
            onClick={onLogout}
            className="inline-flex items-center justify-center h-9 rounded-lg border border-[var(--kcn-border-strong)] bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:border-[var(--kcn-accent)] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--kcn-border-strong)] bg-[var(--kcn-surface)]">
        <div className="px-6 py-5 border-b border-[var(--kcn-border)]">
          <div className="font-mono text-base font-bold tracking-tight whitespace-nowrap text-[var(--kcn-text)]">
            {t.brandShort}
          </div>
        </div>
        {renderSidebarBody(false)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div className="fixed inset-0 bg-black/65" onClick={onCloseMobile} />
          <div className="relative z-10 w-72 max-w-[85vw] bg-[var(--kcn-surface)] border-r border-[var(--kcn-border-strong)] flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <div className="px-5 py-4 border-b border-[var(--kcn-border)] flex items-center justify-between">
              <span className="font-mono text-base font-bold">{t.brandShort}</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={onCloseMobile}
                className="p-1.5 text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarBody(true)}
          </div>
        </div>
      )}
    </>
  );
};
