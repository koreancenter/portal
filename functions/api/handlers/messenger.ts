import type {
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageReaction,
  ChatMessageType,
  ChatRoom,
  ChatRoomMember,
  MessengerManager,
} from '../../../src/types';
import { buildDmKey } from '../../../src/utils/messenger';
import { resolveSafeAppOrigin } from '../../../src/utils/security';
import { extractEndpointOrigin, sendWebPushTickle } from '../../../src/utils/webPush';
import type { ApiHandlerContext } from './types';

export async function handleMessengerAndPushRoutes(
  ctx: ApiHandlerContext
): Promise<Response | null> {
  const { db, env, request, url, path, method, user, isAdmin, groupRoles, json, readJsonObject, insertAudit, safeParseJson, toHex } = ctx;

  if (!path.startsWith('/api/messenger') && !path.startsWith('/api/push')) return null;

  const loadMessengerManagers = async (): Promise<MessengerManager[]> => {
    const res = await db
      .prepare('SELECT member_id, assigned_by, assigned_at FROM messenger_managers ORDER BY assigned_at DESC')
      .all<{ member_id: string; assigned_by: string; assigned_at: string }>();
    return res.results.map((r) => ({
      memberId: r.member_id,
      assignedBy: r.assigned_by,
      assignedAt: r.assigned_at,
    }));
  };

  const canManageRoomsForUser = async (): Promise<boolean> => {
    if (isAdmin) return true;
    for (const role of groupRoles.values()) {
      if (role === 'group_admin') return true;
    }
    const mgr = await db
      .prepare('SELECT member_id FROM messenger_managers WHERE member_id = ?')
      .bind(user.id)
      .first();
    return Boolean(mgr);
  };

  const mapChatRoomMember = (r: Record<string, unknown>): ChatRoomMember => ({
    roomId: String(r.room_id),
    memberId: String(r.member_id),
    fullName: String(r.full_name || ''),
    branchCode: String(r.branch_code || 'HQ'),
    role: r.role === 'owner' ? 'owner' : 'member',
    lastReadMessageId: r.last_read_message_id ? String(r.last_read_message_id) : null,
    lastReadAt: r.last_read_at ? String(r.last_read_at) : null,
    muted: Number(r.muted) === 1,
    joinedAt: String(r.joined_at),
  });

  const loadRoomsForCurrentUser = async (onlyRoomId?: string): Promise<ChatRoom[]> => {
    const roomSql = onlyRoomId
      ? `SELECT r.* FROM chat_rooms r
         JOIN chat_room_members m ON m.room_id = r.id
         WHERE m.member_id = ? AND r.id = ?`
      : `SELECT r.* FROM chat_rooms r
         JOIN chat_room_members m ON m.room_id = r.id
         WHERE m.member_id = ?
         ORDER BY COALESCE(r.last_message_at, r.updated_at) DESC`;
    const roomRows = onlyRoomId
      ? await db.prepare(roomSql).bind(user.id, onlyRoomId).all<Record<string, unknown>>()
      : await db.prepare(roomSql).bind(user.id).all<Record<string, unknown>>();
    if (roomRows.results.length === 0) return [];

    const roomIds = roomRows.results.map((r) => String(r.id));
    const placeholders = roomIds.map(() => '?').join(', ');
    const [membersRes, recentMsgRes] = await Promise.all([
      db
        .prepare(`SELECT * FROM chat_room_members WHERE room_id IN (${placeholders}) ORDER BY joined_at ASC`)
        .bind(...roomIds)
        .all<Record<string, unknown>>(),
      db
        .prepare(
          `SELECT id, room_id, sender_id, body, deleted_at, created_at
           FROM chat_messages
           WHERE room_id IN (${placeholders})
           ORDER BY created_at DESC`
        )
        .bind(...roomIds)
        .all<Record<string, unknown>>(),
    ]);

    const membersByRoom = new Map<string, ChatRoomMember[]>();
    for (const row of membersRes.results) {
      const m = mapChatRoomMember(row);
      const list = membersByRoom.get(m.roomId) ?? [];
      list.push(m);
      membersByRoom.set(m.roomId, list);
    }

    const lastPreviewByRoom = new Map<string, string>();
    const unreadByRoom = new Map<string, number>();
    const myLastReadByRoom = new Map<string, string | null>();
    for (const [rId, list] of membersByRoom.entries()) {
      const me = list.find((m) => m.memberId === user.id);
      myLastReadByRoom.set(rId, me?.lastReadAt ?? null);
    }

    for (const msg of recentMsgRes.results) {
      const rId = String(msg.room_id);
      if (!lastPreviewByRoom.has(rId)) {
        lastPreviewByRoom.set(rId, msg.deleted_at ? '' : String(msg.body || '').slice(0, 120));
      }
      if (String(msg.sender_id) !== user.id && !msg.deleted_at) {
        const myRead = myLastReadByRoom.get(rId);
        if (!myRead || String(msg.created_at) > myRead) {
          unreadByRoom.set(rId, (unreadByRoom.get(rId) ?? 0) + 1);
        }
      }
    }

    return roomRows.results.map((r) => {
      const rId = String(r.id);
      return {
        id: rId,
        roomType: r.room_type === 'meeting' ? 'meeting' : 'dm',
        name: String(r.name || ''),
        description: String(r.description || ''),
        groupCode: r.group_code ? String(r.group_code) : null,
        dmKey: r.dm_key ? String(r.dm_key) : null,
        createdBy: String(r.created_by),
        pinnedMessageId: r.pinned_message_id ? String(r.pinned_message_id) : null,
        lastMessageAt: r.last_message_at ? String(r.last_message_at) : null,
        lastMessagePreview: lastPreviewByRoom.get(rId) ?? '',
        unreadCount: unreadByRoom.get(rId) ?? 0,
        members: membersByRoom.get(rId) ?? [],
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });
  };

  if (path === '/api/messenger/bootstrap' && method === 'GET') {
    const [managers, rooms] = await Promise.all([
      loadMessengerManagers(),
      loadRoomsForCurrentUser(),
    ]);
    const totalUnread = rooms.reduce((sum, r) => sum + r.unreadCount, 0);
    return json({ managers, rooms, totalUnread });
  }

  if (path === '/api/messenger/unread-count' && method === 'GET') {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM chat_messages msg
         JOIN chat_room_members crm ON crm.room_id = msg.room_id AND crm.member_id = ?
         WHERE msg.sender_id != ?
           AND msg.deleted_at IS NULL
           AND (crm.last_read_at IS NULL OR msg.created_at > crm.last_read_at)`
      )
      .bind(user.id, user.id)
      .first<{ cnt: number }>();
    return json({ totalUnread: Number(row?.cnt) || 0 });
  }

  if (path === '/api/messenger/managers' && method === 'POST') {
    if (!isAdmin) return json({ error: 'Only super administrators can designate messenger managers.' }, 403);
    const body = await readJsonObject(request);
    const memberId = typeof body?.memberId === 'string' ? body.memberId.trim() : '';
    if (!memberId) return json({ error: 'memberId is required.' }, 400);
    const target = await db.prepare('SELECT id, full_name FROM members WHERE id = ? AND status = ?').bind(memberId, 'active').first<{ id: string; full_name: string }>();
    if (!target) return json({ error: 'Active member not found.' }, 404);
    const now = new Date().toISOString();
    await db
      .prepare('INSERT OR REPLACE INTO messenger_managers (member_id, assigned_by, assigned_at) VALUES (?, ?, ?)')
      .bind(memberId, user.loginId, now)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'messenger_manager_updated',
      targetId: memberId,
      detail: `Designated ${target.full_name} as messenger manager`,
      jurisdiction: 'GLOBAL',
    });
    return json({ managers: await loadMessengerManagers() });
  }

  const messengerManagerMatch = /^\/api\/messenger\/managers\/([A-Za-z0-9_-]+)$/.exec(path);
  if (messengerManagerMatch && method === 'DELETE') {
    if (!isAdmin) return json({ error: 'Only super administrators can remove messenger managers.' }, 403);
    const memberId = messengerManagerMatch[1];
    await db.prepare('DELETE FROM messenger_managers WHERE member_id = ?').bind(memberId).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'messenger_manager_updated',
      targetId: memberId,
      detail: `Removed messenger manager designation from ${memberId}`,
      jurisdiction: 'GLOBAL',
    });
    return json({ managers: await loadMessengerManagers() });
  }

  if (path === '/api/messenger/rooms' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Room payload must be a JSON object.' }, 400);
    const now = new Date().toISOString();

    if (body.roomType === 'dm') {
      const targetMemberId = typeof body.targetMemberId === 'string' ? body.targetMemberId.trim() : '';
      if (!targetMemberId || targetMemberId === user.id) {
        return json({ error: 'Valid target member is required for DM.' }, 400);
      }
      const targetRow = await db
        .prepare('SELECT id, full_name, branch_code FROM members WHERE id = ? AND status = ?')
        .bind(targetMemberId, 'active')
        .first<{ id: string; full_name: string; branch_code: string }>();
      if (!targetRow) return json({ error: 'Target member not found.' }, 404);

      const dmKey = buildDmKey(user.id, targetRow.id);
      const existing = await db.prepare('SELECT id FROM chat_rooms WHERE dm_key = ?').bind(dmKey).first<{ id: string }>();
      if (existing) {
        const room = (await loadRoomsForCurrentUser(existing.id))[0];
        return json({ room });
      }

      const roomId = `room-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
      await db.batch([
        db
          .prepare(
            `INSERT INTO chat_rooms (id, room_type, name, description, group_code, dm_key, created_by, created_at, updated_at)
             VALUES (?, 'dm', '', '', NULL, ?, ?, ?, ?)`
          )
          .bind(roomId, dmKey, user.id, now, now),
        db
          .prepare(
            `INSERT INTO chat_room_members (room_id, member_id, full_name, branch_code, role, last_read_at, muted, joined_at)
             VALUES (?, ?, ?, ?, 'member', ?, 0, ?)`
          )
          .bind(roomId, user.id, user.fullName, user.branchCode, now, now),
        db
          .prepare(
            `INSERT INTO chat_room_members (room_id, member_id, full_name, branch_code, role, last_read_at, muted, joined_at)
             VALUES (?, ?, ?, ?, 'member', NULL, 0, ?)`
          )
          .bind(roomId, targetRow.id, targetRow.full_name, targetRow.branch_code, now),
      ]);
      const room = (await loadRoomsForCurrentUser(roomId))[0];
      return json({ room }, 201);
    }

    if (body.roomType === 'meeting') {
      if (!(await canManageRoomsForUser())) {
        return json({ error: 'Administrator, group administrator, or designated messenger manager privileges required.' }, 403);
      }
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
      if (!name) return json({ error: 'Meeting room name is required.' }, 400);
      const description = typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '';
      const groupCode = typeof body.groupCode === 'string' && body.groupCode.trim() ? body.groupCode.trim() : null;
      const rawMemberIds = Array.isArray(body.memberIds)
        ? Array.from(new Set(body.memberIds.map((id) => String(id).trim()).filter((id) => id && id !== user.id)))
        : [];

      const invitedRows: Array<{ id: string; full_name: string; branch_code: string }> = [];
      if (rawMemberIds.length > 0) {
        const ph = rawMemberIds.map(() => '?').join(', ');
        const res = await db
          .prepare(`SELECT id, full_name, branch_code FROM members WHERE id IN (${ph}) AND status = 'active'`)
          .bind(...rawMemberIds)
          .all<{ id: string; full_name: string; branch_code: string }>();
        invitedRows.push(...res.results);
      }

      const roomId = `room-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
      const sysMsgId = `msg-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
      await db.batch([
        db
          .prepare(
            `INSERT INTO chat_rooms (id, room_type, name, description, group_code, dm_key, created_by, last_message_at, created_at, updated_at)
             VALUES (?, 'meeting', ?, ?, ?, NULL, ?, ?, ?, ?)`
          )
          .bind(roomId, name, description, groupCode, user.id, now, now, now),
        db
          .prepare(
            `INSERT INTO chat_room_members (room_id, member_id, full_name, branch_code, role, last_read_message_id, last_read_at, muted, joined_at)
             VALUES (?, ?, ?, ?, 'owner', ?, ?, 0, ?)`
          )
          .bind(roomId, user.id, user.fullName, user.branchCode, sysMsgId, now, now),
        ...invitedRows.map((m) =>
          db
            .prepare(
              `INSERT INTO chat_room_members (room_id, member_id, full_name, branch_code, role, last_read_at, muted, joined_at)
               VALUES (?, ?, ?, ?, 'member', NULL, 0, ?)`
            )
            .bind(roomId, m.id, m.full_name, m.branch_code, now)
        ),
        db
          .prepare(
            `INSERT INTO chat_messages (id, room_id, sender_id, sender_name, message_type, body, attachments_json, created_at)
             VALUES (?, ?, ?, ?, 'system', ?, '[]', ?)`
          )
          .bind(sysMsgId, roomId, user.id, user.fullName, `${user.fullName} opened "${name}"`, now),
      ]);
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'chat_room_created',
        targetId: roomId,
        detail: `Created meeting room "${name}" with ${invitedRows.length + 1} members`,
        jurisdiction: 'GLOBAL',
      });
      const room = (await loadRoomsForCurrentUser(roomId))[0];
      return json({ room }, 201);
    }

    return json({ error: 'Unsupported roomType.' }, 400);
  }

  const chatRoomMembersMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/members$/.exec(path);
  if (chatRoomMembersMatch && method === 'POST') {
    const roomId = chatRoomMembersMatch[1];
    const roomRow = await db.prepare('SELECT id, room_type, name FROM chat_rooms WHERE id = ?').bind(roomId).first<{ id: string; room_type: string; name: string }>();
    if (!roomRow || roomRow.room_type !== 'meeting') return json({ error: 'Meeting room not found.' }, 404);
    const membership = await db
      .prepare('SELECT role FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first<{ role: string }>();
    if (!membership || (membership.role !== 'owner' && !(await canManageRoomsForUser()))) {
      return json({ error: 'Only room owner or messenger manager can invite members.' }, 403);
    }
    const body = await readJsonObject(request);
    const rawIds = Array.isArray(body?.memberIds)
      ? Array.from(new Set(body.memberIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];
    if (rawIds.length === 0) return json({ error: 'memberIds array is required.' }, 400);

    const ph = rawIds.map(() => '?').join(', ');
    const found = await db
      .prepare(`SELECT id, full_name, branch_code FROM members WHERE id IN (${ph}) AND status = 'active'`)
      .bind(...rawIds)
      .all<{ id: string; full_name: string; branch_code: string }>();
    const now = new Date().toISOString();
    if (found.results.length > 0) {
      await db.batch(
        found.results.map((m) =>
          db
            .prepare(
              `INSERT OR IGNORE INTO chat_room_members (room_id, member_id, full_name, branch_code, role, last_read_at, muted, joined_at)
               VALUES (?, ?, ?, ?, 'member', NULL, 0, ?)`
            )
            .bind(roomId, m.id, m.full_name, m.branch_code, now)
        )
      );
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'chat_room_members_updated',
        targetId: roomId,
        detail: `Invited ${found.results.length} member(s) to "${roomRow.name}"`,
        jurisdiction: 'GLOBAL',
      });
    }
    const updated = await db
      .prepare('SELECT * FROM chat_room_members WHERE room_id = ? ORDER BY joined_at ASC')
      .bind(roomId)
      .all<Record<string, unknown>>();
    return json({ members: updated.results.map(mapChatRoomMember) });
  }

  const chatRoomMemberDeleteMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/members\/([A-Za-z0-9_-]+)$/.exec(path);
  if (chatRoomMemberDeleteMatch && method === 'DELETE') {
    const [, roomId, targetId] = chatRoomMemberDeleteMatch;
    const roomRow = await db.prepare('SELECT id, room_type, name FROM chat_rooms WHERE id = ?').bind(roomId).first<{ id: string; room_type: string; name: string }>();
    if (!roomRow || roomRow.room_type !== 'meeting') return json({ error: 'Meeting room not found.' }, 404);
    const myMembership = await db
      .prepare('SELECT role FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first<{ role: string }>();
    const canRemove =
      targetId === user.id ||
      myMembership?.role === 'owner' ||
      (await canManageRoomsForUser());
    if (!canRemove) return json({ error: 'Permission denied.' }, 403);
    await db
      .prepare('DELETE FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, targetId)
      .run();
    return json({ ok: true });
  }

  const chatMessagesMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/messages$/.exec(path);
  if (chatMessagesMatch && method === 'GET') {
    const roomId = chatMessagesMatch[1];
    const membership = await db
      .prepare('SELECT member_id FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first();
    if (!membership) return json({ error: 'You are not a member of this chat room.' }, 403);

    const after = url.searchParams.get('after')?.trim() || '';
    const isIncremental = Boolean(after);

    const [msgRes, memRes, reactRes] = await Promise.all([
      isIncremental
        ? db
            .prepare('SELECT * FROM chat_messages WHERE room_id = ? AND created_at > ? ORDER BY created_at ASC, id ASC LIMIT 200')
            .bind(roomId, after)
            .all<Record<string, unknown>>()
        : db
            .prepare('SELECT * FROM chat_messages WHERE room_id = ? ORDER BY created_at ASC, id ASC LIMIT 200')
            .bind(roomId)
            .all<Record<string, unknown>>(),
      db
        .prepare('SELECT * FROM chat_room_members WHERE room_id = ? ORDER BY joined_at ASC')
        .bind(roomId)
        .all<Record<string, unknown>>(),
      isIncremental
        ? db
            .prepare(
              `SELECT r.message_id, r.member_id, r.emoji
               FROM chat_message_reactions r
               JOIN chat_messages m ON m.id = r.message_id
               WHERE m.room_id = ? AND m.created_at > ?`
            )
            .bind(roomId, after)
            .all<{ message_id: string; member_id: string; emoji: string }>()
        : db
            .prepare(
              `SELECT r.message_id, r.member_id, r.emoji
               FROM chat_message_reactions r
               JOIN chat_messages m ON m.id = r.message_id
               WHERE m.room_id = ?`
            )
            .bind(roomId)
            .all<{ message_id: string; member_id: string; emoji: string }>(),
    ]);

    const reactionsByMsg = new Map<string, Map<string, string[]>>();
    for (const r of reactRes.results) {
      let emojiMap = reactionsByMsg.get(r.message_id);
      if (!emojiMap) {
        emojiMap = new Map();
        reactionsByMsg.set(r.message_id, emojiMap);
      }
      const list = emojiMap.get(r.emoji) ?? [];
      list.push(r.member_id);
      emojiMap.set(r.emoji, list);
    }

    const messages: ChatMessage[] = msgRes.results.map((r) => {
      const id = String(r.id);
      const emojiMap = reactionsByMsg.get(id);
      const reactions: ChatMessageReaction[] = emojiMap
        ? Array.from(emojiMap.entries()).map(([emoji, memberIds]) => ({ emoji, memberIds }))
        : [];
      const deleted = Boolean(r.deleted_at);
      return {
        id,
        roomId: String(r.room_id),
        senderId: String(r.sender_id),
        senderName: String(r.sender_name || ''),
        messageType:
          r.message_type === 'image' || r.message_type === 'entity_link' || r.message_type === 'system'
            ? r.message_type
            : 'text',
        body: deleted ? '' : String(r.body || ''),
        attachments: deleted
          ? []
          : safeParseJson<ChatMessageAttachment[]>(String(r.attachments_json || '[]'), []),
        replyToMessageId: r.reply_to_message_id ? String(r.reply_to_message_id) : null,
        reactions,
        editedAt: r.edited_at ? String(r.edited_at) : null,
        deletedAt: r.deleted_at ? String(r.deleted_at) : null,
        createdAt: String(r.created_at),
      };
    });

    return json({
      messages,
      members: memRes.results.map(mapChatRoomMember),
      incremental: isIncremental,
    });
  }

  if (chatMessagesMatch && method === 'POST') {
    const roomId = chatMessagesMatch[1];
    const membership = await db
      .prepare('SELECT member_id FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first();
    if (!membership) return json({ error: 'You are not a member of this chat room.' }, 403);

    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Message payload must be a JSON object.' }, 400);
    const textBody = typeof body.body === 'string' ? body.body.trim().slice(0, 4000) : '';
    const rawAttachments = Array.isArray(body.attachments) ? (body.attachments as ChatMessageAttachment[]) : [];
    const attachments: ChatMessageAttachment[] = [];
    for (const att of rawAttachments.slice(0, 10)) {
      if (!att || typeof att !== 'object') continue;
      if (att.kind === 'image' && typeof att.key === 'string') {
        const owned = await db
          .prepare('SELECT room_id FROM chat_attachment_ownership WHERE r2_key = ?')
          .bind(att.key)
          .first<{ room_id: string }>();
        if (!owned || owned.room_id !== roomId) {
          return json({ error: 'Attached image does not belong to this chat room.' }, 403);
        }
        attachments.push(att);
      } else if (att.kind === 'entity_link' && att.ref && typeof att.ref.id === 'string') {
        attachments.push(att);
      }
    }
    if (!textBody && attachments.length === 0) {
      return json({ error: 'Message body or attachment is required.' }, 400);
    }
    const messageType: ChatMessageType =
      body.messageType === 'image' || body.messageType === 'entity_link' ? body.messageType : 'text';
    const replyToMessageId =
      typeof body.replyToMessageId === 'string' && body.replyToMessageId.trim()
        ? body.replyToMessageId.trim()
        : null;

    const now = new Date().toISOString();
    const id = `msg-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
    await db.batch([
      db
        .prepare(
          `INSERT INTO chat_messages (id, room_id, sender_id, sender_name, message_type, body, attachments_json, reply_to_message_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(id, roomId, user.id, user.fullName, messageType, textBody, JSON.stringify(attachments), replyToMessageId, now),
      db
        .prepare('UPDATE chat_rooms SET last_message_at = ?, updated_at = ? WHERE id = ?')
        .bind(now, now, roomId),
      db
        .prepare('UPDATE chat_room_members SET last_read_message_id = ?, last_read_at = ? WHERE room_id = ? AND member_id = ?')
        .bind(id, now, roomId, user.id),
    ]);

    const message: ChatMessage = {
      id,
      roomId,
      senderId: user.id,
      senderName: user.fullName,
      messageType,
      body: textBody,
      attachments,
      replyToMessageId,
      reactions: [],
      editedAt: null,
      deletedAt: null,
      createdAt: now,
    };

    const vapidPublic = env.VAPID_PUBLIC_KEY?.trim();
    const vapidPrivate = env.VAPID_PRIVATE_KEY?.trim();
    if (vapidPublic && vapidPrivate) {
      try {
        const subRows = await db
          .prepare(
            `SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth
             FROM push_subscriptions ps
             JOIN chat_room_members crm ON crm.member_id = ps.member_id
             WHERE crm.room_id = ? AND crm.member_id != ? AND crm.muted = 0`
          )
          .bind(roomId, user.id)
          .all<{ id: string; endpoint: string; p256dh: string; auth: string }>();
        const vapidConfig = {
          publicKey: vapidPublic,
          privateKey: vapidPrivate,
          subject: env.VAPID_SUBJECT?.trim() || resolveSafeAppOrigin(env.APP_URL),
        };
        const results = await Promise.all(
          subRows.results.slice(0, 20).map(async (sub) => {
            const res = await sendWebPushTickle(sub, vapidConfig).catch(() => ({
              ok: false,
              status: 0,
              expired: false,
            }));
            return { id: sub.id, expired: res.expired };
          })
        );
        const expiredIds = results.filter((r) => r.expired).map((r) => r.id);
        if (expiredIds.length > 0) {
          await db.batch(
            expiredIds.map((subId) =>
              db.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(subId)
            )
          );
        }
      } catch {
        // Non-fatal
      }
    }

    return json({ message }, 201);
  }

  const chatRoomReadMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/read$/.exec(path);
  if (chatRoomReadMatch && method === 'POST') {
    const roomId = chatRoomReadMatch[1];
    const body = await readJsonObject(request);
    const messageId = typeof body?.messageId === 'string' && body.messageId.trim() ? body.messageId.trim() : null;
    const now = new Date().toISOString();
    await db
      .prepare('UPDATE chat_room_members SET last_read_message_id = COALESCE(?, last_read_message_id), last_read_at = ? WHERE room_id = ? AND member_id = ?')
      .bind(messageId, now, roomId, user.id)
      .run();
    return json({ ok: true, lastReadAt: now });
  }

  const chatRoomPinMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/pin$/.exec(path);
  if (chatRoomPinMatch && method === 'POST') {
    const roomId = chatRoomPinMatch[1];
    const roomRow = await db.prepare('SELECT room_type FROM chat_rooms WHERE id = ?').bind(roomId).first<{ room_type: string }>();
    if (!roomRow) return json({ error: 'Chat room not found.' }, 404);
    const membership = await db
      .prepare('SELECT role FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first<{ role: string }>();
    if (!membership) return json({ error: 'Permission denied.' }, 403);
    if (roomRow.room_type === 'meeting' && membership.role !== 'owner' && !(await canManageRoomsForUser())) {
      return json({ error: 'Only room owner or messenger manager can pin messages.' }, 403);
    }
    const body = await readJsonObject(request);
    const messageId = typeof body?.messageId === 'string' && body.messageId.trim() ? body.messageId.trim() : null;
    if (messageId) {
      const exists = await db
        .prepare('SELECT id FROM chat_messages WHERE id = ? AND room_id = ? AND deleted_at IS NULL')
        .bind(messageId, roomId)
        .first();
      if (!exists) return json({ error: 'Message not found in this room.' }, 404);
    }
    await db
      .prepare('UPDATE chat_rooms SET pinned_message_id = ?, updated_at = ? WHERE id = ?')
      .bind(messageId, new Date().toISOString(), roomId)
      .run();
    return json({ pinnedMessageId: messageId });
  }

  const chatRoomMuteMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/mute$/.exec(path);
  if (chatRoomMuteMatch && method === 'POST') {
    const roomId = chatRoomMuteMatch[1];
    const body = await readJsonObject(request);
    const muted = Boolean(body?.muted);
    const result = await db
      .prepare('UPDATE chat_room_members SET muted = ? WHERE room_id = ? AND member_id = ?')
      .bind(muted ? 1 : 0, roomId, user.id)
      .run();
    if (!result.meta?.changes) return json({ error: 'Chat room membership not found.' }, 404);
    return json({ muted });
  }

  const chatMessageReactionMatch = /^\/api\/messenger\/messages\/([A-Za-z0-9_-]+)\/reactions$/.exec(path);
  if (chatMessageReactionMatch && method === 'POST') {
    const messageId = chatMessageReactionMatch[1];
    const msgRow = await db.prepare('SELECT room_id FROM chat_messages WHERE id = ?').bind(messageId).first<{ room_id: string }>();
    if (!msgRow) return json({ error: 'Message not found.' }, 404);
    const membership = await db
      .prepare('SELECT member_id FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(msgRow.room_id, user.id)
      .first();
    if (!membership) return json({ error: 'Permission denied.' }, 403);
    const body = await readJsonObject(request);
    const emoji = typeof body?.emoji === 'string' ? body.emoji.trim().slice(0, 16) : '';
    if (!emoji) return json({ error: 'emoji is required.' }, 400);

    const existing = await db
      .prepare('SELECT emoji FROM chat_message_reactions WHERE message_id = ? AND member_id = ? AND emoji = ?')
      .bind(messageId, user.id, emoji)
      .first();
    if (existing) {
      await db
        .prepare('DELETE FROM chat_message_reactions WHERE message_id = ? AND member_id = ? AND emoji = ?')
        .bind(messageId, user.id, emoji)
        .run();
    } else {
      await db
        .prepare('INSERT INTO chat_message_reactions (message_id, member_id, emoji, created_at) VALUES (?, ?, ?, ?)')
        .bind(messageId, user.id, emoji, new Date().toISOString())
        .run();
    }
    const allReacts = await db
      .prepare('SELECT member_id, emoji FROM chat_message_reactions WHERE message_id = ?')
      .bind(messageId)
      .all<{ member_id: string; emoji: string }>();
    const map = new Map<string, string[]>();
    for (const r of allReacts.results) {
      const list = map.get(r.emoji) ?? [];
      list.push(r.member_id);
      map.set(r.emoji, list);
    }
    return json({
      reactions: Array.from(map.entries()).map(([em, memberIds]) => ({ emoji: em, memberIds })),
    });
  }

  const chatMessageMatch = /^\/api\/messenger\/messages\/([A-Za-z0-9_-]+)$/.exec(path);
  if (chatMessageMatch && method === 'PATCH') {
    const messageId = chatMessageMatch[1];
    const msgRow = await db.prepare('SELECT * FROM chat_messages WHERE id = ?').bind(messageId).first<Record<string, unknown>>();
    if (!msgRow) return json({ error: 'Message not found.' }, 404);
    if (String(msgRow.sender_id) !== user.id) return json({ error: 'You can only edit your own messages.' }, 403);
    const body = await readJsonObject(request);
    const nextBody = typeof body?.body === 'string' ? body.body.trim().slice(0, 4000) : '';
    if (!nextBody) return json({ error: 'Message body is required.' }, 400);
    const now = new Date().toISOString();
    await db.prepare('UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?').bind(nextBody, now, messageId).run();
    return json({
      message: {
        id: messageId,
        roomId: String(msgRow.room_id),
        senderId: String(msgRow.sender_id),
        senderName: String(msgRow.sender_name || ''),
        messageType: 'text' as ChatMessageType,
        body: nextBody,
        attachments: safeParseJson<ChatMessageAttachment[]>(String(msgRow.attachments_json || '[]'), []),
        replyToMessageId: msgRow.reply_to_message_id ? String(msgRow.reply_to_message_id) : null,
        reactions: [],
        editedAt: now,
        deletedAt: null,
        createdAt: String(msgRow.created_at),
      },
    });
  }

  if (chatMessageMatch && method === 'DELETE') {
    const messageId = chatMessageMatch[1];
    const msgRow = await db.prepare('SELECT sender_id, room_id FROM chat_messages WHERE id = ?').bind(messageId).first<{ sender_id: string; room_id: string }>();
    if (!msgRow) return json({ error: 'Message not found.' }, 404);
    if (msgRow.sender_id !== user.id && !isAdmin) {
      return json({ error: 'Permission denied.' }, 403);
    }
    await db
      .prepare('UPDATE chat_messages SET body = ?, attachments_json = ?, deleted_at = ? WHERE id = ?')
      .bind('', '[]', new Date().toISOString(), messageId)
      .run();
    return json({ ok: true });
  }

  const chatUploadMatch = /^\/api\/messenger\/rooms\/([A-Za-z0-9_-]+)\/upload$/.exec(path);
  if (chatUploadMatch && method === 'POST') {
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const roomId = chatUploadMatch[1];
    const membership = await db
      .prepare('SELECT member_id FROM chat_room_members WHERE room_id = ? AND member_id = ?')
      .bind(roomId, user.id)
      .first();
    if (!membership) return json({ error: 'You are not a member of this chat room.' }, 403);

    const body = (await request.json().catch(() => ({}))) as {
      fileName?: string;
      contentType?: string;
      dataBase64?: string;
    };
    const safeContentType = String(body.contentType || '').toLowerCase().trim();
    const allowedChatImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    if (!allowedChatImageTypes.has(safeContentType)) {
      return json({ error: 'Only PNG, JPEG, WEBP, and GIF images are allowed.' }, 400);
    }
    const safeName = String(body.fileName || 'image.png').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
    if (dataBase64.length > 7 * 1024 * 1024) {
      return json({ error: 'Image exceeds 5MB limit.' }, 413);
    }
    let raw: Uint8Array;
    try {
      raw = Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0));
    } catch {
      return json({ error: 'Invalid base64 image payload.' }, 400);
    }
    if (raw.byteLength === 0 || raw.byteLength > 5 * 1024 * 1024) {
      return json({ error: 'Image must be between 1 byte and 5MB.' }, 413);
    }
    const key = `chat-${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
    await env.R2_DOCS.put(key, raw.buffer as ArrayBuffer, {
      httpMetadata: { contentType: safeContentType },
    });
    await db
      .prepare('INSERT INTO chat_attachment_ownership (r2_key, room_id, uploaded_by, created_at) VALUES (?, ?, ?, ?)')
      .bind(key, roomId, user.id, new Date().toISOString())
      .run();
    return json({ key, fileName: safeName, contentType: safeContentType, sizeBytes: raw.byteLength }, 201);
  }

  if (path.startsWith('/api/messenger/r2/') && method === 'GET') {
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const key = decodeURIComponent(path.slice('/api/messenger/r2/'.length));
    if (!/^[a-zA-Z0-9._-]+$/.test(key)) return json({ error: 'Invalid key.' }, 400);
    const owner = await db
      .prepare('SELECT room_id FROM chat_attachment_ownership WHERE r2_key = ?')
      .bind(key)
      .first<{ room_id: string }>();
    if (!owner) return json({ error: 'Image not found.' }, 404);
    if (!isAdmin) {
      const membership = await db
        .prepare('SELECT member_id FROM chat_room_members WHERE room_id = ? AND member_id = ?')
        .bind(owner.room_id, user.id)
        .first();
      if (!membership) return json({ error: 'Permission denied.' }, 403);
    }
    const obj = await env.R2_DOCS.get(key);
    if (!obj) return json({ error: 'Image not found.' }, 404);
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  if (path === '/api/push/vapid-public-key' && method === 'GET') {
    const publicKey = env.VAPID_PUBLIC_KEY?.trim() || null;
    const enabled = Boolean(publicKey && env.VAPID_PRIVATE_KEY?.trim());
    return json({ publicKey, enabled });
  }

  if (path === '/api/push/subscriptions' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Push subscription payload must be a JSON object.' }, 400);
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint.trim() : '';
    const p256dh = typeof body.p256dh === 'string' ? body.p256dh.trim() : '';
    const auth = typeof body.auth === 'string' ? body.auth.trim() : '';
    const userAgent = typeof body.userAgent === 'string' ? body.userAgent.trim().slice(0, 180) : '';
    if (!extractEndpointOrigin(endpoint) || !p256dh || !auth) {
      return json({ error: 'Valid HTTPS push endpoint and keys are required.' }, 400);
    }
    const now = new Date().toISOString();
    const id = `push-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    await db
      .prepare(
        `INSERT INTO push_subscriptions (id, member_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET
           member_id = excluded.member_id,
           p256dh = excluded.p256dh,
           auth = excluded.auth,
           user_agent = excluded.user_agent,
           updated_at = excluded.updated_at`
      )
      .bind(id, user.id, endpoint, p256dh, auth, userAgent, now, now)
      .run();
    return json({ ok: true }, 201);
  }

  if (path === '/api/push/subscriptions' && method === 'DELETE') {
    const body = await readJsonObject(request);
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    if (!endpoint) return json({ error: 'endpoint is required.' }, 400);
    await db
      .prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND member_id = ?')
      .bind(endpoint, user.id)
      .run();
    return json({ ok: true });
  }

  return null;
}
