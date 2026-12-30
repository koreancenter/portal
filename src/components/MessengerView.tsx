import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Smile,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  AuthUser,
  ChatMessage,
  ChatRoom,
  ChatRoomMember,
  GroupMembership,
  Member,
  MemberGroup,
  MessengerManager,
} from '../types';
import {
  canManageMeetingRooms,
  computeMessageReadStatus,
  groupMembersByBranch,
  QUICK_REACTION_EMOJIS,
} from '../utils/messenger';
import { Badge, Button, Input, Modal, PageHeader, Select } from './ui';

interface MessengerViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  members: Member[];
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  pendingDmMemberId?: string | null;
  onConsumePendingDm?: () => void;
  onUnreadCountChange?: (totalUnread: number) => void;
}

function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const MessengerView: React.FC<MessengerViewProps> = ({
  t,
  currentUser,
  members,
  groups,
  groupMemberships,
  pendingDmMemberId,
  onConsumePendingDm,
  onUnreadCountChange,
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

  // Composer
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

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
      const res = await apiClient.getMessengerBootstrap();
      setManagers(res.managers);
      setRooms(res.rooms);
      onUnreadCountChange?.(res.totalUnread);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load messenger.');
    } finally {
      setLoading(false);
    }
  }, [onUnreadCountChange]);

  const loadMessages = useCallback(
    async (roomId: string, markRead = true) => {
      try {
        const res = await apiClient.listChatMessages(roomId);
        setMessages(res.messages);
        setRoomMembers(res.members);
        if (markRead) {
          const lastMsg = res.messages[res.messages.length - 1];
          const readRes = await apiClient.markChatRoomRead(roomId, lastMsg?.id);
          setRooms((prev) => {
            const next = prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r));
            onUnreadCountChange?.(next.reduce((sum, r) => sum + r.unreadCount, 0));
            return next;
          });
          setRoomMembers((prev) =>
            prev.map((rm) =>
              rm.memberId === currentUser.id
                ? { ...rm, lastReadAt: readRes.lastReadAt, lastReadMessageId: lastMsg?.id ?? rm.lastReadMessageId }
                : rm
            )
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load messages.');
      }
    },
    [currentUser.id, onUnreadCountChange]
  );

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (!activeRoomId) return;
    void loadMessages(activeRoomId, true);
  }, [activeRoomId, loadMessages]);

  // Auto-scroll on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeRoomId]);

  // Smart polling (active room every 4s, room list every 12s while tab is visible)
  useEffect(() => {
    const msgTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && activeRoomId) {
        void loadMessages(activeRoomId, true);
      }
    }, 4000);
    const roomTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadBootstrap();
      }
    }, 12000);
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

  const handleSendMessage = async () => {
    if (!activeRoomId || !draft.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await apiClient.sendChatMessage(activeRoomId, { body: draft.trim() });
      setMessages((prev) => [...prev, res.message]);
      setDraft('');
      setShowEmojiPicker(false);
      setRooms((prev) =>
        prev
          .map((r) =>
            r.id === activeRoomId
              ? { ...r, lastMessageAt: res.message.createdAt, lastMessagePreview: res.message.body }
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

  return (
    <div className="space-y-4">
      <PageHeader
        title={m.title}
        subtitle={m.subtitle}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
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

      {/* 3-Pane Messenger Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[640px]">
        {/* LEFT PANE: Conversations List */}
        <div className="lg:col-span-3 flex flex-col rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden max-h-[72vh]">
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
                      <span className="font-mono text-[11px] text-[var(--kcn-text-subtle)] shrink-0">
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
            showMembersPanel ? 'lg:col-span-6' : 'lg:col-span-9'
          } flex flex-col rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] overflow-hidden max-h-[72vh]`}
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

                {activeRoom.roomType === 'meeting' && (
                  <div className="flex items-center gap-1.5 shrink-0">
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
                  </div>
                )}
              </div>

              {/* Message Timeline */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[var(--kcn-bg)]/40">
                {messages.map((msg) => {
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
                            <div className="whitespace-pre-wrap">
                              {msg.body}
                              {msg.editedAt && (
                                <span className="ml-1.5 text-[10px] opacity-70">{m.editedLabel}</span>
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
              <div className="p-3 border-t border-[var(--kcn-border)] bg-[var(--kcn-surface)] space-y-2">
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
                <div className="flex items-end gap-2">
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
                    onChange={(e) => setDraft(e.target.value)}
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
                    disabled={!draft.trim()}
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
    </div>
  );
};
