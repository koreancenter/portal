import React from 'react';
import { Bell, FileText, LayoutDashboard, Menu, MessageSquare } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { WorkspaceTab } from './WorkspaceSidebar';

interface MobileBottomNavProps {
  t: TranslationDict;
  activeTab: WorkspaceTab;
  unreadAnnouncementsCount: number;
  messengerUnreadCount: number;
  pendingApprovalsCount: number;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenMore: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  t,
  activeTab,
  unreadAnnouncementsCount,
  messengerUnreadCount,
  pendingApprovalsCount,
  onSelectTab,
  onOpenMore,
}) => {
  const items: Array<{
    id: WorkspaceTab | 'more';
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'overview', label: t.nav.overview, icon: <LayoutDashboard className="w-5 h-5" /> },
    {
      id: 'announcements',
      label: t.announcements.title,
      icon: <Bell className="w-5 h-5" />,
      badge: unreadAnnouncementsCount,
    },
    {
      id: 'messenger',
      label: t.nav.messenger,
      icon: <MessageSquare className="w-5 h-5" />,
      badge: messengerUnreadCount,
    },
    {
      id: 'documents',
      label: t.nav.documents,
      icon: <FileText className="w-5 h-5" />,
      badge: pendingApprovalsCount,
    },
    { id: 'more', label: t.nav.mobileMore, icon: <Menu className="w-5 h-5" /> },
  ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--kcn-border)] bg-[var(--kcn-surface)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] kcn-print-hidden"
    >
      <div className="grid grid-cols-5 h-14">
        {items.map((item) => {
          const active = item.id !== 'more' && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => (item.id === 'more' ? onOpenMore() : onSelectTab(item.id))}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[var(--kcn-accent)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              <span className="relative" aria-hidden="true">
                {item.icon}
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-[var(--kcn-accent)] px-1 font-mono text-[9px] font-bold text-[var(--kcn-accent-fg)]">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-[64px]">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
