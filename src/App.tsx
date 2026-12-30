import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Clock,
  FileText,
  FolderCog,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Palette,
  PenTool,
  Receipt,
  Search,
  Shield,
  Users,
  Wallet,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ToastViewport, showToast } from './components/ui';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary';
import { WorkspaceSidebar, type WorkspaceNavItem, type WorkspaceTab } from './components/WorkspaceSidebar';

const CHUNK_RELOAD_KEY = 'kcn-chunk-reload-ts';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module')
  );
}

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(() =>
    factory().catch(async (firstErr) => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await factory();
      } catch (secondErr) {
        if (isChunkLoadError(firstErr) || isChunkLoadError(secondErr)) {
          try {
            const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
            if (!Number.isFinite(lastReload) || Date.now() - lastReload > 30_000) {
              sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
              if (typeof caches !== 'undefined') {
                await caches.delete('lazy-app-chunks').catch(() => {});
              }
              window.location.reload();
              return new Promise<never>(() => {});
            }
          } catch {
            // Fall through to ErrorBoundary if storage/reload is blocked
          }
        }
        throw secondErr;
      }
    })
  );
}

const ComposerView = lazyWithRetry(() =>
  import('./components/ComposerView').then((m) => ({ default: m.ComposerView }))
);
const AnnouncementsPanel = lazyWithRetry(() =>
  import('./components/AnnouncementsPanel').then((m) => ({ default: m.AnnouncementsPanel }))
);
const DesignStudioView = lazyWithRetry(() =>
  import('./components/DesignStudioView').then((m) => ({ default: m.DesignStudioView }))
);
const DocumentsView = lazyWithRetry(() =>
  import('./components/DocumentsView').then((m) => ({ default: m.DocumentsView }))
);
const MembersView = lazyWithRetry(() =>
  import('./components/MembersView').then((m) => ({ default: m.MembersView }))
);
const GroupsView = lazyWithRetry(() =>
  import('./components/GroupsView').then((m) => ({ default: m.GroupsView }))
);
const OverviewView = lazyWithRetry(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const SettingsView = lazyWithRetry(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const ScheduleView = lazyWithRetry(() =>
  import('./components/ScheduleView').then((m) => ({ default: m.ScheduleView }))
);
const FinanceView = lazyWithRetry(() =>
  import('./components/FinanceView').then((m) => ({ default: m.FinanceView }))
);
const InvoicesView = lazyWithRetry(() =>
  import('./components/InvoicesView').then((m) => ({ default: m.InvoicesView }))
);
const MessengerView = lazyWithRetry(() =>
  import('./components/MessengerView').then((m) => ({ default: m.MessengerView }))
);
const AttendanceView = lazyWithRetry(() =>
  import('./components/AttendanceView').then((m) => ({ default: m.AttendanceView }))
);
const CommandPalette = lazyWithRetry(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const ShareDocViewer = lazyWithRetry(() =>
  import('./components/ShareDocViewer').then((m) => ({ default: m.ShareDocViewer }))
);
import { DEFAULT_DESIGN_LIBRARY, DEFAULT_MEMBER_GROUPS } from './data/seedData';
import {
  detectInitialLocale,
  THEME_COLORS,
  TRANSLATIONS,
} from './i18n/translations';
import { apiClient, hasAuthToken, setAuthToken } from './lib/apiClient';
import { localDb } from './lib/localDb';
import { canMutateDocument, canWriteGroup } from './utils/groupPermissions';
import { showLocalBrowserNotification } from './utils/pushClient';
import type {
  Announcement,
  AnnouncementInput,
  AuthUser,
  ChatEntityRef,
  DesignAssetCategory,
  DesignLibrary,
  DesignSectionPreset,
  DocumentDesign,
  DocumentTemplate,
  GroupMembership,
  GroupSettings,
  Jurisdiction,
  Locale,
  Member,
  MemberGroup,
  MemberRole,
  MemberUpdatePayload,
  OfficialDocument,
  PrivacyAuditEntry,
  ThemeId,
  UserNotification,
} from './types';

function extractShareTokenFromHash(): string | null {
  const hash = window.location.hash || '';
  const match = /^#\/share\/([A-Za-z0-9_-]+)$/.exec(hash);
  return match ? match[1] : null;
}

function extractResetTokenFromHash(): string | null {
  const hash = window.location.hash || '';
  const match = /^#\/reset-password\/([A-Za-z0-9_-]+)$/.exec(hash);
  return match ? match[1] : null;
}

const ACTIVE_TAB_STORAGE_KEY = 'kcn-portal-active-tab';
const VALID_WORKSPACE_TABS: readonly WorkspaceTab[] = [
  'overview',
  'messenger',
  'schedule',
  'attendance',
  'announcements',
  'groups',
  'members',
  'documents',
  'design',
  'composer',
  'finance',
  'invoices',
  'settings',
];

function loadStoredActiveTab(): WorkspaceTab {
  try {
    const stored = sessionStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (stored && (VALID_WORKSPACE_TABS as readonly string[]).includes(stored)) {
      return stored as WorkspaceTab;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return 'overview';
}

function saveStoredActiveTab(tab: WorkspaceTab | null): void {
  try {
    if (tab) {
      sessionStorage.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
    } else {
      sessionStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => detectInitialLocale());
  const [theme, setTheme] = useState<ThemeId>('dark');
  const [maskPii, setMaskPii] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | undefined>(undefined);

  const [shareToken, setShareToken] = useState<string | null>(() => extractShareTokenFromHash());
  const [resetPasswordToken, setResetPasswordToken] = useState<string | null>(() =>
    extractResetTokenFromHash()
  );

  // Auth state (Bearer token kept strictly in JS memory, never in cookies/storage)
  const [authStatusLoading, setAuthStatusLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [adminLoginId, setAdminLoginId] = useState('kcn-admin');
  const [user, setUser] = useState<AuthUser | null>(null);

  // Domain state (Local-First IndexedDB mirrored with Cloudflare D1/R2 API)
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() => loadStoredActiveTab());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [members, setMembers] = useState<Member[]>([]);
  const [groups, setGroups] = useState<MemberGroup[]>(() =>
    DEFAULT_MEMBER_GROUPS.map((g) => ({ ...g }))
  );
  const [groupMemberships, setGroupMemberships] = useState<GroupMembership[]>([]);
  const [documents, setDocuments] = useState<OfficialDocument[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [designLibrary, setDesignLibrary] = useState<DesignLibrary>(() => ({
    headerPresets: DEFAULT_DESIGN_LIBRARY.headerPresets.map((p) => ({ ...p })),
    footerPresets: DEFAULT_DESIGN_LIBRARY.footerPresets.map((p) => ({ ...p })),
    assets: [],
    defaultDesign: { ...DEFAULT_DESIGN_LIBRARY.defaultDesign },
  }));
  const [designLibraries, setDesignLibraries] = useState<Record<string, DesignLibrary>>({});
  const [selectedDesignGroupCode, setSelectedDesignGroupCode] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<PrivacyAuditEntry[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [pendingDmMemberId, setPendingDmMemberId] = useState<string | null>(null);
  const [messengerUnreadCount, setMessengerUnreadCount] = useState<number>(0);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let prevUnread: number | null = null;
    const refreshUnread = () => {
      if (document.visibilityState !== 'visible') return;
      apiClient
        .getMessengerUnreadCount()
        .then((res) => {
          if (!active) return;
          if (prevUnread !== null && res.totalUnread > prevUnread && activeTab !== 'messenger') {
            const msgDict = TRANSLATIONS[locale].messenger;
            showLocalBrowserNotification(
              msgDict.newMessageNotifyTitle,
              msgDict.newMessageNotifyBody,
              () => {
                saveStoredActiveTab('messenger');
                setActiveTab('messenger');
              }
            );
          }
          prevUnread = res.totalUnread;
          setMessengerUnreadCount(res.totalUnread);
        })
        .catch(() => {});
    };
    refreshUnread();
    const timer = window.setInterval(refreshUnread, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user, activeTab, locale]);

  // Handle Service Worker notification click -> open Messenger tab directly
  useEffect(() => {
    if (window.location.hash === '#/messenger') {
      saveStoredActiveTab('messenger');
      setActiveTab('messenger');
    }
    if (!('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'OPEN_MESSENGER') {
        saveStoredActiveTab('messenger');
        setActiveTab('messenger');
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, []);

  // Global Ctrl+K / Cmd+K Quick Jump Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [editingDoc, setEditingDoc] = useState<OfficialDocument | null>(null);
  const [composerTemplate, setComposerTemplate] = useState<DocumentTemplate | null>(null);
  const [composerInitialDesign, setComposerInitialDesign] = useState<DocumentDesign | null>(null);
  const [composerInitialBranchCode, setComposerInitialBranchCode] = useState<string | null>(null);
  const [composerInstance, setComposerInstance] = useState(0);

  const t = useMemo(() => TRANSLATIONS[locale], [locale]);

  // Apply theme + dark class + theme-color meta tag
  useEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-theme', theme);
    html.lang = locale;
    if (theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_COLORS[theme]);
    }
  }, [theme, locale]);

  // Load saved UI preferences from IndexedDB (zero cookies)
  useEffect(() => {
    localDb.loadPreferences().then((prefs) => {
      if (prefs) {
        if (prefs.theme) setTheme(prefs.theme);
        if (prefs.locale) setLocale(prefs.locale);
        if (typeof prefs.maskPii === 'boolean') setMaskPii(prefs.maskPii);
        setLastSyncedAt(prefs.lastSyncedAt);
      }
    });
  }, []);

  const handleSaveAnnouncement = useCallback(
    async (input: AnnouncementInput & { id?: string }) => {
      const result = await apiClient.saveAnnouncement(input);
      setAnnouncements(result.announcements);
      return result.announcement;
    },
    []
  );

  const handleDeleteAnnouncement = useCallback(async (announcementId: string) => {
    const result = await apiClient.deleteAnnouncement(announcementId);
    setAnnouncements(result.announcements);
  }, []);

  const handleMarkAnnouncementRead = useCallback(async (announcementId: string) => {
    const result = await apiClient.markAnnouncementRead(announcementId);
    setAnnouncements((current) =>
      current.map((announcement) =>
        announcement.id === announcementId ? result.announcement : announcement
      )
    );
  }, []);

  const persistPrefs = useCallback(
    (next: Partial<{ theme: ThemeId; locale: Locale; maskPii: boolean; lastSyncedAt?: string }>) => {
      const merged = {
        id: 'prefs' as const,
        theme: next.theme ?? theme,
        locale: next.locale ?? locale,
        maskPii: next.maskPii ?? maskPii,
        lastSyncedAt: next.lastSyncedAt ?? lastSyncedAt,
      };
      localDb.savePreferences(merged);
    },
    [theme, locale, maskPii, lastSyncedAt]
  );

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    const clearUserData = localDb.clearActiveUserData();
    localDb.setUserScope(null);
    setUser(null);
    setGroupMemberships([]);
    setDesignLibraries({});
    setSelectedDesignGroupCode(null);
    setNotifications([]);
    setAnnouncements([]);
    setMessengerUnreadCount(0);
    setPendingDmMemberId(null);
    setShowChangePasswordModal(false);
    saveStoredActiveTab(null);
    setActiveTab('overview');
    void clearUserData.catch((error) => {
      console.error('Failed to clear the signed-out user cache.', error);
    });
  }, []);

  // Listen to hash changes for secure share links (#/share/<token>) & reset links (#/reset-password/<token>)
  useEffect(() => {
    const onHash = () => {
      setShareToken(extractShareTokenFromHash());
      setResetPasswordToken(extractResetTokenFromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Check server initialization status
  useEffect(() => {
    const restoreSession = hasAuthToken()
      ? apiClient.getCurrentSession().then((res) => {
          localDb.setUserScope(res.user.id);
          setShowChangePasswordModal(Boolean(res.user.mustChangePassword));
          setUser(res.user);
        }).catch((error) => {
          if (error?.status === 401 || error?.status === 403) {
            setAuthToken(null);
          } else {
            console.error('Failed to restore the authentication session.', error);
          }
        })
      : Promise.resolve();

    const loadStatus = apiClient.getAuthStatus()
      .then((res) => {
        setInitialized(Boolean(res.initialized));
        if (typeof res.adminLoginId === 'string' && res.adminLoginId.trim()) {
          setAdminLoginId(res.adminLoginId);
        }
      })
      .catch(() => {
        // Offline graceful fallback
        setInitialized(true);
      });

    void Promise.allSettled([restoreSession, loadStatus]).then(() => {
      setAuthStatusLoading(false);
    });
  }, []);

  // Local-First Hydration + Server Sync
  const syncFromServer = useCallback(async () => {
    // 1. Hydrate immediately from Local IndexedDB for instant paint
    const [
      localMembers,
      localGroups,
      localDocs,
      localTemplates,
      localDesignLibrary,
      localAudits,
    ] = await Promise.all([
      localDb.getMembers(),
      localDb.getGroups(),
      localDb.getDocuments(),
      localDb.getTemplates(),
      localDb.getDesignLibrary(),
      localDb.getAuditLogs(),
    ]);
    if (localMembers.length > 0 && members.length === 0) setMembers(localMembers);
    if (localGroups.length > 0) setGroups(localGroups);
    if (localDocs.length > 0 && documents.length === 0) setDocuments(localDocs);
    if (localTemplates.length > 0 && templates.length === 0) setTemplates(localTemplates);
    if (localDesignLibrary) setDesignLibrary(localDesignLibrary);
    if (localAudits.length > 0 && auditLogs.length === 0) setAuditLogs(localAudits);

    // 2. Sync live data from server when online
    try {
      const data = await apiClient.getBootstrapData();
      setMembers(data.members);
      setGroupMemberships(data.groupMemberships ?? []);
      const nextGroups =
        Array.isArray(data.groups) && data.groups.length > 0
          ? data.groups
          : DEFAULT_MEMBER_GROUPS.map((g) => ({ ...g }));
      setGroups(nextGroups);
      setDocuments(data.documents);
      setTemplates(data.templates);
      if (data.designLibrary) {
        setDesignLibrary(data.designLibrary);
      }
      const sharedLibrary = data.designLibrary ?? designLibrary;
      const mergeById = <T extends { id: string }>(shared: T[], scoped: T[]) =>
        [...new Map([...shared, ...scoped].map((item) => [item.id, item])).values()];
      setDesignLibraries(
        Object.fromEntries(
          Object.entries(data.designLibraries ?? {}).map(([groupCode, library]) => [
            groupCode,
            {
              ...library,
              headerPresets: mergeById(sharedLibrary.headerPresets, library.headerPresets),
              footerPresets: mergeById(sharedLibrary.footerPresets, library.footerPresets),
              assets: mergeById(sharedLibrary.assets, library.assets),
            },
          ])
        )
      );
      const designAdminGroupCodes = (data.groupMemberships ?? [])
        .filter((membership) => membership.groupRole === 'group_admin')
        .map((membership) => membership.groupCode);
      setSelectedDesignGroupCode((current) =>
        current && designAdminGroupCodes.includes(current)
          ? current
          : designAdminGroupCodes[0] ?? null
      );
      setAuditLogs(data.auditLogs);
      setNotifications(data.notifications ?? []);
      setAnnouncements(data.announcements ?? []);
      if (!selectedDocId && data.documents[0]) {
        setSelectedDocId(data.documents[0].id);
      }
      const syncedAt = new Date().toISOString();
      setLastSyncedAt(syncedAt);
      await Promise.all([
        localDb.saveMembers(data.members),
        localDb.saveGroups(nextGroups),
        localDb.saveDocuments(data.documents),
        localDb.saveTemplates(data.templates),
        ...(data.designLibrary ? [localDb.saveDesignLibrary(data.designLibrary)] : []),
        localDb.saveAuditLogs(data.auditLogs),
      ]);
      persistPrefs({ lastSyncedAt: syncedAt });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'status' in error &&
        typeof error.status === 'number'
      ) {
        if (error.status === 401) {
          handleLogout();
        } else {
          console.error('Portal data synchronization failed.', error);
        }
      }
    }
  }, [members.length, documents.length, templates.length, auditLogs.length, selectedDocId, persistPrefs, handleLogout]);

  useEffect(() => {
    if (user) {
      syncFromServer();
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      apiClient.listNotifications()
        .then((result) => setNotifications(result.notifications))
        .catch((error) => console.error('Failed to refresh document notifications.', error));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [user]);

  const handleChangeTheme = (nextTheme: ThemeId) => {
    setTheme(nextTheme);
    persistPrefs({ theme: nextTheme });
  };

  const handleChangeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    persistPrefs({ locale: nextLocale });
  };

  const handleToggleMaskPii = async () => {
    const next = !maskPii;
    setMaskPii(next);
    persistPrefs({ maskPii: next });
    if (!next) {
      try {
        const res = await apiClient.recordPrivacyAudit(
          'pii_unmasked',
          'member-roster',
          'Administrator temporarily unmasked member PII in roster view'
        );
        setAuditLogs(res.auditLogs);
        await localDb.saveAuditLogs(res.auditLogs);
      } catch {
        // Ignore offline audit failure
      }
    }
  };

  const handleCreateMember = async (payload: {
    loginId?: string;
    fullName: string;
    email: string;
    phone: string;
    organization: string;
    branchCode: string;
    branchName: string;
    title: string;
    role: MemberRole;
    jurisdiction: Jurisdiction;
    consentPipa: boolean;
    consentUuPdp: boolean;
    consentCrossBorder: boolean;
    issueAccount?: boolean;
  }) => {
    const res = await apiClient.createMember(payload);
    const updated = [res.member, ...members];
    setMembers(updated);
    await localDb.saveMembers(updated);
    syncFromServer();
    return res.issuedCredentials;
  };

  const handleIssueAccount = async (memberId: string) => {
    const res = await apiClient.issueMemberAccount(memberId);
    const updated = members.map((member) => (member.id === memberId ? res.member : member));
    setMembers(updated);
    await localDb.saveMembers(updated);
    syncFromServer();
    return res.issuedCredentials;
  };

  const handleResetPassword = async (memberId: string) => {
    const res = await apiClient.resetMemberPassword(memberId);
    syncFromServer();
    return res.issuedCredentials;
  };

  const handleUpdateMember = async (memberId: string, payload: MemberUpdatePayload) => {
    const res = await apiClient.updateMember(memberId, payload);
    const updated = members.map((member) => (member.id === memberId ? res.member : member));
    setMembers(updated);
    await localDb.saveMembers(updated);
    syncFromServer();
  };

  const handleAnonymizeMember = async (memberId: string) => {
    const res = await apiClient.anonymizeMember(memberId);
    const updated = members.map((m) => (m.id === memberId ? res.member : m));
    setMembers(updated);
    await localDb.saveMembers(updated);
    syncFromServer();
  };

  const handleSaveGroup = async (payload: GroupSettings) => {
    const res = await apiClient.saveGroup(payload);
    setGroups(res.groups);
    await localDb.saveGroups(res.groups);
    syncFromServer();
  };

  const handleDeleteGroup = async (code: string) => {
    const res = await apiClient.deleteGroup(code);
    setGroups(res.groups);
    await localDb.saveGroups(res.groups);
    syncFromServer();
  };

  const handleExportMemberJson = async (member: Member) => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      legalBasis: 'Korea PIPA Art. 35 & Indonesia UU PDP No. 27/2022 Art. 13 (Data Portability)',
      portal: 'portal.koreancenter.net',
      member,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${member.loginId}-personal-data.json`;
    a.click();
    URL.revokeObjectURL(url);
    try {
      const res = await apiClient.recordPrivacyAudit(
        'data_exported',
        member.id,
        `Exported member personal data JSON for ${member.loginId}`
      );
      setAuditLogs(res.auditLogs);
    } catch {
      // Ignore offline
    }
  };

  const handleSaveDocument = async (doc: Partial<OfficialDocument>) => {
    const res = await apiClient.saveDocument(doc);
    const exists = documents.some((d) => d.id === res.document.id);
    const updated = exists
      ? documents.map((d) => (d.id === res.document.id ? res.document : d))
      : [res.document, ...documents];
    setDocuments(updated);
    setSelectedDocId(res.document.id);
    await localDb.saveDocuments(updated);
    return res.document;
  };

  const handleRevertVersion = async (docId: string, versionId: string) => {
    const res = await apiClient.revertDocumentVersion(docId, versionId);
    const updated = documents.map((d) => (d.id === docId ? res.document : d));
    setDocuments(updated);
    await localDb.saveDocuments(updated);
    syncFromServer();
  };

  const handleBulkDocumentAction = async (ids: string[], action: 'archive' | 'delete') => {
    const res = await apiClient.bulkDocumentsAction(ids, action);
    setDocuments(res.documents);
    setAuditLogs(res.auditLogs);
    if (action === 'delete' && selectedDocId && res.affectedIds.includes(selectedDocId)) {
      setSelectedDocId(res.documents[0]?.id ?? null);
    }
    await Promise.all([
      localDb.saveDocuments(res.documents),
      localDb.saveAuditLogs(res.auditLogs),
    ]);
  };

  const handleApprovalAction = async (
    docId: string,
    decision: 'approved' | 'rejected',
    comment: string
  ) => {
    const res = await apiClient.actOnApproval(docId, decision, comment);
    const updated = documents.map((d) => (d.id === docId ? res.document : d));
    setDocuments(updated);
    await localDb.saveDocuments(updated);
    syncFromServer();
  };

  const handleRefreshNotifications = useCallback(async () => {
    if (!user) return;
    const result = await apiClient.listNotifications();
    setNotifications(result.notifications);
  }, [user]);

  const handleMarkNotificationRead = useCallback(async (notificationId: string) => {
    await apiClient.markNotificationRead(notificationId);
    setNotifications((current) =>
      current.map((notification) =>
        notification.id === notificationId
          ? { ...notification, readAt: new Date().toISOString() }
          : notification
      )
    );
  }, []);

  const handleDispatch = async (
    docId: string,
    payload:
      | { channel: 'email'; target: string }
      | { channel: 'portal'; target: string }
      | { channel: 'share_link'; passcode?: string; expireDays: number; disableDownload: boolean }
  ) => {
    const res = await apiClient.dispatchDocument(docId, payload);
    const updated = documents.map((d) => (d.id === docId ? res.document : d));
    setDocuments(updated);
    await localDb.saveDocuments(updated);
    syncFromServer();
    return res;
  };

  const handleUploadAttachment = async (doc: OfficialDocument, file: File) => {
    const dataBase64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    const ref = await apiClient.uploadAttachment(file.name, file.type || 'application/octet-stream', dataBase64);
    await handleSaveDocument({
      ...doc,
      attachments: [ref, ...doc.attachments],
    });
  };

  const handleSaveTemplate = async (tpl: Omit<DocumentTemplate, 'id' | 'createdAt'>) => {
    const res = await apiClient.saveTemplate(tpl);
    const updated = [res.template, ...templates];
    setTemplates(updated);
    await localDb.saveTemplates(updated);
  };

  const handleDeleteTemplate = async (id: string) => {
    await apiClient.deleteTemplate(id);
    const updated = templates.filter((item) => item.id !== id);
    setTemplates(updated);
    await localDb.saveTemplates(updated);
  };

  const updateDesignLibrary = async (library: DesignLibrary) => {
    const groupCode = library.groupCode;
    if (groupCode) {
      setDesignLibraries((current) => ({ ...current, [groupCode]: library }));
      return;
    }
    setDesignLibrary(library);
    await localDb.saveDesignLibrary(library);
  };

  const handleSaveDesignPreset = async (
    payload: Partial<DesignSectionPreset> & { type: 'header' | 'footer'; name: string; html: string }
  ) => {
    const res = await apiClient.saveDesignPreset(payload);
    await updateDesignLibrary(res.designLibrary);
    return res.preset;
  };

  const handleDeleteDesignPreset = async (id: string) => {
    const res = await apiClient.deleteDesignPreset(id);
    await updateDesignLibrary(res.designLibrary);
  };

  const handleUploadDesignAsset = async (payload: {
    groupCode?: string | null;
    name: string;
    category: DesignAssetCategory;
    dataUrl: string;
    mimeType: string;
    width?: number;
    height?: number;
  }) => {
    const res = await apiClient.uploadDesignAsset(payload);
    await updateDesignLibrary(res.designLibrary);
    return res.asset;
  };

  const handleDeleteDesignAsset = async (id: string) => {
    const res = await apiClient.deleteDesignAsset(id);
    await updateDesignLibrary(res.designLibrary);
  };

  const handleSaveDefaultDesign = async (design: DocumentDesign, groupCode?: string | null) => {
    const res = await apiClient.saveDefaultDesign(design, groupCode);
    await updateDesignLibrary(res.designLibrary);
  };

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    const res = await apiClient.changePassword(currentPassword, newPassword);
    if (res.token) {
      setAuthToken(res.token);
    }
    setUser((current) => (current ? { ...current, mustChangePassword: false } : current));
    setShowChangePasswordModal(false);
    syncFromServer();
  };

  // Public Secure Share Link Route (#/share/<token>)
  if (shareToken) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] flex items-center justify-center text-sm">
            {t.common.loading}
          </div>
        }
      >
        <ShareDocViewer
          token={shareToken}
          t={t}
          locale={locale}
          onExit={() => {
            window.location.hash = '';
            setShareToken(null);
          }}
        />
      </Suspense>
    );
  }

  if (!user) {
    if (authStatusLoading && hasAuthToken()) {
      return (
        <div className="min-h-screen bg-[var(--kcn-bg)] text-[var(--kcn-text-muted)] flex items-center justify-center text-sm">
          {t.common.loading}
        </div>
      );
    }
    return (
      <>
        <AuthGate
          initialized={initialized}
          statusLoading={authStatusLoading}
          adminLoginId={adminLoginId}
          initialResetToken={resetPasswordToken}
          onClearResetToken={() => {
            if (window.location.hash.startsWith('#/reset-password/')) {
              window.location.hash = '';
            }
            setResetPasswordToken(null);
          }}
          locale={locale}
          onChangeLocale={handleChangeLocale}
          theme={theme}
          onChangeTheme={handleChangeTheme}
          t={t}
          onAuthenticated={(authUser) => {
            setInitialized(true);
            localDb.setUserScope(authUser.id);
            setShowChangePasswordModal(Boolean(authUser.mustChangePassword));
            setUser(authUser);
          }}
        />
        <ToastViewport />
        <OfflineIndicator message={t.common.offlineNotice} />
      </>
    );
  }

  const canCompose = groups.some((group) => canWriteGroup(user, groupMemberships, group.code));
  const designAdminGroups = user.role === 'admin'
    ? groups
    : groups.filter((group) =>
        groupMemberships.some(
          (membership) => membership.groupCode === group.code && membership.groupRole === 'group_admin'
        )
      );
  const canManageDesign = user.role === 'admin' || designAdminGroups.length > 0;
  const canManageGroups =
    user.role === 'admin' ||
    groupMemberships.some((membership) => membership.groupRole === 'group_admin');
  const designGroupCode = user.role === 'admin'
    ? selectedDesignGroupCode
    : selectedDesignGroupCode ?? designAdminGroups[0]?.code ?? null;
  const selectedDesignLibrary = designGroupCode
    ? designLibraries[designGroupCode] ?? designLibrary
    : designLibrary;

  const unreadAnnouncementsCount = announcements.filter(
    (a) => a.status === 'published' && !a.readAt
  ).length;

  const pendingApprovalsCount = documents.filter(
    (doc) =>
      doc.status === 'pending_approval' &&
      doc.approvalSteps.some(
        (step) =>
          step.status === 'pending' &&
          (user.role === 'admin' || step.approverId === user.id)
      )
  ).length;

  const navItems: WorkspaceNavItem[] = [
    { id: 'overview', label: t.nav.overview, icon: <LayoutDashboard className="w-[18px] h-[18px]" /> },
    // Section: 소통 · 일정
    {
      id: 'announcements',
      label: t.announcements.title,
      icon: <Bell className="w-[18px] h-[18px]" />,
      badgeCount: unreadAnnouncementsCount,
      section: t.nav.sectionComm,
    },
    {
      id: 'messenger',
      label: t.nav.messenger,
      icon: <MessageSquare className="w-[18px] h-[18px]" />,
      badgeCount: messengerUnreadCount,
      section: t.nav.sectionComm,
    },
    {
      id: 'schedule',
      label: t.nav.schedule,
      icon: <CalendarDays className="w-[18px] h-[18px]" />,
      section: t.nav.sectionComm,
    },
    {
      id: 'attendance',
      label: t.nav.attendance,
      icon: <Clock className="w-[18px] h-[18px]" />,
      section: t.nav.sectionComm,
    },
    // Section: 공문 · 재무
    {
      id: 'documents',
      label: t.nav.documents,
      icon: <FileText className="w-[18px] h-[18px]" />,
      badgeCount: pendingApprovalsCount,
      section: t.nav.sectionWork,
    },
    ...(canCompose
      ? [
          {
            id: 'composer' as const,
            label: t.nav.composer,
            icon: <PenTool className="w-[18px] h-[18px]" />,
            section: t.nav.sectionWork,
          },
        ]
      : []),
    {
      id: 'finance',
      label: t.nav.finance,
      icon: <Wallet className="w-[18px] h-[18px]" />,
      section: t.nav.sectionWork,
    },
    {
      id: 'invoices',
      label: t.nav.invoices,
      icon: <Receipt className="w-[18px] h-[18px]" />,
      section: t.nav.sectionWork,
    },
    // Section: 조직 · 설정
    {
      id: 'members',
      label: t.nav.members,
      icon: <Users className="w-[18px] h-[18px]" />,
      section: t.nav.sectionAdmin,
    },
    ...(canManageGroups
      ? [
          {
            id: 'groups' as const,
            label: t.nav.groups,
            icon: <FolderCog className="w-[18px] h-[18px]" />,
            section: t.nav.sectionAdmin,
          },
        ]
      : []),
    ...(canCompose && canManageDesign
      ? [
          {
            id: 'design' as const,
            label: t.nav.design,
            icon: <Palette className="w-[18px] h-[18px]" />,
            section: t.nav.sectionAdmin,
          },
        ]
      : []),
    {
      id: 'settings',
      label: t.nav.settings,
      icon: <Shield className="w-[18px] h-[18px]" />,
      section: t.nav.sectionAdmin,
    },
  ];

  const handleSelectTab = (tab: WorkspaceTab) => {
    if (tab === 'design' && !canManageDesign) return;
    if (tab === 'groups' && !canManageGroups) return;
    if (tab === 'composer') {
      if (!canCompose) return;
      setEditingDoc(null);
      setComposerTemplate(null);
      setComposerInitialDesign(null);
      setComposerInitialBranchCode(null);
    }
    saveStoredActiveTab(tab);
    setActiveTab(tab);
  };

  const currentBreadcrumb = navItems.find((n) => n.id === activeTab)?.label ?? t.nav.overview;

  return (
    <div className="min-h-screen bg-[var(--kcn-bg)] text-[var(--kcn-text)] flex overflow-x-clip">
      <WorkspaceSidebar
        t={t}
        user={user}
        locale={locale}
        theme={theme}
        activeTab={activeTab}
        navItems={navItems}
        mobileMenuOpen={mobileMenuOpen}
        onSelectTab={handleSelectTab}
        onChangeLocale={handleChangeLocale}
        onChangeTheme={handleChangeTheme}
        onOpenChangePassword={() => setShowChangePasswordModal(true)}
        onLogout={handleLogout}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Compact SaaS Top Header (Contextual Breadcrumb + 1 Primary Action) */}
        <header className="sticky top-0 z-30 min-h-14 sm:min-h-16 pt-[env(safe-area-inset-top)] border-b border-[var(--kcn-border)] bg-[var(--kcn-bg)]/95 backdrop-blur-sm px-3 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] -ml-1.5 rounded-lg text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 text-base truncate">
              <span className="hidden sm:inline text-sm font-medium text-[var(--kcn-text-muted)]">
                {t.brandShort}
              </span>
              <span className="hidden sm:inline text-[var(--kcn-text-subtle)]" aria-hidden="true">/</span>
              <span className="font-bold tracking-tight text-[var(--kcn-text)] truncate">{currentBreadcrumb}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label={t.nav.quickJumpBtn}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2.5 py-1.5 text-xs text-[var(--kcn-text-muted)] hover:border-[var(--kcn-accent)] hover:text-[var(--kcn-text)] transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t.nav.quickJumpBtn}</span>
              <kbd className="hidden md:inline-block rounded border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl+K
              </kbd>
            </button>
            <PWAInstallButton label={t.common.installApp} compact />
          </div>
        </header>

        <main className="flex-1 p-3 pb-20 sm:p-6 sm:pb-20 lg:p-8 lg:pb-8 w-full mx-auto min-w-0 max-w-7xl">
          <WorkspaceErrorBoundary resetKey={activeTab}>
            <Suspense
              fallback={
                <div className="min-h-[320px] flex items-center justify-center text-sm text-[var(--kcn-text-muted)]">
                  {t.common.loading}
                </div>
              }
            >
            {activeTab === 'overview' && (
              <OverviewView
                t={t}
                currentUser={user}
                groupMemberships={groupMemberships}
                members={members}
                documents={documents}
                templates={templates}
                auditLogs={auditLogs}
                notifications={notifications}
                onMarkNotificationRead={handleMarkNotificationRead}
                onOpenDocument={(docId) => {
                  setSelectedDocId(docId);
                  setActiveTab('documents');
                }}
                onEditDocument={(doc) => {
                  if (!canMutateDocument(user, groupMemberships, doc)) return;
                  setEditingDoc(doc);
                  setComposerTemplate(null);
                  setComposerInitialDesign(null);
                  setComposerInitialBranchCode(null);
                  setActiveTab('composer');
                }}
                onUseTemplate={(tpl) => {
                  if (!canCompose) return;
                  setEditingDoc(null);
                  setComposerTemplate(tpl);
                  setComposerInitialDesign(null);
                  setComposerInitialBranchCode(null);
                  setActiveTab('composer');
                }}
                onOpenChangePassword={() => setShowChangePasswordModal(true)}
                onNavigate={(tab) => handleSelectTab(tab)}
              />
            )}

            {activeTab === 'messenger' && (
              <MessengerView
                t={t}
                locale={locale}
                currentUser={user}
                members={members}
                groups={groups}
                groupMemberships={groupMemberships}
                documents={documents}
                pendingDmMemberId={pendingDmMemberId}
                onConsumePendingDm={() => setPendingDmMemberId(null)}
                onUnreadCountChange={setMessengerUnreadCount}
                onNavigateEntity={(ref: ChatEntityRef) => {
                  if (ref.kind === 'document') {
                    setSelectedDocId(ref.id);
                    saveStoredActiveTab('documents');
                    setActiveTab('documents');
                  } else if (ref.kind === 'schedule') {
                    saveStoredActiveTab('schedule');
                    setActiveTab('schedule');
                  } else if (ref.kind === 'invoice') {
                    saveStoredActiveTab('invoices');
                    setActiveTab('invoices');
                  }
                }}
              />
            )}

            {activeTab === 'announcements' && (
              <AnnouncementsPanel
                t={t}
                locale={locale}
                currentUser={user}
                groupMemberships={groupMemberships}
                groups={groups}
                documents={documents}
                announcements={announcements}
                onSave={handleSaveAnnouncement}
                onDelete={handleDeleteAnnouncement}
                onMarkRead={handleMarkAnnouncementRead}
                onNavigateEntity={(ref: ChatEntityRef) => {
                  if (ref.kind === 'document') {
                    setSelectedDocId(ref.id);
                    saveStoredActiveTab('documents');
                    setActiveTab('documents');
                  } else if (ref.kind === 'schedule') {
                    saveStoredActiveTab('schedule');
                    setActiveTab('schedule');
                  } else if (ref.kind === 'invoice') {
                    saveStoredActiveTab('invoices');
                    setActiveTab('invoices');
                  }
                }}
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleView
                t={t}
                locale={locale}
                currentUser={user}
                groups={groups}
                groupMemberships={groupMemberships}
                documents={documents}
              />
            )}

            {activeTab === 'attendance' && (
              <AttendanceView
                t={t}
                currentUser={user}
                groupMemberships={groupMemberships}
              />
            )}

            {activeTab === 'groups' && canManageGroups && (
              <GroupsView
                t={t}
                currentUser={user}
                members={members}
                groups={groups}
                groupMemberships={groupMemberships}
                maskPii={maskPii}
                onSaveGroup={handleSaveGroup}
                onDeleteGroup={handleDeleteGroup}
                onMembershipChange={syncFromServer}
              />
            )}

            {activeTab === 'members' && (
              <MembersView
                t={t}
                currentUser={user}
                members={members}
                groups={groups}
                groupMemberships={groupMemberships}
                maskPii={maskPii}
                onToggleMaskPii={handleToggleMaskPii}
                onCreateMember={handleCreateMember}
                onIssueAccount={handleIssueAccount}
                onUpdateMember={handleUpdateMember}
                onResetPassword={handleResetPassword}
                onAnonymizeMember={handleAnonymizeMember}
                onExportMemberJson={handleExportMemberJson}
                onStartDirectMessage={(memberId) => {
                  setPendingDmMemberId(memberId);
                  saveStoredActiveTab('messenger');
                  setActiveTab('messenger');
                }}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentsView
                t={t}
                locale={locale}
                currentUser={user}
                groupMemberships={groupMemberships}
                documents={documents}
                members={members}
                selectedDocId={selectedDocId}
                onSelectDoc={setSelectedDocId}
                onEditInComposer={(doc) => {
                  if (!canMutateDocument(user, groupMemberships, doc)) return;
                  setEditingDoc(doc);
                  setComposerTemplate(null);
                  setActiveTab('composer');
                }}
                onApprovalAction={handleApprovalAction}
                onDispatch={handleDispatch}
                onUploadAttachment={handleUploadAttachment}
                onOpenSharePreview={(token) => {
                  window.location.hash = `#/share/${token}`;
                  setShareToken(token);
                }}
                onRevertVersion={handleRevertVersion}
                onBulkAction={handleBulkDocumentAction}
                onDocumentUpdated={(updatedDocument) => {
                  const updated = documents.map((document) =>
                    document.id === updatedDocument.id ? updatedDocument : document
                  );
                  setDocuments(updated);
                  void localDb.saveDocuments(updated);
                }}
                onRefreshNotifications={handleRefreshNotifications}
              />
            )}

            {activeTab === 'design' && canManageDesign && (
              <DesignStudioView
                key={designGroupCode ?? '__shared__'}
                t={t}
                designLibrary={selectedDesignLibrary}
                groups={designAdminGroups}
                isSuperAdmin={user.role === 'admin'}
                groupCode={designGroupCode}
                onChangeGroupCode={setSelectedDesignGroupCode}
                onSavePreset={(payload) =>
                  handleSaveDesignPreset({ ...payload, groupCode: designGroupCode })
                }
                onDeletePreset={handleDeleteDesignPreset}
                onUploadAsset={(payload) =>
                  handleUploadDesignAsset({ ...payload, groupCode: designGroupCode })
                }
                onDeleteAsset={handleDeleteDesignAsset}
                onSaveDefaultDesign={(design, groupCode) =>
                  handleSaveDefaultDesign(design, groupCode)
                }
                onComposeWithDesign={(selectedDesign, groupCode) => {
                  setEditingDoc(null);
                  setComposerTemplate(null);
                  setComposerInitialDesign(selectedDesign);
                  setComposerInitialBranchCode(
                    groupCode ??
                      (groups.some((group) => group.code === user.branchCode)
                        ? user.branchCode
                        : groups[0]?.code ?? user.branchCode)
                  );
                  setActiveTab('composer');
                }}
              />
            )}

            {activeTab === 'composer' && canCompose && (
              <ComposerView
                key={`${composerInstance}-${editingDoc?.id || 'new'}-${composerTemplate?.id || 'none'}-${composerInitialDesign ? 'custom' : 'default'}`}
                t={t}
                currentUser={user}
                members={members}
                groups={groups.filter((group) => canWriteGroup(user, groupMemberships, group.code))}
                existingDocuments={documents}
                templates={templates}
                sharedDesignLibrary={designLibrary}
                designLibraries={designLibraries}
                editingDocument={editingDoc}
                initialTemplate={composerTemplate}
                initialDesign={composerInitialDesign}
                initialBranchCode={composerInitialBranchCode}
                onSaveDocument={handleSaveDocument}
                onSaveTemplate={handleSaveTemplate}
                onCreateNewDocument={() => {
                  if (!window.confirm(t.composer.newDocumentConfirm)) return;
                  setEditingDoc(null);
                  setComposerTemplate(null);
                  setComposerInitialDesign(null);
                  setComposerInitialBranchCode(null);
                  setComposerInstance((current) => current + 1);
                }}
                onOpenSavedDocument={(docId) => {
                  setSelectedDocId(docId);
                  setActiveTab('documents');
                }}
              />
            )}

            {activeTab === 'finance' && (
              <FinanceView
                t={t}
                locale={locale}
                currentUser={user}
                groups={groups}
                groupMemberships={groupMemberships}
              />
            )}

            {activeTab === 'invoices' && (
              <InvoicesView
                t={t}
                locale={locale}
                currentUser={user}
                members={members}
                groups={groups}
                groupMemberships={groupMemberships}
                sharedDesignLibrary={designLibrary}
                designLibraries={designLibraries}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                t={t}
                canCompose={canCompose}
                isAdmin={user.role === 'admin'}
                templates={templates}
                auditLogs={auditLogs}
                lastSyncedAt={lastSyncedAt}
                onUseTemplate={(tpl) => {
                  if (!canCompose) return;
                  setEditingDoc(null);
                  setComposerTemplate(tpl);
                  setComposerInitialDesign(null);
                  setComposerInitialBranchCode(null);
                  setActiveTab('composer');
                }}
                onDeleteTemplate={handleDeleteTemplate}
                onSyncNow={async () => {
                  await syncFromServer();
                  showToast(t.nav.toastSynced, 'success');
                }}
              />
            )}
            </Suspense>
          </WorkspaceErrorBoundary>
        </main>
      </div>

      {showChangePasswordModal && (
        <ChangePasswordModal
          t={t}
          user={user}
          required={Boolean(user.mustChangePassword)}
          onChangePassword={handleChangePassword}
          onClose={() => {
            if (!user.mustChangePassword) setShowChangePasswordModal(false);
          }}
        />
      )}

      <MobileBottomNav
        t={t}
        activeTab={activeTab}
        unreadAnnouncementsCount={unreadAnnouncementsCount}
        messengerUnreadCount={messengerUnreadCount}
        pendingApprovalsCount={pendingApprovalsCount}
        onSelectTab={handleSelectTab}
        onOpenMore={() => setMobileMenuOpen(true)}
      />

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={commandPaletteOpen}
            t={t}
            locale={locale}
            currentUserId={user.id}
            navItems={navItems}
            documents={documents}
            members={members}
            onClose={() => setCommandPaletteOpen(false)}
            onSelectTab={handleSelectTab}
            onOpenDocument={(docId) => {
              setSelectedDocId(docId);
              saveStoredActiveTab('documents');
              setActiveTab('documents');
            }}
            onStartDirectMessage={(memberId) => {
              setPendingDmMemberId(memberId);
              saveStoredActiveTab('messenger');
              setActiveTab('messenger');
            }}
          />
        </Suspense>
      )}

      <ToastViewport />

      <OfflineIndicator message={t.common.offlineNotice} />
    </div>
  );
}
