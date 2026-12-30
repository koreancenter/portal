import type {
  AuthUser,
  ChatEntityRef,
  ChatMessage,
  ChatRoomMember,
  GroupMembership,
  Member,
  MemberGroup,
} from '../types';

export const QUICK_REACTION_EMOJIS = ['👍', '✅', '🙏', '❤️', '👏', '🎉'] as const;

/**
 * Deterministic key for 1:1 DM rooms so duplicates are prevented.
 */
export function buildDmKey(memberIdA: string, memberIdB: string): string {
  const a = memberIdA.trim();
  const b = memberIdB.trim();
  return a <= b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * Computes how many room participants (excluding the sender) have NOT yet read a given message,
 * based on each member's lastReadAt timestamp.
 */
export function computeMessageReadStatus(
  message: Pick<ChatMessage, 'senderId' | 'createdAt'>,
  members: ChatRoomMember[]
): { unreadByCount: number; readByIds: string[] } {
  const readByIds: string[] = [];
  let unreadByCount = 0;

  for (const m of members) {
    if (m.memberId === message.senderId) continue;
    if (m.lastReadAt && m.lastReadAt >= message.createdAt) {
      readByIds.push(m.memberId);
    } else {
      unreadByCount += 1;
    }
  }

  return { unreadByCount, readByIds };
}

/**
 * Groups active members by branchCode in the configured group order.
 */
export function groupMembersByBranch(
  members: Member[],
  groups: MemberGroup[]
): Array<{ groupCode: string; groupName: string; members: Member[] }> {
  const active = members.filter((m) => m.status === 'active');
  const byCode = new Map<string, Member[]>();

  for (const m of active) {
    const code = m.branchCode || 'OTHER';
    const list = byCode.get(code) ?? [];
    list.push(m);
    byCode.set(code, list);
  }

  const ordered: Array<{ groupCode: string; groupName: string; members: Member[] }> = [];
  const seen = new Set<string>();

  for (const g of groups) {
    const list = byCode.get(g.code);
    if (list && list.length > 0) {
      ordered.push({
        groupCode: g.code,
        groupName: g.name,
        members: list.slice().sort((a, b) => a.fullName.localeCompare(b.fullName)),
      });
      seen.add(g.code);
    }
  }

  for (const [code, list] of byCode.entries()) {
    if (seen.has(code)) continue;
    ordered.push({
      groupCode: code,
      groupName: list[0]?.branchName || code,
      members: list.slice().sort((a, b) => a.fullName.localeCompare(b.fullName)),
    });
  }

  return ordered;
}

/**
 * Checks whether the current user can create/manage meeting rooms.
 * Allowed for: root super admin, any group_admin, or an admin-designated messenger manager.
 */
export function canManageMeetingRooms(
  user: AuthUser,
  groupMemberships: GroupMembership[],
  managerIds: ReadonlySet<string>
): boolean {
  if (user.role === 'admin') return true;
  if (managerIds.has(user.id)) return true;
  return groupMemberships.some((m) => m.groupRole === 'group_admin');
}

/**
 * Extracts a trailing `/query` slash command from text if `/` is at start or preceded by whitespace.
 */
export function extractTrailingSlashQuery(text: string): { query: string; startIndex: number } | null {
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(text);
  if (!match) return null;
  const slashPos = text.lastIndexOf('/');
  return {
    query: match[1] ?? '',
    startIndex: slashPos,
  };
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildEntityLinkHtml(ref: ChatEntityRef): string {
  const safeId = ref.id.replace(/[^A-Za-z0-9_-]/g, '');
  const prefix =
    ref.kind === 'document' ? '📄' : ref.kind === 'schedule' ? '🗓️' : '🧾';
  const label = ref.subtitle ? `${ref.title} (${ref.subtitle})` : ref.title;
  return `<a href="#/entity/${ref.kind}/${safeId}" data-entity-kind="${ref.kind}" data-entity-id="${safeId}" class="kcn-entity-link">${prefix} ${escapeHtmlText(label)}</a>&nbsp;`;
}

export function parseEntityHref(
  href: string | null | undefined
): { kind: ChatEntityRef['kind']; id: string } | null {
  if (!href) return null;
  const match = /^#\/entity\/(document|schedule|invoice)\/([A-Za-z0-9_-]+)$/.exec(href.trim());
  if (!match) return null;
  return { kind: match[1] as ChatEntityRef['kind'], id: match[2] };
}
