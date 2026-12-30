import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  BellRing,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  ImagePlus,
  Link2,
  LogOut,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Receipt,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import { localDb } from '../lib/localDb';
import type {
  AuthUser,
  ChatEntityRef,
  ChatMessage,
  ChatMessageAttachment,
  ChatRoom,
  ChatRoomMember,
  GroupMembership,
  Invoice,
  Locale,
  Member,
  MemberGroup,
  MessengerManager,
  OfficialDocument,
  ScheduleEvent,
} from '../types';
import {
  canManageMeetingRooms,
  computeMessageReadStatus,
  extractTrailingSlashQuery,
  groupMembersByBranch,
  QUICK_REACTION_EMOJIS,
} from '../utils/messenger';
import {
  disableDesktopAndMobilePush,
  enableDesktopAndMobilePush,
  getCurrentPushState,
  type PushSupportState,
} from '../utils/pushClient';
import { SlashEntityPicker } from './SlashEntityPicker';
import { Badge, Button, Input, Modal, PageHeader, Select } from './ui';

interface MessengerViewProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  documents: OfficialDocument[];
  pendingDmMemberId?: string | null;
  onConsumePendingDm?: () => void;
  onUnreadCountChange?: (totalUnread: number) => void;
  onNavigateEntity?: (ref: ChatEntityRef) => void;
}

const ChatImageThumb: React.FC<{
  r2Key: string;
  fileName: string;
  onOpenLightbox: (src: string, title: string) => void;
}> = ({ r2Key, fileName, onOpenLightbox }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    apiClient
      .downloadChatImage(r2Key)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [r2Key]);

  if (failed) {
    return (
      <div className="rounded border border-black/20 px-2.5 py-1.5 text-xs opacity-75">
        🖼️ {fileName}
      </div>
    );
  }
  if (!src) {
    return (
      <div className="h-32 w-44 animate-pulse rounded-lg bg-black/15" />
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpenLightbox(src, fileName)}
      className="block overflow-hidden rounded-lg border border-black/15 hover:opacity-95 cursor-pointer"
    >
      <img
        src={src}
        alt={fileName}
        className="max-h-52 max-w-[260px] object-cover"
      />
    </button>
  );
};

function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const MessengerView: React.FC<MessengerViewProps> = ({
  t,
  locale,
  currentUser,
  members,
  groups,
  groupMemberships,
  documents,
  pendingDmMemberId,
  onConsumePendingDm,
  onUnreadCountChange,
  onNavigateEntity,
}) => {
  const m = t.messenger;
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [managers, setManagers] = useState<MessengerManager[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [roomMembers, setRoomMembers] = useState<ChatRoomMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & UI toggles
  const [roomSearch, setRoomSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [showMembersPanel, setShowMembersPanel] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showMessageSearch, setShowMessageSearch] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');

  // Composer
  const [draft, setDraft] = useState('');
  const [replyToMessage, setReplyToMessage] = useState<ChatMessage | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<ChatMessageAttachment[]>([]);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [sending, setSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [slashPickerOpen, setSlashPickerOpen] = useState(false);
  const [slashInitialQuery, setSlashInitialQuery] = useState('');
  const [scheduleEvents, setScheduleEvents] = useState<ScheduleEvent[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [entitiesLoaded, setEntitiesLoaded] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const latestMessageAtRef = useRef<string | undefined>(undefined);

  // Modals
  const [meetingModalOpen, setMeetingModalOpen] = useState(false);
  const [meetingName, setMeetingName] = useState('');
  const [meetingDesc, setMeetingDesc] = useState('');
  const [meetingGroupCode, setMeetingGroupCode] = useState('');
  const [meetingInviteIds, setMeetingInviteIds] = useState<string[]>([]);
  const [savingMeeting, setSavingMeeting] = useState(false);

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteSelection, setInviteSelection] = useState<string[]>([]);
  const [managersModalOpen, setManagersModalOpen] = useState(false);
  const [pushState, setPushState] = useState<PushSupportState>('unsupported');
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    void getCurrentPushState().then(setPushState);
  }, []);

  const handleTogglePush = async () => {
    setPushBusy(true);
    try {
      const next =
        pushState === 'enabled'
          ? await disableDesktopAndMobilePush()
          : await enableDesktopAndMobilePush();
      setPushState(next);
    } finally {
      setPushBusy(false);
    }
  };

  const managerIdSet = useMemo(
    () => new Set(managers.map((mgr) => mgr.memberId)),
    [managers]
  );

  const canCreateMeeting = useMemo(
    () => canManageMeetingRooms(currentUser, groupMemberships, managerIdSet),
    [currentUser, groupMemberships, managerIdSet]
  );

  const activeRoom = useMemo(
    () => rooms.find((r) => r.id === activeRoomId) ?? null,
    [rooms, activeRoomId]
  );

  const getRoomDisplayTitle = useCallback(
    (room: ChatRoom): string => {
      if (room.roomType === 'meeting') return room.name || m.meetingBadge;
      const other = room.members.find((mem) => mem.memberId !== currentUser.id);
      return other?.fullName || room.name || m.dmBadge;
    },
    [currentUser.id, m.dmBadge, m.meetingBadge]
  );

  const loadBootstrap = useCallback(async () => {
    try {
      const cachedRooms = await localDb.getChatRooms();
      if (cachedRooms.length > 0) {
        setRooms((prev) => (prev.length === 0 ? cachedRooms : prev));
      }
      const res = await apiClient.getMessengerBootstrap();
      setManagers(res.managers);
      setRooms(res.rooms);
      onUnreadCountChange?.(res.totalUnread);
      await localDb.saveChatRooms(res.rooms);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messenger.');
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  const loadMessages = useCallback(
    async (roomId: string, markRead = true, incremental = false) => {
      try {
        if (!incremental) {
          const cached = await localDb.getChatMessages(roomId);
          if (cached.length > 0) {
            setMessages((prev) => (prev.length === 0 ? cached : prev));
          }
        }
        const afterCursor = incremental ? latestMessageAtRef.current : undefined;
        const res = await apiClient.listChatMessages(roomId, afterCursor);
        let latestMsgId: string | undefined;

        if (incremental && afterCursor) {
          setRoomMembers(res.members);
          if (res.messages.length > 0) {
            setMessages((prev) => {
              const existingIds = new Set(prev.map((item) => item.id));
              const appended = res.messages.filter((item) => !existingIds.has(item.id));
              if (appended.length === 0) return prev;
              const merged = [...prev, ...appended];
              latestMessageAtRef.current = merged[merged.length - 1]?.createdAt;
              void localDb.saveChatMessages(roomId, merged);
              return merged;
            });
            latestMsgId = res.messages[res.messages.length - 1]?.id;
          }
        } else {
          setMessages(res.messages);
          setRoomMembers(res.members);
          latestMessageAtRef.current = res.messages[res.messages.length - 1]?.createdAt;
          latestMsgId = res.messages[res.messages.length - 1]?.id;
          await localDb.saveChatMessages(roomId, res.messages);
        }

        if (markRead && (!incremental || res.messages.length > 0)) {
          const readRes = await apiClient.markChatRoomRead(roomId, latestMsgId);
          setRooms((prev) => {
            const next = prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r));
            onUnreadCountChange?.(next.reduce((sum, r) => sum + r.unreadCount, 0));
            return next;
          });
          setRoomMembers((prev) =>
            prev.map((rm) =>
              rm.memberId === currentUser.id
                ? { ...rm, lastReadAt: readRes.lastReadAt, lastReadMessageId: latestMsgId ?? rm.lastReadMessageId }
                : rm
            )
          );
        }
      } catch (err) {
        if (!incremental) {
          setError(err instanceof Error ? err.message : 'Failed to load messages.');
        }
      }
    },
    [currentUser.id, onUnreadCountChange]
  );

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!activeRoomId) return;
    latestMessageAtRef.current = undefined;
    setReplyToMessage(null);
    setMessageSearch('');
    setShowMessageSearch(false);
    void loadMessages(activeRoomId, true, false);
  }, [activeRoomId, loadMessages]);

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoomId]);

  // Smart incremental polling (active room every 4s using ?after=, room list every 15s while tab is visible)
  useEffect(() => {
    const msgTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && activeRoomId) {
        void loadMessages(activeRoomId, true, true);
      }
    }, 4000);
    const roomTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBootstrap();
      }
    }, 15000);
    return () => {
      window.clearInterval(msgTimer);
      window.clearInterval(roomTimer);
    };
  }, [activeRoomId, loadBootstrap, loadMessages]);

  const handleStartDm = useCallback(
    async (targetMemberId: string) => {
      if (!targetMemberId || targetMemberId === currentUser.id) return;
      setError(null);
      try {
        const res = await apiClient.createChatRoom({ roomType: 'dm', targetMemberId });
        setRooms((prev) => {
          const exists = prev.some((r) => r.id === res.room.id);
          return exists ? prev.map((r) => (r.id === res.room.id ? res.room : r)) : [res.room, ...prev];
        });
        setActiveRoomId(res.room.id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to start direct message.');
      }
    },
    [currentUser.id]
  );

  // Consume DM deep-link triggered from MembersView
  useEffect(() => {
    if (!pendingDmMemberId) return;
    void handleStartDm(pendingDmMemberId).finally(() => {
      onConsumePendingDm?.();
    });
  }, [pendingDmMemberId, handleStartDm, onConsumePendingDm]);

  const ensureSlashEntitiesLoaded = useCallback(async () => {
    if (entitiesLoaded) return;
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth() - 3, 1).toISOString().slice(0, 10);
    const to = new Date(now.getFullYear(), now.getMonth() + 6, 28).toISOString().slice(0, 10);
    const [schedRes, invRes] = await Promise.all([
      apiClient.listScheduleEvents(from, to).catch(() => ({ events: [] })),
      apiClient.listInvoices().catch(() => ({ invoices: [] })),
    ]);
    setScheduleEvents(schedRes.events);
    setInvoices(invRes.invoices);
    setEntitiesLoaded(true);
  }, [entitiesLoaded]);

  const openSlashPicker = useCallback(
    (query = '') => {
      setSlashInitialQuery(query);
      setSlashPickerOpen(true);
      void ensureSlashEntitiesLoaded();
    },
    [ensureSlashEntitiesLoaded]
  );

  const handleUploadImageFile = useCallback(
    async (file: File) => {
      if (!activeRoomId) return;
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
        setError('Only PNG, JPEG, WEBP, and GIF images are allowed.');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError('Image exceeds 5MB limit.');
        return;
      }
      setUploadingImage(true);
      setError(null);
      try {
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || '');
            const idx = raw.indexOf(',');
            resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
          };
          reader.onerror = () => reject(new Error('Failed to read image file.'));
          reader.readAsDataURL(file);
        });
        const uploaded = await apiClient.uploadChatImage(
          activeRoomId,
          file.name || 'image.png',
          file.type,
          dataBase64
        );
        setPendingAttachments((prev) => [
          ...prev,
          {
            kind: 'image',
            key: uploaded.key,
            fileName: uploaded.fileName,
            contentType: uploaded.contentType,
            sizeBytes: uploaded.sizeBytes,
          },
        ]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to upload image.');
      } finally {
        setUploadingImage(false);
      }
    },
    [activeRoomId]
  );

  const handleSendMessage = async () => {
    if (!activeRoomId || (!draft.trim() && pendingAttachments.length === 0) || sending) return;
    setSending(true);
    setError(null);
    try {
      const hasImage = pendingAttachments.some((a) => a.kind === 'image');
      const hasLink = pendingAttachments.some((a) => a.kind === 'entity_link');
      const messageType = hasImage ? 'image' : hasLink ? 'entity_link' : 'text';
      const res = await apiClient.sendChatMessage(activeRoomId, {
        body: draft.trim(),
        messageType,
        attachments: pendingAttachments,
        replyToMessageId: replyToMessage?.id ?? null,
      });
      setMessages((prev) => {
        const next = [...prev, res.message];
        latestMessageAtRef.current = res.message.createdAt;
        void localDb.saveChatMessages(activeRoomId, next);
        return next;
      });
      setDraft('');
      setReplyToMessage(null);
      setPendingAttachments([]);
      setShowEmojiPicker(false);
      setSlashPickerOpen(false);
      const previewText =
        res.message.body ||
        (hasImage ? '🖼️ Image' : hasLink ? '🔗 Link' : '');
      setRooms((prev) =>
        prev
          .map((r) =>
            r.id === activeRoomId
              ? { ...r, lastMessageAt: res.message.createdAt, lastMessagePreview: previewText }
              : r
          )
          .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleCreateMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meetingName.trim()) return;
    setSavingMeeting(true);
    setError(null);
    try {
      const res = await apiClient.createChatRoom({
        roomType: 'meeting',
        name: meetingName.trim(),
        description: meetingDesc.trim(),
        groupCode: meetingGroupCode || null,
        memberIds: meetingInviteIds,
      });
      setRooms((prev) => [res.room, ...prev]);
      setActiveRoomId(res.room.id);
      setMeetingModalOpen(false);
      setMeetingName('');
      setMeetingDesc('');
      setMeetingGroupCode('');
      setMeetingInviteIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create meeting room.');
    } finally {
      setSavingMeeting(false);
    }
  };

  const handleInviteMembers = async () => {
    if (!activeRoomId || inviteSelection.length === 0) return;
    setError(null);
    try {
      const res = await apiClient.inviteChatRoomMembers(activeRoomId, inviteSelection);
      setRoomMembers(res.members);
      setRooms((prev) =>
        prev.map((r) => (r.id === activeRoomId ? { ...r, members: res.members } : r))
      );
      setInviteSelection([]);
      setInviteModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite members.');
    }
  };

  const handleLeaveRoom = async () => {
    if (!activeRoom || activeRoom.roomType !== 'meeting') return;
    if (!window.confirm(m.confirmLeaveRoom)) return;
    setError(null);
    try {
      await apiClient.removeChatRoomMember(activeRoom.id, currentUser.id);
      setRooms((prev) => prev.filter((r) => r.id !== activeRoom.id));
      setActiveRoomId(null);
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to leave room.');
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    try {
      const res = await apiClient.toggleChatMessageReaction(messageId, emoji);
      setMessages((prev) =>
        prev.map((msg) => (msg.id === messageId ? { ...msg, reactions: res.reactions } : msg))
      );
    } catch {
      // Non-fatal
    }
  };

  const handleSaveEdit = async (messageId: string) => {
    if (!editingBody.trim()) return;
    try {
      const res = await apiClient.editChatMessage(messageId, editingBody.trim());
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId ? { ...msg, body: res.message.body, editedAt: res.message.editedAt } : msg
        )
      );
      setEditingMsgId(null);
      setEditingBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to edit message.');
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!window.confirm(m.confirmDeleteMsg)) return;
    try {
      await apiClient.deleteChatMessage(messageId);
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId ? { ...msg, body: '', attachments: [], deletedAt: new Date().toISOString() } : msg
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message.');
    }
  };

  const handleToggleManager = async (memberId: string) => {
    setError(null);
    try {
      const res = managerIdSet.has(memberId)
        ? await apiClient.removeMessengerManager(memberId)
        : await apiClient.addMessengerManager(memberId);
      setManagers(res.managers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update manager.');
    }
  };

  const handlePinMessage = async (messageId: string | null) => {
    if (!activeRoomId) return;
    setError(null);
    try {
      const res = await apiClient.pinChatMessage(activeRoomId, messageId);
      setRooms((prev) =>
        prev.map((r) => (r.id === activeRoomId ? { ...r, pinnedMessageId: res.pinnedMessageId } : r))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pin message.');
    }
  };

  const handleToggleMute = async () => {
    if (!activeRoomId) return;
    const me = roomMembers.find((rm) => rm.memberId === currentUser.id);
    const nextMuted = !Boolean(me?.muted);
    setError(null);
    try {
      const res = await apiClient.setChatRoomMuted(activeRoomId, nextMuted);
      setRoomMembers((prev) =>
        prev.map((rm) => (rm.memberId === currentUser.id ? { ...rm, muted: res.muted } : rm))
      );
      setRooms((prev) =>
        prev.map((r) =>
          r.id === activeRoomId
            ? {
                ...r,
                members: r.members.map((rm) =>
                  rm.memberId === currentUser.id ? { ...rm, muted: res.muted } : rm
                ),
              }
            : r
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update mute setting.');
    }
  };

  const filteredRooms = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => {
      const title = getRoomDisplayTitle(r).toLowerCase();
      return title.includes(q) || (r.lastMessagePreview || '').toLowerCase().includes(q);
    });
  }, [rooms, roomSearch, getRoomDisplayTitle]);

  const groupedDirectory = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    const filtered = q
      ? members.filter(
          (mem) =>
            mem.status === 'active' &&
            `${mem.fullName} ${mem.organization} ${mem.branchCode} ${mem.title}`.toLowerCase().includes(q)
        )
      : members;
    return groupMembersByBranch(filtered, groups);
  }, [members, groups, memberSearch]);

  const activeMembersList = useMemo(
    () => members.filter((mem) => mem.status === 'active' && mem.id !== currentUser.id),
    [members, currentUser.id]
  );

  const invitableMembers = useMemo(() => {
    const existingIds = new Set(roomMembers.map((rm) => rm.memberId));
    return activeMembersList.filter((mem) => !existingIds.has(mem.id));
  }, [activeMembersList, roomMembers]);

  const canInviteActiveRoom = useMemo(() => {
    if (!activeRoom || activeRoom.roomType !== 'meeting') return false;
    const me = roomMembers.find((rm) => rm.memberId === currentUser.id);
    return me?.role === 'owner' || canCreateMeeting;
  }, [activeRoom, roomMembers, currentUser.id, canCreateMeeting]);

  const canPinActiveRoom = useMemo(() => {
    if (!activeRoom) return false;
    if (activeRoom.roomType === 'dm') return true;
    return canInviteActiveRoom;
  }, [activeRoom, canInviteActiveRoom]);

  const isActiveRoomMuted = useMemo(() => {
    const me = roomMembers.find((rm) => rm.memberId === currentUser.id);
    return Boolean(me?.muted);
  }, [roomMembers, currentUser.id]);

  const messageById = useMemo(
    () => new Map(messages.map((msg) => [msg.id, msg])),
    [messages]
  );

  const pinnedMessage = useMemo(
    () => (activeRoom?.pinnedMessageId ? messageById.get(activeRoom.pinnedMessageId) ?? null : null),
    [activeRoom?.pinnedMessageId, messageById]
  );

  const visibleMessages = useMemo(() => {
    const q = messageSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (msg) =>
        !msg.deletedAt &&
        `${msg.senderName} ${msg.body}`.toLowerCase().includes(q)
    );
  }, [messages, messageSearch]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={m.title}
        subtitle={m.subtitle}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {pushState !== 'unsupported' && (
              <Button
                variant={pushState === 'enabled' ? 'secondary' : 'ghost'}
                size="sm"
                loading={pushBusy}
                disabled={pushState === 'denied'}
                onClick={() => void handleTogglePush()}
              >
                <BellRing
                  className={`w-4 h-4 ${pushState === 'enabled' ? 'text-[var(--kcn-ok)]' : ''}`}
                  aria-hidden="true"
                />
                {pushState === 'enabled'
                  ? m.pushEnabledBtn
                  : pushState === 'denied'
                    ? m.pushDeniedLabel
                    : m.pushEnableBtn}
              </Button>
            )}
            {currentUser.role === 'admin' && (
              <Button variant="secondary" size="sm" onClick={() => setManagersModalOpen(true)}>
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                {m.manageManagersBtn}
              </Button>
            )}
            {canCreateMeeting && (
              <Button variant="primary" size="sm" onClick={() => setMeetingModalOpen(true)}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                {m.newMeetingBtn}
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowMembersPanel((prev) => !prev)}
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              {m.toggleMembersBtn}
            </Button>
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--kcn-danger)]/40 bg-[var(--kcn-danger)]/10 px-4 py-2.5 text-sm text-[var(--kcn-danger)]"
        >
          {error}
        </div>
      )}

      {/* 3-Pane Messenger Workspace (Mobile: single-pane switch; Desktop: 3-pane) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* LEFT PANE: Conversations List */}
        <div
          className={`${
            activeRoomId ? 'hidden lg:flex' : 'flex'
          } lg:col-span-3 flex-col rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden max-h-[72vh]`}
        >
          <div className="p-3 border-b border-[var(--kcn-border)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">{m.roomsHeading}</span>
              <Badge variant="accent">{rooms.length}</Badge>
            </div>
            <Input
              type="search"
              placeholder={m.searchRoomsPlaceholder}
              value={roomSearch}
              onChange={(e) => setRoomSearch(e.target.value)}
            />
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--kcn-border)]">
            {loading ? (
              <div className="p-6 text-center text-xs text-[var(--kcn-text-muted)]">
                {t.common.loading}
              </div>
            ) : filteredRooms.length === 0 ? (
              <div className="p-5 text-center text-xs text-[var(--kcn-text-muted)] leading-relaxed">
                {m.emptyRooms}
              </div>
            ) : (
              filteredRooms.map((room) => {
                const active = room.id === activeRoomId;
                const title = getRoomDisplayTitle(room);
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setActiveRoomId(room.id)}
                    className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--kcn-accent-soft)]'
                        : 'hover:bg-[var(--kcn-surface-alt)]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge variant={room.roomType === 'meeting' ? 'accent' : 'default'}>
                          {room.roomType === 'meeting' ? m.meetingBadge : m.dmBadge}
                        </Badge>
                        <span className="text-sm font-semibold truncate text-[var(--kcn-text)]">
                          {title}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--kcn-text-subtle)] shrink-0 inline-flex items-center gap-1">
                        {room.members.find((rm) => rm.memberId === currentUser.id)?.muted && (
                          <BellOff className="w-3 h-3 opacity-70" aria-label={m.mutedBadge} />
                        )}
                        {formatShortTime(room.lastMessageAt || room.updatedAt)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-xs text-[var(--kcn-text-muted)] truncate">
                        {room.lastMessagePreview || '—'}
                      </p>
                      {room.unreadCount > 0 && (
                        <span className="inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-[var(--kcn-accent)] px-1.5 text-[11px] font-bold text-[var(--kcn-accent-fg)]">
                          {room.unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* CENTER PANE: Active Chat Thread */}
        <div
          className={`${
            activeRoomId ? 'flex' : 'hidden lg:flex'
          } ${
            showMembersPanel ? 'lg:col-span-6' : 'lg:col-span-9'
          } flex-col rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden max-h-[72vh]`}
        >
          {!activeRoom ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm text-[var(--kcn-text-muted)] gap-3">
              <MessageSquare className="w-10 h-10 opacity-40" aria-hidden="true" />
              <p className="max-w-sm leading-relaxed">{m.selectRoomPrompt}</p>
            </div>
          ) : (
            <>
              {/* Room Header */}
              <div className="px-4 py-3 border-b border-[var(--kcn-border)] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    aria-label={m.roomsHeading}
                    onClick={() => setActiveRoomId(null)}
                    className="lg:hidden p-1.5 -ml-1 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold truncate">
                        {getRoomDisplayTitle(activeRoom)}
                      </h2>
                      <Badge variant="default">
                        {roomMembers.length} {m.memberCountSuffix}
                      </Badge>
                    </div>
                    {activeRoom.description && (
                      <p className="text-xs text-[var(--kcn-text-muted)] truncate mt-0.5">
                        {activeRoom.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    title={m.searchMessagesPlaceholder}
                    aria-label={m.searchMessagesPlaceholder}
                    onClick={() => {
                      setShowMessageSearch((prev) => {
                        if (prev) setMessageSearch('');
                        return !prev;
                      });
                    }}
                    className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                      showMessageSearch
                        ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                        : 'border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={isActiveRoomMuted ? m.unmuteBtn : m.muteBtn}
                    aria-label={isActiveRoomMuted ? m.unmuteBtn : m.muteBtn}
                    onClick={() => void handleToggleMute()}
                    className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                      isActiveRoomMuted
                        ? 'border-[var(--kcn-warn)]/50 bg-[var(--kcn-warn)]/10 text-[var(--kcn-warn)]'
                        : 'border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
                    }`}
                  >
                    {isActiveRoomMuted ? (
                      <BellOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  {activeRoom.roomType === 'meeting' && (
                    <>
                      {canInviteActiveRoom && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setInviteSelection([]);
                            setInviteModalOpen(true);
                          }}
                        >
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                          {m.inviteMembersBtn}
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" onClick={() => void handleLeaveRoom()}>
                        <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                        {m.leaveRoomBtn}
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {/* Optional In-Room Search Bar */}
              {showMessageSearch && (
                <div className="px-4 py-2 border-b border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)]/50">
                  <Input
                    type="search"
                    autoFocus
                    placeholder={m.searchMessagesPlaceholder}
                    value={messageSearch}
                    onChange={(e) => setMessageSearch(e.target.value)}
                  />
                </div>
              )}

              {/* Pinned Message Banner */}
              {pinnedMessage && !pinnedMessage.deletedAt && (
                <div className="px-4 py-2 border-b border-[var(--kcn-border)] bg-[var(--kcn-accent-soft)] flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Pin className="w-3.5 h-3.5 shrink-0 text-[var(--kcn-accent)]" aria-hidden="true" />
                    <span className="font-semibold text-[var(--kcn-accent)] shrink-0">
                      {m.pinnedMessageLabel}:
                    </span>
                    <span className="truncate text-[var(--kcn-text)]">
                      {pinnedMessage.senderName} — {pinnedMessage.body || '📎'}
                    </span>
                  </div>
                  {canPinActiveRoom && (
                    <button
                      type="button"
                      title={m.unpinBtn}
                      aria-label={m.unpinBtn}
                      onClick={() => void handlePinMessage(null)}
                      className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              {/* Message Timeline */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[var(--kcn-bg)]/40">
                {visibleMessages.length === 0 && messageSearch.trim() ? (
                  <div className="py-10 text-center text-xs text-[var(--kcn-text-muted)]">
                    {m.searchNoMatch}
                  </div>
                ) : null}
                {visibleMessages.map((msg) => {
                  if (msg.messageType === 'system') {
                    return (
                      <div key={msg.id} className="text-center">
                        <span className="inline-block rounded-full bg-[var(--kcn-surface-alt)] px-3 py-1 text-xs text-[var(--kcn-text-muted)]">
                          {msg.body}
                        </span>
                      </div>
                    );
                  }

                  const isMine = msg.senderId === currentUser.id;
                  const readStatus = computeMessageReadStatus(msg, roomMembers);
                  const isEditing = editingMsgId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      {!isMine && (
                        <span className="text-xs font-semibold text-[var(--kcn-text-muted)] mb-1 px-1">
                          {msg.senderName}
                        </span>
                      )}

                      <div className={`flex items-end gap-1.5 max-w-[85%] ${isMine ? 'flex-row-reverse' : ''}`}>
                        <div
                          className={`rounded-xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                            msg.deletedAt
                              ? 'border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] italic text-[var(--kcn-text-subtle)]'
                              : isMine
                                ? 'bg-[var(--kcn-accent)] text-[var(--kcn-accent-fg)]'
                                : 'border border-[var(--kcn-border)] bg-[var(--kcn-surface)] text-[var(--kcn-text)]'
                          }`}
                        >
                          {msg.deletedAt ? (
                            m.deletedMessage
                          ) : isEditing ? (
                            <div className="space-y-2 min-w-[220px]">
                              <textarea
                                rows={2}
                                value={editingBody}
                                onChange={(e) => setEditingBody(e.target.value)}
                                className="w-full rounded border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-2 py-1 text-xs text-[var(--kcn-text)]"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingMsgId(null)}
                                  className="px-2 py-0.5 text-xs rounded bg-black/20 cursor-pointer"
                                >
                                  {m.cancelBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleSaveEdit(msg.id)}
                                  className="px-2 py-0.5 text-xs rounded bg-black/30 font-semibold cursor-pointer"
                                >
                                  {m.saveBtn}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {msg.replyToMessageId && (() => {
                                const parent = messageById.get(msg.replyToMessageId);
                                if (!parent) return null;
                                return (
                                  <div
                                    className={`rounded-md border-l-2 px-2 py-1 text-[11px] ${
                                      isMine
                                        ? 'border-black/40 bg-black/15'
                                        : 'border-[var(--kcn-accent)] bg-[var(--kcn-surface-alt)]'
                                    }`}
                                  >
                                    <div className="font-semibold opacity-85">{parent.senderName}</div>
                                    <div className="truncate opacity-75">
                                      {parent.deletedAt ? m.deletedMessage : parent.body || '📎'}
                                    </div>
                                  </div>
                                );
                              })()}
                              {msg.body && (
                                <div className="whitespace-pre-wrap">
                                  {msg.body}
                                  {msg.editedAt && (
                                    <span className="ml-1.5 text-[10px] opacity-70">{m.editedLabel}</span>
                                  )}
                                </div>
                              )}
                              {msg.attachments.length > 0 && (
                                <div className="space-y-1.5">
                                  {msg.attachments.map((att, idx) =>
                                    att.kind === 'image' ? (
                                      <ChatImageThumb
                                        key={`${att.key}-${idx}`}
                                        r2Key={att.key}
                                        fileName={att.fileName}
                                        onOpenLightbox={(src, title) => setLightboxImage({ src, title })}
                                      />
                                    ) : (
                                      <button
                                        key={`${att.ref.kind}-${att.ref.id}-${idx}`}
                                        type="button"
                                        title={m.openLinkHint}
                                        onClick={() => onNavigateEntity?.(att.ref)}
                                        className={`w-full flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                                          isMine
                                            ? 'border-black/20 bg-black/15 hover:bg-black/25 text-current'
                                            : 'border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] hover:border-[var(--kcn-accent)] text-[var(--kcn-text)]'
                                        }`}
                                      >
                                        <span className="shrink-0">
                                          {att.ref.kind === 'document' ? (
                                            <FileText className="w-4 h-4" aria-hidden="true" />
                                          ) : att.ref.kind === 'schedule' ? (
                                            <CalendarDays className="w-4 h-4" aria-hidden="true" />
                                          ) : (
                                            <Receipt className="w-4 h-4" aria-hidden="true" />
                                          )}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                          <span className="block font-semibold truncate">{att.ref.title}</span>
                                          {att.ref.subtitle && (
                                            <span className="block font-mono text-[10px] opacity-80 truncate">
                                              {att.ref.subtitle}
                                            </span>
                                          )}
                                        </span>
                                        <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                                      </button>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Time + Sent / Read Indicator */}
                        <div className="flex flex-col items-end text-[10px] text-[var(--kcn-text-subtle)] font-mono shrink-0">
                          {isMine && !msg.deletedAt && (
                            <span className="inline-flex items-center gap-0.5 text-[var(--kcn-accent)]">
                              {readStatus.unreadByCount === 0 ? (
                                <>
                                  <CheckCheck className="w-3 h-3" aria-hidden="true" />
                                  <span>{m.readLabel}</span>
                                </>
                              ) : activeRoom.roomType === 'meeting' ? (
                                <span>{readStatus.unreadByCount}</span>
                              ) : (
                                <>
                                  <Check className="w-3 h-3" aria-hidden="true" />
                                  <span>{m.sentLabel}</span>
                                </>
                              )}
                            </span>
                          )}
                          <span>{formatShortTime(msg.createdAt)}</span>
                        </div>
                      </div>

                      {/* Reactions + Quick Hover Actions */}
                      {!msg.deletedAt && (
                        <div className="mt-1 flex flex-wrap items-center gap-1 px-1">
                          {msg.reactions.map((react) => {
                            const reactedByMe = react.memberIds.includes(currentUser.id);
                            return (
                              <button
                                key={react.emoji}
                                type="button"
                                onClick={() => void handleToggleReaction(msg.id, react.emoji)}
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs cursor-pointer ${
                                  reactedByMe
                                    ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                                    : 'border-[var(--kcn-border)] bg-[var(--kcn-surface)] text-[var(--kcn-text-muted)]'
                                }`}
                              >
                                <span>{react.emoji}</span>
                                <span className="font-mono text-[10px]">{react.memberIds.length}</span>
                              </button>
                            );
                          })}

                          <div className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-0.5">
                            {QUICK_REACTION_EMOJIS.slice(0, 3).map((em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleToggleReaction(msg.id, em)}
                                className="rounded px-1 py-0.5 text-xs hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                              >
                                {em}
                              </button>
                            ))}
                            <button
                              type="button"
                              title={m.replyBtn}
                              aria-label={m.replyBtn}
                              onClick={() => setReplyToMessage(msg)}
                              className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                            >
                              <Reply className="w-3 h-3" aria-hidden="true" />
                            </button>
                            {canPinActiveRoom && (
                              <button
                                type="button"
                                title={activeRoom.pinnedMessageId === msg.id ? m.unpinBtn : m.pinBtn}
                                aria-label={activeRoom.pinnedMessageId === msg.id ? m.unpinBtn : m.pinBtn}
                                onClick={() =>
                                  void handlePinMessage(activeRoom.pinnedMessageId === msg.id ? null : msg.id)
                                }
                                className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-accent)] cursor-pointer"
                              >
                                <Pin className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                            {isMine && (
                              <button
                                type="button"
                                aria-label={m.editBtn}
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingBody(msg.body);
                                }}
                                className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                            {(isMine || currentUser.role === 'admin') && (
                              <button
                                type="button"
                                aria-label={m.deleteBtn}
                                onClick={() => void handleDeleteMessage(msg.id)}
                                className="p-1 rounded text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Composer */}
              <div className="relative p-3 border-t border-[var(--kcn-border)] bg-[var(--kcn-surface)] space-y-2">
                {slashPickerOpen && (
                  <div className="mb-1">
                    <SlashEntityPicker
                      t={t}
                      locale={locale}
                      initialQuery={slashInitialQuery}
                      documents={documents}
                      scheduleEvents={scheduleEvents}
                      invoices={invoices}
                      onSelect={(ref) => {
                        setPendingAttachments((prev) => [...prev, { kind: 'entity_link', ref }]);
                        setDraft((prev) => {
                          const match = extractTrailingSlashQuery(prev);
                          return match ? prev.slice(0, match.startIndex).trimEnd() : prev;
                        });
                        setSlashPickerOpen(false);
                      }}
                      onClose={() => setSlashPickerOpen(false)}
                    />
                  </div>
                )}

                {replyToMessage && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <span className="font-semibold text-[var(--kcn-accent)]">
                        {m.replyingTo}: {replyToMessage.senderName}
                      </span>
                      <p className="truncate text-[var(--kcn-text-muted)]">
                        {replyToMessage.body || '📎'}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={m.cancelBtn}
                      onClick={() => setReplyToMessage(null)}
                      className="p-1 text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {pendingAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {pendingAttachments.map((att, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--kcn-border-strong)] bg-[var(--kcn-surface-alt)] px-2 py-1 text-xs"
                      >
                        <span>
                          {att.kind === 'image'
                            ? `🖼️ ${att.fileName}`
                            : `${att.ref.kind === 'document' ? '📄' : att.ref.kind === 'schedule' ? '🗓️' : '🧾'} ${att.ref.title}`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {uploadingImage && (
                  <div className="text-xs text-[var(--kcn-accent)]">{m.uploadingImage}</div>
                )}

                {showEmojiPicker && (
                  <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] p-2">
                    {[...QUICK_REACTION_EMOJIS, '😊', '😂', '🤝', '📌', '📄', '🗓️', '🧾', '🔥', '💡'].map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setDraft((prev) => `${prev}${em}`)}
                        className="rounded px-1.5 py-1 text-base hover:bg-[var(--kcn-surface)] cursor-pointer"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadImageFile(file);
                    e.target.value = '';
                  }}
                />

                <div className="flex items-end gap-1.5">
                  <button
                    type="button"
                    title={m.attachImageBtn}
                    aria-label={m.attachImageBtn}
                    disabled={uploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    title={m.attachLinkBtn}
                    aria-label={m.attachLinkBtn}
                    onClick={() =>
                      slashPickerOpen ? setSlashPickerOpen(false) : openSlashPicker('')
                    }
                    className="p-2 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-accent)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <Link2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Emoji"
                    onClick={() => setShowEmojiPicker((prev) => !prev)}
                    className="p-2 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <Smile className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft(val);
                      const slash = extractTrailingSlashQuery(val);
                      if (slash) {
                        openSlashPicker(slash.query);
                      } else if (slashPickerOpen) {
                        setSlashPickerOpen(false);
                      }
                    }}
                    onPaste={(e) => {
                      const imgItem = Array.from(e.clipboardData.items).find((item) =>
                        item.type.startsWith('image/')
                      );
                      const file = imgItem?.getAsFile();
                      if (file) {
                        e.preventDefault();
                        void handleUploadImageFile(file);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    placeholder={m.messagePlaceholder}
                    className="flex-1 resize-none rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
                  />
                  <Button
                    type="button"
                    size="sm"
                    loading={sending}
                    disabled={!draft.trim() && pendingAttachments.length === 0}
                    onClick={() => void handleSendMessage()}
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {m.sendBtn}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RIGHT PANE: Group-by-Group Member Directory Panel */}
        {showMembersPanel && (
          <div className="lg:col-span-3 flex flex-col rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden max-h-[72vh]">
            <div className="p-3 border-b border-[var(--kcn-border)] space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">{m.membersPanelTitle}</span>
                <Badge variant="default">{activeMembersList.length}</Badge>
              </div>
              <Input
                type="search"
                placeholder={m.searchMembersPlaceholder}
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--kcn-border)]">
              {groupedDirectory.map((grp) => {
                const collapsed = Boolean(collapsedGroups[grp.groupCode]);
                return (
                  <div key={grp.groupCode}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [grp.groupCode]: !prev[grp.groupCode],
                        }))
                      }
                      className="w-full flex items-center justify-between px-3 py-2 bg-[var(--kcn-surface-alt)]/60 text-xs font-bold text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        {collapsed ? (
                          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span className="truncate">{grp.groupName}</span>
                        <span className="font-mono text-[10px] opacity-75">({grp.groupCode})</span>
                      </span>
                      <span className="font-mono">{grp.members.length}</span>
                    </button>

                    {!collapsed && (
                      <div className="divide-y divide-[var(--kcn-border)]/50">
                        {grp.members.map((mem) => {
                          const isSelf = mem.id === currentUser.id;
                          const isMgr = managerIdSet.has(mem.id);
                          return (
                            <div
                              key={mem.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-[var(--kcn-surface-alt)]/40"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold truncate text-[var(--kcn-text)]">
                                    {mem.fullName}
                                  </span>
                                  {isMgr && (
                                    <Badge variant="accent" className="text-[10px] px-1.5 py-0">
                                      {m.managerBadge}
                                    </Badge>
                                  )}
                                </div>
                                <div className="text-[11px] text-[var(--kcn-text-muted)] truncate">
                                  {mem.organization}
                                  {mem.title ? ` · ${mem.title}` : ''}
                                </div>
                              </div>

                              {!isSelf && (
                                <button
                                  type="button"
                                  title={m.startDmTooltip}
                                  aria-label={`${m.startDmTooltip} ${mem.fullName}`}
                                  onClick={() => void handleStartDm(mem.id)}
                                  className="shrink-0 p-1.5 rounded-md border border-[var(--kcn-border)] text-[var(--kcn-text-muted)] hover:text-[var(--kcn-accent)] hover:border-[var(--kcn-accent)] cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Modal 1: Create Meeting Room */}
      <Modal
        isOpen={meetingModalOpen}
        onClose={() => setMeetingModalOpen(false)}
        title={m.modalCreateMeeting}
        size="md"
      >
        <form onSubmit={handleCreateMeeting} className="space-y-4">
          <Input
            label={m.fieldRoomName}
            required
            placeholder={m.fieldRoomNamePlaceholder}
            value={meetingName}
            onChange={(e) => setMeetingName(e.target.value)}
          />
          <Input
            label={m.fieldRoomDesc}
            value={meetingDesc}
            onChange={(e) => setMeetingDesc(e.target.value)}
          />
          <Select
            label={m.fieldGroupScope}
            value={meetingGroupCode}
            onChange={(e) => setMeetingGroupCode(e.target.value)}
            options={[
              { value: '', label: m.scopeOrg },
              ...groups.map((g) => ({ value: g.code, label: `${g.name} (${g.code})` })),
            ]}
          />
          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-[var(--kcn-text)]">
              {m.fieldParticipants} ({meetingInviteIds.length})
            </label>
            <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--kcn-border)] divide-y divide-[var(--kcn-border)]">
              {activeMembersList.map((mem) => {
                const checked = meetingInviteIds.includes(mem.id);
                return (
                  <label
                    key={mem.id}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setMeetingInviteIds((prev) =>
                          e.target.checked ? [...prev, mem.id] : prev.filter((id) => id !== mem.id)
                        )
                      }
                    />
                    <span className="font-semibold">{mem.fullName}</span>
                    <span className="text-[var(--kcn-text-muted)] truncate">
                      {mem.organization} ({mem.branchCode})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMeetingModalOpen(false)}>
              {m.cancelBtn}
            </Button>
            <Button type="submit" loading={savingMeeting}>
              {m.createRoomSubmit}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Invite Participants to Active Meeting Room */}
      <Modal
        isOpen={inviteModalOpen}
        onClose={() => setInviteModalOpen(false)}
        title={m.modalInviteTitle}
        size="md"
      >
        <div className="space-y-4">
          {invitableMembers.length === 0 ? (
            <p className="text-sm text-[var(--kcn-text-muted)]">{m.noMoreMembersToInvite}</p>
          ) : (
            <div className="max-h-60 overflow-y-auto rounded-md border border-[var(--kcn-border)] divide-y divide-[var(--kcn-border)]">
              {invitableMembers.map((mem) => {
                const checked = inviteSelection.includes(mem.id);
                return (
                  <label
                    key={mem.id}
                    className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[var(--kcn-surface-alt)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setInviteSelection((prev) =>
                          e.target.checked ? [...prev, mem.id] : prev.filter((id) => id !== mem.id)
                        )
                      }
                    />
                    <span className="font-semibold">{mem.fullName}</span>
                    <span className="text-[var(--kcn-text-muted)]">
                      {mem.organization} ({mem.branchCode})
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInviteModalOpen(false)}>
              {m.cancelBtn}
            </Button>
            <Button
              variant="primary"
              disabled={inviteSelection.length === 0}
              onClick={() => void handleInviteMembers()}
            >
              {m.inviteSubmit}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal 3: Super Admin Designate Message Managers */}
      <Modal
        isOpen={managersModalOpen}
        onClose={() => setManagersModalOpen(false)}
        title={m.modalManagersTitle}
        size="md"
      >
        <div className="space-y-3">
          <p className="text-xs text-[var(--kcn-text-muted)]">{m.managersHelp}</p>
          <div className="max-h-72 overflow-y-auto rounded-md border border-[var(--kcn-border)] divide-y divide-[var(--kcn-border)]">
            {activeMembersList.map((mem) => {
              const isMgr = managerIdSet.has(mem.id);
              return (
                <div
                  key={mem.id}
                  className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{mem.fullName}</div>
                    <div className="text-[var(--kcn-text-muted)] truncate">
                      {mem.organization} ({mem.branchCode})
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isMgr ? 'danger' : 'secondary'}
                    onClick={() => void handleToggleManager(mem.id)}
                  >
                    {isMgr ? m.removeManagerBtn : m.assignManagerBtn}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </Modal>
      {/* Modal 4: Image Lightbox */}
      <Modal
        isOpen={Boolean(lightboxImage)}
        onClose={() => setLightboxImage(null)}
        title={lightboxImage?.title}
        size="xl"
      >
        {lightboxImage && (
          <div className="flex justify-center">
            <img
              src={lightboxImage.src}
              alt={lightboxImage.title}
              className="max-h-[70vh] max-w-full rounded-lg object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
};
