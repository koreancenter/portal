/**
 * Cloudflare Pages Functions API Router for portal.koreancenter.net
 * Full API parity with server.ts using Cloudflare D1 (env.DB) + Cloudflare R2 (env.R2_DOCS).
 * Zero Cookies — Stateless HMAC-SHA256 Authorization: Bearer tokens only.
 */
import {
  DEFAULT_DOCUMENT_DESIGN,
  SEED_FOOTER_PRESETS,
  SEED_HEADER_PRESETS,
  SEED_TEMPLATES,
} from '../../src/data/seedData';
import type {
  Announcement,
  AnnouncementInput,
  AnnouncementPriority,
  AnnouncementStatus,
  ApprovalStep,
  AttachmentRef,
  AuthUser,
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageReaction,
  ChatMessageType,
  ChatRoom,
  ChatRoomMember,
  DesignAsset,
  DesignLibrary,
  DesignLogoPosition,
  DesignSectionPreset,
  DispatchRecord,
  DocumentDesign,
  DocumentDirection,
  DocumentStatus,
  DocumentTemplate,
  DocumentVersion,
  DocumentReviewItem,
  FinanceAccount,
  FinanceTransaction,
  Invoice,
  InvoiceBillToSnapshot,
  InvoiceLineItem,
  Jurisdiction,
  Member,
  MemberGroup,
  MemberRole,
  MemberStatus,
  MessengerManager,
  OfficialDocument,
  PrivacyAuditEntry,
  ScheduleDocumentReference,
  ScheduleEvent,
  ScheduleEventScope,
  SecurityLevel,
  UserNotification,
} from '../../src/types';
import {
  applyApprovalDecision,
  extractVerificationToken,
  isDocumentDispatchable,
  isDocumentEditable,
} from '../../src/utils/approval';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_DESIGN_ASSET_DATA_URL_LENGTH,
  isSafeDesignImageUrl,
  normalizeAssetCategory,
  sanitizeDocumentDesign,
} from '../../src/utils/designAssets';
import {
  resolveSafeAppOrigin,
  sanitizeSubmittedApprovalSteps,
} from '../../src/utils/security';
import { generateOfficialDocNumber, normalizeTags } from '../../src/utils/docNumber';
import { getDocumentLanguages, languageColumnValues, languagesForSave, languagesFromRow } from '../../src/utils/documentLanguages';
import {
  computeVersionDiff,
  createVersionSnapshot,
  revertDocumentToVersion,
} from '../../src/utils/docVersions';
import {
  buildOfficialTransmittalEmailHtml,
  extractOfficialPdfArchive,
  sanitizePdfPathSegment,
} from '../../src/utils/officialPdf';
import {
  PASSWORD_RESET_TTL_MINUTES,
  buildPasswordResetEmailHtml,
  validateNewPassword,
} from '../../src/utils/password';
import { anonymizeMemberRecord, generateMemberLoginId, maskEmail, maskPhone } from '../../src/utils/privacy';
import {
  isCurrencyCode,
  isFinanceAccountType,
  isValidDateOnly,
  normalizeCurrencyAmount,
} from '../../src/utils/finance';
import {
  computeInvoiceTotals,
  generateInvoiceNumber,
  isInvoiceStatus,
} from '../../src/utils/invoice';
import { buildDmKey } from '../../src/utils/messenger';
import { extractEndpointOrigin, sendWebPushTickle } from '../../src/utils/webPush';

interface D1PreparedStatement {
  bind: (...values: unknown[]) => D1PreparedStatement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<D1Result>;
}

interface D1Result {
  success: boolean;
  meta?: { changes?: number };
}

interface D1Database {
  prepare: (query: string) => D1PreparedStatement;
  batch: (statements: D1PreparedStatement[]) => Promise<D1Result[]>;
}

interface R2Bucket {
  put: (
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string } }
  ) => Promise<unknown>;
  get: (key: string) => Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
}

interface CloudflareEnv {
  DB?: D1Database;
  R2_DOCS?: R2Bucket;
  APP_URL?: string;
  ADMIN_LOGIN_ID?: string;
  ADMIN_PASSCODE?: string;
  ADMIN_BOOTSTRAP_SECRET?: string;
  SESSION_SECRET?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

interface AuthSession extends AuthUser {
  sessionVersion: number;
}

type GroupRole = 'group_admin' | 'approver' | 'author' | 'viewer';
type GroupRoles = Map<string, GroupRole>;

const enc = new TextEncoder();
const dec = new TextDecoder();

function utf8ToBase64(str: string): string {
  const bytes = enc.encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return dec.decode(bytes);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomBase64Url(byteLen: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLen));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateStrongPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

async function hashPasswordPbkdf2(password: string, saltHex?: string): Promise<string> {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return `pbkdf2$${toHex(salt)}$${toHex(new Uint8Array(derived))}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value));
  return toHex(new Uint8Array(digest));
}

async function verifyPasswordPbkdf2(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  const candidate = await hashPasswordPbkdf2(password, parts[1]);
  return timingSafeEqualStr(candidate, stored);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const aBytes = enc.encode(a);
  const bBytes = enc.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

async function signToken(payload: AuthSession & { exp: number }, secret: string): Promise<string> {
  const body = utf8ToBase64(JSON.stringify(payload));
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return `${body}.${toHex(new Uint8Array(sig))}`;
}

async function verifyToken(token: string, secret: string): Promise<AuthSession | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sigHex] = parts;
  if (!body || !/^[0-9a-f]{64}$/i.test(sigHex)) return null;
  try {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('HMAC', key, fromHex(sigHex) as BufferSource, enc.encode(body));
    if (!ok) return null;
    const parsed = JSON.parse(base64ToUtf8(body)) as AuthUser & {
      exp?: number;
      sessionVersion?: number;
      mustChangePassword?: boolean;
    };
    if (
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now() ||
      !Number.isSafeInteger(parsed.sessionVersion) ||
      parsed.sessionVersion! < 0
    ) return null;
    return {
      id: parsed.id,
      loginId: parsed.loginId,
      fullName: parsed.fullName,
      role: parsed.role,
      branchCode: parsed.branchCode,
      branchName: parsed.branchName,
      ...(typeof parsed.passwordManagedByEnv === 'boolean'
        ? { passwordManagedByEnv: parsed.passwordManagedByEnv }
        : {}),
      ...(typeof parsed.mustChangePassword === 'boolean'
        ? { mustChangePassword: parsed.mustChangePassword }
        : {}),
      sessionVersion: parsed.sessionVersion!,
    };
  } catch {
    return null;
  }
}

async function loadAdminSessionVersion(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT value FROM system_config WHERE key = ?')
    .bind('admin_session_version')
    .first<{ value: string }>();
  const version = Number(row?.value ?? 0);
  return Number.isSafeInteger(version) && version >= 0 ? version : 0;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), geolocation=()',
    },
  });
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return null;
  }
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const DEFAULT_DESIGN: DocumentDesign = {
  headerStyle: 'standard',
  fontStyle: 'sans',
  organizationTitle: '한국센터글로벌네트워크',
  organizationSubtitle: 'KOREAN CENTER GLOBAL NETWORK',
  addressLine: '서울특별시 종로구 · Jakarta Selatan, Indonesia',
  contactLine: 'portal.koreancenter.net · secretariat@koreancenter.net',
  showSeal: true,
  showApprovalBox: true,
  approvalBoxLabels: ['담당', '팀장', '본부장', '대표'],
  sealLabel: '한국센터글로벌네트워크 직인',
  watermarkText: '',
  density: 'standard',
};

// --- D1 Row <-> Domain Type Mappers (snake_case <-> camelCase) ---
function rowToMember(r: Record<string, unknown>): Member {
  return {
    id: String(r.id),
    loginId: String(r.login_id),
    fullName: String(r.full_name),
    email: String(r.email),
    phone: String(r.phone || ''),
    organization: String(r.organization),
    branchCode: String(r.branch_code),
    branchName: String(r.branch_name),
    title: String(r.title || ''),
    role: (
      r.role === 'admin' || r.role === 'approver' || r.role === 'author' ? r.role : 'member'
    ) as MemberRole,
    status: (r.status === 'suspended' || r.status === 'anonymized' ? r.status : 'active') as MemberStatus,
    hasAccount: Boolean(r.password_hash),
    jurisdiction: (r.jurisdiction === 'ID' || r.jurisdiction === 'GLOBAL' ? r.jurisdiction : 'KR') as Jurisdiction,
    consentPipa: Boolean(r.consent_pipa),
    consentUuPdp: Boolean(r.consent_uu_pdp),
    consentCrossBorder: Boolean(r.consent_cross_border),
    consentRecordedAt: String(r.consent_recorded_at),
    retentionUntil: String(r.retention_until),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function rowToVersion(r: Record<string, unknown>): DocumentVersion {
  return {
    ...languagesFromRow(r),
    id: String(r.id),
    versionNumber: Number(r.version_number) || 1,
    docNumber: String(r.doc_number),
    title: String(r.title),
    category: String(r.category),
    senderName: String(r.sender_name),
    senderOrg: String(r.sender_org),
    recipientName: String(r.recipient_name),
    recipientOrg: String(r.recipient_org),
    recipientEmail: String(r.recipient_email || ''),
    ccLine: String(r.cc_line || ''),
    bodyHtml: String(r.body_html || ''),
    securityLevel: (r.security_level || 'internal') as SecurityLevel,
    status: (r.status || 'draft') as DocumentStatus,
    design: safeParseJson<DocumentDesign>(r.design_json, DEFAULT_DESIGN),
    savedBy: String(r.saved_by),
    savedAt: String(r.saved_at),
    changeSummary: String(r.change_summary || ''),
    tags: safeParseJson<string[]>(r.tags_json, []),
  };
}

function rowToDocument(r: Record<string, unknown>, versions: DocumentVersion[] = []): OfficialDocument {
  const dispatches = safeParseJson<DispatchRecord[]>(r.dispatches_json, []);
  const pdfArchive = extractOfficialPdfArchive(dispatches);
  return {
    ...languagesFromRow(r),
    id: String(r.id),
    docNumber: String(r.doc_number),
    branchCode: String(r.branch_code),
    direction: (r.direction === 'inbound' ? 'inbound' : 'outbound') as DocumentDirection,
    category: String(r.category),
    title: String(r.title),
    senderName: String(r.sender_name),
    senderOrg: String(r.sender_org),
    recipientName: String(r.recipient_name),
    recipientOrg: String(r.recipient_org),
    recipientEmail: String(r.recipient_email || ''),
    recipientMemberIds: safeParseJson<string[]>(r.recipient_member_ids_json, []),
    ccLine: String(r.cc_line || ''),
    bodyHtml: String(r.body_html || ''),
    securityLevel: (r.security_level || 'internal') as SecurityLevel,
    status: (r.status || 'draft') as DocumentStatus,
    design: safeParseJson<DocumentDesign>(r.design_json, DEFAULT_DESIGN),
    approvalSteps: safeParseJson<ApprovalStep[]>(r.approval_steps_json, []),
    accessMemberIds: safeParseJson<string[]>(r.access_member_ids_json, []),
    accessMode: r.access_mode === 'restricted' ? 'restricted' : 'inherit',
    attachments: safeParseJson<AttachmentRef[]>(r.attachments_json, []),
    dispatches,
    tags: safeParseJson<string[]>(r.tags_json, []),
    versions,
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    issuedAt: r.issued_at ? String(r.issued_at) : undefined,
    verificationToken: extractVerificationToken(dispatches),
    officialPdfKey: pdfArchive.officialPdfKey,
    officialPdfSha256: pdfArchive.officialPdfSha256,
  };
}

function rowToTemplate(r: Record<string, unknown>): DocumentTemplate {
  return {
    id: String(r.id),
    name: String(r.name),
    category: String(r.category),
    description: String(r.description || ''),
    defaultTitle: String(r.default_title),
    bodyHtml: String(r.body_html || ''),
    design: safeParseJson<DocumentDesign>(r.design_json, DEFAULT_DESIGN),
    securityLevel: (r.security_level || 'internal') as SecurityLevel,
    tags: safeParseJson<string[]>(r.tags_json, []),
    isSystem: Boolean(r.is_system),
    createdAt: String(r.created_at),
  };
}

function rowToAudit(r: Record<string, unknown>): PrivacyAuditEntry {
  return {
    id: String(r.id),
    actorLoginId: String(r.actor_login_id),
    action: String(r.action) as PrivacyAuditEntry['action'],
    targetId: String(r.target_id),
    detail: String(r.detail),
    jurisdiction: (r.jurisdiction === 'KR' || r.jurisdiction === 'ID' ? r.jurisdiction : 'GLOBAL') as Jurisdiction,
    timestamp: String(r.timestamp),
  };
}

function rowToAnnouncement(
  r: Record<string, unknown>,
  user: AuthUser
): Announcement {
  return {
    id: String(r.id),
    title: String(r.title),
    bodyHtml: String(r.body_html),
    authorId: String(r.author_id),
    authorLoginId: String(r.author_login_id),
    authorName: String(r.author_name),
    audienceScope: r.audience_scope === 'groups' ? 'groups' : 'organization',
    groupCodes: safeParseJson<string[]>(r.group_codes_json, []),
    priority: (
      r.priority === 'important' || r.priority === 'urgent' ? r.priority : 'normal'
    ) as AnnouncementPriority,
    status: (
      r.status === 'published' || r.status === 'archived' ? r.status : 'draft'
    ) as AnnouncementStatus,
    pinned: Boolean(r.pinned),
    publishAt: r.publish_at ? String(r.publish_at) : undefined,
    expiresAt: r.expires_at ? String(r.expires_at) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    publishedAt: r.published_at ? String(r.published_at) : undefined,
    readAt: r.read_at ? String(r.read_at) : undefined,
    canManage: user.id === 'admin-root' || String(r.author_id) === user.id,
  };
}

function isAnnouncementPublishedForUser(announcement: Announcement, user: AuthUser): boolean {
  if (announcement.status !== 'published') return false;
  const now = Date.now();
  if (announcement.publishAt && Date.parse(announcement.publishAt) > now) return false;
  if (announcement.expiresAt && Date.parse(announcement.expiresAt) <= now) return false;
  return (
    announcement.audienceScope === 'organization' ||
    announcement.groupCodes.includes(user.branchCode)
  );
}

async function loadAnnouncements(db: D1Database, user: AuthUser): Promise<Announcement[]> {
  const rows = await db.prepare(
    `SELECT a.*, r.read_at
       FROM announcements a
       LEFT JOIN announcement_reads r
         ON r.announcement_id = a.id AND r.member_id = ?
       ORDER BY a.pinned DESC, COALESCE(a.published_at, a.created_at) DESC, a.updated_at DESC`
  ).bind(user.id).all<Record<string, unknown>>();
  return rows.results
    .map((row) => rowToAnnouncement(row, user))
    .filter((announcement) =>
      announcement.canManage || isAnnouncementPublishedForUser(announcement, user)
    );
}

async function validateAnnouncementInput(
  db: D1Database,
  body: Record<string, unknown>
): Promise<{ input?: AnnouncementInput; error?: string }> {
  const title = String(body.title ?? '').trim();
  const bodyHtml = String(body.bodyHtml ?? '');
  if (!title || title.length > 160) {
    return { error: 'Announcement title must contain between 1 and 160 characters.' };
  }
  if (!bodyHtml.trim() || bodyHtml.length > 250_000) {
    return { error: 'Announcement content is required and must be at most 250 KB.' };
  }

  const audienceScope = body.audienceScope === 'groups' ? 'groups' : 'organization';
  const availableGroups = await loadMemberGroups(db);
  const allowedGroupCodes = new Set(availableGroups.map((group) => group.code));
  const groupCodes = Array.from(
    new Set(
      Array.isArray(body.groupCodes)
        ? body.groupCodes
            .map((code) => String(code).trim().toUpperCase())
            .filter((code) => allowedGroupCodes.has(code))
        : []
    )
  );
  if (audienceScope === 'groups' && groupCodes.length === 0) {
    return { error: 'Select at least one valid member group for a group announcement.' };
  }

  const priority: AnnouncementPriority =
    body.priority === 'important' || body.priority === 'urgent'
      ? body.priority
      : 'normal';
  const status: AnnouncementStatus =
    body.status === 'published' || body.status === 'archived'
      ? body.status
      : 'draft';
  const parseOptionalDate = (value: unknown): string | undefined => {
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) return undefined;
    return new Date(timestamp).toISOString();
  };
  const publishAt = parseOptionalDate(body.publishAt);
  const expiresAt = parseOptionalDate(body.expiresAt);
  if (body.publishAt && !publishAt) return { error: 'Publish date is invalid.' };
  if (body.expiresAt && !expiresAt) return { error: 'Expiration date is invalid.' };
  if (publishAt && expiresAt && Date.parse(expiresAt) <= Date.parse(publishAt)) {
    return { error: 'Expiration date must be later than the publish date.' };
  }

  return {
    input: {
      title,
      bodyHtml,
      audienceScope,
      groupCodes: audienceScope === 'groups' ? groupCodes : [],
      priority,
      status,
      pinned: status === 'published' && Boolean(body.pinned),
      publishAt,
      expiresAt,
    },
  };
}

function canAccessDocument(doc: OfficialDocument, user: AuthUser): boolean {
  if (user.role === 'admin') return true;
  if (doc.createdBy === user.loginId) return true;
  if (doc.accessMemberIds?.includes(user.id)) return true;
  if (doc.approvalSteps.some((s) => s.approverId === user.id)) return true;
  if (doc.recipientMemberIds?.includes(user.id)) return true;
  if (doc.accessMode === 'restricted') return false;
  return doc.securityLevel === 'public' || doc.securityLevel === 'internal';
}

function canWriteDocuments(user: AuthUser, roles: GroupRoles): boolean {
  return user.role === 'admin' || [...roles.values()].some((role) => role !== 'viewer');
}

function canManageDesignLibrary(user: AuthUser, roles: GroupRoles, groupCode: string | null): boolean {
  return user.role === 'admin' || (groupCode !== null && roles.get(groupCode) === 'group_admin');
}

function canWriteGroup(user: AuthUser, roles: GroupRoles, code: string): boolean {
  const role = roles.get(code);
  return user.role === 'admin' || role === 'author' || role === 'group_admin';
}

function canMutateDocument(doc: OfficialDocument, user: AuthUser, roles: GroupRoles): boolean {
  if (user.role === 'admin') return true;
  const role = roles.get(doc.branchCode);
  return canAccessDocument(doc, user) &&
    (role === 'group_admin' || (role === 'author' && doc.createdBy === user.loginId));
}

interface NormalizedScheduleEventInput {
  title: string;
  description: string;
  isAllDay: boolean;
  startAt: string;
  endAt: string;
  timezone: string;
  scope: ScheduleEventScope;
  groupIds: string[];
  documentIds: string[];
}

interface ScheduleRange {
  fromInstant: string;
  toInstant: string;
  fromDate: string;
  toDate: string;
}

function isValidScheduleDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidScheduleTimestamp(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function parseScheduleRange(from: string | null, to: string | null): ScheduleRange | null {
  if (!from || !to) return null;
  const parseBound = (value: string, isEnd: boolean) => {
    if (isValidScheduleDate(value)) {
      return {
        instant: `${value}T${isEnd ? '23:59:59.999' : '00:00:00.000'}Z`,
        date: value,
      };
    }
    if (!isValidScheduleTimestamp(value)) return null;
    return { instant: value, date: value.slice(0, 10) };
  };
  const start = parseBound(from, false);
  const end = parseBound(to, true);
  if (!start || !end || Date.parse(start.instant) > Date.parse(end.instant)) return null;
  return {
    fromInstant: start.instant,
    toInstant: end.instant,
    fromDate: start.date,
    toDate: end.date,
  };
}

async function validateScheduleEventInput(
  db: D1Database,
  body: Record<string, unknown>,
  user: AuthUser,
  groupRoles: GroupRoles,
  validateDocuments = true
): Promise<{ input?: NormalizedScheduleEventInput; error?: string; status?: number }> {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 160) {
    return { error: 'Schedule event title must contain between 1 and 160 characters.' };
  }
  if (body.description !== undefined && body.description !== null && typeof body.description !== 'string') {
    return { error: 'Schedule event description must be text.' };
  }
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  if (description.length > 10_000) {
    return { error: 'Schedule event description must be at most 10,000 characters.' };
  }
  if (body.isAllDay !== undefined && typeof body.isAllDay !== 'boolean') {
    return { error: 'Schedule event all-day setting must be a boolean.' };
  }
  const isAllDay = body.isAllDay === true;
  const startAt = typeof body.startAt === 'string' ? body.startAt : '';
  const endAt = typeof body.endAt === 'string' ? body.endAt : '';
  const validDateValues = isAllDay
    ? isValidScheduleDate(startAt) && isValidScheduleDate(endAt)
    : isValidScheduleTimestamp(startAt) && isValidScheduleTimestamp(endAt);
  if (!validDateValues) {
    return {
      error: isAllDay
        ? 'All-day events require valid YYYY-MM-DD start and end dates.'
        : 'Timed events require UTC ISO start and end timestamps.',
    };
  }
  if (isAllDay ? endAt < startAt : Date.parse(endAt) <= Date.parse(startAt)) {
    return { error: 'Schedule event end must be later than its start.' };
  }

  const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : 'Asia/Seoul';
  if (!timezone || timezone.length > 100) return { error: 'Schedule event timezone is invalid.' };
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    return { error: 'Schedule event timezone must be a valid IANA timezone.' };
  }

  const scope = body.scope === undefined ? 'org' : body.scope;
  if (scope !== 'org' && scope !== 'group') {
    return { error: 'Schedule event scope must be org or group.' };
  }
  const readIds = (value: unknown, field: string): { ids?: string[]; error?: string } => {
    if (value === undefined) return { ids: [] };
    if (!Array.isArray(value) || value.length > 100 || value.some((item) => typeof item !== 'string')) {
      return { error: `${field} must be an array of at most 100 IDs.` };
    }
    const ids = Array.from(new Set(value.map((item) => item.trim()).filter(Boolean)));
    if (ids.length > 100) return { error: `${field} must contain at most 100 unique IDs.` };
    return { ids };
  };
  const rawGroupIds = readIds(body.groupIds, 'groupIds');
  if (!rawGroupIds.ids) return { error: rawGroupIds.error };
  const groupIds = rawGroupIds.ids.map((id) => id.toUpperCase());
  const rawDocumentIds = readIds(body.documentIds, 'documentIds');
  if (!rawDocumentIds.ids) return { error: rawDocumentIds.error };
  const documentIds = rawDocumentIds.ids;

  if (scope === 'org' && groupIds.length > 0) {
    return { error: 'Organization-wide events cannot be linked to specific groups.' };
  }
  if (scope === 'group' && groupIds.length === 0) {
    return { error: 'Select at least one group for a group event.' };
  }
  const availableGroups = new Set((await loadMemberGroups(db)).map((group) => group.code));
  if (groupIds.some((groupId) => !availableGroups.has(groupId))) {
    return { error: 'One or more schedule event groups are invalid.' };
  }
  if (
    user.role !== 'admin' &&
    (scope !== 'group' || groupIds.some((groupId) => !canWriteGroup(user, groupRoles, groupId)))
  ) {
    return { error: 'You do not have permission to manage schedule events for this scope.' , status: 403 };
  }

  if (validateDocuments && documentIds.length > 0) {
    const placeholders = documentIds.map(() => '?').join(', ');
    const result = await db
      .prepare(`SELECT * FROM official_documents WHERE id IN (${placeholders})`)
      .bind(...documentIds)
      .all<Record<string, unknown>>();
    if (result.results.length !== documentIds.length) {
      return { error: 'One or more linked documents are unavailable.' };
    }
    if (result.results.some((row) => !canAccessDocument(rowToDocument(row), user))) {
      return { error: 'You do not have access to one or more linked documents.', status: 403 };
    }
  }

  return {
    input: {
      title,
      description,
      isAllDay,
      startAt,
      endAt,
      timezone,
      scope,
      groupIds,
      documentIds,
    },
  };
}

function canManageScheduleEvent(
  user: AuthUser,
  groupRoles: GroupRoles,
  event: { createdBy: string; scope: ScheduleEventScope; groupIds: string[] }
): boolean {
  if (user.role === 'admin') return true;
  if (event.scope !== 'group' || event.groupIds.length === 0) return false;
  return event.groupIds.every((groupId) => {
    const role = groupRoles.get(groupId);
    return role === 'group_admin' || (role === 'author' && event.createdBy === user.loginId);
  });
}

async function sanitizeRecipientMemberIds(
  db: D1Database,
  rawIds: unknown
): Promise<string[]> {
  if (!Array.isArray(rawIds) || rawIds.length === 0) return [];
  const requestedIds = Array.from(
    new Set(
      rawIds
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ).slice(0, 500);
  if (requestedIds.length === 0) return [];

  const placeholders = requestedIds.map(() => '?').join(', ');
  const rows = await db
    .prepare(`SELECT id FROM members WHERE status = 'active' AND id IN (${placeholders})`)
    .bind(...requestedIds)
    .all<{ id: string }>();
  const activeIds = new Set(rows.results.map((row) => row.id));
  return requestedIds.filter((id) => activeIds.has(id));
}

async function loadMemberGroups(db: D1Database): Promise<MemberGroup[]> {
  const rows = await db.prepare('SELECT code, name FROM member_groups ORDER BY code').all<MemberGroup>();
  return rows.results;
}

async function loadVisibleMembers(db: D1Database, user: AuthUser): Promise<Member[]> {
  const rows = user.role === 'admin'
    ? await db.prepare('SELECT * FROM members ORDER BY created_at DESC').all()
    : await db.prepare(`
        SELECT m.* FROM members m
        WHERE m.id = ? OR EXISTS (
          SELECT 1 FROM group_memberships mine
          JOIN member_groups g ON g.code = mine.group_code
          WHERE mine.member_id = ? AND (
            g.visibility_mode = 'all'
            OR EXISTS (SELECT 1 FROM group_memberships theirs
                       WHERE theirs.group_code = mine.group_code AND theirs.member_id = m.id)
            OR (g.visibility_mode = 'custom' AND EXISTS (
              SELECT 1 FROM group_visible_members v
              WHERE v.group_code = mine.group_code AND v.target_member_id = m.id
            ))
            OR (g.visibility_mode = 'selected_groups' AND EXISTS (
              SELECT 1 FROM group_visible_groups vg
              JOIN group_memberships theirs ON theirs.group_code = vg.target_group_code
              WHERE vg.group_code = mine.group_code AND theirs.member_id = m.id
            ))
          )
        ) ORDER BY m.created_at DESC
      `).bind(user.id, user.id).all();
  return rows.results.map(rowToMember);
}

async function maskVisibleMembers(db: D1Database, user: AuthUser, members: Member[]): Promise<Member[]> {
  if (user.role === 'admin') return members;
  const managed = await db.prepare(`SELECT DISTINCT theirs.member_id
    FROM group_memberships mine
    JOIN group_memberships theirs ON theirs.group_code = mine.group_code
    WHERE mine.member_id = ? AND mine.group_role = 'group_admin'`)
    .bind(user.id).all<{ member_id: string }>();
  const managedIds = new Set(managed.results.map((row) => row.member_id));
  return members.map((member) =>
    managedIds.has(member.id) || member.id === user.id || member.status === 'anonymized'
      ? member : { ...member, email: maskEmail(member.email), phone: maskPhone(member.phone) });
}

async function validateAttachments(db: D1Database, raw: unknown, user: AuthUser, docId: string | null): Promise<AttachmentRef[] | null> {
  if (!Array.isArray(raw)) return null;
  const attachments: AttachmentRef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || typeof item.key !== 'string' || !item.key) return null;
    const owner = await db.prepare('SELECT document_id, uploaded_by FROM attachment_ownership WHERE r2_key = ?')
      .bind(item.key).first<{ document_id: string | null; uploaded_by: string | null }>();
    if (!owner || !(owner.document_id === docId && docId !== null) &&
      !(owner.document_id === null && owner.uploaded_by === user.id)) return null;
    attachments.push(item as AttachmentRef);
  }
  return attachments;
}

const attachmentOwnershipGuard = `NOT EXISTS (
  SELECT 1 FROM json_each(?) item
  LEFT JOIN attachment_ownership owner ON owner.r2_key = json_extract(item.value, '$.key')
  WHERE owner.r2_key IS NULL OR NOT (
    (owner.document_id IS NOT NULL AND owner.document_id = ?)
    OR (owner.document_id IS NULL AND owner.uploaded_by IS NOT NULL AND owner.uploaded_by = ?)
  )
)`;

function attachmentClaims(db: D1Database, attachments: AttachmentRef[], documentId: string, userId: string) {
  const serialized = JSON.stringify(attachments);
  return attachments.map(({ key }) =>
    db.prepare(`UPDATE attachment_ownership SET document_id = ?
      WHERE r2_key = ? AND document_id IS NULL AND uploaded_by = ?
      AND EXISTS (SELECT 1 FROM official_documents WHERE id = ?)
      AND ${attachmentOwnershipGuard}`)
      .bind(documentId, key, userId, documentId, serialized, documentId, userId)
  );
}

// Per-isolate sliding-window rate limiter for auth & share-link routes
const rateBuckets = new Map<string, number[]>();
function isRateLimited(bucketKey: string, maxAttempts: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(bucketKey) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxAttempts) {
    rateBuckets.set(bucketKey, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  if (rateBuckets.size > 2000) {
    for (const [k, list] of rateBuckets) {
      if (list.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
    }
  }
  return false;
}

function getClientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

async function insertAudit(
  db: D1Database,
  entry: Omit<PrivacyAuditEntry, 'id' | 'timestamp'>
): Promise<void> {
  const id = `aud-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(3)))}`;
  const timestamp = new Date().toISOString();
  await db
    .prepare(
      'INSERT INTO privacy_audit_logs (id, actor_login_id, action, target_id, detail, jurisdiction, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(id, entry.actorLoginId, entry.action, entry.targetId, entry.detail, entry.jurisdiction, timestamp)
    .run();
}

function rowToReviewItem(row: Record<string, unknown>): DocumentReviewItem {
  return {
    id: String(row.id),
    documentId: String(row.document_id),
    parentItemId: row.parent_item_id ? String(row.parent_item_id) : undefined,
    kind: String(row.kind) as DocumentReviewItem['kind'],
    body: String(row.body),
    anchorText: String(row.anchor_text || '') || undefined,
    assignedTo: row.assigned_to ? String(row.assigned_to) : undefined,
    dueAt: row.due_at ? String(row.due_at) : undefined,
    mentionedMemberIds: safeParseJson<string[]>(row.mentioned_member_ids_json, []),
    status: String(row.status) as DocumentReviewItem['status'],
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToNotification(row: Record<string, unknown>): UserNotification {
  return {
    id: String(row.id),
    recipientId: String(row.recipient_id),
    documentId: String(row.document_id),
    reviewItemId: row.review_item_id ? String(row.review_item_id) : undefined,
    kind: String(row.kind) as UserNotification['kind'],
    title: String(row.title),
    createdAt: String(row.created_at),
    readAt: row.read_at ? String(row.read_at) : undefined,
  };
}

async function insertNotification(
  db: D1Database,
  recipientId: string,
  documentId: string,
  kind: UserNotification['kind'],
  title: string,
  reviewItemId?: string
): Promise<void> {
  const id = `ntf-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
  await db
    .prepare(
      'INSERT INTO user_notifications (id, recipient_id, document_id, review_item_id, kind, title, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .bind(id, recipientId, documentId, reviewItemId ?? null, kind, title.slice(0, 180), new Date().toISOString())
    .run();
}

async function loadUserNotifications(db: D1Database, userId: string): Promise<UserNotification[]> {
  const result = await db
    .prepare('SELECT * FROM user_notifications WHERE recipient_id = ? ORDER BY created_at DESC LIMIT 50')
    .bind(userId)
    .all();
  return result.results.map(rowToNotification);
}

async function ensurePasswordResetTable(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token_hash TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
        login_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        used_at TEXT
      )`
    )
    .run();
}

async function ensureDesignTables(db: D1Database): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS design_section_presets (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('header', 'footer')),
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        html TEXT NOT NULL,
        logo_asset_id TEXT,
        logo_url TEXT,
        logo_position TEXT DEFAULT 'left',
        logo_height_px INTEGER DEFAULT 48,
        show_divider INTEGER NOT NULL DEFAULT 1,
        is_default INTEGER NOT NULL DEFAULT 0,
        group_code TEXT REFERENCES member_groups(code) ON DELETE CASCADE,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS design_assets (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('logo', 'seal', 'stamp', 'background')),
        data_url TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        group_code TEXT REFERENCES member_groups(code) ON DELETE CASCADE,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS group_design_defaults (
        group_code TEXT PRIMARY KEY REFERENCES member_groups(code) ON DELETE CASCADE,
        design_json TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    )
    .run();
}

function rowToDesignPreset(r: Record<string, unknown>): DesignSectionPreset {
  return {
    id: String(r.id),
    groupCode: typeof r.group_code === 'string' ? r.group_code : null,
    type: r.type === 'footer' ? 'footer' : 'header',
    name: String(r.name),
    description: String(r.description || ''),
    html: String(r.html || '<p></p>'),
    logoAssetId: r.logo_asset_id ? String(r.logo_asset_id) : undefined,
    logoUrl: r.logo_url ? String(r.logo_url) : undefined,
    logoPosition:
      r.logo_position === 'center' || r.logo_position === 'right' ? r.logo_position : 'left',
    logoHeightPx: typeof r.logo_height_px === 'number' ? r.logo_height_px : Number(r.logo_height_px) || 48,
    showDivider: r.show_divider !== 0,
    isDefault: Boolean(r.is_default),
    createdBy: String(r.created_by || 'kcn-admin'),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function rowToDesignAsset(r: Record<string, unknown>): DesignAsset {
  return {
    id: String(r.id),
    groupCode: typeof r.group_code === 'string' ? r.group_code : null,
    name: String(r.name),
    category: normalizeAssetCategory(r.category),
    dataUrl: String(r.data_url),
    mimeType: String(r.mime_type),
    width: r.width != null ? Number(r.width) : undefined,
    height: r.height != null ? Number(r.height) : undefined,
    createdBy: String(r.created_by || 'kcn-admin'),
    createdAt: String(r.created_at),
  };
}

async function loadDesignLibrary(
  db: D1Database,
  groupCode: string | null = null,
  includeShared = true
): Promise<DesignLibrary> {
  await ensureDesignTables(db);
  const existingPreset = await db.prepare('SELECT id FROM design_section_presets LIMIT 1').first();
  if (!existingPreset) {
    for (const preset of [...SEED_HEADER_PRESETS, ...SEED_FOOTER_PRESETS]) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO design_section_presets (
            id, type, name, description, html, logo_asset_id, logo_url,
            logo_position, logo_height_px, show_divider, is_default,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          preset.id,
          preset.type,
          preset.name,
          preset.description,
          preset.html,
          preset.logoAssetId ?? null,
          preset.logoUrl ?? null,
          preset.logoPosition ?? 'left',
          preset.logoHeightPx ?? (preset.type === 'header' ? 48 : 32),
          preset.showDivider === false ? 0 : 1,
          preset.isDefault ? 1 : 0,
          preset.createdBy,
          preset.createdAt,
          preset.updatedAt
        )
        .run();
    }
  }
  const presetScopeSql = groupCode === null
    ? 'group_code IS NULL'
    : includeShared
      ? '(group_code IS NULL OR group_code = ?)'
      : 'group_code = ?';
  const assetScopeSql = groupCode === null
    ? 'group_code IS NULL'
    : includeShared
      ? '(group_code IS NULL OR group_code = ?)'
      : 'group_code = ?';
  const presetQuery = groupCode === null
    ? db.prepare(`SELECT * FROM design_section_presets WHERE ${presetScopeSql} ORDER BY updated_at DESC`)
    : includeShared
      ? db.prepare(`SELECT * FROM design_section_presets WHERE ${presetScopeSql} ORDER BY CASE WHEN group_code = ? THEN 0 ELSE 1 END, updated_at DESC`).bind(groupCode, groupCode)
      : db.prepare(`SELECT * FROM design_section_presets WHERE ${presetScopeSql} ORDER BY updated_at DESC`).bind(groupCode);
  const assetQuery = groupCode === null
    ? db.prepare(`SELECT * FROM design_assets WHERE ${assetScopeSql} ORDER BY created_at DESC`)
    : includeShared
      ? db.prepare(`SELECT * FROM design_assets WHERE ${assetScopeSql} ORDER BY CASE WHEN group_code = ? THEN 0 ELSE 1 END, created_at DESC`).bind(groupCode, groupCode)
      : db.prepare(`SELECT * FROM design_assets WHERE ${assetScopeSql} ORDER BY created_at DESC`).bind(groupCode);
  const [presetsRes, assetsRes, defaultRow, groupDefaultRow] = await Promise.all([
    presetQuery.all(),
    assetQuery.all(),
    db.prepare("SELECT value FROM system_config WHERE key = 'default_document_design'").first<{ value: string }>(),
    groupCode
      ? db.prepare('SELECT design_json FROM group_design_defaults WHERE group_code = ?')
          .bind(groupCode)
          .first<{ design_json: string }>()
      : Promise.resolve(null),
  ]);
  const allPresets = presetsRes.results.map(rowToDesignPreset);
  const sharedDefaultDesign = defaultRow?.value
    ? { ...DEFAULT_DOCUMENT_DESIGN, ...safeParseJson<Partial<DocumentDesign>>(defaultRow.value, {}) }
    : { ...DEFAULT_DOCUMENT_DESIGN };
  const defaultDesign = groupDefaultRow?.design_json
    ? {
        ...sharedDefaultDesign,
        ...safeParseJson<Partial<DocumentDesign>>(groupDefaultRow.design_json, {}),
      }
    : sharedDefaultDesign;
  return {
    groupCode,
    headerPresets: allPresets.filter((p) => p.type === 'header'),
    footerPresets: allPresets.filter((p) => p.type === 'footer'),
    assets: assetsRes.results.map(rowToDesignAsset),
    defaultDesign,
  };
}

async function loadBootstrapDesignLibraries(
  db: D1Database,
  groupCodes: string[]
): Promise<{
  shared: DesignLibrary;
  scoped: Record<string, DesignLibrary>;
}> {
  const [presetsRes, assetsRes, defaultRow, groupDefaultsRes] = await Promise.all([
    db.prepare('SELECT * FROM design_section_presets ORDER BY updated_at DESC').all<Record<string, unknown>>(),
    db.prepare('SELECT * FROM design_assets ORDER BY created_at DESC').all<Record<string, unknown>>(),
    db.prepare("SELECT value FROM system_config WHERE key = 'default_document_design'").first<{ value: string }>(),
    db.prepare('SELECT group_code, design_json FROM group_design_defaults').all<{ group_code: string; design_json: string }>(),
  ]);

  let allPresetRows = presetsRes.results;
  if (allPresetRows.length === 0) {
    const seedStatements = [...SEED_HEADER_PRESETS, ...SEED_FOOTER_PRESETS].map((preset) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO design_section_presets (
            id, type, name, description, html, logo_asset_id, logo_url,
            logo_position, logo_height_px, show_divider, is_default,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          preset.id,
          preset.type,
          preset.name,
          preset.description,
          preset.html,
          preset.logoAssetId ?? null,
          preset.logoUrl ?? null,
          preset.logoPosition ?? 'left',
          preset.logoHeightPx ?? (preset.type === 'header' ? 48 : 32),
          preset.showDivider === false ? 0 : 1,
          preset.isDefault ? 1 : 0,
          preset.createdBy,
          preset.createdAt,
          preset.updatedAt
        )
    );
    if (seedStatements.length > 0) {
      await db.batch(seedStatements);
      const reloaded = await db.prepare('SELECT * FROM design_section_presets ORDER BY updated_at DESC').all<Record<string, unknown>>();
      allPresetRows = reloaded.results;
    }
  }

  const allPresets = allPresetRows.map(rowToDesignPreset);
  const allAssets = assetsRes.results.map(rowToDesignAsset);
  const sharedDefaultDesign: DocumentDesign = defaultRow?.value
    ? { ...DEFAULT_DOCUMENT_DESIGN, ...safeParseJson<Partial<DocumentDesign>>(defaultRow.value, {}) }
    : { ...DEFAULT_DOCUMENT_DESIGN };

  const groupDefaultsMap = new Map<string, Partial<DocumentDesign>>();
  for (const row of groupDefaultsRes.results) {
    if (row.group_code && row.design_json) {
      groupDefaultsMap.set(row.group_code, safeParseJson<Partial<DocumentDesign>>(row.design_json, {}));
    }
  }

  const sharedPresets = allPresets.filter((p) => !p.groupCode);
  const sharedAssets = allAssets.filter((a) => !a.groupCode);
  const shared: DesignLibrary = {
    groupCode: null,
    headerPresets: sharedPresets.filter((p) => p.type === 'header'),
    footerPresets: sharedPresets.filter((p) => p.type === 'footer'),
    assets: sharedAssets,
    defaultDesign: sharedDefaultDesign,
  };

  const scoped: Record<string, DesignLibrary> = {};
  for (const code of groupCodes) {
    const groupPresets = allPresets.filter((p) => p.groupCode === code);
    const groupAssets = allAssets.filter((a) => a.groupCode === code);
    const override = groupDefaultsMap.get(code);
    scoped[code] = {
      groupCode: code,
      headerPresets: groupPresets.filter((p) => p.type === 'header'),
      footerPresets: groupPresets.filter((p) => p.type === 'footer'),
      assets: groupAssets,
      defaultDesign: override ? { ...sharedDefaultDesign, ...override } : sharedDefaultDesign,
    };
  }

  return { shared, scoped };
}

async function designAssetsBelongToScope(
  db: D1Database,
  assetIds: Array<string | undefined>,
  groupCode: string | null
): Promise<boolean> {
  for (const assetId of new Set(assetIds.filter((id): id is string => Boolean(id)))) {
    const asset = await db
      .prepare('SELECT group_code FROM design_assets WHERE id = ?')
      .bind(assetId)
      .first<{ group_code: string | null }>();
    if (!asset || (asset.group_code !== null && asset.group_code !== groupCode)) {
      return false;
    }
  }
  return true;
}

async function designPresetsBelongToScope(
  db: D1Database,
  presetIds: Array<string | undefined>,
  groupCode: string | null
): Promise<boolean> {
  for (const presetId of new Set(presetIds.filter((id): id is string => Boolean(id)))) {
    const preset = await db
      .prepare('SELECT group_code FROM design_section_presets WHERE id = ?')
      .bind(presetId)
      .first<{ group_code: string | null }>();
    if (!preset || (preset.group_code !== null && preset.group_code !== groupCode)) {
      return false;
    }
  }
  return true;
}

async function ensureDefaultTemplatesSeeded(db: D1Database): Promise<void> {
  const existing = await db.prepare('SELECT id FROM document_templates LIMIT 1').first();
  if (existing) return;
  for (const tpl of SEED_TEMPLATES) {
    await db
      .prepare(
        'INSERT OR IGNORE INTO document_templates (id, name, category, description, default_title, body_html, design_json, security_level, is_system, created_at, tags_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        tpl.id,
        tpl.name,
        tpl.category,
        tpl.description,
        tpl.defaultTitle,
        tpl.bodyHtml,
        JSON.stringify(tpl.design),
        tpl.securityLevel,
        tpl.isSystem ? 1 : 0,
        tpl.createdAt,
        JSON.stringify(tpl.tags ?? [])
      )
      .run();
  }
}

async function insertVersionSnapshot(
  db: D1Database,
  documentId: string,
  snapshot: DocumentVersion
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO document_versions (
        id, document_id, version_number, doc_number, title, category,
        sender_name, sender_org, recipient_name, recipient_org, recipient_email,
        cc_line, body_html, security_level, status, design_json,
        saved_by, saved_at, change_summary, tags_json,
        default_lang, title_ko, content_ko, title_en, content_en, title_id, content_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      snapshot.id,
      documentId,
      snapshot.versionNumber,
      snapshot.docNumber,
      snapshot.title,
      snapshot.category,
      snapshot.senderName,
      snapshot.senderOrg,
      snapshot.recipientName,
      snapshot.recipientOrg,
      snapshot.recipientEmail,
      snapshot.ccLine,
      snapshot.bodyHtml,
      snapshot.securityLevel,
      snapshot.status,
      JSON.stringify(snapshot.design),
      snapshot.savedBy,
      snapshot.savedAt,
      snapshot.changeSummary,
      JSON.stringify(snapshot.tags ?? []),
      ...languageColumnValues(snapshot)
    )
    .run();
}

async function loadDocumentWithVersions(db: D1Database, docId: string): Promise<OfficialDocument | null> {
  const row = await db.prepare('SELECT * FROM official_documents WHERE id = ?').bind(docId).first();
  if (!row) return null;
  const verRes = await db
    .prepare('SELECT * FROM document_versions WHERE document_id = ? ORDER BY version_number DESC LIMIT 50')
    .bind(docId)
    .all();
  return rowToDocument(row, verRes.results.map(rowToVersion));
}

async function loadAllDocumentsScoped(db: D1Database, user: AuthUser): Promise<OfficialDocument[]> {
  const [docsRes, versRes] = await Promise.all([
    db.prepare('SELECT * FROM official_documents ORDER BY updated_at DESC').all(),
    db.prepare('SELECT * FROM document_versions ORDER BY version_number DESC').all(),
  ]);
  const versionsByDoc = new Map<string, DocumentVersion[]>();
  for (const r of versRes.results) {
    const docId = String(r.document_id);
    const list = versionsByDoc.get(docId) || [];
    if (list.length < 50) {
      list.push(rowToVersion(r));
      versionsByDoc.set(docId, list);
    }
  }
  return docsRes.results
    .map((r) => rowToDocument(r, versionsByDoc.get(String(r.id)) || []))
    .filter((doc) => canAccessDocument(doc, user));
}

function scheduleEventsCte(
  user: AuthUser,
  range?: ScheduleRange,
  eventId?: string
): { sql: string; bindings: unknown[] } {
  const conditions = ['1 = 1'];
  const bindings: unknown[] = [];
  if (range) {
    conditions.push(
      `((e.is_all_day = 0 AND e.start_at <= ? AND e.end_at >= ?)
        OR (e.is_all_day = 1 AND e.start_at <= ? AND e.end_at >= ?))`
    );
    bindings.push(range.toInstant, range.fromInstant, range.toDate, range.fromDate);
  }
  if (eventId) {
    conditions.push('e.id = ?');
    bindings.push(eventId);
  }
  if (user.role !== 'admin') {
    conditions.push(
      `(e.scope = 'org' OR EXISTS (
        SELECT 1
        FROM schedule_event_groups AS eg
        JOIN group_memberships AS gm ON gm.group_code = eg.group_id
        WHERE eg.event_id = e.id AND gm.member_id = ?
      ))`
    );
    bindings.push(user.id);
  }
  return {
    sql: `WITH visible_events AS (
      SELECT e.* FROM schedule_events AS e WHERE ${conditions.join(' AND ')}
    )`,
    bindings,
  };
}

async function loadScheduleEvents(
  db: D1Database,
  user: AuthUser,
  range?: ScheduleRange,
  eventId?: string
): Promise<ScheduleEvent[]> {
  const query = scheduleEventsCte(user, range, eventId);
  const [eventResult, groupResult, documentResult] = await Promise.all([
    db.prepare(`${query.sql} SELECT * FROM visible_events ORDER BY start_at, end_at, title`)
      .bind(...query.bindings)
      .all<Record<string, unknown>>(),
    db.prepare(`${query.sql}
      SELECT eg.event_id, eg.group_id
      FROM schedule_event_groups AS eg
      JOIN visible_events AS e ON e.id = eg.event_id
      ORDER BY eg.group_id`)
      .bind(...query.bindings)
      .all<{ event_id: string; group_id: string }>(),
    db.prepare(`${query.sql}
      SELECT ed.event_id, d.*
      FROM schedule_event_documents AS ed
      JOIN visible_events AS e ON e.id = ed.event_id
      JOIN official_documents AS d ON d.id = ed.document_id`)
      .bind(...query.bindings)
      .all<Record<string, unknown>>(),
  ]);
  if (eventResult.results.length === 0) return [];

  const groupIdsByEvent = new Map<string, string[]>();
  for (const row of groupResult.results) {
    const groups = groupIdsByEvent.get(row.event_id) ?? [];
    groups.push(row.group_id);
    groupIdsByEvent.set(row.event_id, groups);
  }

  const documentsByEvent = new Map<string, ScheduleDocumentReference[]>();
  for (const row of documentResult.results) {
    const document = rowToDocument(row);
    if (!canAccessDocument(document, user)) continue;
    const references = documentsByEvent.get(String(row.event_id)) ?? [];
    references.push({
      id: document.id,
      docNumber: document.docNumber,
      title: document.title,
      status: document.status,
      branchCode: document.branchCode,
    });
    documentsByEvent.set(String(row.event_id), references);
  }

  return eventResult.results.map((row) => {
    const id = String(row.id);
    return {
      id,
      title: String(row.title),
      description: String(row.description ?? ''),
      isAllDay: Number(row.is_all_day) === 1,
      startAt: String(row.start_at),
      endAt: String(row.end_at),
      timezone: String(row.timezone),
      scope: String(row.scope) as ScheduleEventScope,
      groupIds: groupIdsByEvent.get(id) ?? [],
      documents: documentsByEvent.get(id) ?? [],
      createdBy: String(row.created_by),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  });
}

async function loadScopedAuditLogs(db: D1Database, user: AuthUser): Promise<PrivacyAuditEntry[]> {
  const res =
    user.role === 'admin'
      ? await db.prepare('SELECT * FROM privacy_audit_logs ORDER BY timestamp DESC LIMIT 100').all()
      : await db
          .prepare('SELECT * FROM privacy_audit_logs WHERE actor_login_id = ? ORDER BY timestamp DESC LIMIT 50')
          .bind(user.loginId)
          .all();
  return res.results.map(rowToAudit);
}

export async function onRequest(context: { request: Request; env: CloudflareEnv }): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const adminLoginId = (env.ADMIN_LOGIN_ID || 'kcn-admin').trim();

  // Public health check
  if (path === '/api/health' && method === 'GET') {
    return json({
      ok: true,
      runtime: 'cloudflare-pages-d1-r2',
      cookies: false,
      bindings: { d1: Boolean(env.DB), r2: Boolean(env.R2_DOCS) },
      sessionSecretConfigured: Boolean(env.SESSION_SECRET?.trim()),
    });
  }

  if (!env.DB) {
    return json(
      { error: 'Cloudflare D1 binding (DB) is not configured. Provision D1 and bind it in wrangler.toml.' },
      503
    );
  }
  const db = env.DB;
  const secret = env.SESSION_SECRET?.trim();
  if (!secret) {
    return json({ error: 'SESSION_SECRET is not configured for this deployment.' }, 503);
  }

  // Auth status
  if (path === '/api/auth/status' && method === 'GET') {
    const existing = await db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .bind('admin_password_hash')
      .first<{ value: string }>();
    return json({
      initialized: Boolean(env.ADMIN_PASSCODE?.trim() || existing?.value),
      adminLoginId,
      runtime: 'cloudflare-pages-d1-r2',
    });
  }

  // One-time admin bootstrap when ADMIN_PASSCODE env is not configured
  if (path === '/api/auth/bootstrap' && method === 'POST') {
    if (isRateLimited(`bootstrap:${getClientIp(request)}`, 10, 5 * 60 * 1000)) {
      return json({ error: 'Too many attempts. Please try again shortly.' }, 429);
    }
    if (env.ADMIN_PASSCODE?.trim()) {
      return json({ error: 'Admin credential is already configured via environment secret.' }, 409);
    }
    const existing = await db
      .prepare('SELECT value FROM system_config WHERE key = ?')
      .bind('admin_password_hash')
      .first<{ value: string }>();
    if (existing?.value) {
      return json({ error: 'Administrator already initialized.' }, 409);
    }
    const setupSecret = env.ADMIN_BOOTSTRAP_SECRET?.trim();
    if (!setupSecret) {
      return json({ error: 'Administrator setup is disabled until ADMIN_BOOTSTRAP_SECRET is configured.' }, 503);
    }
    const body = (await request.json().catch(() => ({}))) as { password?: string; setupSecret?: string };
    if (typeof body.setupSecret !== 'string' || !timingSafeEqualStr(body.setupSecret, setupSecret)) {
      return json({ error: 'Invalid administrator setup secret.' }, 403);
    }
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) {
      return json({ error: 'Password must be between 8 and 128 characters.' }, 400);
    }
    const hash = await hashPasswordPbkdf2(password);
    await db
      .prepare('INSERT INTO system_config (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('admin_password_hash', hash, new Date().toISOString())
      .run();
    await ensureDefaultTemplatesSeeded(db);

    const user: AuthUser = {
      id: 'admin-root',
      loginId: adminLoginId,
      fullName: '한국센터 중앙관리자',
      role: 'admin',
      branchCode: 'HQ',
      branchName: '서울 본부',
    };
    const token = await signToken({
      ...user,
      sessionVersion: await loadAdminSessionVersion(db),
      exp: Date.now() + 1000 * 60 * 60 * 12,
    }, secret);
    return json({ token, user });
  }

  // Sign in (Admin or Admin-Issued Member)
  if (path === '/api/auth/login' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as { loginId?: string; password?: string };
    const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length > 128) {
      return json({ error: 'Invalid credentials.' }, 400);
    }
    if (isRateLimited(`login:${getClientIp(request)}:${loginId.toLowerCase()}`, 15, 5 * 60 * 1000)) {
      return json({ error: 'Too many sign-in attempts. Please wait a few minutes.' }, 429);
    }
    if (!loginId || !password) return json({ error: 'Missing credentials.' }, 400);

    if (loginId === adminLoginId) {
      let valid = false;
      const configuredPasscode = env.ADMIN_PASSCODE?.trim();
      if (configuredPasscode) {
        valid = timingSafeEqualStr(password, configuredPasscode);
      } else {
        const stored = await db
          .prepare('SELECT value FROM system_config WHERE key = ?')
          .bind('admin_password_hash')
          .first<{ value: string }>();
        if (stored?.value) valid = await verifyPasswordPbkdf2(password, stored.value);
      }
      if (!valid) return json({ error: 'Invalid credentials.' }, 401);
      const user: AuthUser = {
        id: 'admin-root',
        loginId: adminLoginId,
        fullName: '한국센터 중앙관리자',
        role: 'admin',
        branchCode: 'HQ',
        branchName: '서울 본부',
        passwordManagedByEnv: Boolean(configuredPasscode),
      };
      const token = await signToken({
        ...user,
        sessionVersion: await loadAdminSessionVersion(db),
        exp: Date.now() + 1000 * 60 * 60 * 12,
      }, secret);
      return json({ token, user });
    }

    const row = await db
      .prepare('SELECT * FROM members WHERE login_id = ? AND status = ?')
      .bind(loginId, 'active')
      .first<Record<string, unknown>>();
    const storedHash = typeof row?.password_hash === 'string' ? row.password_hash : '';
    if (!row || !storedHash || !(await verifyPasswordPbkdf2(password, storedHash))) {
      return json({ error: 'Invalid credentials.' }, 401);
    }
    const member = rowToMember(row);
    const user: AuthUser = {
      id: member.id,
      loginId: member.loginId,
      fullName: member.fullName,
      role: member.role,
      branchCode: member.branchCode,
      branchName: member.branchName,
      mustChangePassword: Boolean(row.must_change_password),
    };
    const token = await signToken({
      ...user,
      sessionVersion: Number(row.auth_version ?? 0),
      mustChangePassword: Boolean(row.must_change_password),
      exp: Date.now() + 1000 * 60 * 60 * 12,
    }, secret);
    return json({ token, user });
  }

  // Request password reset (Public — strictly non-enumerating, stores SHA-256 hash only)
  if (path === '/api/auth/forgot-password' && method === 'POST') {
    const clientIp = getClientIp(request);
    const body = (await request.json().catch(() => ({}))) as { loginId?: string; email?: string };
    const loginId = typeof body.loginId === 'string' ? body.loginId.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (
      isRateLimited(`forgot-ip:${clientIp}`, 10, 15 * 60 * 1000) ||
      isRateLimited(`forgot-acct:${clientIp}:${loginId.toLowerCase()}`, 5, 15 * 60 * 1000)
    ) {
      return json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, 429);
    }

    if (!loginId || loginId.length > 64 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      return json({ error: '유효한 로그인 아이디와 등록된 이메일 주소를 입력해 주세요.' }, 400);
    }

    await ensurePasswordResetTable(db);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    await db
      .prepare('DELETE FROM password_reset_tokens WHERE expires_at <= ? OR used_at IS NOT NULL')
      .bind(nowIso)
      .run();

    const row = await db
      .prepare("SELECT * FROM members WHERE LOWER(login_id) = ? AND LOWER(email) = ? AND status = ? AND password_hash != ''")
      .bind(loginId.toLowerCase(), email, 'active')
      .first<Record<string, unknown>>();

    if (row) {
      const member = rowToMember(row);
      await db.prepare('DELETE FROM password_reset_tokens WHERE member_id = ?').bind(member.id).run();

      const rawToken = randomBase64Url(24);
      const tokenHash = await sha256Hex(rawToken);
      const expiresAt = new Date(nowMs + PASSWORD_RESET_TTL_MINUTES * 60 * 1000).toISOString();

      await db
        .prepare(
          'INSERT INTO password_reset_tokens (token_hash, member_id, login_id, expires_at, created_at, used_at) VALUES (?, ?, ?, ?, ?, NULL)'
        )
        .bind(tokenHash, member.id, member.loginId, expiresAt, nowIso)
        .run();

      await insertAudit(db, {
        actorLoginId: member.loginId,
        action: 'password_reset_requested',
        targetId: member.id,
        detail: `Password reset requested for ${member.loginId}`,
        jurisdiction: member.jurisdiction,
      });

      const resendApiKey = env.RESEND_API_KEY?.trim();
      if (resendApiKey) {
        const mailFrom = env.MAIL_FROM?.trim() || 'KCN Secretariat <official@koreancenter.net>';
        const appOrigin = resolveSafeAppOrigin(env.APP_URL);
        const resetUrl = `${appOrigin}/#/reset-password/${encodeURIComponent(rawToken)}`;
        const html = buildPasswordResetEmailHtml({
          fullName: member.fullName,
          loginId: member.loginId,
          resetUrl,
          resetToken: rawToken,
          expiresMinutes: PASSWORD_RESET_TTL_MINUTES,
        });
        try {
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: mailFrom,
              to: [member.email],
              subject: '[KCN Portal] 비밀번호 재설정 안내 / Password Reset',
              html,
            }),
          });
        } catch {
          // Do not expose mail transport details or account existence
        }
      }
    }

    return json({ ok: true, expiresInMinutes: PASSWORD_RESET_TTL_MINUTES });
  }

  // Complete password reset using single-use token (Public)
  if (path === '/api/auth/reset-password' && method === 'POST') {
    const clientIp = getClientIp(request);
    if (isRateLimited(`reset-pw:${clientIp}`, 10, 15 * 60 * 1000)) {
      return json({ error: '시도 횟수가 초과되었습니다. 잠시 후 다시 시도해 주세요.' }, 429);
    }

    const body = (await request.json().catch(() => ({}))) as { token?: string; newPassword?: string };
    const token = typeof body.token === 'string' ? body.token.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!token || !/^[A-Za-z0-9_-]{16,128}$/.test(token)) {
      return json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' }, 400);
    }

    const validation = validateNewPassword(newPassword);
    if (!validation.ok) {
      return json(
        {
          error:
            validation.code === 'max_length'
              ? '비밀번호는 최대 128자까지 설정할 수 있습니다.'
              : '비밀번호는 8자 이상이어야 합니다.',
        },
        400
      );
    }

    await ensurePasswordResetTable(db);
    const tokenHash = await sha256Hex(token);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const record = await db
      .prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?')
      .bind(tokenHash)
      .first<Record<string, unknown>>();

    if (
      !record ||
      record.used_at ||
      new Date(String(record.expires_at)).getTime() <= nowMs
    ) {
      return json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' }, 400);
    }

    const memberRow = await db
      .prepare('SELECT * FROM members WHERE id = ? AND status = ?')
      .bind(String(record.member_id), 'active')
      .first<Record<string, unknown>>();

    if (!memberRow) {
      await db.prepare('DELETE FROM password_reset_tokens WHERE token_hash = ?').bind(tokenHash).run();
      return json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' }, 400);
    }

    const member = rowToMember(memberRow);
    const passwordHash = await hashPasswordPbkdf2(newPassword);

    const resetResults = await db.batch([
      db
        .prepare(
          `UPDATE members
           SET password_hash = ?, must_change_password = 0,
               auth_version = auth_version + 1, updated_at = ?
           WHERE id = ? AND status = 'active'
             AND EXISTS (
               SELECT 1 FROM password_reset_tokens
               WHERE token_hash = ? AND member_id = ?
                 AND used_at IS NULL AND expires_at > ?
             )`
        )
        .bind(passwordHash, nowIso, member.id, tokenHash, member.id, nowIso),
      db.prepare('DELETE FROM password_reset_tokens WHERE token_hash = ?').bind(tokenHash),
    ]);

    if (Number(resetResults[0]?.meta?.changes ?? 0) !== 1) {
      return json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' }, 400);
    }

    await insertAudit(db, {
      actorLoginId: member.loginId,
      action: 'password_reset_completed',
      targetId: member.id,
      detail: `Password reset completed via recovery token for ${member.loginId}`,
      jurisdiction: member.jurisdiction,
    });

    return json({ ok: true, loginId: member.loginId });
  }

  // Public Secure Share Link Viewer
  const shareMatch = /^\/api\/share\/([A-Za-z0-9_-]+)\/access$/.exec(path);
  if (shareMatch && method === 'POST') {
    const token = shareMatch[1];
    if (isRateLimited(`share:${getClientIp(request)}:${token.slice(0, 24)}`, 20, 5 * 60 * 1000)) {
      return json({ error: 'Too many passcode attempts. Please wait a few minutes.' }, 429);
    }
    const record = await db
      .prepare('SELECT * FROM share_links WHERE token = ?')
      .bind(token)
      .first<Record<string, unknown>>();
    if (!record) return json({ error: 'Invalid or revoked share link.' }, 404);
    const expiresAt = String(record.expires_at);
    if (new Date(expiresAt).getTime() < Date.now()) {
      return json({ error: 'Share link has expired.' }, 410);
    }
    const passcodeHash = typeof record.passcode_hash === 'string' ? record.passcode_hash : '';
    if (passcodeHash) {
      const body = (await request.json().catch(() => ({}))) as { passcode?: string };
      const passcode = typeof body.passcode === 'string' ? body.passcode : '';
      if (!passcode) {
        return json({ requiresPasscode: true, token, expiresAt }, 200);
      }
      if (passcode.length > 128 || !(await verifyPasswordPbkdf2(passcode, passcodeHash))) {
        return json({ requiresPasscode: true, error: 'Incorrect passcode.' }, 401);
      }
    }
    const doc = await loadDocumentWithVersions(db, String(record.document_id));
    if (!doc) return json({ error: 'Document no longer exists.' }, 404);
    await db
      .prepare('UPDATE share_links SET views_count = views_count + 1 WHERE token = ?')
      .bind(token)
      .run();

    if (extractVerificationToken(doc.dispatches, doc.verificationToken) === token) {
      return json({
        token,
        verificationOnly: true,
        docNumber: doc.docNumber,
        status: doc.status,
        issuedAt: doc.issuedAt,
        expiresAt,
      });
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    return json({
      token,
      docNumber: doc.docNumber,
      title: doc.title,
      ...getDocumentLanguages(doc),
      senderName: doc.senderName,
      senderOrg: doc.senderOrg,
      recipientName: doc.recipientName,
      recipientOrg: doc.recipientOrg,
      ccLine: doc.ccLine,
      issuedAt: doc.issuedAt || doc.updatedAt,
      status: doc.status,
      verificationToken: extractVerificationToken(doc.dispatches, doc.verificationToken) || token,
      officialPdfKey: pdfArchive.officialPdfKey,
      officialPdfSha256: pdfArchive.officialPdfSha256,
      hasArchivedPdf: Boolean(pdfArchive.officialPdfKey),
      securityLevel: doc.securityLevel,
      bodyHtml: doc.bodyHtml,
      design: doc.design,
      approvalSteps: doc.approvalSteps,
      disableDownload: Boolean(record.disable_download),
      expiresAt,
    });
  }

  // Public Secure Share Link Archived PDF Download (enforces expiry, passcode, and disableDownload)
  const sharePdfMatch = /^\/api\/share\/([A-Za-z0-9_-]+)\/pdf$/.exec(path);
  if (sharePdfMatch && method === 'POST') {
    const token = sharePdfMatch[1];
    if (isRateLimited(`share-pdf:${getClientIp(request)}:${token.slice(0, 24)}`, 20, 5 * 60 * 1000)) {
      return json({ error: 'Too many download attempts. Please wait a few minutes.' }, 429);
    }
    const record = await db
      .prepare('SELECT * FROM share_links WHERE token = ?')
      .bind(token)
      .first<Record<string, unknown>>();
    if (!record) return json({ error: 'Invalid or revoked share link.' }, 404);
    if (new Date(String(record.expires_at)).getTime() < Date.now()) {
      return json({ error: 'Share link has expired.' }, 410);
    }
    if (Boolean(record.disable_download)) {
      return json({ error: 'PDF download is disabled for this controlled share link.' }, 403);
    }
    const passcodeHash = typeof record.passcode_hash === 'string' ? record.passcode_hash : '';
    if (passcodeHash) {
      const body = (await request.json().catch(() => ({}))) as { passcode?: string };
      const passcode = typeof body.passcode === 'string' ? body.passcode : '';
      if (!passcode || passcode.length > 128 || !(await verifyPasswordPbkdf2(passcode, passcodeHash))) {
        return json({ error: 'Valid passcode required.' }, 401);
      }
    }
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const doc = await loadDocumentWithVersions(db, String(record.document_id));
    if (!doc) return json({ error: 'Document no longer exists.' }, 404);
    if (extractVerificationToken(doc.dispatches, doc.verificationToken) === token) {
      return json({ error: 'Verification links do not permit PDF downloads.' }, 403);
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    if (!pdfArchive.officialPdfKey) {
      return json({ error: 'Archived official PDF not found for this document.' }, 404);
    }
    const obj = await env.R2_DOCS.get(pdfArchive.officialPdfKey);
    if (!obj) {
      return json({ error: 'Archived official PDF object is unavailable in R2.' }, 404);
    }
    const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  // --- Protected routes below require Authorization: Bearer ---
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = bearer ? await verifyToken(bearer, secret) : null;
  if (!user) {
    return json({ error: 'Authentication required.' }, 401);
  }
  if (user.id === 'admin-root') {
    if (user.sessionVersion !== (await loadAdminSessionVersion(db))) {
      return json({ error: 'Authentication required.' }, 401);
    }
  } else {
    const currentAccount = await db
      .prepare('SELECT login_id, role, status, auth_version, must_change_password FROM members WHERE id = ?')
      .bind(user.id)
      .first<{
        login_id: string;
        role: MemberRole;
        status: MemberStatus;
        auth_version: number;
        must_change_password: number;
      }>();
    if (
      !currentAccount ||
      currentAccount.status !== 'active' ||
      currentAccount.login_id !== user.loginId ||
      currentAccount.role !== user.role ||
      Number(currentAccount.auth_version ?? 0) !== user.sessionVersion ||
      Boolean(currentAccount.must_change_password) !== Boolean(user.mustChangePassword)
    ) {
      return json({ error: 'Authentication required.' }, 401);
    }
    if (
      user.mustChangePassword &&
      path !== '/api/auth/change-password' &&
      path !== '/api/auth/session'
    ) {
      return json({ error: 'You must change your temporary password before continuing.' }, 403);
    }
  }
  const isAdmin = user.role === 'admin';
  const membershipRows = isAdmin ? [] : (await db.prepare(
    'SELECT group_code, group_role, created_at FROM group_memberships WHERE member_id = ?'
  ).bind(user.id).all<{ group_code: string; group_role: GroupRole; created_at: string }>()).results;
  const groupRoles: GroupRoles = new Map(membershipRows.map((row) => [row.group_code, row.group_role]));

  if (path === '/api/auth/session' && method === 'GET') {
    const { sessionVersion: _sessionVersion, ...authUser } = user;
    return json({ user: authUser });
  }

  // Change own password (Authenticated — verifies current password)
  if (path === '/api/auth/change-password' && method === 'POST') {
    if (isRateLimited(`change-pw:${getClientIp(request)}:${user.loginId.toLowerCase()}`, 10, 5 * 60 * 1000)) {
      return json({ error: '비밀번호 변경 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, 429);
    }
    const body = (await request.json().catch(() => ({}))) as {
      currentPassword?: string;
      newPassword?: string;
    };
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!currentPassword) {
      return json({ error: '현재 비밀번호를 입력해 주세요.' }, 400);
    }

    const validation = validateNewPassword(newPassword, currentPassword);
    if (!validation.ok) {
      const msg =
        validation.code === 'same_as_current'
          ? '새 비밀번호는 현재 비밀번호와 달라야 합니다.'
          : validation.code === 'max_length'
          ? '비밀번호는 최대 128자까지 설정할 수 있습니다.'
          : '비밀번호는 8자 이상이어야 합니다.';
      return json({ error: msg }, 400);
    }

    const nowIso = new Date().toISOString();

    if (user.id === 'admin-root') {
      if (env.ADMIN_PASSCODE?.trim()) {
        return json(
          {
            error:
              '관리자 비밀번호는 서버 환경 변수(ADMIN_PASSCODE)로 관리되고 있어 포털에서 변경할 수 없습니다.',
          },
          409
        );
      }
      const stored = await db
        .prepare('SELECT value FROM system_config WHERE key = ?')
        .bind('admin_password_hash')
        .first<{ value: string }>();
      if (!stored?.value || !(await verifyPasswordPbkdf2(currentPassword, stored.value))) {
        return json({ error: '현재 비밀번호가 올바르지 않습니다.' }, 401);
      }
      const nextHash = await hashPasswordPbkdf2(newPassword);
      await db
        .prepare(
          "INSERT INTO system_config (key, value, updated_at) VALUES ('admin_password_hash', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
        )
        .bind(nextHash, nowIso)
        .run();
      const nextSessionVersion = user.sessionVersion + 1;
      await db
        .prepare(
          "INSERT INTO system_config (key, value, updated_at) VALUES ('admin_session_version', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
        )
        .bind(String(nextSessionVersion), nowIso)
        .run();
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'password_changed',
        targetId: user.id,
        detail: `Administrator ${user.loginId} changed account password`,
        jurisdiction: 'GLOBAL',
      });
      const refreshedUser: AuthUser = { ...user, passwordManagedByEnv: false };
      const token = await signToken({
        ...refreshedUser,
        sessionVersion: nextSessionVersion,
        exp: Date.now() + 1000 * 60 * 60 * 12,
      }, secret);
      return json({ ok: true, token });
    }

    const row = await db
      .prepare('SELECT * FROM members WHERE id = ? AND status = ?')
      .bind(user.id, 'active')
      .first<Record<string, unknown>>();
    const storedHash = typeof row?.password_hash === 'string' ? row.password_hash : '';
    if (!row || !storedHash) {
      return json({ error: '활성 회원 계정을 찾을 수 없습니다.' }, 404);
    }
    if (!(await verifyPasswordPbkdf2(currentPassword, storedHash))) {
      return json({ error: '현재 비밀번호가 올바르지 않습니다.' }, 401);
    }

    const member = rowToMember(row);
    const nextHash = await hashPasswordPbkdf2(newPassword);
    await db
      .prepare('UPDATE members SET password_hash = ?, must_change_password = 0, auth_version = auth_version + 1, updated_at = ? WHERE id = ?')
      .bind(nextHash, nowIso, member.id)
      .run();
    await ensurePasswordResetTable(db);
    await db.prepare('DELETE FROM password_reset_tokens WHERE member_id = ?').bind(member.id).run();
    await insertAudit(db, {
      actorLoginId: member.loginId,
      action: 'password_changed',
      targetId: member.id,
      detail: `Member ${member.loginId} changed account password`,
      jurisdiction: member.jurisdiction,
    });
    const token = await signToken({
      ...user,
      mustChangePassword: false,
      sessionVersion: user.sessionVersion + 1,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    }, secret);
    return json({ ok: true, token });
  }

  // Role-scoped D1 bootstrap snapshot (camelCase mapped)
  if (path === '/api/bootstrap' && method === 'GET') {
    await ensureDefaultTemplatesSeeded(db);
    const groups = await loadMemberGroups(db);
    const designGroupCodes = isAdmin
      ? groups.map((group) => group.code)
      : [...groupRoles]
          .filter(([, role]) => role === 'group_admin' || role === 'author')
          .map(([groupCode]) => groupCode);
    const [visibleMembers, docs, tplRes, designBundle, auditLogs, notifications, announcements] = await Promise.all([
      loadVisibleMembers(db, user),
      loadAllDocumentsScoped(db, user),
      db.prepare('SELECT * FROM document_templates ORDER BY created_at DESC').all(),
      loadBootstrapDesignLibraries(db, designGroupCodes),
      loadScopedAuditLogs(db, user),
      loadUserNotifications(db, user.id),
      loadAnnouncements(db, user),
    ]);
    const members = await maskVisibleMembers(db, user, visibleMembers);
    return json({
      groups,
      groupMemberships: membershipRows.map((row) => ({
        groupCode: row.group_code,
        memberId: user.id,
        groupRole: row.group_role,
        createdAt: row.created_at,
      })),
      members,
      documents: docs,
      templates: tplRes.results.map(rowToTemplate),
      designLibrary: designBundle.shared,
      designLibraries: designBundle.scoped,
      auditLogs,
      notifications,
      announcements,
    });
  }

  if (path === '/api/members' && method === 'GET') {
    const visibleMembers = await loadVisibleMembers(db, user);
    return json({ members: await maskVisibleMembers(db, user, visibleMembers) });
  }

  if (path === '/api/notifications' && method === 'GET') {
    return json({ notifications: await loadUserNotifications(db, user.id) });
  }

  const notificationReadMatch = /^\/api\/notifications\/([A-Za-z0-9_-]+)\/read$/.exec(path);
  if (notificationReadMatch && method === 'POST') {
    const result = await db
      .prepare('UPDATE user_notifications SET read_at = ? WHERE id = ? AND recipient_id = ? AND read_at IS NULL')
      .bind(new Date().toISOString(), notificationReadMatch[1], user.id)
      .run();
    if (!result.meta?.changes) return json({ error: 'Notification not found or already read.' }, 404);
    return json({ ok: true });
  }

  if (path === '/api/schedule' && method === 'GET') {
    const range = parseScheduleRange(url.searchParams.get('from'), url.searchParams.get('to'));
    if (!range) {
      return json({ error: 'Schedule range requires valid from and to dates or UTC timestamps.' }, 400);
    }
    return json({ events: await loadScheduleEvents(db, user, range) });
  }

  if (path === '/api/schedule' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Schedule event payload must be a JSON object.' }, 400);
    const validated = await validateScheduleEventInput(db, body, user, groupRoles);
    if (!validated.input) return json({ error: validated.error }, validated.status ?? 400);

    const input = validated.input;
    const now = new Date().toISOString();
    const id = `evt-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
    const statements = [
      db.prepare(
        `INSERT INTO schedule_events (
          id, title, description, is_all_day, start_at, end_at, timezone, scope,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        input.title,
        input.description || null,
        input.isAllDay ? 1 : 0,
        input.startAt,
        input.endAt,
        input.timezone,
        input.scope,
        user.loginId,
        now,
        now
      ),
      ...input.groupIds.map((groupId) =>
        db.prepare('INSERT INTO schedule_event_groups (event_id, group_id) VALUES (?, ?)')
          .bind(id, groupId)
      ),
      ...input.documentIds.map((documentId) =>
        db.prepare('INSERT INTO schedule_event_documents (event_id, document_id) VALUES (?, ?)')
          .bind(id, documentId)
      ),
    ];
    await db.batch(statements);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'schedule_event_created',
      targetId: id,
      detail: `Created ${input.scope} schedule event "${input.title}"`,
      jurisdiction: 'GLOBAL',
    });
    const event = (await loadScheduleEvents(db, user, undefined, id))[0];
    if (!event) return json({ error: 'Created schedule event could not be loaded.' }, 500);
    return json({ event }, 201);
  }

  const scheduleEventMatch = /^\/api\/schedule\/([A-Za-z0-9_-]+)$/.exec(path);
  if (scheduleEventMatch && method === 'PATCH') {
    const id = scheduleEventMatch[1];
    const existing = await db
      .prepare('SELECT * FROM schedule_events WHERE id = ?')
      .bind(id)
      .first<Record<string, unknown>>();
    if (!existing) return json({ error: 'Schedule event not found.' }, 404);
    const [existingGroups, existingDocuments] = await Promise.all([
      db.prepare('SELECT group_id FROM schedule_event_groups WHERE event_id = ?')
        .bind(id)
        .all<{ group_id: string }>(),
      db.prepare('SELECT document_id FROM schedule_event_documents WHERE event_id = ?')
        .bind(id)
        .all<{ document_id: string }>(),
    ]);
    const existingScope = existing.scope === 'group' ? 'group' : 'org';
    const existingGroupIds = existingGroups.results.map((row) => row.group_id);
    if (!canManageScheduleEvent(user, groupRoles, {
      createdBy: String(existing.created_by),
      scope: existingScope,
      groupIds: existingGroupIds,
    })) {
      return json({ error: 'You do not have permission to manage this schedule event.' }, 403);
    }

    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Schedule event patch must be a JSON object.' }, 400);
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    const nextScope = has('scope') ? body.scope : existingScope;
    const mergedBody: Record<string, unknown> = {
      title: has('title') ? body.title : existing.title,
      description: has('description') ? body.description : existing.description,
      isAllDay: has('isAllDay') ? body.isAllDay : Number(existing.is_all_day) === 1,
      startAt: has('startAt') ? body.startAt : existing.start_at,
      endAt: has('endAt') ? body.endAt : existing.end_at,
      timezone: has('timezone') ? body.timezone : existing.timezone,
      scope: nextScope,
      groupIds: has('groupIds')
        ? body.groupIds
        : nextScope === 'org'
          ? []
          : existingGroupIds,
      documentIds: has('documentIds')
        ? body.documentIds
        : existingDocuments.results.map((row) => row.document_id),
    };
    const validated = await validateScheduleEventInput(
      db,
      mergedBody,
      user,
      groupRoles,
      has('documentIds')
    );
    if (!validated.input) return json({ error: validated.error }, validated.status ?? 400);

    const input = validated.input;
    const updatedAt = new Date().toISOString();
    const statements = [
      db.prepare(
        `UPDATE schedule_events
         SET title = ?, description = ?, is_all_day = ?, start_at = ?, end_at = ?,
             timezone = ?, scope = ?, updated_at = ?
         WHERE id = ?`
      ).bind(
        input.title,
        input.description || null,
        input.isAllDay ? 1 : 0,
        input.startAt,
        input.endAt,
        input.timezone,
        input.scope,
        updatedAt,
        id
      ),
      db.prepare('DELETE FROM schedule_event_groups WHERE event_id = ?').bind(id),
      db.prepare('DELETE FROM schedule_event_documents WHERE event_id = ?').bind(id),
      ...input.groupIds.map((groupId) =>
        db.prepare('INSERT INTO schedule_event_groups (event_id, group_id) VALUES (?, ?)')
          .bind(id, groupId)
      ),
      ...input.documentIds.map((documentId) =>
        db.prepare('INSERT INTO schedule_event_documents (event_id, document_id) VALUES (?, ?)')
          .bind(id, documentId)
      ),
    ];
    await db.batch(statements);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'schedule_event_updated',
      targetId: id,
      detail: `Updated ${input.scope} schedule event "${input.title}"`,
      jurisdiction: 'GLOBAL',
    });
    const event = (await loadScheduleEvents(db, user, undefined, id))[0];
    if (!event) return json({ error: 'Updated schedule event could not be loaded.' }, 500);
    return json({ event });
  }

  if (scheduleEventMatch && method === 'DELETE') {
    const id = scheduleEventMatch[1];
    const existing = await db
      .prepare('SELECT id, title, scope, created_by FROM schedule_events WHERE id = ?')
      .bind(id)
      .first<{ id: string; title: string; scope: string; created_by: string }>();
    if (!existing) return json({ error: 'Schedule event not found.' }, 404);
    const groupResult = await db
      .prepare('SELECT group_id FROM schedule_event_groups WHERE event_id = ?')
      .bind(id)
      .all<{ group_id: string }>();
    if (!canManageScheduleEvent(user, groupRoles, {
      createdBy: existing.created_by,
      scope: existing.scope === 'group' ? 'group' : 'org',
      groupIds: groupResult.results.map((row) => row.group_id),
    })) {
      return json({ error: 'You do not have permission to delete this schedule event.' }, 403);
    }
    await db.batch([
      db.prepare('DELETE FROM schedule_event_groups WHERE event_id = ?').bind(id),
      db.prepare('DELETE FROM schedule_event_documents WHERE event_id = ?').bind(id),
      db.prepare('DELETE FROM schedule_events WHERE id = ?').bind(id),
    ]);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'schedule_event_deleted',
      targetId: id,
      detail: `Deleted ${existing.scope} schedule event "${existing.title}"`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  // ==================== Finance Management ====================
  const canManageFinanceScope = (groupCode: string | null): boolean => {
    if (user.role === 'admin') return true;
    if (!groupCode) return false;
    return groupRoles.get(groupCode) === 'group_admin';
  };

  const canViewFinanceScope = (groupCode: string | null): boolean => {
    if (user.role === 'admin') return true;
    if (!groupCode) return true;
    return groupRoles.has(groupCode) || user.branchCode === groupCode;
  };

  const mapFinanceAccountRow = (row: Record<string, unknown>): FinanceAccount => ({
    id: String(row.id),
    groupCode: row.group_code ? String(row.group_code) : null,
    name: String(row.name),
    accountType: row.account_type === 'cash' ? 'cash' : 'bank',
    currency: isCurrencyCode(row.currency) ? row.currency : 'KRW',
    openingBalance: Number(row.opening_balance) || 0,
    isActive: Number(row.is_active) !== 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

  const mapFinanceTxRow = (row: Record<string, unknown>): FinanceTransaction => ({
    id: String(row.id),
    groupCode: row.group_code ? String(row.group_code) : null,
    accountId: String(row.account_id),
    transactionDate: String(row.transaction_date),
    category: String(row.category),
    description: String(row.description || ''),
    incomeAmount: Number(row.income_amount) || 0,
    expenseAmount: Number(row.expense_amount) || 0,
    currency: isCurrencyCode(row.currency) ? row.currency : 'KRW',
    referenceInvoiceId: row.reference_invoice_id ? String(row.reference_invoice_id) : null,
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

  if (path === '/api/finance/ledger' && method === 'GET') {
    const [accRes, txRes] = await Promise.all([
      db.prepare('SELECT * FROM finance_accounts ORDER BY currency ASC, account_type ASC, name ASC').all<Record<string, unknown>>(),
      db.prepare('SELECT * FROM finance_transactions ORDER BY transaction_date ASC, created_at ASC, id ASC').all<Record<string, unknown>>(),
    ]);
    const accounts = accRes.results.map(mapFinanceAccountRow).filter((a) => canViewFinanceScope(a.groupCode));
    const allowedAccountIds = new Set(accounts.map((a) => a.id));
    const transactions = txRes.results
      .map(mapFinanceTxRow)
      .filter((tx) => allowedAccountIds.has(tx.accountId) && canViewFinanceScope(tx.groupCode));
    return json({ accounts, transactions });
  }

  if (path === '/api/finance/accounts' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Finance account payload must be a JSON object.' }, 400);
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const accountType = body.accountType;
    const currency = body.currency;
    const rawGroupCode = typeof body.groupCode === 'string' && body.groupCode.trim() ? body.groupCode.trim() : null;
    if (!name) return json({ error: 'Account name is required.' }, 400);
    if (!isFinanceAccountType(accountType)) return json({ error: 'Account type must be bank or cash.' }, 400);
    if (!isCurrencyCode(currency)) return json({ error: 'Currency must be USD, KRW, or IDR.' }, 400);
    if (!canManageFinanceScope(rawGroupCode)) {
      return json({ error: 'Administrator or group administrator privileges required.' }, 403);
    }
    const openingBalance = normalizeCurrencyAmount(Number(body.openingBalance ?? 0), currency);
    if (!Number.isFinite(openingBalance)) return json({ error: 'Invalid opening balance.' }, 400);

    const now = new Date().toISOString();
    const id = `acc-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    await db
      .prepare(
        `INSERT INTO finance_accounts (id, group_code, name, account_type, currency, opening_balance, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      )
      .bind(id, rawGroupCode, name, accountType, currency, openingBalance, now, now)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_created',
      targetId: id,
      detail: `Created ${currency} ${accountType} account "${name}"`,
      jurisdiction: 'GLOBAL',
    });
    const row = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ account: mapFinanceAccountRow(row!) }, 201);
  }

  const financeAccountMatch = /^\/api\/finance\/accounts\/([A-Za-z0-9_-]+)$/.exec(path);
  if (financeAccountMatch && method === 'PATCH') {
    const id = financeAccountMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Finance account not found.' }, 404);
    const existing = mapFinanceAccountRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to update this account.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Finance account patch must be a JSON object.' }, 400);
    const nextName = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name;
    const nextType = body.accountType !== undefined && isFinanceAccountType(body.accountType) ? body.accountType : existing.accountType;
    const nextOpening =
      body.openingBalance !== undefined
        ? normalizeCurrencyAmount(Number(body.openingBalance), existing.currency)
        : existing.openingBalance;
    const nextActive = typeof body.isActive === 'boolean' ? body.isActive : existing.isActive;
    const now = new Date().toISOString();

    await db
      .prepare(
        `UPDATE finance_accounts
         SET name = ?, account_type = ?, opening_balance = ?, is_active = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(nextName, nextType, nextOpening, nextActive ? 1 : 0, now, id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_updated',
      targetId: id,
      detail: `Updated ${existing.currency} account "${nextName}"`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ account: mapFinanceAccountRow(updatedRow!) });
  }

  if (financeAccountMatch && method === 'DELETE') {
    const id = financeAccountMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Finance account not found.' }, 404);
    const existing = mapFinanceAccountRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this account.' }, 403);
    }
    const txCount = await db
      .prepare('SELECT COUNT(*) AS cnt FROM finance_transactions WHERE account_id = ?')
      .bind(id)
      .first<{ cnt: number }>();
    if ((txCount?.cnt ?? 0) > 0) {
      return json({ error: 'Cannot delete an account that still has ledger transactions.' }, 409);
    }
    await db.prepare('DELETE FROM finance_accounts WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_account_deleted',
      targetId: id,
      detail: `Deleted ${existing.currency} account "${existing.name}"`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  if (path === '/api/finance/transactions' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Transaction payload must be a JSON object.' }, 400);
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const accountRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(accountId).first<Record<string, unknown>>();
    if (!accountRow) return json({ error: 'Selected account does not exist.' }, 400);
    const account = mapFinanceAccountRow(accountRow);
    if (!canManageFinanceScope(account.groupCode)) {
      return json({ error: 'You do not have permission to record transactions for this account.' }, 403);
    }
    const transactionDate = body.transactionDate;
    if (!isValidDateOnly(transactionDate)) return json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' }, 400);
    const category = typeof body.category === 'string' ? body.category.trim().slice(0, 60) : '';
    if (!category) return json({ error: 'Category is required.' }, 400);
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 300) : '';
    const incomeAmount = normalizeCurrencyAmount(Number(body.incomeAmount ?? 0), account.currency);
    const expenseAmount = normalizeCurrencyAmount(Number(body.expenseAmount ?? 0), account.currency);
    if (incomeAmount < 0 || expenseAmount < 0 || (incomeAmount === 0 && expenseAmount === 0)) {
      return json({ error: 'Enter a positive income or expense amount.' }, 400);
    }
    const referenceInvoiceId =
      typeof body.referenceInvoiceId === 'string' && body.referenceInvoiceId.trim()
        ? body.referenceInvoiceId.trim()
        : null;

    const now = new Date().toISOString();
    const id = `ftx-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
    await db
      .prepare(
        `INSERT INTO finance_transactions (
          id, group_code, account_id, transaction_date, category, description,
          income_amount, expense_amount, currency, reference_invoice_id,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        account.groupCode,
        account.id,
        transactionDate,
        category,
        description,
        incomeAmount,
        expenseAmount,
        account.currency,
        referenceInvoiceId,
        user.loginId,
        now,
        now
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_created',
      targetId: id,
      detail: `Recorded ${account.currency} ${category} (${transactionDate}) +${incomeAmount} / -${expenseAmount}`,
      jurisdiction: 'GLOBAL',
    });
    const row = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ transaction: mapFinanceTxRow(row!) }, 201);
  }

  const financeTxMatch = /^\/api\/finance\/transactions\/([A-Za-z0-9_-]+)$/.exec(path);
  if (financeTxMatch && method === 'PATCH') {
    const id = financeTxMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Transaction not found.' }, 404);
    const existing = mapFinanceTxRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to update this transaction.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Transaction patch must be a JSON object.' }, 400);
    const nextAccountId =
      typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : existing.accountId;
    const accountRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(nextAccountId).first<Record<string, unknown>>();
    if (!accountRow) return json({ error: 'Selected account does not exist.' }, 400);
    const account = mapFinanceAccountRow(accountRow);
    if (!canManageFinanceScope(account.groupCode)) {
      return json({ error: 'You do not have permission to move this transaction to the selected account.' }, 403);
    }
    const nextDate = body.transactionDate !== undefined ? body.transactionDate : existing.transactionDate;
    if (!isValidDateOnly(nextDate)) return json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' }, 400);
    const nextCategory =
      typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 60) : existing.category;
    const nextDescription =
      typeof body.description === 'string' ? body.description.trim().slice(0, 300) : existing.description;
    const nextIncome = normalizeCurrencyAmount(
      body.incomeAmount !== undefined ? Number(body.incomeAmount) : existing.incomeAmount,
      account.currency
    );
    const nextExpense = normalizeCurrencyAmount(
      body.expenseAmount !== undefined ? Number(body.expenseAmount) : existing.expenseAmount,
      account.currency
    );
    if (nextIncome < 0 || nextExpense < 0 || (nextIncome === 0 && nextExpense === 0)) {
      return json({ error: 'Enter a positive income or expense amount.' }, 400);
    }
    const now = new Date().toISOString();
    await db
      .prepare(
        `UPDATE finance_transactions
         SET group_code = ?, account_id = ?, transaction_date = ?, category = ?, description = ?,
             income_amount = ?, expense_amount = ?, currency = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        account.groupCode,
        account.id,
        nextDate,
        nextCategory,
        nextDescription,
        nextIncome,
        nextExpense,
        account.currency,
        now,
        id
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_updated',
      targetId: id,
      detail: `Updated ${account.currency} ${nextCategory} (${nextDate}) +${nextIncome} / -${nextExpense}`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ transaction: mapFinanceTxRow(updatedRow!) });
  }

  if (financeTxMatch && method === 'DELETE') {
    const id = financeTxMatch[1];
    const existingRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Transaction not found.' }, 404);
    const existing = mapFinanceTxRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this transaction.' }, 403);
    }
    await db.prepare('DELETE FROM finance_transactions WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'finance_transaction_deleted',
      targetId: id,
      detail: `Deleted ${existing.currency} ${existing.category} (${existing.transactionDate})`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  // ==================== Invoice Management ====================
  const mapInvoiceRow = (row: Record<string, unknown>): Invoice => ({
    id: String(row.id),
    invoiceNumber: String(row.invoice_number),
    groupCode: row.group_code ? String(row.group_code) : null,
    memberId: String(row.member_id),
    billTo: safeParseJson<InvoiceBillToSnapshot>(String(row.bill_to_snapshot_json || '{}'), {
      memberId: String(row.member_id),
      fullName: '',
      organization: '',
      title: '',
      email: '',
      phone: '',
      branchCode: '',
    }),
    currency: isCurrencyCode(row.currency) ? row.currency : 'KRW',
    issueDate: String(row.issue_date),
    dueDate: String(row.due_date),
    status: isInvoiceStatus(row.status) ? row.status : 'draft',
    lineItems: safeParseJson<InvoiceLineItem[]>(String(row.line_items_json || '[]'), []),
    subtotalAmount: Number(row.subtotal_amount) || 0,
    discountAmount: Number(row.discount_amount) || 0,
    taxRate: Number(row.tax_rate) || 0,
    taxAmount: Number(row.tax_amount) || 0,
    totalAmount: Number(row.total_amount) || 0,
    paymentInstructions: String(row.payment_instructions || ''),
    notes: String(row.notes || ''),
    design: sanitizeDocumentDesign(
      safeParseJson<Partial<DocumentDesign>>(String(row.design_json || '{}'), {}),
      DEFAULT_DOCUMENT_DESIGN
    ),
    paidAt: row.paid_at ? String(row.paid_at) : null,
    paidAccountId: row.paid_account_id ? String(row.paid_account_id) : null,
    linkedTransactionId: row.linked_transaction_id ? String(row.linked_transaction_id) : null,
    verificationToken: row.verification_token ? String(row.verification_token) : null,
    createdBy: String(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  });

  const canViewInvoice = (inv: Invoice): boolean => {
    if (user.role === 'admin') return true;
    if (inv.memberId === user.id) return true;
    return canViewFinanceScope(inv.groupCode);
  };

  if (path === '/api/invoices' && method === 'GET') {
    const res = await db
      .prepare('SELECT * FROM invoices ORDER BY issue_date DESC, created_at DESC')
      .all<Record<string, unknown>>();
    const invoices = res.results.map(mapInvoiceRow).filter(canViewInvoice);
    return json({ invoices });
  }

  if (path === '/api/invoices' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Invoice payload must be a JSON object.' }, 400);

    const existingId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : '';
    const existingRow = existingId
      ? await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(existingId).first<Record<string, unknown>>()
      : null;
    if (existingId && !existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = existingRow ? mapInvoiceRow(existingRow) : null;

    const rawGroupCode =
      body.groupCode !== undefined
        ? typeof body.groupCode === 'string' && body.groupCode.trim()
          ? body.groupCode.trim()
          : null
        : existing?.groupCode ?? null;

    if (!canManageFinanceScope(rawGroupCode) || (existing && !canManageFinanceScope(existing.groupCode))) {
      return json({ error: 'Administrator or group administrator privileges required.' }, 403);
    }

    const memberId = typeof body.memberId === 'string' ? body.memberId.trim() : existing?.memberId || '';
    const memberRow = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first<Record<string, unknown>>();
    if (!memberRow) return json({ error: 'Selected member does not exist.' }, 400);
    const member = rowToMember(memberRow);

    const currency = body.currency ?? existing?.currency;
    if (!isCurrencyCode(currency)) return json({ error: 'Currency must be USD, KRW, or IDR.' }, 400);

    const issueDate = body.issueDate ?? existing?.issueDate;
    const dueDate = body.dueDate ?? existing?.dueDate;
    if (!isValidDateOnly(issueDate) || !isValidDateOnly(dueDate)) {
      return json({ error: 'Valid issue date and due date (YYYY-MM-DD) are required.' }, 400);
    }

    const rawItems = Array.isArray(body.lineItems) ? body.lineItems : [];
    const normalizedInputItems = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `li-${idx + 1}`,
        description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
        quantity: Number(item.quantity ?? 1),
        unitPrice: Number(item.unitPrice ?? 0),
      }))
      .filter((item) => item.description.length > 0 && item.quantity > 0);
    if (normalizedInputItems.length === 0) {
      return json({ error: 'At least one invoice line item with description is required.' }, 400);
    }

    const totals = computeInvoiceTotals(
      normalizedInputItems,
      currency,
      Number(body.discountAmount ?? 0),
      Number(body.taxRate ?? 0)
    );

    const nextStatus =
      body.status !== undefined && isInvoiceStatus(body.status)
        ? body.status
        : existing?.status ?? 'draft';

    const billTo: InvoiceBillToSnapshot = {
      memberId: member.id,
      fullName: member.fullName,
      organization: member.organization,
      title: member.title,
      email: member.email,
      phone: member.phone,
      branchCode: member.branchCode,
    };

    const design = sanitizeDocumentDesign(
      body.design && typeof body.design === 'object' ? (body.design as Partial<DocumentDesign>) : {},
      existing?.design ?? DEFAULT_DOCUMENT_DESIGN
    );
    const paymentInstructions =
      typeof body.paymentInstructions === 'string' ? body.paymentInstructions.trim().slice(0, 1000) : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';
    const now = new Date().toISOString();

    if (existing) {
      const invoiceNumber =
        typeof body.invoiceNumber === 'string' && body.invoiceNumber.trim()
          ? body.invoiceNumber.trim().slice(0, 40)
          : existing.invoiceNumber;
      await db
        .prepare(
          `UPDATE invoices
           SET invoice_number = ?, group_code = ?, member_id = ?, bill_to_snapshot_json = ?,
               currency = ?, issue_date = ?, due_date = ?, status = ?, line_items_json = ?,
               subtotal_amount = ?, discount_amount = ?, tax_rate = ?, tax_amount = ?, total_amount = ?,
               payment_instructions = ?, notes = ?, design_json = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(
          invoiceNumber,
          rawGroupCode,
          member.id,
          JSON.stringify(billTo),
          currency,
          issueDate,
          dueDate,
          nextStatus,
          JSON.stringify(totals.lineItems),
          totals.subtotalAmount,
          totals.discountAmount,
          totals.taxRate,
          totals.taxAmount,
          totals.totalAmount,
          paymentInstructions,
          notes,
          JSON.stringify(design),
          now,
          existing.id
        )
        .run();
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'invoice_updated',
        targetId: existing.id,
        detail: `Updated invoice ${invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
        jurisdiction: 'GLOBAL',
      });
      const updated = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(existing.id).first<Record<string, unknown>>();
      return json({ invoice: mapInvoiceRow(updated!) });
    }

    const existingNumsRes = await db.prepare('SELECT invoice_number FROM invoices').all<{ invoice_number: string }>();
    const invoiceNumber =
      typeof body.invoiceNumber === 'string' && body.invoiceNumber.trim()
        ? body.invoiceNumber.trim().slice(0, 40)
        : generateInvoiceNumber(
            rawGroupCode ?? member.branchCode,
            existingNumsRes.results.map((r) => r.invoice_number),
            issueDate
          );
    const id = `inv-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    const verificationToken = `invv-${toHex(crypto.getRandomValues(new Uint8Array(8)))}`;

    await db
      .prepare(
        `INSERT INTO invoices (
          id, invoice_number, group_code, member_id, bill_to_snapshot_json,
          currency, issue_date, due_date, status, line_items_json,
          subtotal_amount, discount_amount, tax_rate, tax_amount, total_amount,
          payment_instructions, notes, design_json, verification_token,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        invoiceNumber,
        rawGroupCode,
        member.id,
        JSON.stringify(billTo),
        currency,
        issueDate,
        dueDate,
        nextStatus,
        JSON.stringify(totals.lineItems),
        totals.subtotalAmount,
        totals.discountAmount,
        totals.taxRate,
        totals.taxAmount,
        totals.totalAmount,
        paymentInstructions,
        notes,
        JSON.stringify(design),
        verificationToken,
        user.loginId,
        now,
        now
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_created',
      targetId: id,
      detail: `Created invoice ${invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
      jurisdiction: 'GLOBAL',
    });
    const created = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ invoice: mapInvoiceRow(created!) }, 201);
  }

  const invoiceStatusMatch = /^\/api\/invoices\/([A-Za-z0-9_-]+)\/status$/.exec(path);
  if (invoiceStatusMatch && method === 'POST') {
    const id = invoiceStatusMatch[1];
    const existingRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = mapInvoiceRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to update this invoice.' }, 403);
    }
    const body = await readJsonObject(request);
    if (!body || !isInvoiceStatus(body.status)) {
      return json({ error: 'Valid invoice status is required.' }, 400);
    }
    const now = new Date().toISOString();
    let paidAt = existing.paidAt ?? null;
    let paidAccountId = existing.paidAccountId ?? null;
    let linkedTransactionId = existing.linkedTransactionId ?? null;
    let createdTx: FinanceTransaction | undefined;

    if (body.status === 'paid') {
      paidAt = paidAt || now;
      const accountId = typeof body.accountId === 'string' && body.accountId.trim() ? body.accountId.trim() : null;
      if (body.recordToFinance && accountId && !linkedTransactionId) {
        const accRow = await db.prepare('SELECT * FROM finance_accounts WHERE id = ?').bind(accountId).first<Record<string, unknown>>();
        if (!accRow) return json({ error: 'Selected finance account does not exist.' }, 400);
        const acc = mapFinanceAccountRow(accRow);
        if (acc.currency !== existing.currency) {
          return json({ error: `Account currency (${acc.currency}) must match invoice currency (${existing.currency}).` }, 400);
        }
        if (!canManageFinanceScope(acc.groupCode)) {
          return json({ error: 'You do not have permission to post income to the selected account.' }, 403);
        }
        const txId = `ftx-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
        const txDate = now.slice(0, 10);
        const txDesc = `${existing.invoiceNumber} · ${existing.billTo.fullName} (${existing.billTo.organization})`;
        await db
          .prepare(
            `INSERT INTO finance_transactions (
              id, group_code, account_id, transaction_date, category, description,
              income_amount, expense_amount, currency, reference_invoice_id,
              created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`
          )
          .bind(
            txId,
            acc.groupCode,
            acc.id,
            txDate,
            '인보이스 수납',
            txDesc,
            existing.totalAmount,
            acc.currency,
            existing.id,
            user.loginId,
            now,
            now
          )
          .run();
        paidAccountId = acc.id;
        linkedTransactionId = txId;
        const txRow = await db.prepare('SELECT * FROM finance_transactions WHERE id = ?').bind(txId).first<Record<string, unknown>>();
        if (txRow) createdTx = mapFinanceTxRow(txRow);
      }
    }

    await db
      .prepare(
        `UPDATE invoices
         SET status = ?, paid_at = ?, paid_account_id = ?, linked_transaction_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(body.status, paidAt, paidAccountId, linkedTransactionId, now, id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_status_updated',
      targetId: id,
      detail: `Changed invoice ${existing.invoiceNumber} status to ${body.status}${linkedTransactionId ? ` (linked tx ${linkedTransactionId})` : ''}`,
      jurisdiction: 'GLOBAL',
    });
    const updatedRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ invoice: mapInvoiceRow(updatedRow!), ...(createdTx ? { transaction: createdTx } : {}) });
  }

  const invoiceMatch = /^\/api\/invoices\/([A-Za-z0-9_-]+)$/.exec(path);
  if (invoiceMatch && method === 'DELETE') {
    const id = invoiceMatch[1];
    const existingRow = await db.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Invoice not found.' }, 404);
    const existing = mapInvoiceRow(existingRow);
    if (!canManageFinanceScope(existing.groupCode)) {
      return json({ error: 'You do not have permission to delete this invoice.' }, 403);
    }
    await db.prepare('DELETE FROM invoices WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'invoice_deleted',
      targetId: id,
      detail: `Deleted invoice ${existing.invoiceNumber}`,
      jurisdiction: 'GLOBAL',
    });
    return json({ ok: true });
  }

  // ==================== Messenger (Phase C-1) ====================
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
      const existing = await db
        .prepare('SELECT id FROM chat_rooms WHERE dm_key = ?')
        .bind(dmKey)
        .first<{ id: string }>();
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

    // Best-effort privacy-preserving Web Push tickle to unmuted room members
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
        // Non-fatal: push delivery never blocks message creation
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
    await db
      .prepare('UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?')
      .bind(nextBody, now, messageId)
      .run();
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

  // ==================== Web Push Subscriptions (Phase C-4) ====================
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

  if (path === '/api/announcements' && method === 'GET') {
    return json({ announcements: await loadAnnouncements(db, user) });
  }

  if (path === '/api/announcements' && method === 'POST') {
    if (user.id !== 'admin-root' && !canWriteDocuments(user, groupRoles)) {
      return json({ error: 'Announcement author privileges required.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const existingId = typeof body.id === 'string' ? body.id.trim() : '';
    const existingRow = existingId
      ? await db.prepare('SELECT * FROM announcements WHERE id = ?').bind(existingId).first<Record<string, unknown>>()
      : null;
    if (existingId && !existingRow) {
      return json({ error: 'Announcement not found.' }, 404);
    }
    if (existingRow && existingRow.author_id !== user.id && user.id !== 'admin-root') {
      return json({ error: 'Only the announcement author or super administrator may manage this announcement.' }, 403);
    }
    if (!existingRow && user.role !== 'author' && user.id !== 'admin-root') {
      return json({ error: 'Announcement author or super administrator privileges required.' }, 403);
    }
    const validated = await validateAnnouncementInput(db, body);
    if (!validated.input) return json({ error: validated.error }, 400);
    const input = validated.input;
    const now = new Date().toISOString();
    const id = existingId || `ann-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(5)))}`;
    const authorId = existingRow ? String(existingRow.author_id) : user.id;
    const authorLoginId = existingRow ? String(existingRow.author_login_id) : user.loginId;
    const authorName = existingRow ? String(existingRow.author_name) : user.fullName;
    const createdAt = existingRow ? String(existingRow.created_at) : now;
    const publishedAt =
      input.status === 'published'
        ? existingRow?.status === 'published' && existingRow.published_at
          ? String(existingRow.published_at)
          : now
        : existingRow?.published_at ? String(existingRow.published_at) : null;

    if (existingRow) {
      await db.prepare(
        `UPDATE announcements
           SET title = ?, body_html = ?, audience_scope = ?, group_codes_json = ?,
               priority = ?, status = ?, pinned = ?,
               publish_at = ?, expires_at = ?, updated_at = ?, published_at = ?
         WHERE id = ?`
      ).bind(
        input.title,
        input.bodyHtml,
        input.audienceScope,
        JSON.stringify(input.groupCodes),
        input.priority,
        input.status,
        input.pinned ? 1 : 0,
        input.publishAt ?? null,
        input.expiresAt ?? null,
        now,
        publishedAt,
        id
      ).run();
    } else {
      await db.prepare(
        `INSERT INTO announcements (
           id, title, body_html, author_id, author_login_id, author_name,
           audience_scope, group_codes_json, priority, status,
           pinned, publish_at, expires_at, created_at, updated_at, published_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        input.title,
        input.bodyHtml,
        authorId,
        authorLoginId,
        authorName,
        input.audienceScope,
        JSON.stringify(input.groupCodes),
        input.priority,
        input.status,
        input.pinned ? 1 : 0,
        input.publishAt ?? null,
        input.expiresAt ?? null,
        createdAt,
        now,
        publishedAt
      ).run();
    }
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: existingRow ? 'announcement_updated' : 'announcement_created',
      targetId: id,
      detail: `${existingRow ? 'Updated' : 'Created'} announcement "${input.title}" (${input.status})`,
      jurisdiction: 'GLOBAL',
    });
    const announcements = await loadAnnouncements(db, user);
    return json(
      { announcement: announcements.find((announcement) => announcement.id === id), announcements },
      existingRow ? 200 : 201
    );
  }

  const announcementReadMatch = /^\/api\/announcements\/([A-Za-z0-9_-]+)\/read$/.exec(path);
  if (announcementReadMatch && method === 'POST') {
    const announcements = await loadAnnouncements(db, user);
    const announcement = announcements.find((item) => item.id === announcementReadMatch[1]);
    if (!announcement || announcement.status !== 'published') {
      return json({ error: 'Announcement not found.' }, 404);
    }
    const readAt = new Date().toISOString();
    await db.prepare(
      `INSERT INTO announcement_reads (announcement_id, member_id, read_at)
       VALUES (?, ?, ?)
       ON CONFLICT(announcement_id, member_id) DO UPDATE SET read_at = excluded.read_at`
    ).bind(announcement.id, user.id, readAt).run();
    return json({ announcement: { ...announcement, readAt } });
  }

  const announcementDeleteMatch = /^\/api\/announcements\/([A-Za-z0-9_-]+)$/.exec(path);
  if (announcementDeleteMatch && method === 'DELETE') {
    if (user.id !== 'admin-root' && !canWriteDocuments(user, groupRoles)) {
      return json({ error: 'Announcement author privileges required.' }, 403);
    }
    const id = announcementDeleteMatch[1];
    const announcement = await db.prepare('SELECT * FROM announcements WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!announcement) return json({ error: 'Announcement not found.' }, 404);
    if (announcement.author_id !== user.id && user.id !== 'admin-root') {
      return json({ error: 'Only the announcement author or super administrator may delete this announcement.' }, 403);
    }
    await db.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'announcement_deleted',
      targetId: id,
      detail: `Deleted announcement "${String(announcement.title)}"`,
      jurisdiction: 'GLOBAL',
    });
    return json({ announcements: await loadAnnouncements(db, user) });
  }

  const canManageMembers = isAdmin;

  const groupApproversMatch = /^\/api\/groups\/([^/]+)\/approvers$/.exec(path);
  if (groupApproversMatch && method === 'GET') {
    const code = decodeURIComponent(groupApproversMatch[1]).trim().toUpperCase();
    if (!isAdmin && !groupRoles.has(code)) return json({ error: 'Group membership required.' }, 403);
    const approvers = await db.prepare(`SELECT DISTINCT m.id, m.full_name AS fullName
      FROM members m LEFT JOIN group_memberships gm ON gm.member_id = m.id AND gm.group_code = ?
      WHERE m.status = 'active' AND (m.role = 'admin' OR gm.group_role = 'approver')
      ORDER BY m.full_name, m.id`).bind(code).all<{ id: string; fullName: string }>();
    const reviewers = await db.prepare(`SELECT DISTINCT m.id
      FROM members m LEFT JOIN group_memberships gm ON gm.member_id = m.id AND gm.group_code = ?
      WHERE m.status = 'active' AND (m.role = 'admin' OR gm.group_role IN ('group_admin', 'author', 'approver'))`)
      .bind(code).all<{ id: string }>();
    return json({ approvers: approvers.results, reviewerIds: reviewers.results.map((row) => row.id) });
  }

  const groupSettingsMatch = /^\/api\/groups\/([^/]+)$/.exec(path);
  if (groupSettingsMatch && method === 'GET') {
    if (!isAdmin) return json({ error: 'Super administrator privileges required.' }, 403);
    const code = decodeURIComponent(groupSettingsMatch[1]).trim().toUpperCase();
    const group = await db.prepare('SELECT code, name, visibility_mode AS visibilityMode FROM member_groups WHERE code = ?')
      .bind(code).first<{ code: string; name: string; visibilityMode: string }>();
    if (!group) return json({ error: 'Group not found.' }, 404);
    const selected = await db.prepare('SELECT target_member_id FROM group_visible_members WHERE group_code = ? ORDER BY target_member_id')
      .bind(code).all<{ target_member_id: string }>();
    const selectedGroups = await db.prepare('SELECT target_group_code FROM group_visible_groups WHERE group_code = ? ORDER BY target_group_code')
      .bind(code).all<{ target_group_code: string }>();
    return json({
      group: {
        ...group,
        visibleMemberIds: selected.results.map((row) => row.target_member_id),
        visibleGroupCodes: selectedGroups.results.map((row) => row.target_group_code),
      },
    });
  }

  const groupMembersMatch = /^\/api\/groups\/([^/]+)\/members$/.exec(path);
  if (groupMembersMatch && method === 'GET') {
    const code = decodeURIComponent(groupMembersMatch[1]).trim().toUpperCase();
    if (!isAdmin && groupRoles.get(code) !== 'group_admin') {
      return json({ error: 'Group administrator privileges required.' }, 403);
    }
    const group = await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(code).first();
    if (!group) return json({ error: 'Group not found.' }, 404);
    const members = await db.prepare(`SELECT member_id AS memberId, group_role AS groupRole, created_at AS createdAt
      FROM group_memberships WHERE group_code = ? ORDER BY member_id`).bind(code).all();
    return json({ members: members.results });
  }

  // Member Groups: Create or Update
  if (path === '/api/groups' && method === 'POST') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const code = String(b.code || '').trim().toUpperCase();
    const name = String(b.name || '').trim();
    if (!/^[A-Z0-9_-]{2,10}$/.test(code)) {
      return json({ error: '그룹 코드는 영문/숫자 2~10자여야 합니다.' }, 400);
    }
    if (!name || name.length > 40) {
      return json({ error: '그룹명을 1~40자로 입력해 주세요.' }, 400);
    }
    if (b.visibilityMode !== undefined && !['all', 'own_group', 'custom', 'selected_groups'].includes(String(b.visibilityMode))) {
      return json({ error: 'Invalid group visibility mode.' }, 400);
    }
    if (b.visibleMemberIds !== undefined && (!Array.isArray(b.visibleMemberIds) ||
      b.visibleMemberIds.length > 200 ||
      b.visibleMemberIds.some((id) => typeof id !== 'string' || !id.trim()) ||
      new Set(b.visibleMemberIds).size !== b.visibleMemberIds.length)) {
      return json({ error: 'Visible member IDs must be unique non-empty strings (maximum 200).' }, 400);
    }
    let normalizedVisibleGroupCodes: string[] | undefined;
    if (b.visibleGroupCodes !== undefined) {
      if (
        !Array.isArray(b.visibleGroupCodes) ||
        b.visibleGroupCodes.length > 100 ||
        b.visibleGroupCodes.some((gc) => typeof gc !== 'string' || !gc.trim())
      ) {
        return json({ error: 'Visible group codes must be unique non-empty strings (maximum 100).' }, 400);
      }
      normalizedVisibleGroupCodes = b.visibleGroupCodes.map((gc) => gc.trim().toUpperCase());
      if (new Set(normalizedVisibleGroupCodes).size !== normalizedVisibleGroupCodes.length) {
        return json({ error: 'Visible group codes must be unique non-empty strings (maximum 100).' }, 400);
      }
      for (const targetCode of normalizedVisibleGroupCodes) {
        if (targetCode === code) continue;
        const targetGroup = await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(targetCode).first();
        if (!targetGroup) return json({ error: 'One or more visible groups do not exist.' }, 400);
      }
    }
    if (Array.isArray(b.visibleMemberIds)) {
      for (const id of b.visibleMemberIds) {
        const member = await db.prepare('SELECT id FROM members WHERE id = ?').bind(id).first();
        if (!member) return json({ error: 'One or more visible members do not exist.' }, 400);
      }
    }
    const groups = await loadMemberGroups(db);
    const existingIdx = groups.findIndex((g) => g.code === code);
    const statements = [
      db.prepare(`INSERT INTO member_groups (code, name, visibility_mode) VALUES (?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET name = excluded.name, visibility_mode = COALESCE(?, member_groups.visibility_mode)`)
        .bind(code, name, b.visibilityMode ?? 'own_group', b.visibilityMode ?? null),
      db.prepare('UPDATE members SET branch_name = ?, updated_at = ? WHERE branch_code = ?')
        .bind(name, new Date().toISOString(), code),
    ];
    if (Array.isArray(b.visibleMemberIds)) {
      statements.push(db.prepare('DELETE FROM group_visible_members WHERE group_code = ?').bind(code));
      for (const id of b.visibleMemberIds) {
        statements.push(db.prepare('INSERT INTO group_visible_members (group_code, target_member_id) VALUES (?, ?)').bind(code, id));
      }
    }
    if (normalizedVisibleGroupCodes !== undefined) {
      statements.push(db.prepare('DELETE FROM group_visible_groups WHERE group_code = ?').bind(code));
      for (const targetCode of normalizedVisibleGroupCodes) {
        statements.push(db.prepare('INSERT INTO group_visible_groups (group_code, target_group_code) VALUES (?, ?)').bind(code, targetCode));
      }
    }
    await db.batch(statements);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'group_updated',
      targetId: code,
      detail: `${existingIdx >= 0 ? 'Updated' : 'Created'} member group ${code} (${name})`,
      jurisdiction: 'GLOBAL',
    });
    return json({ groups: await loadMemberGroups(db), group: { code, name } }, existingIdx >= 0 ? 200 : 201);
  }

  // Member Groups: Delete (unused only)
  const groupDeleteMatch = /^\/api\/groups\/([^/]+)$/.exec(path);
  if (groupDeleteMatch && method === 'DELETE') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const code = decodeURIComponent(groupDeleteMatch[1]).trim().toUpperCase();
    const groups = await loadMemberGroups(db);
    if (groups.length <= 1) {
      return json({ error: '최소 1개 이상의 회원 그룹이 필요합니다.' }, 400);
    }
    const idx = groups.findIndex((g) => g.code === code);
    if (idx === -1) {
      return json({ error: '회원 그룹을 찾을 수 없습니다.' }, 404);
    }
    const activeAssigned = await db
      .prepare("SELECT m.id FROM group_memberships gm JOIN members m ON m.id = gm.member_id WHERE gm.group_code = ? AND m.status != 'anonymized' LIMIT 1")
      .bind(code)
      .first();
    if (activeAssigned) {
      return json({ error: '소속 회원이 있는 그룹은 삭제할 수 없습니다.' }, 409);
    }
    const [removed] = groups.splice(idx, 1);
    await db.prepare('DELETE FROM member_groups WHERE code = ?').bind(code).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'group_deleted',
      targetId: removed.code,
      detail: `Deleted member group ${removed.code} (${removed.name})`,
      jurisdiction: 'GLOBAL',
    });
    return json({ groups });
  }

  const bulkMembershipMatch = /^\/api\/groups\/([^/]+)\/members\/bulk$/.exec(path);
  if (bulkMembershipMatch && method === 'POST') {
    const code = decodeURIComponent(bulkMembershipMatch[1]).trim().toUpperCase();
    if (!isAdmin && groupRoles.get(code) !== 'group_admin') {
      return json({ error: 'Group administrator privileges required.' }, 403);
    }
    const group = await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(code).first();
    if (!group) return json({ error: 'Group not found.' }, 404);

    const body = (await request.json().catch(() => ({}))) as {
      action?: unknown;
      memberIds?: unknown;
      groupRole?: unknown;
    };
    const action = body.action;
    if (action !== 'set_role' && action !== 'remove') {
      return json({ error: 'Invalid bulk membership action.' }, 400);
    }
    if (
      !Array.isArray(body.memberIds) ||
      body.memberIds.length === 0 ||
      body.memberIds.length > 200 ||
      body.memberIds.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      return json({ error: 'Member IDs must be 1 to 200 unique non-empty strings.' }, 400);
    }
    const memberIds = body.memberIds.map((id) => id.trim());
    if (new Set(memberIds).size !== memberIds.length) {
      return json({ error: 'Member IDs must be 1 to 200 unique non-empty strings.' }, 400);
    }

    let role: GroupRole | undefined;
    if (action === 'set_role') {
      if (
        body.groupRole !== 'group_admin' &&
        body.groupRole !== 'approver' &&
        body.groupRole !== 'author' &&
        body.groupRole !== 'viewer'
      ) {
        return json({ error: 'Invalid group role.' }, 400);
      }
      if (!isAdmin && body.groupRole === 'group_admin') {
        return json({ error: 'Only a super administrator can assign group administrators.' }, 403);
      }
      role = body.groupRole;
    }

    // Validate all targets up front so the batch is strictly all-or-nothing.
    for (const memberId of memberIds) {
      const member = await db
        .prepare('SELECT id, role, status FROM members WHERE id = ?')
        .bind(memberId)
        .first<{ id: string; role: MemberRole; status: string }>();
      if (!member || (action === 'set_role' && member.status !== 'active')) {
        return json({ error: 'One or more active members were not found.' }, 404);
      }
      const existing = await db
        .prepare('SELECT group_role FROM group_memberships WHERE group_code = ? AND member_id = ?')
        .bind(code, memberId)
        .first<{ group_role: GroupRole }>();
      if (!isAdmin && (member.role === 'admin' || existing?.group_role === 'group_admin')) {
        return json({ error: 'Only a super administrator can manage one or more selected memberships.' }, 403);
      }
    }

    const now = new Date().toISOString();
    const statements = memberIds.map((memberId) =>
      action === 'remove'
        ? db.prepare('DELETE FROM group_memberships WHERE group_code = ? AND member_id = ?').bind(code, memberId)
        : db
            .prepare(
              `INSERT INTO group_memberships (group_code, member_id, group_role, created_at)
               VALUES (?, ?, ?, ?) ON CONFLICT(group_code, member_id) DO UPDATE SET group_role = excluded.group_role`
            )
            .bind(code, memberId, role!, now)
    );
    await db.batch(statements);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'group_updated',
      targetId: code,
      detail:
        action === 'remove'
          ? `Bulk removed ${memberIds.length} member(s) from group ${code}`
          : `Bulk assigned ${memberIds.length} member(s) in group ${code} to role ${role}`,
      jurisdiction: 'GLOBAL',
    });

    const refreshed = await db
      .prepare(
        `SELECT member_id AS memberId, group_role AS groupRole, created_at AS createdAt
         FROM group_memberships WHERE group_code = ? ORDER BY member_id`
      )
      .bind(code)
      .all();
    return json({ ok: true, updatedCount: memberIds.length, members: refreshed.results });
  }

  const membershipMatch = /^\/api\/groups\/([^/]+)\/members\/([^/]+)$/.exec(path);
  if (membershipMatch && (method === 'PUT' || method === 'DELETE')) {
    const code = decodeURIComponent(membershipMatch[1]).trim().toUpperCase();
    const memberId = decodeURIComponent(membershipMatch[2]).trim();
    if (!isAdmin && groupRoles.get(code) !== 'group_admin') {
      return json({ error: 'Group administrator privileges required.' }, 403);
    }
    const group = await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(code).first();
    const member = await db.prepare("SELECT id, role FROM members WHERE id = ? AND status = 'active'")
      .bind(memberId).first<{ id: string; role: MemberRole }>();
    if (!group || !member) return json({ error: 'Group or active member not found.' }, 404);
    const existing = await db.prepare('SELECT group_role FROM group_memberships WHERE group_code = ? AND member_id = ?')
      .bind(code, memberId).first<{ group_role: GroupRole }>();
    if (!isAdmin && (member.role === 'admin' || existing?.group_role === 'group_admin')) {
      return json({ error: 'Only a super administrator can manage this membership.' }, 403);
    }
    if (method === 'DELETE') {
      await db.prepare('DELETE FROM group_memberships WHERE group_code = ? AND member_id = ?').bind(code, memberId).run();
    } else {
      const body = await request.json() as { groupRole?: unknown };
      const role = body.groupRole;
      if (role !== 'group_admin' && role !== 'approver' && role !== 'author' && role !== 'viewer') {
        return json({ error: 'Invalid group role.' }, 400);
      }
      if (!isAdmin && role === 'group_admin') return json({ error: 'Only a super administrator can assign group administrators.' }, 403);
      await db.prepare(`INSERT INTO group_memberships (group_code, member_id, group_role, created_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(group_code, member_id) DO UPDATE SET group_role = excluded.group_role`)
        .bind(code, memberId, role, new Date().toISOString()).run();
    }
    return json({ ok: true });
  }

  // Members: Create member record (optionally issue one-time portal credentials)
  if (path === '/api/members' && method === 'POST') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const fullName = String(b.fullName || '').trim();
    const email = String(b.email || '').trim();
    const organization = String(b.organization || '').trim();
    const branchCode =
      String(b.branchCode || 'HQ').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10) || 'HQ';
    const branchName = String(b.branchName || '서울 본부').trim();
    if (!fullName || !email || !organization) {
      return json({ error: 'Full name, email, and organization are required.' }, 400);
    }

    const issueAccount = b.issueAccount !== false;
    const requestedRole = (
      b.role === 'admin' || b.role === 'approver' || b.role === 'author' ? b.role : 'member'
    ) as MemberRole;
    if (requestedRole !== 'member' && !isAdmin) {
      return json({ error: '관리자 및 결재자 권한 계정은 관리자만 발급할 수 있습니다.' }, 403);
    }

    const existingLoginRows = await db.prepare('SELECT login_id FROM members').all<{ login_id: string }>();
    const existingLoginIds = existingLoginRows.results.map((r) => r.login_id);
    const customLoginId = typeof b.loginId === 'string' ? b.loginId.trim().toLowerCase() : '';
    const loginId =
      customLoginId && /^[a-z0-9._-]{3,32}$/.test(customLoginId) && !existingLoginIds.includes(customLoginId)
        ? customLoginId
        : generateMemberLoginId(branchCode, existingLoginIds);

    const tempPassword = issueAccount ? generateStrongPassword() : null;
    const passwordHash = tempPassword ? await hashPasswordPbkdf2(tempPassword) : '';
    const mustChangePassword = issueAccount ? 1 : 0;
    const now = new Date().toISOString();
    const retentionDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365 * 3).toISOString().slice(0, 10);

    const currentGroups = await loadMemberGroups(db);
    const matchedGroup = currentGroups.find((g) => g.code === branchCode);
    if (!matchedGroup) return json({ error: 'Member group not found.' }, 400);
    const resolvedGroupName = matchedGroup?.name || branchName;

    const member: Member = {
      id: `mem-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(2)))}`,
      loginId,
      fullName,
      email,
      phone: String(b.phone || '').trim(),
      organization,
      branchCode,
      branchName: resolvedGroupName,
      title: String(b.title || '').trim(),
      role: requestedRole,
      status: 'active',
      hasAccount: issueAccount,
      jurisdiction: (b.jurisdiction === 'ID' || b.jurisdiction === 'GLOBAL' ? b.jurisdiction : 'KR') as Jurisdiction,
      consentPipa: Boolean(b.consentPipa),
      consentUuPdp: Boolean(b.consentUuPdp),
      consentCrossBorder: Boolean(b.consentCrossBorder),
      consentRecordedAt: now,
      retentionUntil: retentionDate,
      createdAt: now,
      updatedAt: now,
    };

    await db
      .prepare(
        `INSERT INTO members (
          id, login_id, password_hash, must_change_password, full_name, email, phone, organization,
          branch_code, branch_name, title, role, status, jurisdiction,
          consent_pipa, consent_uu_pdp, consent_cross_border,
          consent_recorded_at, retention_until, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        member.id,
        member.loginId,
        passwordHash,
        mustChangePassword,
        member.fullName,
        member.email,
        member.phone,
        member.organization,
        member.branchCode,
        member.branchName,
        member.title,
        member.role,
        member.status,
        member.jurisdiction,
        member.consentPipa ? 1 : 0,
        member.consentUuPdp ? 1 : 0,
        member.consentCrossBorder ? 1 : 0,
        member.consentRecordedAt,
        member.retentionUntil,
        member.createdAt,
        member.updatedAt
      )
      .run();

    await db.prepare('INSERT INTO group_memberships (group_code, member_id, group_role, created_at) VALUES (?, ?, ?, ?)')
      .bind(branchCode, member.id, requestedRole === 'approver' ? 'approver' : requestedRole === 'author' ? 'author' : 'viewer', now)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'member_created',
      targetId: member.id,
      detail: issueAccount
        ? `Issued account ${loginId} (${member.branchCode})`
        : `Registered member ${member.fullName} without portal account (${member.branchCode})`,
      jurisdiction: member.jurisdiction,
    });

    return json(
      {
        member,
        issuedCredentials: tempPassword ? { loginId, temporaryPassword: tempPassword } : null,
      },
      201
    );
  }

  const memberUpdateMatch = /^\/api\/members\/([^/]+)$/.exec(path);
  if (memberUpdateMatch && method === 'PATCH') {
    const memberId = decodeURIComponent(memberUpdateMatch[1]);
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Member update payload must be a JSON object.' }, 400);
    const profileFields = ['fullName', 'email', 'phone', 'organization', 'title'];
    const adminFields = [...profileFields, 'branchCode', 'role'];
    const allowedFields = new Set(isAdmin ? adminFields : profileFields);
    const keys = Object.keys(body);
    if (keys.length === 0 || keys.some((key) => !allowedFields.has(key))) {
      const forbiddenField = keys.some((key) => !profileFields.includes(key));
      return json(
        { error: 'Invalid member update fields.' },
        !isAdmin && forbiddenField ? 403 : 400
      );
    }
    const stringFields = isAdmin ? [...profileFields, 'branchCode'] : profileFields;
    if (keys.some((key) => stringFields.includes(key) && typeof body[key] !== 'string')) {
      return json({ error: 'Member profile fields must be strings.' }, 400);
    }

    const row = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first();
    if (!row || row.status === 'anonymized') {
      return json({ error: 'Active member not found.' }, 404);
    }
    const member = rowToMember(row);
    if (!isAdmin) {
      const sharedGroup = await db.prepare(`SELECT 1
        FROM group_memberships editor
        INNER JOIN group_memberships target ON target.group_code = editor.group_code
        WHERE editor.member_id = ? AND editor.group_role = 'group_admin' AND target.member_id = ?
        LIMIT 1`)
        .bind(user.id, memberId)
        .first();
      if (!sharedGroup || member.role === 'admin') {
        return json({ error: 'You may only edit profile details for members of your groups.' }, 403);
      }
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : member.fullName;
    const email = typeof body.email === 'string' ? body.email.trim() : member.email;
    const organization = typeof body.organization === 'string' ? body.organization.trim() : member.organization;
    if (!fullName || !email || !email.includes('@') || !organization) {
      return json({ error: 'Full name, valid email, and organization are required.' }, 400);
    }
    const role = body.role === undefined ? member.role : body.role;
    if (role !== 'admin' && role !== 'approver' && role !== 'author' && role !== 'member') {
      return json({ error: 'Invalid portal role.' }, 400);
    }
    const branchCode = typeof body.branchCode === 'string' ? body.branchCode.trim().toUpperCase() : member.branchCode;
    let branchName = member.branchName;
    if (branchCode !== member.branchCode) {
      const group = await db.prepare('SELECT name FROM member_groups WHERE code = ?').bind(branchCode)
        .first<{ name: string }>();
      if (!group) return json({ error: 'Member group not found.' }, 400);
      branchName = group.name;
    }

    const updatedAt = new Date().toISOString();
    const updated: Member = {
      ...member,
      fullName,
      email,
      phone: typeof body.phone === 'string' ? body.phone.trim() : member.phone,
      organization,
      title: typeof body.title === 'string' ? body.title.trim() : member.title,
      branchCode,
      branchName,
      role,
      updatedAt,
    };
    const statements = [
      db.prepare(`UPDATE members SET full_name = ?, email = ?, phone = ?, organization = ?, title = ?,
        branch_code = ?, branch_name = ?, role = ?, updated_at = ? WHERE id = ?`)
        .bind(
          updated.fullName,
          updated.email,
          updated.phone,
          updated.organization,
          updated.title,
          updated.branchCode,
          updated.branchName,
          updated.role,
          updated.updatedAt,
          updated.id
        ),
    ];
    if (branchCode !== member.branchCode) {
      statements.push(
        db.prepare('DELETE FROM group_memberships WHERE member_id = ? AND group_code = ?')
          .bind(member.id, member.branchCode),
        db.prepare(`INSERT INTO group_memberships (group_code, member_id, group_role, created_at)
          VALUES (?, ?, 'viewer', ?) ON CONFLICT(group_code, member_id) DO NOTHING`)
          .bind(branchCode, member.id, updatedAt)
      );
    }
    await db.batch(statements);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'member_updated',
      targetId: member.id,
      detail: `Updated member fields: ${keys.join(', ')}`,
      jurisdiction: member.jurisdiction,
    });
    return json({ member: updated });
  }

  // Members: Issue portal account for an already-registered member
  const issueAccountMatch = /^\/api\/members\/([^/]+)\/issue-account$/.exec(path);
  if (issueAccountMatch && method === 'POST') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const memberId = decodeURIComponent(issueAccountMatch[1]);
    const row = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first();
    if (!row || row.status === 'anonymized') {
      return json({ error: 'Active member not found.' }, 404);
    }
    const member = rowToMember(row);
    if (member.role !== 'member' && !isAdmin) {
      return json({ error: '관리자 및 결재자 권한 계정은 관리자만 발급할 수 있습니다.' }, 403);
    }
    if (member.hasAccount) {
      return json({ error: 'Account has already been issued for this member.' }, 409);
    }
    const tempPassword = generateStrongPassword();
    const passwordHash = await hashPasswordPbkdf2(tempPassword);
    const updatedAt = new Date().toISOString();
    await db
      .prepare('UPDATE members SET password_hash = ?, must_change_password = 1, auth_version = auth_version + 1, updated_at = ? WHERE id = ?')
      .bind(passwordHash, updatedAt, member.id)
      .run();
    await ensurePasswordResetTable(db);
    await db.prepare('DELETE FROM password_reset_tokens WHERE member_id = ?').bind(member.id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'account_issued',
      targetId: member.id,
      detail: `Issued portal account ${member.loginId}`,
      jurisdiction: member.jurisdiction,
    });
    const updatedMember: Member = { ...member, hasAccount: true, updatedAt };
    return json({ member: updatedMember, issuedCredentials: { loginId: member.loginId, temporaryPassword: tempPassword } });
  }

  // Members: Reset password (Admin & Author; non-admin cannot reset admin accounts)
  const resetPwMatch = /^\/api\/members\/([^/]+)\/reset-password$/.exec(path);
  if (resetPwMatch && method === 'POST') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const memberId = decodeURIComponent(resetPwMatch[1]);
    const row = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first();
    if (!row || row.status === 'anonymized') {
      return json({ error: 'Active member not found.' }, 404);
    }
    const member = rowToMember(row);
    if (member.role !== 'member' && !isAdmin) {
      return json({ error: '관리자 및 결재자 계정의 비밀번호는 관리자만 재발급할 수 있습니다.' }, 403);
    }
    if (!member.hasAccount) {
      return json({ error: 'Account has not been issued yet. Issue an account first.' }, 400);
    }
    const tempPassword = generateStrongPassword();
    const passwordHash = await hashPasswordPbkdf2(tempPassword);
    await db
      .prepare('UPDATE members SET password_hash = ?, must_change_password = 1, auth_version = auth_version + 1, updated_at = ? WHERE id = ?')
      .bind(passwordHash, new Date().toISOString(), member.id)
      .run();
    await ensurePasswordResetTable(db);
    await db.prepare('DELETE FROM password_reset_tokens WHERE member_id = ?').bind(member.id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'password_reset',
      targetId: member.id,
      detail: `Re-issued temporary password for ${member.loginId}`,
      jurisdiction: member.jurisdiction,
    });
    return json({ issuedCredentials: { loginId: member.loginId, temporaryPassword: tempPassword } });
  }

  // Members: Anonymize record (Admin & Author; non-admin cannot anonymize admin accounts)
  const anonMatch = /^\/api\/members\/([^/]+)\/anonymize$/.exec(path);
  if (anonMatch && method === 'POST') {
    if (!canManageMembers) return json({ error: 'Member management privileges required.' }, 403);
    const memberId = decodeURIComponent(anonMatch[1]);
    const row = await db.prepare('SELECT * FROM members WHERE id = ?').bind(memberId).first();
    if (!row) return json({ error: 'Member not found.' }, 404);
    const original = rowToMember(row);
    if (original.role !== 'member' && !isAdmin) {
      return json({ error: '관리자 및 결재자 계정은 관리자만 파기(익명화)할 수 있습니다.' }, 403);
    }
    const anonymized = anonymizeMemberRecord(original, new Date().toISOString());
    await db
      .prepare(
        `UPDATE members
         SET password_hash = '', must_change_password = 0, auth_version = auth_version + 1,
             full_name = ?, email = ?, phone = ?, title = ?, status = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        anonymized.fullName,
        anonymized.email,
        anonymized.phone,
        anonymized.title,
        anonymized.status,
        anonymized.updatedAt,
        original.id
      )
      .run();
    await ensurePasswordResetTable(db);
    await db.prepare('DELETE FROM password_reset_tokens WHERE member_id = ?').bind(original.id).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'member_anonymized',
      targetId: original.id,
      detail: `Anonymized PII for ${original.loginId} per PIPA / UU PDP erasure request`,
      jurisdiction: original.jurisdiction,
    });
    return json({ member: anonymized });
  }

  // Privacy audit log entry
  if (path === '/api/privacy/audit' && method === 'POST') {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = b.action === 'pii_unmasked' ? 'pii_unmasked' : 'data_exported';
    const targetId = String(b.targetId || 'roster').slice(0, 64);
    const detail = String(b.detail || '').slice(0, 240);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action,
      targetId,
      detail,
      jurisdiction: 'GLOBAL',
    });
    const auditLogs = await loadScopedAuditLogs(db, user);
    return json({ auditLogs });
  }

  // Documents: Bulk Archive / Delete
  if (path === '/api/documents/bulk' && method === 'POST') {
    const b = (await request.json().catch(() => ({}))) as { action?: unknown; ids?: unknown };
    const action = b.action;
    if (action !== 'archive' && action !== 'delete') {
      return json({ error: 'Action must be "archive" or "delete".' }, 400);
    }
    if (action === 'delete' && !isAdmin) {
      return json({ error: 'Only administrators can permanently delete documents.' }, 403);
    }
    const rawIds = b.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 100) {
      return json({ error: 'Provide between 1 and 100 document IDs.' }, 400);
    }
    const ids = rawIds
      .filter((id: unknown): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id.length <= 80);
    if (ids.length === 0) return json({ error: 'No valid document IDs provided.' }, 400);

    const affectedDocs: OfficialDocument[] = [];
    for (const docId of ids) {
      const doc = await loadDocumentWithVersions(db, docId);
      if (doc) {
        if (!canMutateDocument(doc, user, groupRoles)) {
          return json({ error: 'You do not have permission to modify one or more selected documents.' }, 403);
        }
        affectedDocs.push(doc);
      }
    }
    if (affectedDocs.length === 0) return json({ error: 'No matching documents found.' }, 404);

    const now = new Date().toISOString();
    for (const doc of affectedDocs) {
      if (action === 'archive') {
        await db
          .prepare('UPDATE official_documents SET status = ?, updated_at = ? WHERE id = ?')
          .bind('archived', now, doc.id)
          .run();
      } else {
        await db.prepare('DELETE FROM share_links WHERE document_id = ?').bind(doc.id).run();
        await db.prepare('DELETE FROM document_versions WHERE document_id = ?').bind(doc.id).run();
        await db.prepare('DELETE FROM official_documents WHERE id = ?').bind(doc.id).run();
      }
    }

    const affectedIds = affectedDocs.map((d) => d.id);
    const affectedDocNumbers = affectedDocs.map((d) => d.docNumber);
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: action === 'archive' ? 'doc_archived' : 'doc_deleted',
      targetId: affectedIds.slice(0, 3).join(','),
      detail: `${action === 'archive' ? 'Archived' : 'Deleted'} ${affectedIds.length} document(s): ${affectedDocNumbers.slice(0, 5).join(', ')}`,
      jurisdiction: 'GLOBAL',
    });

    const [documents, auditLogs] = await Promise.all([
      loadAllDocumentsScoped(db, user),
      loadScopedAuditLogs(db, user),
    ]);
    return json({ documents, affectedIds, auditLogs });
  }

  const documentAccessMatch = /^\/api\/documents\/([^/]+)\/access$/.exec(path);
  if (documentAccessMatch && method === 'POST') {
    const docId = decodeURIComponent(documentAccessMatch[1]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canMutateDocument(doc, user, groupRoles)) {
      return json({ error: 'Only the document owner or an administrator can manage access.' }, 403);
    }

    const body = (await request.json().catch(() => ({}))) as { memberIds?: unknown; restrictAccess?: unknown };
    if (!Array.isArray(body.memberIds) || body.memberIds.length > 100 || typeof body.restrictAccess !== 'boolean') {
      return json({ error: 'Provide up to 100 member IDs.' }, 400);
    }
    const requestedIds = [...new Set(body.memberIds.filter((id): id is string => typeof id === 'string').map((id) => id.trim()).filter(Boolean))];
    if (requestedIds.length !== body.memberIds.length) {
      return json({ error: 'Member IDs must be unique non-empty strings.' }, 400);
    }
    const activeIds: string[] = [];
    for (const memberId of requestedIds) {
      const memberRow = await db
        .prepare("SELECT * FROM members WHERE id = ? AND status = 'active'")
        .bind(memberId)
        .first();
      if (!memberRow) return json({ error: 'One or more selected members are not active.' }, 400);
      activeIds.push(memberId);
    }

    const previousIds = new Set(doc.accessMemberIds ?? []);
    const grantedIds = activeIds.filter((id) => !previousIds.has(id));
    doc.accessMemberIds = activeIds;
    doc.accessMode = body.restrictAccess ? 'restricted' : 'inherit';
    doc.updatedAt = new Date().toISOString();
    await db
      .prepare('UPDATE official_documents SET access_member_ids_json = ?, access_mode = ?, updated_at = ? WHERE id = ?')
      .bind(JSON.stringify(activeIds), doc.accessMode, doc.updatedAt, doc.id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'doc_access_updated',
      targetId: doc.id,
      detail: `Updated explicit access for ${doc.docNumber} (${activeIds.length} member(s))`,
      jurisdiction: 'GLOBAL',
    });
    for (const memberId of grantedIds) {
      await insertNotification(db, memberId, doc.id, 'access_granted', `Access granted: ${doc.docNumber}`);
    }
    return json({ document: doc });
  }

  const documentReviewMatch = /^\/api\/documents\/([^/]+)\/review$/.exec(path);
  if (documentReviewMatch) {
    const docId = decodeURIComponent(documentReviewMatch[1]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canAccessDocument(doc, user)) return json({ error: 'You do not have access to this document.' }, 403);

    if (method === 'GET') {
      const result = await db
        .prepare('SELECT * FROM document_review_items WHERE document_id = ? ORDER BY created_at ASC')
        .bind(doc.id)
        .all();
      return json({ items: result.results.map(rowToReviewItem) });
    }

    if (method === 'POST') {
      if (!isAdmin && !['group_admin', 'author', 'approver'].includes(groupRoles.get(doc.branchCode) ?? '')) {
        return json({ error: 'Group review privileges required.' }, 403);
      }
      if (!['draft', 'pending_approval', 'rejected'].includes(doc.status)) {
        return json({ error: 'Review items can only be added before a document is issued.' }, 409);
      }
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const kind = body.kind;
      const text = typeof body.body === 'string' ? body.body.trim() : '';
      const parentItemId = typeof body.parentItemId === 'string' ? body.parentItemId.trim() : '';
      if (!text || text.length > 4000) return json({ error: 'Review text must be between 1 and 4000 characters.' }, 400);
      if (!['comment', 'suggestion', 'task', 'reply'].includes(String(kind))) {
        return json({ error: 'Unsupported review item type.' }, 400);
      }
      if ((kind === 'reply') !== Boolean(parentItemId)) {
        return json({ error: 'Replies must reference a parent review item.' }, 400);
      }

      let parent: DocumentReviewItem | null = null;
      if (parentItemId) {
        const row = await db
          .prepare('SELECT * FROM document_review_items WHERE id = ? AND document_id = ?')
          .bind(parentItemId, doc.id)
          .first();
        if (!row) return json({ error: 'Review thread not found.' }, 404);
        parent = rowToReviewItem(row);
        if (parent.parentItemId || parent.status !== 'open') {
          return json({ error: 'Replies can only be added to open top-level threads.' }, 409);
        }
      }

      const assignedTo = typeof body.assignedTo === 'string' ? body.assignedTo.trim() : '';
      if (kind === 'task' && !assignedTo) return json({ error: 'Tasks must be assigned to an active member.' }, 400);
      if (
        body.mentionedMemberIds !== undefined &&
        (!Array.isArray(body.mentionedMemberIds) ||
          body.mentionedMemberIds.length > 20 ||
          body.mentionedMemberIds.some((id) => typeof id !== 'string' || !id.trim()))
      ) {
        return json({ error: 'Mentioned member IDs must be valid strings (maximum 20).' }, 400);
      }
      const rawMentionIds = (body.mentionedMemberIds as string[] | undefined) ?? [];
      const mentionIds = [...new Set(rawMentionIds.map((id) => id.trim()))];
      if (mentionIds.length !== rawMentionIds.length) {
        return json({ error: 'Mentioned member IDs must be unique.' }, 400);
      }
      if (mentionIds.length > 20) return json({ error: 'A review item can mention up to 20 members.' }, 400);
      if (assignedTo && kind !== 'task') return json({ error: 'Only tasks can have an assignee.' }, 400);
      const recipients = new Set([...mentionIds, ...(assignedTo ? [assignedTo] : [])]);
      for (const memberId of recipients) {
        const memberRow = await db
          .prepare("SELECT * FROM members WHERE id = ? AND status = 'active'")
          .bind(memberId)
          .first();
        if (!memberRow || !canAccessDocument(doc, rowToMember(memberRow))) {
          return json({ error: 'Every assignee or mentioned member must be active and have document access.' }, 400);
        }
      }
      if (
        assignedTo &&
        !(await db.prepare(`SELECT m.id FROM members m LEFT JOIN group_memberships gm
          ON gm.member_id = m.id AND gm.group_code = ? WHERE m.id = ?
          AND (m.role = 'admin' OR gm.group_role IN ('group_admin', 'approver', 'author'))`)
          .bind(doc.branchCode, assignedTo).first())
      ) {
        return json({ error: 'Tasks can only be assigned to authors, approvers, or administrators.' }, 400);
      }
      if (kind === 'reply' && (assignedTo || body.dueAt)) {
        return json({ error: 'Replies cannot include task assignment or due dates.' }, 400);
      }
      const dueAt = typeof body.dueAt === 'string' && body.dueAt.trim() ? body.dueAt.trim() : null;
      if (dueAt) {
        const dueDate = new Date(`${dueAt}T00:00:00.000Z`);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(dueAt) ||
          !Number.isFinite(dueDate.getTime()) ||
          dueDate.toISOString().slice(0, 10) !== dueAt ||
          dueAt < new Date().toISOString().slice(0, 10)
        ) {
          return json({ error: 'Task due dates must be valid and not in the past.' }, 400);
        }
      }
      if (dueAt && kind !== 'task') return json({ error: 'Only tasks can have a due date.' }, 400);

      const id = `rev-${randomBase64Url(12)}`;
      const now = new Date().toISOString();
      const anchorText = typeof body.anchorText === 'string' ? body.anchorText.trim().slice(0, 500) : '';
      await db
        .prepare(
          `INSERT INTO document_review_items
           (id, document_id, parent_item_id, kind, body, anchor_text, assigned_to, due_at, mentioned_member_ids_json, status, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`
        )
        .bind(
          id,
          doc.id,
          parent?.id ?? null,
          kind,
          text,
          anchorText,
          assignedTo || null,
          dueAt,
          JSON.stringify(mentionIds),
          user.id,
          now,
          now
        )
        .run();
      const item: DocumentReviewItem = {
        id,
        documentId: doc.id,
        parentItemId: parent?.id,
        kind: kind as DocumentReviewItem['kind'],
        body: text,
        anchorText: anchorText || undefined,
        assignedTo: assignedTo || undefined,
        dueAt: dueAt || undefined,
        mentionedMemberIds: mentionIds,
        status: 'open',
        createdBy: user.id,
        createdAt: now,
        updatedAt: now,
      };

      if (kind === 'reply' && parent) {
        for (const recipientId of new Set([parent.createdBy, parent.assignedTo, ...mentionIds].filter((id): id is string => Boolean(id)))) {
          if (recipientId !== user.id) {
            await insertNotification(
              db,
              recipientId,
              doc.id,
              mentionIds.includes(recipientId) ? 'mentioned' : 'review_reply',
              `New reply: ${doc.docNumber}`,
              item.id
            );
          }
        }
      } else {
        for (const recipientId of recipients) {
          if (recipientId !== user.id) {
            await insertNotification(
              db,
              recipientId,
              doc.id,
              recipientId === assignedTo ? 'review_assigned' : 'mentioned',
              `${kind === 'task' ? 'Task assigned' : kind === 'suggestion' ? 'Review suggestion' : 'Mention'}: ${doc.docNumber}`,
              item.id
            );
          }
        }
        const author = await db
          .prepare('SELECT id FROM members WHERE login_id = ? AND status = ?')
          .bind(doc.createdBy, 'active')
          .first<{ id: string }>();
        if (author && author.id !== user.id && !recipients.has(author.id)) {
          await insertNotification(db, author.id, doc.id, 'review_reply', `New review activity: ${doc.docNumber}`, item.id);
        }
      }
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'review_item_created',
        targetId: doc.id,
        detail: `Added ${String(kind)} to ${doc.docNumber}`,
        jurisdiction: 'GLOBAL',
      });
      return json({ item }, 201);
    }
  }

  const reviewItemMatch = /^\/api\/documents\/([^/]+)\/review\/([^/]+)$/.exec(path);
  if (reviewItemMatch && method === 'POST') {
    const docId = decodeURIComponent(reviewItemMatch[1]);
    const itemId = decodeURIComponent(reviewItemMatch[2]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canAccessDocument(doc, user)) return json({ error: 'You do not have access to this document.' }, 403);
    if (!isAdmin && !['group_admin', 'author', 'approver'].includes(groupRoles.get(doc.branchCode) ?? '')) {
      return json({ error: 'Group review privileges required.' }, 403);
    }
    const itemRow = await db
      .prepare('SELECT * FROM document_review_items WHERE id = ? AND document_id = ?')
      .bind(itemId, doc.id)
      .first();
    if (!itemRow) return json({ error: 'Review item not found.' }, 404);
    const item = rowToReviewItem(itemRow);
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    const action = body.action;
    const isOwner = doc.createdBy === user.loginId || user.role === 'admin';
    const isItemParticipant = item.createdBy === user.id || item.assignedTo === user.id;
    if (!['resolve', 'accept', 'reject'].includes(String(action))) {
      return json({ error: 'Unsupported review action.' }, 400);
    }
    if (item.status !== 'open') return json({ error: 'This review item is already closed.' }, 409);
    if (action === 'resolve' ? !(isOwner || isItemParticipant) : !isOwner) {
      return json({ error: 'You are not allowed to close this review item.' }, 403);
    }
    if (action !== 'resolve' && item.kind !== 'suggestion') {
      return json({ error: 'Only suggestions can be accepted or rejected.' }, 400);
    }
    const status = action === 'resolve' ? 'resolved' : action === 'accept' ? 'accepted' : 'rejected';
    const now = new Date().toISOString();
    await db
      .prepare('UPDATE document_review_items SET status = ?, updated_at = ? WHERE id = ? AND status = ?')
      .bind(status, now, item.id, 'open')
      .run();
    item.status = status;
    item.updatedAt = now;
    const participantIds = new Set([item.createdBy, ...(item.assignedTo ? [item.assignedTo] : [])]);
    for (const recipientId of participantIds) {
      if (recipientId !== user.id) {
        await insertNotification(db, recipientId, doc.id, 'review_reply', `Review ${status}: ${doc.docNumber}`, item.id);
      }
    }
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'review_item_updated',
      targetId: doc.id,
      detail: `${status} review item ${item.id} for ${doc.docNumber}`,
      jurisdiction: 'GLOBAL',
    });
    return json({ item });
  }

  if (path === '/api/translate' && method === 'POST') {
    if (!canWriteDocuments(user, groupRoles)) return json({ error: 'Document author or higher role is required.' }, 403);
    return json({ error: 'Translation service is not configured. Draft translations manually.' }, 503);
  }

  // Documents: Create or Update
  if (path === '/api/documents' && method === 'POST') {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const now = new Date().toISOString();
    const existingId = typeof b.id === 'string' && b.id.trim() ? b.id.trim() : null;
    if (b.id !== undefined && !existingId) {
      return json({ error: 'Document ID must be a non-empty string.' }, 400);
    }
    const prev = existingId ? await loadDocumentWithVersions(db, existingId) : null;
    if (existingId && !prev) {
      return json({ error: 'Document not found.' }, 404);
    }
    const branchCode = String(b.branchCode || prev?.branchCode || user.branchCode || 'HQ').toUpperCase().slice(0, 10);
    if (!canWriteGroup(user, groupRoles, branchCode)) {
      return json({ error: 'Document author privileges required for this group.' }, 403);
    }
    const attachments = await validateAttachments(db, b.attachments === undefined ? prev?.attachments ?? [] : b.attachments, user, existingId);
    if (!attachments) return json({ error: 'One or more attachments are not authorized.' }, 403);
    let languages: ReturnType<typeof languagesForSave>;
    try {
      languages = languagesForSave(b, prev ?? undefined);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Invalid document languages.' }, 400);
    }
    const defaultContent = languages.translations[languages.defaultLang]!;
    const title = defaultContent.title;

    if (prev) {
      if (!canMutateDocument(prev, user, groupRoles)) {
        return json({ error: 'You do not have permission to edit this document.' }, 403);
      }
      if (!isDocumentEditable(prev.status)) {
        return json(
          {
            error:
              '결재 상신 중이거나 승인·발송 완료된 공문은 수정할 수 없습니다. 초안 또는 반려 상태에서만 편집 가능합니다.',
          },
          409
        );
      }
      const existingVersions = Array.isArray(prev.versions) ? [...prev.versions] : [];
      if (existingVersions.length === 0) {
        const initSnap = createVersionSnapshot(prev, {
          savedBy: prev.createdBy,
          savedAt: prev.updatedAt,
          changeSummary: 'Initial draft',
          versionNumber: 1,
        });
        await insertVersionSnapshot(db, prev.id, initSnap);
        existingVersions.push(initSnap);
      }

      const requestedStatus: DocumentStatus =
        b.status === 'draft' || b.status === 'pending_approval' ? b.status : prev.status;

      const approverRows = await db
        .prepare("SELECT m.id, m.full_name, CASE WHEN m.role = 'admin' THEN 'admin' ELSE 'approver' END AS role, m.status FROM members m LEFT JOIN group_memberships gm ON gm.member_id = m.id AND gm.group_code = ? WHERE m.role = 'admin' OR gm.group_role = 'approver'")
        .bind(branchCode)
        .all<{ id: string; full_name: string; role: MemberRole; status: MemberStatus }>();
      const eligibleApprovers = approverRows.results.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        role: r.role,
        status: r.status,
      }));

      const updated: OfficialDocument = {
        ...prev,
        docNumber: String(b.docNumber || prev.docNumber).trim(),
        branchCode,
        category: String(b.category || prev.category).trim(),
        tags: b.tags !== undefined ? normalizeTags(b.tags as string[]) : prev.tags ?? [],
        title,
        ...languages,
        senderName: String(b.senderName || prev.senderName).trim(),
        senderOrg: String(b.senderOrg || prev.senderOrg).trim(),
        recipientName: String(b.recipientName || '').trim(),
        recipientOrg: String(b.recipientOrg || '').trim(),
        recipientEmail: String(b.recipientEmail || '').trim(),
        recipientMemberIds: b.recipientMemberIds !== undefined
          ? await sanitizeRecipientMemberIds(db, b.recipientMemberIds)
          : prev.recipientMemberIds,
        ccLine: String(b.ccLine || '').trim(),
        bodyHtml: defaultContent.bodyHtml,
        securityLevel: (b.securityLevel || prev.securityLevel) as SecurityLevel,
        status: requestedStatus,
        design: sanitizeDocumentDesign(b.design as Partial<DocumentDesign> | undefined, prev.design),
        approvalSteps: Array.isArray(b.approvalSteps) || branchCode !== prev.branchCode
          ? sanitizeSubmittedApprovalSteps(b.approvalSteps ?? prev.approvalSteps, eligibleApprovers)
          : prev.approvalSteps,
        attachments,
        versions: existingVersions,
        updatedAt: now,
      };

      const diff = computeVersionDiff(prev, updated);
      const snapshot = createVersionSnapshot(updated, {
        savedBy: user.loginId,
        savedAt: now,
        changeSummary: diff.summary,
      });

      const save = db
        .prepare(
          `UPDATE official_documents
           SET doc_number = ?, branch_code = ?, category = ?, title = ?,
               sender_name = ?, sender_org = ?, recipient_name = ?, recipient_org = ?,
               recipient_email = ?, recipient_member_ids_json = ?, cc_line = ?,
               body_html = ?, security_level = ?, status = ?, design_json = ?,
               approval_steps_json = ?, attachments_json = ?, tags_json = ?, updated_at = ?,
               default_lang = ?, title_ko = ?, content_ko = ?, title_en = ?, content_en = ?, title_id = ?, content_id = ?
           WHERE id = ? AND ${attachmentOwnershipGuard}`
        )
        .bind(
          updated.docNumber,
          updated.branchCode,
          updated.category,
          updated.title,
          updated.senderName,
          updated.senderOrg,
          updated.recipientName,
          updated.recipientOrg,
          updated.recipientEmail,
          JSON.stringify(updated.recipientMemberIds),
          updated.ccLine,
          updated.bodyHtml,
          updated.securityLevel,
          updated.status,
          JSON.stringify(updated.design),
          JSON.stringify(updated.approvalSteps),
          JSON.stringify(updated.attachments),
          JSON.stringify(updated.tags ?? []),
          updated.updatedAt,
          ...languageColumnValues(updated),
          updated.id,
          JSON.stringify(attachments),
          updated.id,
          user.id
        );
      const [saved] = await db.batch([save, ...attachmentClaims(db, attachments, updated.id, user.id)]);
      if (!saved.meta?.changes) return json({ error: 'One or more attachments are not authorized.' }, 403);
      await insertVersionSnapshot(db, updated.id, snapshot);
      updated.versions = [snapshot, ...existingVersions].slice(0, 50);
      if (prev.status !== 'pending_approval' && updated.status === 'pending_approval') {
        const firstApprover = updated.approvalSteps.find((step) => step.status === 'pending');
        if (firstApprover) {
          await insertNotification(
            db,
            firstApprover.approverId,
            updated.id,
            'approval_requested',
            `Approval requested: ${updated.docNumber}`
          );
        }
      }
      return json({ document: updated });
    }

    const existingNumsRes = await db.prepare('SELECT doc_number FROM official_documents').all<{ doc_number: string }>();
    const docNumber =
      typeof b.docNumber === 'string' && b.docNumber.trim()
        ? b.docNumber.trim()
        : generateOfficialDocNumber({
            branchCode,
            year: new Date().getFullYear(),
            existingDocNumbers: existingNumsRes.results.map((r) => r.doc_number),
          });

    const approverRows = await db
      .prepare("SELECT m.id, m.full_name, CASE WHEN m.role = 'admin' THEN 'admin' ELSE 'approver' END AS role, m.status FROM members m LEFT JOIN group_memberships gm ON gm.member_id = m.id AND gm.group_code = ? WHERE m.role = 'admin' OR gm.group_role = 'approver'")
      .bind(branchCode)
      .all<{ id: string; full_name: string; role: MemberRole; status: MemberStatus }>();
    const eligibleApprovers = approverRows.results.map((r) => ({
      id: r.id,
      fullName: r.full_name,
      role: r.role,
      status: r.status,
    }));

    const created: OfficialDocument = {
      id: `doc-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(2)))}`,
      docNumber,
      branchCode,
      direction: b.direction === 'inbound' ? 'inbound' : 'outbound',
      category: String(b.category || '일반공문').trim(),
      tags: normalizeTags(b.tags as string[] | undefined),
      title,
      ...languages,
      senderName: String(b.senderName || user.fullName).trim(),
      senderOrg: String(b.senderOrg || '한국센터글로벌네트워크').trim(),
      recipientName: String(b.recipientName || '').trim(),
      recipientOrg: String(b.recipientOrg || '').trim(),
      recipientEmail: String(b.recipientEmail || '').trim(),
      recipientMemberIds: await sanitizeRecipientMemberIds(db, b.recipientMemberIds),
      ccLine: String(b.ccLine || '').trim(),
      bodyHtml: defaultContent.bodyHtml,
      securityLevel: (b.securityLevel || 'internal') as SecurityLevel,
      status: b.status === 'pending_approval' ? 'pending_approval' : 'draft',
      design: sanitizeDocumentDesign(b.design as Partial<DocumentDesign> | undefined, DEFAULT_DESIGN),
      approvalSteps: sanitizeSubmittedApprovalSteps(b.approvalSteps, eligibleApprovers),
      attachments,
      dispatches: [],
      versions: [],
      createdBy: user.loginId,
      createdAt: now,
      updatedAt: now,
    };

    const initialSnapshot = createVersionSnapshot(created, {
      savedBy: user.loginId,
      savedAt: now,
      changeSummary: 'Initial draft',
      versionNumber: 1,
    });
    created.versions = [initialSnapshot];

    const save = db
      .prepare(
        `INSERT INTO official_documents (
          id, doc_number, branch_code, direction, category, title,
          sender_name, sender_org, recipient_name, recipient_org, recipient_email,
          recipient_member_ids_json, cc_line, body_html, security_level, status,
          design_json, approval_steps_json, attachments_json, dispatches_json,
          created_by, created_at, updated_at, issued_at, tags_json,
          default_lang, title_ko, content_ko, title_en, content_en, title_id, content_id
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE ${attachmentOwnershipGuard}`
      )
      .bind(
        created.id,
        created.docNumber,
        created.branchCode,
        created.direction,
        created.category,
        created.title,
        created.senderName,
        created.senderOrg,
        created.recipientName,
        created.recipientOrg,
        created.recipientEmail,
        JSON.stringify(created.recipientMemberIds),
        created.ccLine,
        created.bodyHtml,
        created.securityLevel,
        created.status,
        JSON.stringify(created.design),
        JSON.stringify(created.approvalSteps),
        JSON.stringify(created.attachments),
        JSON.stringify(created.dispatches),
        created.createdBy,
        created.createdAt,
        created.updatedAt,
        null,
        JSON.stringify(created.tags ?? []),
        ...languageColumnValues(created),
        JSON.stringify(attachments),
        created.id,
        user.id
      );
    const [saved] = await db.batch([save, ...attachmentClaims(db, attachments, created.id, user.id)]);
    if (!saved.meta?.changes) return json({ error: 'One or more attachments are not authorized.' }, 403);
    await insertVersionSnapshot(db, created.id, initialSnapshot);
    if (created.status === 'pending_approval') {
      const firstApprover = created.approvalSteps.find((step) => step.status === 'pending');
      if (firstApprover) {
        await insertNotification(
          db,
          firstApprover.approverId,
          created.id,
          'approval_requested',
          `Approval requested: ${created.docNumber}`
        );
      }
    }
    return json({ document: created }, 201);
  }

  // Documents: Revert to historical version
  const revertMatch = /^\/api\/documents\/([^/]+)\/versions\/([^/]+)\/revert$/.exec(path);
  if (revertMatch && method === 'POST') {
    const docId = decodeURIComponent(revertMatch[1]);
    const versionId = decodeURIComponent(revertMatch[2]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canMutateDocument(doc, user, groupRoles)) {
      return json({ error: 'You do not have permission to revert this document.' }, 403);
    }
    if (!isDocumentEditable(doc.status)) {
      return json(
        {
          error:
            '결재 상신 중이거나 승인·발송 완료된 공문은 이전 버전으로 복원할 수 없습니다.',
        },
        409
      );
    }
    const result = revertDocumentToVersion(doc, versionId, user.loginId, new Date().toISOString());
    if (!result.ok) return json({ error: result.error }, 404);

    const reverted = result.document;
    await db
      .prepare(
        `UPDATE official_documents
         SET doc_number = ?, category = ?, title = ?, sender_name = ?, sender_org = ?,
             recipient_name = ?, recipient_org = ?, recipient_email = ?, cc_line = ?,
             body_html = ?, security_level = ?, design_json = ?, tags_json = ?, updated_at = ?,
             default_lang = ?, title_ko = ?, content_ko = ?, title_en = ?, content_en = ?, title_id = ?, content_id = ?
         WHERE id = ?`
      )
      .bind(
        reverted.docNumber,
        reverted.category,
        reverted.title,
        reverted.senderName,
        reverted.senderOrg,
        reverted.recipientName,
        reverted.recipientOrg,
        reverted.recipientEmail,
        reverted.ccLine,
        reverted.bodyHtml,
        reverted.securityLevel,
        JSON.stringify(reverted.design),
        JSON.stringify(reverted.tags ?? []),
        reverted.updatedAt,
        ...languageColumnValues(reverted),
        reverted.id
      )
      .run();

    if (reverted.versions?.[0]) {
      await insertVersionSnapshot(db, reverted.id, reverted.versions[0]);
    }
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'doc_reverted',
      targetId: reverted.id,
      detail: `Reverted ${reverted.docNumber} to v${result.targetVersion.versionNumber}`,
      jurisdiction: 'GLOBAL',
    });
    return json({ document: reverted });
  }

  // Documents: Electronic Approval decision
  const approvalMatch = /^\/api\/documents\/([^/]+)\/approval$/.exec(path);
  if (approvalMatch && method === 'POST') {
    const docId = decodeURIComponent(approvalMatch[1]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (doc.status !== 'pending_approval') {
      return json({ error: 'Only documents awaiting approval can be approved or rejected.' }, 409);
    }
    if (!isAdmin && groupRoles.get(doc.branchCode) !== 'approver') {
      return json({ error: 'Group approver privileges required.' }, 403);
    }

    const b = (await request.json().catch(() => ({}))) as { decision?: string; comment?: string };
    const decision = b.decision === 'rejected' ? 'rejected' : 'approved';
    const comment = typeof b.comment === 'string' ? b.comment : '';
    const now = new Date().toISOString();
    const result = applyApprovalDecision({
      steps: doc.approvalSteps,
      actorId: user.id,
      actorRole: isAdmin ? 'admin' : 'approver',
      decision,
      comment,
      actedAtIso: now,
    });
    if (!result.ok) return json({ error: result.error }, 400);

    doc.approvalSteps = result.steps;
    doc.status = result.nextDocumentStatus;
    doc.updatedAt = now;

    if (result.nextDocumentStatus === 'approved') {
      doc.issuedAt = doc.issuedAt || now;
      let verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
      if (!verificationToken) {
        verificationToken = randomBase64Url(18);
        const expiresAt = new Date(Date.now() + 365 * 86400 * 1000).toISOString();
        await db
          .prepare(
            'INSERT INTO share_links (token, document_id, passcode_hash, disable_download, expires_at, created_by, created_at, views_count) VALUES (?, ?, NULL, 1, ?, ?, ?, 0)'
          )
          .bind(verificationToken, doc.id, expiresAt, user.loginId, now)
          .run();

        const qrRecord: DispatchRecord = {
          id: `disp-qr-${Date.now()}`,
          channel: 'verification_qr',
          target: `#/share/${verificationToken}`,
          dispatchedBy: user.loginId,
          dispatchedAt: now,
          shareToken: verificationToken,
          expiresAt,
          passcodeProtected: false,
          disableDownload: true,
          status: 'delivered',
        };
        doc.dispatches.unshift(qrRecord);
      }
      doc.verificationToken = verificationToken;
    }

    await db
      .prepare(
        'UPDATE official_documents SET approval_steps_json = ?, status = ?, dispatches_json = ?, issued_at = ?, updated_at = ? WHERE id = ?'
      )
      .bind(
        JSON.stringify(doc.approvalSteps),
        doc.status,
        JSON.stringify(doc.dispatches),
        doc.issuedAt || null,
        doc.updatedAt,
        doc.id
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'approval_acted',
      targetId: doc.id,
      detail: `${doc.docNumber} ${decision}${comment ? ` — ${comment.slice(0, 80)}` : ''}`,
      jurisdiction: 'GLOBAL',
    });
    const author = await db
      .prepare('SELECT id FROM members WHERE login_id = ? AND status = ?')
      .bind(doc.createdBy, 'active')
      .first<{ id: string }>();
    if (author && author.id !== user.id) {
      await insertNotification(
        db,
        author.id,
        doc.id,
        'approval_updated',
        `${decision === 'approved' ? 'Approval granted' : 'Changes requested'}: ${doc.docNumber}`
      );
    }
    const nextApprover = doc.approvalSteps
      .filter((step) => step.status === 'pending')
      .sort((a, b) => a.order - b.order)[0];
    if (nextApprover && nextApprover.approverId !== user.id) {
      await insertNotification(
        db,
        nextApprover.approverId,
        doc.id,
        'approval_requested',
        `Approval requested: ${doc.docNumber}`
      );
    }
    return json({ document: doc });
  }

  // Documents: Dispatch (Portal / Email / Secure Share Link)
  const dispatchMatch = /^\/api\/documents\/([^/]+)\/dispatch$/.exec(path);
  if (dispatchMatch && method === 'POST') {
    const docId = decodeURIComponent(dispatchMatch[1]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canMutateDocument(doc, user, groupRoles)) {
      return json({ error: 'You do not have permission to dispatch this document.' }, 403);
    }
    if (!isDocumentDispatchable(doc.status)) {
      return json(
        {
          error:
            '최종 전자결재 승인이 완료된 공문만 발송하거나 보안 공유 링크를 생성할 수 있습니다.',
        },
        403
      );
    }

    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const channel = b.channel;
    const now = new Date().toISOString();

    if (channel === 'share_link') {
      const expireDays = Math.min(90, Math.max(1, Number(b.expireDays) || 7));
      const passcode = typeof b.passcode === 'string' ? b.passcode.trim() : '';
      const disableDownload = b.disableDownload !== false;
      const token = randomBase64Url(18);
      const expiresAt = new Date(Date.now() + expireDays * 86400 * 1000).toISOString();
      const passcodeHash = passcode ? await hashPasswordPbkdf2(passcode) : null;

      await db
        .prepare(
          'INSERT INTO share_links (token, document_id, passcode_hash, disable_download, expires_at, created_by, created_at, views_count) VALUES (?, ?, ?, ?, ?, ?, ?, 0)'
        )
        .bind(token, doc.id, passcodeHash, disableDownload ? 1 : 0, expiresAt, user.loginId, now)
        .run();

      const record: DispatchRecord = {
        id: `disp-${Date.now()}`,
        channel: 'share_link',
        target: `#/share/${token}`,
        dispatchedBy: user.loginId,
        dispatchedAt: now,
        shareToken: token,
        expiresAt,
        passcodeProtected: Boolean(passcode),
        disableDownload,
        status: 'delivered',
      };
      doc.dispatches.unshift(record);
      if (doc.status === 'approved') {
        doc.status = 'sent';
        doc.issuedAt = doc.issuedAt || now;
      }
      doc.verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
      doc.updatedAt = now;
      await db
        .prepare('UPDATE official_documents SET dispatches_json = ?, status = ?, issued_at = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(doc.dispatches), doc.status, doc.issuedAt || null, doc.updatedAt, doc.id)
        .run();
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'share_link_created',
        targetId: doc.id,
        detail: `Created secure link for ${doc.docNumber} (expires ${expiresAt.slice(0, 10)})`,
        jurisdiction: 'GLOBAL',
      });
      return json({ document: doc, dispatch: record });
    }

    if (channel === 'email' || channel === 'portal') {
      const target = String(b.target || doc.recipientEmail || doc.recipientOrg || 'All Recipients').trim();
      const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
      const existingArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
      const officialPdfKey = existingArchive.officialPdfKey;
      const officialPdfSha256 = existingArchive.officialPdfSha256;
      let deliveryMode: 'resend' | 'simulated' | undefined;
      let recordStatus: DispatchRecord['status'] = 'delivered';

      if (channel === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) || target.length > 160) {
          return json({ error: '유효한 수신 이메일 주소를 입력해 주세요.' }, 400);
        }

        const rawPdfBase64 = typeof b.pdfBase64 === 'string' ? b.pdfBase64.trim() : '';
        if (rawPdfBase64 || officialPdfKey) {
          return json({ error: 'Sending client-supplied official PDFs is disabled until trusted PDF generation is available.' }, 503);
        }
        const verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
        const appOrigin = resolveSafeAppOrigin(env.APP_URL);
        const verificationUrl = verificationToken
          ? `${appOrigin}/#/share/${encodeURIComponent(verificationToken)}`
          : undefined;
        const issuedAtForEmail = doc.issuedAt || now;
        const emailHtml = buildOfficialTransmittalEmailHtml({
          docNumber: doc.docNumber,
          title: doc.title,
          senderOrg: doc.senderOrg,
          senderName: doc.senderName,
          recipientOrg: doc.recipientOrg,
          recipientName: doc.recipientName,
          issuedAt: issuedAtForEmail,
          verificationUrl,
          pdfSha256: officialPdfSha256,
        });

        const resendApiKey = env.RESEND_API_KEY?.trim();
        if (resendApiKey) {
          const mailFrom = env.MAIL_FROM?.trim() || 'KCN Secretariat <official@koreancenter.net>';
          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: mailFrom,
              to: [target],
              subject: `[공문] ${doc.title} (${doc.docNumber})`,
              html: emailHtml,
            }),
          });
          if (!resendRes.ok) {
            const errText = await resendRes.text().catch(() => '');
            return json(
              {
                error: `Resend 이메일 발송 실패 (${resendRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
              },
              502
            );
          }
          deliveryMode = 'resend';
          recordStatus = 'delivered';
        } else {
          deliveryMode = 'simulated';
          recordStatus = 'delivered (simulated)';
        }
      }

      const record: DispatchRecord = {
        id: `disp-${Date.now()}`,
        channel,
        target,
        dispatchedBy: user.loginId,
        dispatchedAt: now,
        ...(officialPdfKey
          ? { pdfKey: officialPdfKey, pdfSha256: officialPdfSha256, pdfFileName: safeFileName }
          : {}),
        ...(deliveryMode ? { deliveryMode } : {}),
        status: recordStatus,
      };
      doc.dispatches.unshift(record);
      doc.status = 'sent';
      doc.issuedAt = doc.issuedAt || now;
      doc.verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
      doc.officialPdfKey = officialPdfKey;
      doc.officialPdfSha256 = officialPdfSha256;
      doc.updatedAt = now;
      await db
        .prepare('UPDATE official_documents SET dispatches_json = ?, status = ?, issued_at = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(doc.dispatches), doc.status, doc.issuedAt || null, doc.updatedAt, doc.id)
        .run();
      await insertAudit(db, {
        actorLoginId: user.loginId,
        action: 'doc_dispatched',
        targetId: doc.id,
        detail: `Dispatched ${doc.docNumber} via ${channel}${deliveryMode ? ` (${deliveryMode})` : ''} to ${target}${officialPdfSha256 ? ` [sha256:${officialPdfSha256.slice(0, 12)}]` : ''}`,
        jurisdiction: 'GLOBAL',
      });
      if (channel === 'portal') {
        for (const recipientId of doc.recipientMemberIds) {
          await insertNotification(
            db,
            recipientId,
            doc.id,
            'access_granted',
            `Document delivered to portal inbox: ${doc.docNumber}`
          );
        }
      }
      return json({
        document: doc,
        dispatch: record,
        officialPdfUrl: officialPdfKey
          ? `/api/documents/${encodeURIComponent(doc.id)}/official-pdf`
          : undefined,
        deliveryMode,
      });
    }

    return json({ error: 'Unsupported dispatch channel.' }, 400);
  }

  // Authenticated Official Archived PDF Download
  const officialPdfMatch = /^\/api\/documents\/([^/]+)\/official-pdf$/.exec(path);
  if (officialPdfMatch && method === 'GET') {
    const docId = decodeURIComponent(officialPdfMatch[1]);
    const doc = await loadDocumentWithVersions(db, docId);
    if (!doc) return json({ error: 'Document not found.' }, 404);
    if (!canAccessDocument(doc, user)) {
      return json({ error: 'You do not have permission to access this document.' }, 403);
    }
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    if (!pdfArchive.officialPdfKey) {
      return json({ error: 'Archived official PDF not found for this document.' }, 404);
    }
    const obj = await env.R2_DOCS.get(pdfArchive.officialPdfKey);
    if (!obj) {
      return json({ error: 'Archived official PDF object not found in R2.' }, 404);
    }
    const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  // Templates: Create
  if (path === '/api/templates' && method === 'POST') {
    if (!canWriteDocuments(user, groupRoles)) {
      return json({ error: 'Document author or higher role is required.' }, 403);
    }
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = String(b.name || '').trim();
    if (!name) return json({ error: 'Template name is required.' }, 400);
    const tpl: DocumentTemplate = {
      id: `tpl-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(2)))}`,
      name,
      category: String(b.category || '일반공문').trim(),
      description: String(b.description || '').trim(),
      defaultTitle: String(b.defaultTitle || name).trim(),
      bodyHtml: String(b.bodyHtml || '<p></p>'),
      design: (b.design as DocumentDesign) || DEFAULT_DESIGN,
      securityLevel: (b.securityLevel || 'internal') as SecurityLevel,
      tags: normalizeTags(b.tags as string[] | undefined),
      isSystem: false,
      createdAt: new Date().toISOString(),
    };
    await db
      .prepare(
        'INSERT INTO document_templates (id, name, category, description, default_title, body_html, design_json, security_level, is_system, created_at, tags_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)'
      )
      .bind(
        tpl.id,
        tpl.name,
        tpl.category,
        tpl.description,
        tpl.defaultTitle,
        tpl.bodyHtml,
        JSON.stringify(tpl.design),
        tpl.securityLevel,
        tpl.createdAt,
        JSON.stringify(tpl.tags ?? [])
      )
      .run();
    return json({ template: tpl }, 201);
  }

  // Templates: Delete (Admin only, non-system)
  const tplDeleteMatch = /^\/api\/templates\/([^/]+)$/.exec(path);
  if (tplDeleteMatch && method === 'DELETE') {
    if (!isAdmin) return json({ error: 'Administrator privileges required.' }, 403);
    const tplId = decodeURIComponent(tplDeleteMatch[1]);
    const existing = await db
      .prepare('SELECT id, is_system FROM document_templates WHERE id = ?')
      .bind(tplId)
      .first<{ id: string; is_system: number }>();
    if (!existing || existing.is_system) {
      return json({ error: 'Custom template not found.' }, 404);
    }
    await db.prepare('DELETE FROM document_templates WHERE id = ? AND is_system = 0').bind(tplId).run();
    return json({ ok: true });
  }

  // --- Official Document Design Studio APIs (D1) ---
  if (path === '/api/design/presets' && method === 'POST') {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const type = b.type === 'footer' ? 'footer' : b.type === 'header' ? 'header' : null;
    if (!type) return json({ error: 'Preset type must be "header" or "footer".' }, 400);
    const groupCode = typeof b.groupCode === 'string' && b.groupCode.trim()
      ? b.groupCode.trim().slice(0, 80)
      : null;
    if (!canManageDesignLibrary(user, groupRoles, groupCode)) {
      return json({ error: 'Group administrator or Super Admin privileges required.' }, 403);
    }
    if (groupCode && !(await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(groupCode).first())) {
      return json({ error: 'Design group not found.' }, 404);
    }
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return json({ error: '프리셋 이름을 입력해 주세요.' }, 400);
    const description = String(b.description || '').trim().slice(0, 200);
    const html = String(b.html || '<p></p>').slice(0, 250_000);
    const logoAssetId = typeof b.logoAssetId === 'string' && b.logoAssetId.trim() ? b.logoAssetId.trim() : undefined;
    const rawLogoUrl = typeof b.logoUrl === 'string' ? b.logoUrl.trim() : undefined;
    const logoUrl = rawLogoUrl && isSafeDesignImageUrl(rawLogoUrl) ? rawLogoUrl : undefined;
    const logoPosition: DesignLogoPosition =
      b.logoPosition === 'center' || b.logoPosition === 'right' ? b.logoPosition : 'left';
    const logoHeightPx = Math.min(140, Math.max(20, Number(b.logoHeightPx) || (type === 'header' ? 48 : 32)));
    const showDivider = b.showDivider !== false;
    const isDefault = Boolean(b.isDefault);
    const now = new Date().toISOString();

    await ensureDesignTables(db);
    if (!(await designAssetsBelongToScope(db, [logoAssetId], groupCode))) {
      return json({ error: 'Preset references an asset outside this design library.' }, 400);
    }
    const requestedId = typeof b.id === 'string' && b.id.trim() ? b.id.trim() : '';
    const existing = requestedId
      ? await db.prepare('SELECT * FROM design_section_presets WHERE id = ? AND type = ?').bind(requestedId, type).first<Record<string, unknown>>()
      : null;
    if (existing && (typeof existing.group_code === 'string' ? existing.group_code : null) !== groupCode) {
      return json({ error: 'Preset not found in this design library.' }, 404);
    }

    if (isDefault) {
      await db.prepare(
        'UPDATE design_section_presets SET is_default = 0 WHERE type = ? AND group_code IS ?'
      ).bind(type, groupCode).run();
    }

    let saved: DesignSectionPreset;
    if (existing) {
      const prev = rowToDesignPreset(existing);
      saved = {
        ...prev,
        name,
        description,
        html,
        groupCode,
        logoAssetId,
        logoUrl,
        logoPosition,
        logoHeightPx,
        showDivider,
        isDefault,
        updatedAt: now,
      };
      await db
        .prepare(
          `UPDATE design_section_presets
           SET name = ?, description = ?, html = ?, logo_asset_id = ?, logo_url = ?,
               logo_position = ?, logo_height_px = ?, show_divider = ?, is_default = ?, updated_at = ?
           WHERE id = ? AND group_code IS ?`
        )
        .bind(
          saved.name,
          saved.description,
          saved.html,
          saved.logoAssetId ?? null,
          saved.logoUrl ?? null,
          saved.logoPosition ?? 'left',
          saved.logoHeightPx ?? 48,
          saved.showDivider ? 1 : 0,
          saved.isDefault ? 1 : 0,
          saved.updatedAt,
          saved.id,
          groupCode
        )
        .run();
    } else {
      const id = `${type === 'header' ? 'hdr' : 'ftr'}-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(2)))}`;
      saved = {
        id,
        type,
        name,
        description,
        html,
        groupCode,
        logoAssetId,
        logoUrl,
        logoPosition,
        logoHeightPx,
        showDivider,
        isDefault,
        createdBy: user.loginId,
        createdAt: now,
        updatedAt: now,
      };
      await db
        .prepare(
          `INSERT INTO design_section_presets (
            id, type, name, description, html, logo_asset_id, logo_url, group_code,
            logo_position, logo_height_px, show_divider, is_default,
            created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          saved.id,
          saved.type,
          saved.name,
          saved.description,
          saved.html,
          saved.logoAssetId ?? null,
          saved.logoUrl ?? null,
          saved.groupCode ?? null,
          saved.logoPosition ?? 'left',
          saved.logoHeightPx ?? 48,
          saved.showDivider ? 1 : 0,
          saved.isDefault ? 1 : 0,
          saved.createdBy,
          saved.createdAt,
          saved.updatedAt
        )
        .run();
    }

    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'design_updated',
      targetId: saved.id,
      detail: `${groupCode ? `[${groupCode}] ` : '[shared] '}${existing ? 'Updated' : 'Created'} ${type} preset "${saved.name}"`,
      jurisdiction: 'GLOBAL',
    });
    const designLibrary = await loadDesignLibrary(db, groupCode);
    return json({ preset: saved, designLibrary }, existing ? 200 : 201);
  }

  const presetDeleteMatch = /^\/api\/design\/presets\/([^/]+)$/.exec(path);
  if (presetDeleteMatch && method === 'DELETE') {
    const presetId = decodeURIComponent(presetDeleteMatch[1]);
    await ensureDesignTables(db);
    const existing = await db
      .prepare('SELECT id, name, type, group_code FROM design_section_presets WHERE id = ?')
      .bind(presetId)
      .first<{ id: string; name: string; type: string; group_code: string | null }>();
    if (!existing) return json({ error: '프리셋을 찾을 수 없습니다.' }, 404);
    const groupCode = existing.group_code;
    if (!canManageDesignLibrary(user, groupRoles, groupCode)) {
      return json({ error: '프리셋을 찾을 수 없습니다.' }, 404);
    }
    await db.prepare('DELETE FROM design_section_presets WHERE id = ? AND group_code IS ?')
      .bind(presetId, groupCode).run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'design_updated',
      targetId: presetId,
      detail: `${groupCode ? `[${groupCode}] ` : '[shared] '}Deleted ${existing.type} preset "${existing.name}"`,
      jurisdiction: 'GLOBAL',
    });
    const designLibrary = await loadDesignLibrary(db, groupCode);
    return json({ designLibrary });
  }

  if (path === '/api/design/assets' && method === 'POST') {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const groupCode = typeof b.groupCode === 'string' && b.groupCode.trim()
      ? b.groupCode.trim().slice(0, 80)
      : null;
    if (!canManageDesignLibrary(user, groupRoles, groupCode)) {
      return json({ error: 'Group administrator or Super Admin privileges required.' }, 403);
    }
    if (groupCode && !(await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(groupCode).first())) {
      return json({ error: 'Design group not found.' }, 404);
    }
    const name = String(b.name || '').trim().slice(0, 80);
    const category = normalizeAssetCategory(b.category);
    const dataUrl = typeof b.dataUrl === 'string' ? b.dataUrl.trim() : '';
    const mimeType = typeof b.mimeType === 'string' ? b.mimeType.trim().toLowerCase() : '';
    if (!name) return json({ error: '이미지 이름을 입력해 주세요.' }, 400);
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType) || !isSafeDesignImageUrl(dataUrl)) {
      return json({ error: 'PNG, JPG, WebP, GIF 형식의 안전한 이미지만 등록할 수 있습니다.' }, 400);
    }
    if (dataUrl.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) {
      return json({ error: '이미지 크기가 허용 제한을 초과했습니다.' }, 413);
    }

    await ensureDesignTables(db);
    const asset: DesignAsset = {
      id: `ast-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(2)))}`,
      groupCode,
      name,
      category,
      dataUrl,
      mimeType,
      width: typeof b.width === 'number' && Number.isFinite(b.width) ? Math.round(b.width) : undefined,
      height: typeof b.height === 'number' && Number.isFinite(b.height) ? Math.round(b.height) : undefined,
      createdBy: user.loginId,
      createdAt: new Date().toISOString(),
    };
    await db
      .prepare(
        'INSERT INTO design_assets (id, name, category, data_url, mime_type, width, height, group_code, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        asset.id,
        asset.name,
        asset.category,
        asset.dataUrl,
        asset.mimeType,
        asset.width ?? null,
        asset.height ?? null,
        asset.groupCode ?? null,
        asset.createdBy,
        asset.createdAt
      )
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'design_updated',
      targetId: asset.id,
      detail: `${groupCode ? `[${groupCode}] ` : '[shared] '}Uploaded ${asset.category} image asset "${asset.name}"`,
      jurisdiction: 'GLOBAL',
    });
    const designLibrary = await loadDesignLibrary(db, groupCode);
    return json({ asset, designLibrary }, 201);
  }

  const assetDeleteMatch = /^\/api\/design\/assets\/([^/]+)$/.exec(path);
  if (assetDeleteMatch && method === 'DELETE') {
    const assetId = decodeURIComponent(assetDeleteMatch[1]);
    await ensureDesignTables(db);
    const existing = await db
      .prepare('SELECT id, name, category, group_code FROM design_assets WHERE id = ?')
      .bind(assetId)
      .first<{ id: string; name: string; category: string; group_code: string | null }>();
    if (!existing) return json({ error: '이미지를 찾을 수 없습니다.' }, 404);
    const groupCode = existing.group_code;
    if (!canManageDesignLibrary(user, groupRoles, groupCode)) {
      return json({ error: '이미지를 찾을 수 없습니다.' }, 404);
    }
    await db.prepare('DELETE FROM design_assets WHERE id = ? AND group_code IS ?')
      .bind(assetId, groupCode).run();
    await db
      .prepare('UPDATE design_section_presets SET logo_asset_id = NULL, logo_url = NULL WHERE logo_asset_id = ? AND group_code IS ?')
      .bind(assetId, groupCode)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'design_updated',
      targetId: assetId,
      detail: `${groupCode ? `[${groupCode}] ` : '[shared] '}Deleted ${existing.category} image asset "${existing.name}"`,
      jurisdiction: 'GLOBAL',
    });
    const designLibrary = await loadDesignLibrary(db, groupCode);
    return json({ designLibrary });
  }

  if (path === '/api/design/defaults' && method === 'POST') {
    const body = (await request.json().catch(() => ({}))) as {
      design?: Partial<DocumentDesign>;
      groupCode?: string | null;
    };
    const groupCode = typeof body.groupCode === 'string' && body.groupCode.trim()
      ? body.groupCode.trim().slice(0, 80)
      : null;
    if (!canManageDesignLibrary(user, groupRoles, groupCode)) {
      return json({ error: 'Group administrator or Super Admin privileges required.' }, 403);
    }
    if (groupCode && !(await db.prepare('SELECT code FROM member_groups WHERE code = ?').bind(groupCode).first())) {
      return json({ error: 'Design group not found.' }, 404);
    }
    const b = (body.design ?? body ?? {}) as Partial<DocumentDesign>;
    const currentLib = await loadDesignLibrary(db, groupCode);
    const next = sanitizeDocumentDesign(b, {
      ...DEFAULT_DOCUMENT_DESIGN,
      ...currentLib.defaultDesign,
    });
    if (!(await designAssetsBelongToScope(
      db,
      [next.sealAssetId, next.backgroundAssetId],
      groupCode
    )) || !(await designPresetsBelongToScope(
      db,
      [next.headerPresetId, next.footerPresetId],
      groupCode
    ))) {
      return json({ error: 'Design references an asset or preset outside this design library.' }, 400);
    }
    const updatedAt = new Date().toISOString();
    if (groupCode) {
      await db
        .prepare(
          `INSERT INTO group_design_defaults (group_code, design_json, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(group_code) DO UPDATE SET
             design_json = excluded.design_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
        )
        .bind(groupCode, JSON.stringify(next), user.loginId, updatedAt)
        .run();
    } else {
      await db
        .prepare(
          "INSERT INTO system_config (key, value, updated_at) VALUES ('default_document_design', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
        )
        .bind(JSON.stringify(next), updatedAt)
        .run();
    }
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'design_updated',
      targetId: groupCode ? `default-design:${groupCode}` : 'default-design',
      detail: `Updated ${groupCode ? `${groupCode} group` : 'shared'} default official document design configuration`,
      jurisdiction: 'GLOBAL',
    });
    const designLibrary = await loadDesignLibrary(db, groupCode);
    return json({ designLibrary });
  }

  // R2 Upload (5MB max payload)
  if (path === '/api/r2/upload' && method === 'POST') {
    if (!isAdmin && ![...groupRoles.values()].some((role) => role === 'author' || role === 'group_admin')) {
      return json({ error: 'Document author or higher role is required.' }, 403);
    }
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const body = (await request.json().catch(() => ({}))) as {
      fileName?: string;
      contentType?: string;
      dataBase64?: string;
    };
    const safeName = String(body.fileName || 'attachment.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
    if (dataBase64.length > 7 * 1024 * 1024) {
      return json({ error: 'Attachment exceeds 5MB limit.' }, 413);
    }
    let raw: Uint8Array;
    try {
      raw = Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0));
    } catch {
      return json({ error: 'Invalid base64 payload.' }, 400);
    }
    if (raw.byteLength > 5 * 1024 * 1024) {
      return json({ error: 'Attachment exceeds 5MB limit.' }, 413);
    }
    const key = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeName}`;
    const safeContentType = String(body.contentType || 'application/octet-stream').slice(0, 120);
    await env.R2_DOCS.put(key, raw.buffer as ArrayBuffer, {
      httpMetadata: { contentType: safeContentType },
    });
    const uploadedAt = new Date().toISOString();
    await db.prepare('INSERT INTO attachment_ownership (r2_key, document_id, uploaded_by, created_at) VALUES (?, NULL, ?, ?)')
      .bind(key, user.id, uploadedAt).run();
    return json(
      {
        key,
        fileName: safeName,
        sizeBytes: raw.byteLength,
        contentType: safeContentType,
        uploadedAt,
      },
      201
    );
  }

  // R2 Download
  if (path.startsWith('/api/r2/') && method === 'GET') {
    if (!env.R2_DOCS) {
      return json({ error: 'Cloudflare R2 binding (R2_DOCS) is not configured.' }, 503);
    }
    const key = path.slice('/api/r2/'.length);
    if (!/^[a-zA-Z0-9._-]+$/.test(key)) return json({ error: 'Invalid key.' }, 400);
    const owner = await db.prepare('SELECT document_id, uploaded_by FROM attachment_ownership WHERE r2_key = ?')
      .bind(key).first<{ document_id: string | null; uploaded_by: string | null }>();
    if (!owner) return json({ error: 'Attachment ownership is unavailable.' }, 403);
    if (!isAdmin) {
      const pendingUpload = owner.document_id === null && owner.uploaded_by === user.id;
      const docRow = owner.document_id
        ? await db.prepare('SELECT * FROM official_documents WHERE id = ?').bind(owner.document_id).first<Record<string, unknown>>()
        : null;
      const doc = docRow ? rowToDocument(docRow) : null;
      if (!pendingUpload && !(doc && doc.attachments.some((attachment) => attachment.key === key) && canAccessDocument(doc, user))) {
        return json({ error: 'You do not have permission to access this attachment.' }, 403);
      }
    }
    const obj = await env.R2_DOCS.get(key);
    if (!obj) return json({ error: 'Not found.' }, 404);
    return new Response(obj.body, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${key}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
        'Cache-Control': 'no-store',
      },
    });
  }

  return json({ error: 'API route not found.' }, 404);
}