-- Migration 0020: Messenger Core (Designated managers, 1:1 DMs, Meeting rooms, Messages, Read cursors, Reactions, Attachment ownership)

CREATE TABLE IF NOT EXISTS messenger_managers (
  member_id TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
  assigned_by TEXT NOT NULL,
  assigned_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_rooms (
  id TEXT PRIMARY KEY,
  room_type TEXT NOT NULL CHECK (room_type IN ('dm', 'meeting')),
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  group_code TEXT REFERENCES member_groups(code) ON DELETE SET NULL,
  dm_key TEXT UNIQUE,
  created_by TEXT NOT NULL,
  pinned_message_id TEXT,
  last_message_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_rooms_last_msg
  ON chat_rooms(last_message_at DESC, updated_at DESC);

-- Note: member_id may be 'admin-root' or a members.id, so no FK to members(id)
CREATE TABLE IF NOT EXISTS chat_room_members (
  room_id TEXT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  branch_code TEXT NOT NULL DEFAULT 'HQ',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  last_read_message_id TEXT,
  last_read_at TEXT,
  muted INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (room_id, member_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_room_members_member
  ON chat_room_members(member_id, room_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'image', 'entity_link', 'system')),
  body TEXT NOT NULL DEFAULT '',
  attachments_json TEXT NOT NULL DEFAULT '[]',
  reply_to_message_id TEXT,
  edited_at TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_room_created
  ON chat_messages(room_id, created_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS chat_message_reactions (
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (message_id, member_id, emoji)
);

CREATE TABLE IF NOT EXISTS chat_attachment_ownership (
  r2_key TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
