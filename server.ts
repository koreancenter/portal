import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import compression from 'compression';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_DESIGN_LIBRARY,
  DEFAULT_DOCUMENT_DESIGN,
  DEFAULT_MEMBER_GROUPS,
  SEED_AUDIT_LOGS,
  SEED_DOCUMENTS,
  SEED_FOOTER_PRESETS,
  SEED_HEADER_PRESETS,
  SEED_MEMBERS,
  SEED_TEMPLATES,
} from './src/data/seedData';
import type {
  AuthUser,
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageType,
  ChatRoom,
  ChatRoomMember,
  DesignAsset,
  DesignLibrary,
  DesignLogoPosition,
  DesignSectionPreset,
  DocumentDesign,
  DocumentTemplate,
  DocumentReviewItem,
  FinanceAccount,
  FinanceTransaction,
  GroupMembership,
  GroupRole,
  Invoice,
  InvoiceBillToSnapshot,
  Member,
  MemberGroup,
  MemberRole,
  MessengerManager,
  OfficialDocument,
  PrivacyAuditEntry,
  UserNotification,
} from './src/types';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_DESIGN_ASSET_DATA_URL_LENGTH,
  isSafeDesignImageUrl,
  normalizeAssetCategory,
  sanitizeDocumentDesign,
} from './src/utils/designAssets';
import {
  canDownloadR2Attachment,
  resolveSafeAppOrigin,
  sanitizeSubmittedApprovalSteps,
} from './src/utils/security';
import {
  applyApprovalDecision,
  extractVerificationToken,
  isDocumentDispatchable,
  isDocumentEditable,
} from './src/utils/approval';
import { applyBulkDocumentAction } from './src/utils/docBulk';
import { generateOfficialDocNumber, normalizeTags } from './src/utils/docNumber';
import { getDocumentLanguages, isDocumentLanguage, languagesForSave } from './src/utils/documentLanguages';
import {
  computeVersionDiff,
  createVersionSnapshot,
  revertDocumentToVersion,
} from './src/utils/docVersions';
import {
  buildOfficialTransmittalEmailHtml,
  extractOfficialPdfArchive,
  sanitizePdfPathSegment,
} from './src/utils/officialPdf';
import {
  PASSWORD_RESET_TTL_MINUTES,
  buildPasswordResetEmailHtml,
  validateNewPassword,
} from './src/utils/password';
import { anonymizeMemberRecord, generateMemberLoginId, maskEmail, maskPhone } from './src/utils/privacy';
import {
  isCurrencyCode,
  isFinanceAccountType,
  isValidDateOnly,
  normalizeCurrencyAmount,
} from './src/utils/finance';
import {
  computeInvoiceTotals,
  generateInvoiceNumber,
  isInvoiceStatus,
} from './src/utils/invoice';
import { buildDmKey } from './src/utils/messenger';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_LOGIN_ID = (process.env.ADMIN_LOGIN_ID || 'kcn-admin').trim();
const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

const DATA_DIR = path.resolve(process.cwd(), '.kcn_data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const R2_DIR = path.resolve(DATA_DIR, 'r2');

interface ShareLinkRecord {
  token: string;
  documentId: string;
  passcodeHash?: string;
  disableDownload: boolean;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
  viewsCount: number;
}

interface PasswordResetTokenRecord {
  tokenHash: string;
  memberId: string;
  loginId: string;
  expiresAt: string;
  createdAt: string;
  usedAt?: string;
}

interface ServerStore {
  adminPasswordHash: string | null;
  adminSessionVersion: number;
  memberCredentials: Record<string, string>; // loginId -> scrypt hash
  memberSessionVersions: Record<string, number>;
  memberMustChangePassword: Record<string, boolean>;
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  members: Member[];
  documents: OfficialDocument[];
  templates: DocumentTemplate[];
  designLibrary: DesignLibrary;
  shareLinks: Record<string, ShareLinkRecord>;
  passwordResetTokens: Record<string, PasswordResetTokenRecord>; // sha256(token) -> record
  auditLogs: PrivacyAuditEntry[];
  reviewItems: DocumentReviewItem[];
  notifications: UserNotification[];
  financeAccounts: FinanceAccount[];
  financeTransactions: FinanceTransaction[];
  invoices: Invoice[];
  messengerManagers: MessengerManager[];
  chatRooms: ChatRoom[];
  chatMessages: ChatMessage[];
}

function defaultFinanceAccounts(): FinanceAccount[] {
  const ts = '2026-01-01T00:00:00.000Z';
  return [
    { id: 'acc-org-krw-bank', groupCode: null, name: 'KRW 기본 통장', accountType: 'bank', currency: 'KRW', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
    { id: 'acc-org-krw-cash', groupCode: null, name: 'KRW 현금 금고', accountType: 'cash', currency: 'KRW', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
    { id: 'acc-org-usd-bank', groupCode: null, name: 'USD Bank Account', accountType: 'bank', currency: 'USD', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
    { id: 'acc-org-usd-cash', groupCode: null, name: 'USD Petty Cash', accountType: 'cash', currency: 'USD', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
    { id: 'acc-org-idr-bank', groupCode: null, name: 'IDR Bank Account', accountType: 'bank', currency: 'IDR', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
    { id: 'acc-org-idr-cash', groupCode: null, name: 'IDR Petty Cash', accountType: 'cash', currency: 'IDR', openingBalance: 0, isActive: true, createdAt: ts, updatedAt: ts },
  ];
}

interface AuthSession extends AuthUser {
  sessionVersion: number;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function generateStrongPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(14);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function signSessionToken(user: AuthUser, sessionVersion: number): string {
  const payload = Buffer.from(
    JSON.stringify({ ...user, sessionVersion, exp: Date.now() + 1000 * 60 * 60 * 12 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): AuthSession | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AuthUser & {
      exp?: number;
      sessionVersion?: number;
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

function ensureStorageDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(R2_DIR, { recursive: true });
}

function loadStore(): ServerStore {
  ensureStorageDirs();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as ServerStore;
      if (Array.isArray(parsed.members) && Array.isArray(parsed.documents)) {
        let migrated = false;
        if (!Array.isArray(parsed.reviewItems)) {
          migrated = true;
          parsed.reviewItems = [];
        }
        if (!Array.isArray(parsed.notifications)) {
          migrated = true;
          parsed.notifications = [];
        }
        if (!Array.isArray(parsed.financeAccounts)) {
          migrated = true;
          parsed.financeAccounts = defaultFinanceAccounts();
        }
        if (!Array.isArray(parsed.financeTransactions)) {
          migrated = true;
          parsed.financeTransactions = [];
        }
        if (!Array.isArray(parsed.invoices)) {
          migrated = true;
          parsed.invoices = [];
        }
        if (!Array.isArray(parsed.messengerManagers)) {
          migrated = true;
          parsed.messengerManagers = [];
        }
        if (!Array.isArray(parsed.chatRooms)) {
          migrated = true;
          parsed.chatRooms = [];
        }
        if (!Array.isArray(parsed.chatMessages)) {
          migrated = true;
          parsed.chatMessages = [];
        }
        const seedById = new Map(SEED_DOCUMENTS.map((d) => [d.id, d]));
        parsed.documents = parsed.documents.map((doc) => {
          let nextDoc = {
            ...doc,
            accessMemberIds: Array.isArray(doc.accessMemberIds) ? doc.accessMemberIds : [],
            accessMode: doc.accessMode === 'restricted' ? 'restricted' as const : 'inherit' as const,
          };
          if (!Array.isArray(doc.accessMemberIds) || !doc.accessMode) migrated = true;
          const seeded = seedById.get(doc.id);
          if (!Array.isArray(nextDoc.tags)) {
            migrated = true;
            nextDoc = {
              ...nextDoc,
              tags: seeded?.tags ? [...seeded.tags] : [],
            };
          }
          if (!Array.isArray(nextDoc.versions) || nextDoc.versions.length === 0) {
            migrated = true;
            if (seeded && seeded.updatedAt === nextDoc.updatedAt && seeded.versions?.length) {
              nextDoc = { ...nextDoc, versions: structuredClone(seeded.versions) };
            } else {
              nextDoc = {
                ...nextDoc,
                versions: [
                  createVersionSnapshot(nextDoc, {
                    savedBy: nextDoc.createdBy,
                    savedAt: nextDoc.updatedAt,
                    changeSummary: 'Initial draft',
                    versionNumber: 1,
                  }),
                ],
              };
            }
          }
          return nextDoc;
        });
        if (!Array.isArray(parsed.groups) || parsed.groups.length === 0) {
          migrated = true;
          parsed.groups = structuredClone(DEFAULT_MEMBER_GROUPS);
        }
        if (!Array.isArray(parsed.groupMemberships)) {
          migrated = true;
          parsed.groupMemberships = parsed.members
            .filter((member) => parsed.groups.some((group) => group.code === member.branchCode))
            .map((member) => ({
              groupCode: member.branchCode,
              memberId: member.id,
              groupRole: 'viewer' as const,
              createdAt: member.createdAt,
            }));
        }
        if (!parsed.passwordResetTokens || typeof parsed.passwordResetTokens !== 'object') {
          migrated = true;
          parsed.passwordResetTokens = {};
        }
        if (!Number.isSafeInteger(parsed.adminSessionVersion) || parsed.adminSessionVersion < 0) {
          migrated = true;
          parsed.adminSessionVersion = 0;
        }
        if (!parsed.memberSessionVersions || typeof parsed.memberSessionVersions !== 'object') {
          migrated = true;
          parsed.memberSessionVersions = {};
        }
        if (!parsed.memberMustChangePassword || typeof parsed.memberMustChangePassword !== 'object') {
          migrated = true;
          parsed.memberMustChangePassword = {};
        }
        if (!parsed.designLibrary || typeof parsed.designLibrary !== 'object') {
          migrated = true;
          parsed.designLibrary = structuredClone(DEFAULT_DESIGN_LIBRARY);
        } else {
          if (!Array.isArray(parsed.designLibrary.headerPresets) || parsed.designLibrary.headerPresets.length === 0) {
            migrated = true;
            parsed.designLibrary.headerPresets = structuredClone(SEED_HEADER_PRESETS);
          }
          if (!Array.isArray(parsed.designLibrary.footerPresets) || parsed.designLibrary.footerPresets.length === 0) {
            migrated = true;
            parsed.designLibrary.footerPresets = structuredClone(SEED_FOOTER_PRESETS);
          }
          if (!Array.isArray(parsed.designLibrary.assets)) {
            migrated = true;
            parsed.designLibrary.assets = [];
          }
          if (!parsed.designLibrary.defaultDesign) {
            migrated = true;
            parsed.designLibrary.defaultDesign = structuredClone(DEFAULT_DOCUMENT_DESIGN);
          }
        }
        if (migrated) saveStore(parsed);
        return parsed;
      }
    } catch {
      // Fall through to clean seeded state if file is unreadable
    }
  }
  const initial: ServerStore = {
    adminPasswordHash: null,
    adminSessionVersion: 0,
    memberCredentials: {},
    memberSessionVersions: {},
    memberMustChangePassword: {},
    groups: structuredClone(DEFAULT_MEMBER_GROUPS),
    groupMemberships: SEED_MEMBERS
      .filter((member) => DEFAULT_MEMBER_GROUPS.some((group) => group.code === member.branchCode))
      .map((member) => ({
        groupCode: member.branchCode,
        memberId: member.id,
        groupRole: 'viewer',
        createdAt: member.createdAt,
      })),
    members: structuredClone(SEED_MEMBERS),
    documents: structuredClone(SEED_DOCUMENTS),
    templates: structuredClone(SEED_TEMPLATES),
    designLibrary: structuredClone(DEFAULT_DESIGN_LIBRARY),
    shareLinks: {},
    passwordResetTokens: {},
    auditLogs: structuredClone(SEED_AUDIT_LOGS),
    reviewItems: [],
    notifications: [],
    financeAccounts: defaultFinanceAccounts(),
    financeTransactions: [],
    invoices: [],
    messengerManagers: [],
    chatRooms: [],
    chatMessages: [],
  };
  saveStore(initial);
  return initial;
}

function saveStore(store: ServerStore): void {
  ensureStorageDirs();
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function addAudit(store: ServerStore, entry: Omit<PrivacyAuditEntry, 'id' | 'timestamp'>): void {
  store.auditLogs.unshift({
    ...entry,
    id: `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
  });
  if (store.auditLogs.length > 250) {
    store.auditLogs = store.auditLogs.slice(0, 250);
  }
}

function addNotification(
  store: ServerStore,
  recipientId: string,
  documentId: string,
  kind: UserNotification['kind'],
  title: string,
  reviewItemId?: string
): void {
  store.notifications.unshift({
    id: `ntf-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    recipientId,
    documentId,
    reviewItemId,
    kind,
    title: title.slice(0, 180),
    createdAt: new Date().toISOString(),
  });
  if (store.notifications.length > 3000) store.notifications.length = 3000;
}

function userNotifications(store: ServerStore, recipientId: string): UserNotification[] {
  return store.notifications.filter((notification) => notification.recipientId === recipientId).slice(0, 50);
}

interface AuthedRequest extends Request {
  authUser?: AuthSession;
}

function requireAuth(store: ServerStore): (req: AuthedRequest, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const user = token ? verifySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.id === 'admin-root') {
      if (user.sessionVersion !== store.adminSessionVersion) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
    } else {
      const member = store.members.find((m) => m.id === user.id && m.status === 'active');
      if (
        !member ||
        member.loginId !== user.loginId ||
        member.role !== user.role ||
        user.sessionVersion !== (store.memberSessionVersions[member.id] ?? 0) ||
        user.mustChangePassword !== (store.memberMustChangePassword[member.id] ?? false)
      ) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (
        user.mustChangePassword &&
        req.path !== '/api/auth/change-password' &&
        req.path !== '/api/auth/session'
      ) {
        res.status(403).json({ error: 'You must change your temporary password before continuing.' });
        return;
      }
    }
    req.authUser = user;
    next();
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (req.authUser?.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function canManageMembers(user: AuthUser): boolean {
  return user.role === 'admin' || user.role === 'author';
}

function requireMemberManager(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || !canManageMembers(req.authUser)) {
    res.status(403).json({ error: 'Member management privileges required.' });
    return;
  }
  next();
}

// Sliding-window in-memory rate limiter for auth & passcode routes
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
  if (rateBuckets.size > 5000) {
    for (const [k, list] of rateBuckets) {
      if (list.every((ts) => now - ts >= windowMs)) rateBuckets.delete(k);
    }
  }
  return false;
}

function getClientIp(req: Request): string {
  return req.socket.remoteAddress || 'unknown';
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

function canWriteDocuments(user: AuthUser): boolean {
  return user.role === 'admin' || user.role === 'approver' || user.role === 'author';
}

function canMutateDocument(doc: OfficialDocument, user: AuthUser): boolean {
  if (!canWriteDocuments(user)) return false;
  return user.role === 'admin' || doc.createdBy === user.loginId;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET?.trim()) {
    throw new Error('SESSION_SECRET must be configured in production.');
  }
  const store = loadStore();

  app.use(express.json({ limit: '10mb' }));

  // Global baseline security headers (iframe-safe; no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'"
      );
    }
    next();
  });

  // Strict No-Cookie & Cache safety headers for API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, runtime: 'local-d1-r2-compatible', cookies: false });
  });

  // Auth status (checks process.env.ADMIN_PASSCODE or claimed bootstrap hash)
  app.get('/api/auth/status', (_req, res) => {
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const initialized = Boolean(envPasscode || store.adminPasswordHash);
    res.json({
      initialized,
      adminLoginId: ADMIN_LOGIN_ID,
      runtime: 'Cloudflare Pages · D1 + R2 Compatible',
    });
  });

  app.get('/api/auth/session', requireAuth(store), (req: AuthedRequest, res) => {
    const { sessionVersion: _sessionVersion, ...authUser } = req.authUser!;
    res.json({ user: authUser });
  });

  // One-time first-run admin bootstrap (locks itself permanently once claimed or env is set)
  app.post('/api/auth/bootstrap', (req, res) => {
    if (isRateLimited(`bootstrap:${getClientIp(req)}`, 10, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many attempts. Please try again shortly.' });
      return;
    }
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode || store.adminPasswordHash) {
      res.status(409).json({ error: 'Administrator account is already initialized.' });
      return;
    }
    const setupSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
    if (!setupSecret) {
      res.status(503).json({ error: 'Administrator setup is disabled until ADMIN_BOOTSTRAP_SECRET is configured.' });
      return;
    }
    const supplied = typeof req.body?.setupSecret === 'string' ? req.body.setupSecret : '';
    const expectedHash = crypto.createHash('sha256').update(setupSecret).digest();
    const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
    if (!crypto.timingSafeEqual(expectedHash, suppliedHash)) {
      res.status(403).json({ error: 'Invalid administrator setup secret.' });
      return;
    }
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    store.adminPasswordHash = hashPassword(password);
    saveStore(store);

    const user: AuthUser = {
      id: 'admin-root',
      loginId: ADMIN_LOGIN_ID,
      fullName: '한국센터 중앙관리자',
      role: 'admin',
      branchCode: 'HQ',
      branchName: '서울 본부',
    };
    res.json({ token: signSessionToken(user, store.adminSessionVersion), user });
  });

  // Sign in (Admin or Admin-Issued Member — no public signup)
  app.post('/api/auth/login', (req, res) => {
    const loginId = typeof req.body?.loginId === 'string' ? req.body.loginId.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length > 128) {
      res.status(400).json({ error: 'Invalid credentials.' });
      return;
    }
    if (isRateLimited(`login:${getClientIp(req)}:${loginId.toLowerCase()}`, 15, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
      return;
    }
    if (!loginId || !password) {
      res.status(400).json({ error: 'Login ID and password are required.' });
      return;
    }

    if (loginId === ADMIN_LOGIN_ID) {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      let valid = false;
      if (envPasscode) {
        const a = Buffer.from(password, 'utf8');
        const b = Buffer.from(envPasscode, 'utf8');
        valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      } else if (store.adminPasswordHash) {
        valid = verifyPassword(password, store.adminPasswordHash);
      }
      if (!valid) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }
      const user: AuthUser = {
        id: 'admin-root',
        loginId: ADMIN_LOGIN_ID,
        fullName: '한국센터 중앙관리자',
        role: 'admin',
        branchCode: 'HQ',
        branchName: '서울 본부',
        passwordManagedByEnv: Boolean(envPasscode),
      };
      res.json({ token: signSessionToken(user, store.adminSessionVersion), user });
      return;
    }

    const member = store.members.find((m) => m.loginId === loginId && m.status === 'active');
    const hash = store.memberCredentials[loginId];
    if (!member || !hash || !verifyPassword(password, hash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    const user: AuthUser = {
      id: member.id,
      loginId: member.loginId,
      fullName: member.fullName,
      role: member.role,
      branchCode: member.branchCode,
      branchName: member.branchName,
      mustChangePassword: store.memberMustChangePassword[member.id] ?? false,
    };
    res.json({ token: signSessionToken(user, store.memberSessionVersions[member.id] ?? 0), user });
  });

  // Request password reset (Public — strictly non-enumerating, stores SHA-256 hash only)
  app.post('/api/auth/forgot-password', async (req, res) => {
    const clientIp = getClientIp(req);
    const loginId = typeof req.body?.loginId === 'string' ? req.body.loginId.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (
      isRateLimited(`forgot-ip:${clientIp}`, 10, 15 * 60 * 1000) ||
      isRateLimited(`forgot-acct:${clientIp}:${loginId.toLowerCase()}`, 5, 15 * 60 * 1000)
    ) {
      res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    if (!loginId || loginId.length > 64 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      res.status(400).json({ error: '유효한 로그인 아이디와 등록된 이메일 주소를 입력해 주세요.' });
      return;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // Prune expired reset tokens
    for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
      if (new Date(rec.expiresAt).getTime() <= nowMs || rec.usedAt) {
        delete store.passwordResetTokens[k];
      }
    }

    const member = store.members.find(
      (m) =>
        m.status === 'active' &&
        m.loginId.toLowerCase() === loginId.toLowerCase() &&
        m.email.trim().toLowerCase() === email
    );

    if (member) {
      // Invalidate any prior unused tokens for this member
      for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
        if (rec.memberId === member.id) {
          delete store.passwordResetTokens[k];
        }
      }

      const rawToken = crypto.randomBytes(24).toString('base64url');
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(nowMs + PASSWORD_RESET_TTL_MINUTES * 60 * 1000).toISOString();

      store.passwordResetTokens[tokenHash] = {
        tokenHash,
        memberId: member.id,
        loginId: member.loginId,
        expiresAt,
        createdAt: nowIso,
      };

      addAudit(store, {
        actorLoginId: member.loginId,
        action: 'password_reset_requested',
        targetId: member.id,
        detail: `Password reset requested for ${member.loginId}`,
        jurisdiction: member.jurisdiction,
      });
      saveStore(store);

      const resendApiKey = process.env.RESEND_API_KEY?.trim();
      if (resendApiKey) {
        const mailFrom = process.env.MAIL_FROM?.trim() || 'KCN Secretariat <official@koreancenter.net>';
        const appOrigin = resolveSafeAppOrigin(process.env.APP_URL);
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
          // Do not expose mail transport details or account existence to unauthenticated callers
        }
      }
    }

    res.json({ ok: true, expiresInMinutes: PASSWORD_RESET_TTL_MINUTES });
  });

  // Complete password reset using single-use token (Public)
  app.post('/api/auth/reset-password', (req, res) => {
    const clientIp = getClientIp(req);
    if (isRateLimited(`reset-pw:${clientIp}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: '시도 횟수가 초과되었습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!token || !/^[A-Za-z0-9_-]{16,128}$/.test(token)) {
      res.status(400).json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' });
      return;
    }

    const validation = validateNewPassword(newPassword);
    if (!validation.ok) {
      res.status(400).json({
        error:
          validation.code === 'max_length'
            ? '비밀번호는 최대 128자까지 설정할 수 있습니다.'
            : '비밀번호는 8자 이상이어야 합니다.',
      });
      return;
    }

    const tokenHash = sha256Hex(token);
    const record = store.passwordResetTokens[tokenHash];
    const nowMs = Date.now();
    if (!record || record.usedAt || new Date(record.expiresAt).getTime() <= nowMs) {
      res.status(400).json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' });
      return;
    }

    const member = store.members.find((m) => m.id === record.memberId && m.status === 'active');
    if (!member) {
      delete store.passwordResetTokens[tokenHash];
      saveStore(store);
      res.status(400).json({ error: '유효하지 않거나 만료된 비밀번호 재설정 코드입니다.' });
      return;
    }

    const nowIso = new Date(nowMs).toISOString();
    store.memberCredentials[member.loginId] = hashPassword(newPassword);
    store.memberSessionVersions[member.id] = (store.memberSessionVersions[member.id] ?? 0) + 1;
    store.memberMustChangePassword[member.id] = false;
    member.updatedAt = nowIso;

    // Atomically revoke this token and any other pending reset tokens for this member
    for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
      if (rec.memberId === member.id || k === tokenHash) {
        delete store.passwordResetTokens[k];
      }
    }

    addAudit(store, {
      actorLoginId: member.loginId,
      action: 'password_reset_completed',
      targetId: member.id,
      detail: `Password reset completed via recovery token for ${member.loginId}`,
      jurisdiction: member.jurisdiction,
    });
    saveStore(store);

    res.json({ ok: true, loginId: member.loginId });
  });

  // Change own password (Authenticated — verifies current password)
  app.post('/api/auth/change-password', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (isRateLimited(`change-pw:${getClientIp(req)}:${user.loginId.toLowerCase()}`, 10, 5 * 60 * 1000)) {
      res.status(429).json({ error: '비밀번호 변경 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!currentPassword) {
      res.status(400).json({ error: '현재 비밀번호를 입력해 주세요.' });
      return;
    }

    const validation = validateNewPassword(newPassword, currentPassword);
    if (!validation.ok) {
      const msg =
        validation.code === 'same_as_current'
          ? '새 비밀번호는 현재 비밀번호와 달라야 합니다.'
          : validation.code === 'max_length'
          ? '비밀번호는 최대 128자까지 설정할 수 있습니다.'
          : '비밀번호는 8자 이상이어야 합니다.';
      res.status(400).json({ error: msg });
      return;
    }

    if (user.id === 'admin-root') {
      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      if (envPasscode) {
        res.status(409).json({
          error: '관리자 비밀번호는 서버 환경 변수(ADMIN_PASSCODE)로 관리되고 있어 포털에서 변경할 수 없습니다.',
        });
        return;
      }
      if (!store.adminPasswordHash || !verifyPassword(currentPassword, store.adminPasswordHash)) {
        res.status(401).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
        return;
      }
      store.adminPasswordHash = hashPassword(newPassword);
      store.adminSessionVersion += 1;
      addAudit(store, {
        actorLoginId: user.loginId,
        action: 'password_changed',
        targetId: user.id,
        detail: `Administrator ${user.loginId} changed account password`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      const refreshedUser: AuthUser = { ...user, passwordManagedByEnv: false };
      res.json({ ok: true, token: signSessionToken(refreshedUser, store.adminSessionVersion) });
      return;
    }

    const member = store.members.find((m) => m.id === user.id && m.status === 'active');
    const existingHash = member ? store.memberCredentials[member.loginId] : undefined;
    if (!member || !existingHash) {
      res.status(404).json({ error: '활성 회원 계정을 찾을 수 없습니다.' });
      return;
    }
    if (!verifyPassword(currentPassword, existingHash)) {
      res.status(401).json({ error: '현재 비밀번호가 올바르지 않습니다.' });
      return;
    }

    store.memberCredentials[member.loginId] = hashPassword(newPassword);
    store.memberSessionVersions[member.id] = (store.memberSessionVersions[member.id] ?? 0) + 1;
    store.memberMustChangePassword[member.id] = false;
    member.updatedAt = new Date().toISOString();
    for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
      if (rec.memberId === member.id) {
        delete store.passwordResetTokens[k];
      }
    }
    addAudit(store, {
      actorLoginId: member.loginId,
      action: 'password_changed',
      targetId: member.id,
      detail: `Member ${member.loginId} changed account password`,
      jurisdiction: member.jurisdiction,
    });
    saveStore(store);
    res.json({
      ok: true,
      token: signSessionToken(
        { ...user, mustChangePassword: false },
        store.memberSessionVersions[member.id]
      ),
    });
  });

  // Public Secure Share Link Viewer (token + optional passcode + expiry check)
  app.post('/api/share/:token/access', (req, res) => {
    const token = String(req.params.token || '').trim();
    if (isRateLimited(`share:${getClientIp(req)}:${token.slice(0, 24)}`, 20, 5 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many passcode attempts. Please wait a few minutes.' });
      return;
    }
    const record = store.shareLinks[token];
    if (!record) {
      res.status(404).json({ error: 'Invalid or revoked share link.' });
      return;
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      res.status(410).json({ error: 'Share link has expired.' });
      return;
    }
    if (record.passcodeHash) {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      if (!passcode) {
        res.status(200).json({ requiresPasscode: true, token: record.token, expiresAt: record.expiresAt });
        return;
      }
      if (passcode.length > 128 || !verifyPassword(passcode, record.passcodeHash)) {
        res.status(401).json({ requiresPasscode: true, error: 'Incorrect passcode.' });
        return;
      }
    }
    const doc = store.documents.find((d) => d.id === record.documentId);
    if (!doc) {
      res.status(404).json({ error: 'Document no longer exists.' });
      return;
    }
    record.viewsCount += 1;
    saveStore(store);

    if (extractVerificationToken(doc.dispatches, doc.verificationToken) === token) {
      res.json({
        token,
        verificationOnly: true,
        docNumber: doc.docNumber,
        status: doc.status,
        issuedAt: doc.issuedAt,
        expiresAt: record.expiresAt,
      });
      return;
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    res.json({
      token: record.token,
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
      verificationToken: extractVerificationToken(doc.dispatches, doc.verificationToken) || record.token,
      officialPdfKey: pdfArchive.officialPdfKey,
      officialPdfSha256: pdfArchive.officialPdfSha256,
      hasArchivedPdf: Boolean(pdfArchive.officialPdfKey),
      securityLevel: doc.securityLevel,
      bodyHtml: doc.bodyHtml,
      design: doc.design,
      approvalSteps: doc.approvalSteps,
      disableDownload: record.disableDownload,
      expiresAt: record.expiresAt,
    });
  });

  // Public Secure Share Link Archived PDF Download (enforces expiry, passcode, and disableDownload)
  app.post('/api/share/:token/pdf', (req, res) => {
    const token = String(req.params.token || '');
    const record = store.shareLinks[token];
    if (!record) {
      res.status(404).json({ error: 'Invalid or revoked share link.' });
      return;
    }
    if (new Date(record.expiresAt).getTime() < Date.now()) {
      res.status(410).json({ error: 'Share link has expired.' });
      return;
    }
    if (record.disableDownload) {
      res.status(403).json({ error: 'PDF download is disabled for this controlled share link.' });
      return;
    }
    if (record.passcodeHash) {
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
      if (!passcode || passcode.length > 128 || !verifyPassword(passcode, record.passcodeHash)) {
        res.status(401).json({ error: 'Valid passcode required.' });
        return;
      }
    }
    const doc = store.documents.find((d) => d.id === record.documentId);
    if (!doc) {
      res.status(404).json({ error: 'Document no longer exists.' });
      return;
    }
    if (extractVerificationToken(doc.dispatches, doc.verificationToken) === token) {
      res.status(403).json({ error: 'Verification links do not permit PDF downloads.' });
      return;
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    if (!pdfArchive.officialPdfKey) {
      res.status(404).json({ error: 'Archived official PDF not found for this document.' });
      return;
    }
    const resolvedPath = path.resolve(R2_DIR, pdfArchive.officialPdfKey);
    if (!resolvedPath.startsWith(R2_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Archived official PDF file is unavailable.' });
      return;
    }
    const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.download(resolvedPath, safeFileName);
  });

  const withVerificationToken = (doc: OfficialDocument): OfficialDocument => {
    const verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    return {
      ...doc,
      ...(verificationToken ? { verificationToken } : {}),
      ...(pdfArchive.officialPdfKey ? { officialPdfKey: pdfArchive.officialPdfKey } : {}),
      ...(pdfArchive.officialPdfSha256 ? { officialPdfSha256: pdfArchive.officialPdfSha256 } : {}),
    };
  };

  // --- Authenticated APIs (Role- & Ownership-Scoped) ---
  app.get('/api/bootstrap', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const isAdmin = user.role === 'admin';
    const isMemberManager = canManageMembers(user);
    const managedGroupCodes = new Set(
      store.groupMemberships
        .filter((membership) => membership.memberId === user.id && membership.groupRole === 'group_admin')
        .map((membership) => membership.groupCode)
    );
    const managedMemberIds = new Set(
      store.groupMemberships
        .filter((membership) => managedGroupCodes.has(membership.groupCode))
        .map((membership) => membership.memberId)
    );
    const scopedMembers = isMemberManager
      ? store.members
      : store.members.map((m) =>
          m.id === user.id || managedMemberIds.has(m.id) || m.status === 'anonymized'
            ? m
            : {
                ...m,
                email: maskEmail(m.email),
                phone: maskPhone(m.phone),
              }
        );
    const scopedDocuments = store.documents
      .filter((d) => canAccessDocument(d, user))
      .map(withVerificationToken);
    const scopedAuditLogs = isAdmin
      ? store.auditLogs
      : store.auditLogs.filter((entry) => entry.actorLoginId === user.loginId);
    res.json({
      groups: store.groups,
      groupMemberships: store.groupMemberships.filter((membership) => membership.memberId === user.id),
      members: scopedMembers,
      documents: scopedDocuments,
      templates: store.templates,
      designLibrary: store.designLibrary,
      auditLogs: scopedAuditLogs,
      notifications: userNotifications(store, user.id),
    });
  });

  app.get('/api/notifications', requireAuth(store), (req: AuthedRequest, res) => {
    res.json({ notifications: userNotifications(store, req.authUser!.id) });
  });

  app.post('/api/notifications/:id/read', requireAuth(store), (req: AuthedRequest, res) => {
    const notification = store.notifications.find(
      (item) => item.id === req.params.id && item.recipientId === req.authUser!.id
    );
    if (!notification || notification.readAt) {
      res.status(404).json({ error: 'Notification not found or already read.' });
      return;
    }
    notification.readAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true });
  });

  // Member Groups: Create or Update (Admin & Author)
  app.post('/api/groups', requireAuth(store), requireMemberManager, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const code = String(b.code || '').trim().toUpperCase();
    const name = String(b.name || '').trim();
    if (!/^[A-Z0-9_-]{2,10}$/.test(code)) {
      res.status(400).json({ error: '그룹 코드는 영문/숫자 2~10자여야 합니다.' });
      return;
    }
    if (!name || name.length > 40) {
      res.status(400).json({ error: '그룹명을 1~40자로 입력해 주세요.' });
      return;
    }
    const existingIdx = store.groups.findIndex((g) => g.code === code);
    if (existingIdx >= 0) {
      store.groups[existingIdx] = { code, name };
      for (const m of store.members) {
        if (m.branchCode === code) {
          m.branchName = name;
        }
      }
    } else {
      store.groups.push({ code, name });
    }
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'group_updated',
      targetId: code,
      detail: `${existingIdx >= 0 ? 'Updated' : 'Created'} member group ${code} (${name})`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(existingIdx >= 0 ? 200 : 201).json({ groups: store.groups, group: { code, name } });
  });

  // Member Groups: Delete (Admin & Author, unused only)
  app.delete('/api/groups/:code', requireAuth(store), requireMemberManager, (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    if (store.groups.length <= 1) {
      res.status(400).json({ error: '최소 1개 이상의 회원 그룹이 필요합니다.' });
      return;
    }
    const idx = store.groups.findIndex((g) => g.code === code);
    if (idx === -1) {
      res.status(404).json({ error: '회원 그룹을 찾을 수 없습니다.' });
      return;
    }
    const activeAssigned = store.members.some((m) => m.branchCode === code && m.status !== 'anonymized');
    if (activeAssigned) {
      res.status(409).json({ error: '소속 회원이 있는 그룹은 삭제할 수 없습니다.' });
      return;
    }
    const [removed] = store.groups.splice(idx, 1);
    store.groupMemberships = store.groupMemberships.filter((membership) => membership.groupCode !== code);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'group_deleted',
      targetId: removed.code,
      detail: `Deleted member group ${removed.code} (${removed.name})`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ groups: store.groups });
  });

  app.get('/api/groups/:code/members', requireAuth(store), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const isGroupAdmin = store.groupMemberships.some(
      (membership) =>
        membership.groupCode === code &&
        membership.memberId === req.authUser!.id &&
        membership.groupRole === 'group_admin'
    );
    if (req.authUser!.role !== 'admin' && !isGroupAdmin) {
      res.status(403).json({ error: 'Group administrator privileges required.' });
      return;
    }
    if (!store.groups.some((group) => group.code === code)) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    res.json({
      members: store.groupMemberships
        .filter((membership) => membership.groupCode === code)
        .map(({ memberId, groupRole, createdAt }) => ({ memberId, groupRole, createdAt })),
    });
  });

  app.post('/api/groups/:code/members/bulk', requireAuth(store), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const isAdmin = req.authUser!.role === 'admin';
    const isGroupAdmin = store.groupMemberships.some(
      (membership) =>
        membership.groupCode === code &&
        membership.memberId === req.authUser!.id &&
        membership.groupRole === 'group_admin'
    );
    if (!isAdmin && !isGroupAdmin) {
      res.status(403).json({ error: 'Group administrator privileges required.' });
      return;
    }
    if (!store.groups.some((group) => group.code === code)) {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }

    const action: unknown = req.body?.action;
    if (action !== 'set_role' && action !== 'remove') {
      res.status(400).json({ error: 'Invalid bulk membership action.' });
      return;
    }
    const rawIds: unknown = req.body?.memberIds;
    if (
      !Array.isArray(rawIds) ||
      rawIds.length === 0 ||
      rawIds.length > 200 ||
      rawIds.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      res.status(400).json({ error: 'Member IDs must be 1 to 200 unique non-empty strings.' });
      return;
    }
    const memberIds = rawIds.map((id) => id.trim());
    if (new Set(memberIds).size !== memberIds.length) {
      res.status(400).json({ error: 'Member IDs must be 1 to 200 unique non-empty strings.' });
      return;
    }

    let role: GroupRole | undefined;
    if (action === 'set_role') {
      const requestedRole: unknown = req.body?.groupRole;
      if (
        requestedRole !== 'group_admin' &&
        requestedRole !== 'approver' &&
        requestedRole !== 'author' &&
        requestedRole !== 'viewer'
      ) {
        res.status(400).json({ error: 'Invalid group role.' });
        return;
      }
      if (!isAdmin && requestedRole === 'group_admin') {
        res.status(403).json({ error: 'Only a super administrator can assign group administrators.' });
        return;
      }
      role = requestedRole;
    }

    for (const memberId of memberIds) {
      const member = store.members.find((candidate) => candidate.id === memberId);
      if (!member || (action === 'set_role' && member.status !== 'active')) {
        res.status(404).json({ error: 'One or more active members were not found.' });
        return;
      }
      const existing = store.groupMemberships.find(
        (membership) => membership.groupCode === code && membership.memberId === memberId
      );
      if (!isAdmin && (member.role === 'admin' || existing?.groupRole === 'group_admin')) {
        res.status(403).json({ error: 'Only a super administrator can manage one or more selected memberships.' });
        return;
      }
    }

    const now = new Date().toISOString();
    if (action === 'remove') {
      const removeSet = new Set(memberIds);
      store.groupMemberships = store.groupMemberships.filter(
        (membership) => membership.groupCode !== code || !removeSet.has(membership.memberId)
      );
    } else {
      for (const memberId of memberIds) {
        const existing = store.groupMemberships.find(
          (membership) => membership.groupCode === code && membership.memberId === memberId
        );
        if (existing) {
          existing.groupRole = role!;
        } else {
          store.groupMemberships.push({ groupCode: code, memberId, groupRole: role!, createdAt: now });
        }
      }
    }

    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'group_updated',
      targetId: code,
      detail:
        action === 'remove'
          ? `Bulk removed ${memberIds.length} member(s) from group ${code}`
          : `Bulk assigned ${memberIds.length} member(s) in group ${code} to role ${role}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({
      ok: true,
      updatedCount: memberIds.length,
      members: store.groupMemberships
        .filter((membership) => membership.groupCode === code)
        .map(({ memberId, groupRole, createdAt }) => ({ memberId, groupRole, createdAt })),
    });
  });

  app.put('/api/groups/:code/members/:memberId', requireAuth(store), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const memberId = String(req.params.memberId || '').trim();
    const isAdmin = req.authUser!.role === 'admin';
    const isGroupAdmin = store.groupMemberships.some(
      (membership) =>
        membership.groupCode === code &&
        membership.memberId === req.authUser!.id &&
        membership.groupRole === 'group_admin'
    );
    if (!isAdmin && !isGroupAdmin) {
      res.status(403).json({ error: 'Group administrator privileges required.' });
      return;
    }
    const member = store.members.find((candidate) => candidate.id === memberId && candidate.status === 'active');
    if (!store.groups.some((group) => group.code === code) || !member) {
      res.status(404).json({ error: 'Group or active member not found.' });
      return;
    }
    const existing = store.groupMemberships.find(
      (membership) => membership.groupCode === code && membership.memberId === memberId
    );
    if (!isAdmin && (member.role === 'admin' || existing?.groupRole === 'group_admin')) {
      res.status(403).json({ error: 'Only a super administrator can manage this membership.' });
      return;
    }
    const requestedRole: unknown = req.body?.groupRole;
    if (requestedRole !== 'group_admin' && requestedRole !== 'approver' && requestedRole !== 'author' && requestedRole !== 'viewer') {
      res.status(400).json({ error: 'Invalid group role.' });
      return;
    }
    const role = requestedRole;
    if (!isAdmin && role === 'group_admin') {
      res.status(403).json({ error: 'Only a super administrator can assign group administrators.' });
      return;
    }
    if (existing) {
      existing.groupRole = role;
    } else {
      store.groupMemberships.push({ groupCode: code, memberId, groupRole: role, createdAt: new Date().toISOString() });
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.delete('/api/groups/:code/members/:memberId', requireAuth(store), (req: AuthedRequest, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const memberId = String(req.params.memberId || '').trim();
    const isAdmin = req.authUser!.role === 'admin';
    const isGroupAdmin = store.groupMemberships.some(
      (membership) =>
        membership.groupCode === code &&
        membership.memberId === req.authUser!.id &&
        membership.groupRole === 'group_admin'
    );
    if (!isAdmin && !isGroupAdmin) {
      res.status(403).json({ error: 'Group administrator privileges required.' });
      return;
    }
    const member = store.members.find((candidate) => candidate.id === memberId && candidate.status === 'active');
    if (!store.groups.some((group) => group.code === code) || !member) {
      res.status(404).json({ error: 'Group or active member not found.' });
      return;
    }
    const existing = store.groupMemberships.find(
      (membership) => membership.groupCode === code && membership.memberId === memberId
    );
    if (!isAdmin && (member.role === 'admin' || existing?.groupRole === 'group_admin')) {
      res.status(403).json({ error: 'Only a super administrator can manage this membership.' });
      return;
    }
    store.groupMemberships = store.groupMemberships.filter(
      (membership) => membership.groupCode !== code || membership.memberId !== memberId
    );
    saveStore(store);
    res.json({ ok: true });
  });

  // Members: create & issue login ID + one-time strong password (Admin & Author; only Admin can create Admin accounts)
  app.post('/api/members', requireAuth(store), requireMemberManager, (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const fullName = String(b.fullName || '').trim();
    const email = String(b.email || '').trim();
    const organization = String(b.organization || '').trim();
    const branchCode = String(b.branchCode || 'HQ').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10) || 'HQ';
    const branchName = String(b.branchName || '서울 본부').trim();
    if (!fullName || !email || !organization) {
      res.status(400).json({ error: 'Full name, email, and organization are required.' });
      return;
    }

    const requestedRole: MemberRole =
      b.role === 'admin' || b.role === 'approver' || b.role === 'author' ? b.role : 'member';
    if (requestedRole !== 'member' && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: '관리자 및 결재자 권한 계정은 관리자만 발급할 수 있습니다.' });
      return;
    }

    const customLoginId = typeof b.loginId === 'string' ? b.loginId.trim().toLowerCase() : '';
    const loginId =
      customLoginId && /^[a-z0-9._-]{3,32}$/.test(customLoginId) && !store.members.some((m) => m.loginId === customLoginId)
        ? customLoginId
        : generateMemberLoginId(
            branchCode,
            store.members.map((m) => m.loginId)
          );

    const tempPassword = generateStrongPassword();
    const now = new Date().toISOString();
    const retentionDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 365 * 3).toISOString().slice(0, 10);

    const matchedGroup = store.groups.find((g) => g.code === branchCode);
    const resolvedGroupName = matchedGroup?.name || branchName;
    const member: Member = {
      id: `mem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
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
      jurisdiction: b.jurisdiction === 'ID' || b.jurisdiction === 'GLOBAL' ? b.jurisdiction : 'KR',
      consentPipa: Boolean(b.consentPipa),
      consentUuPdp: Boolean(b.consentUuPdp),
      consentCrossBorder: Boolean(b.consentCrossBorder),
      consentRecordedAt: now,
      retentionUntil: retentionDate,
      createdAt: now,
      updatedAt: now,
    };

    store.members.unshift(member);
    store.groupMemberships.push({
      groupCode: branchCode,
      memberId: member.id,
      groupRole: requestedRole === 'approver' ? 'approver' : requestedRole === 'author' ? 'author' : 'viewer',
      createdAt: now,
    });
    store.memberCredentials[loginId] = hashPassword(tempPassword);
    store.memberMustChangePassword[member.id] = true;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'member_created',
      targetId: member.id,
      detail: `Issued account ${loginId} (${member.branchCode})`,
      jurisdiction: member.jurisdiction,
    });
    saveStore(store);

    res.status(201).json({
      member,
      issuedCredentials: { loginId, temporaryPassword: tempPassword },
    });
  });

  app.patch('/api/members/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const member = store.members.find((candidate) => candidate.id === req.params.id);
    if (!member || member.status === 'anonymized') {
      res.status(404).json({ error: 'Active member not found.' });
      return;
    }
    const isAdmin = req.authUser!.role === 'admin';
    const allowedFields = new Set([
      'fullName',
      'email',
      'phone',
      'organization',
      'title',
      ...(isAdmin ? ['branchCode', 'role'] : []),
    ]);
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as Record<string, unknown>
      : {};
    const keys = Object.keys(body);
    if (keys.length === 0 || keys.some((key) => !allowedFields.has(key))) {
      res.status(!isAdmin && keys.some((key) => !['fullName', 'email', 'phone', 'organization', 'title'].includes(key)) ? 403 : 400)
        .json({ error: 'Invalid member update fields.' });
      return;
    }
    const stringFields = isAdmin ? ['fullName', 'email', 'phone', 'organization', 'title', 'branchCode'] : ['fullName', 'email', 'phone', 'organization', 'title'];
    if (keys.some((key) => stringFields.includes(key) && typeof body[key] !== 'string')) {
      res.status(400).json({ error: 'Member profile fields must be strings.' });
      return;
    }

    const isGroupAdmin = store.groupMemberships.some(
      (editorMembership) =>
        editorMembership.memberId === req.authUser!.id &&
        editorMembership.groupRole === 'group_admin' &&
        store.groupMemberships.some(
          (targetMembership) =>
            targetMembership.groupCode === editorMembership.groupCode && targetMembership.memberId === member.id
        )
    );
    if (!isAdmin && (!isGroupAdmin || member.role === 'admin')) {
      res.status(403).json({ error: 'You may only edit profile details for members of your groups.' });
      return;
    }

    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : member.fullName;
    const email = typeof body.email === 'string' ? body.email.trim() : member.email;
    const organization = typeof body.organization === 'string' ? body.organization.trim() : member.organization;
    if (!fullName || !email || !email.includes('@') || !organization) {
      res.status(400).json({ error: 'Full name, valid email, and organization are required.' });
      return;
    }
    const role = body.role === undefined ? member.role : body.role;
    if (role !== 'admin' && role !== 'approver' && role !== 'author' && role !== 'member') {
      res.status(400).json({ error: 'Invalid portal role.' });
      return;
    }
    const branchCode = typeof body.branchCode === 'string' ? body.branchCode.trim().toUpperCase() : member.branchCode;
    let branchName = member.branchName;
    if (branchCode !== member.branchCode) {
      const group = store.groups.find((candidate) => candidate.code === branchCode);
      if (!group) {
        res.status(400).json({ error: 'Member group not found.' });
        return;
      }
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
    store.members[store.members.indexOf(member)] = updated;
    if (branchCode !== member.branchCode) {
      store.groupMemberships = store.groupMemberships.filter(
        (membership) => membership.memberId !== member.id || membership.groupCode !== member.branchCode
      );
      if (!store.groupMemberships.some((membership) => membership.memberId === member.id && membership.groupCode === branchCode)) {
        store.groupMemberships.push({
          groupCode: branchCode,
          memberId: member.id,
          groupRole: 'viewer',
          createdAt: updatedAt,
        });
      }
    }
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'member_updated',
      targetId: member.id,
      detail: `Updated member fields: ${keys.join(', ')}`,
      jurisdiction: member.jurisdiction,
    });
    saveStore(store);
    res.json({ member: updated });
  });

  // Reset member password (Admin & Author; non-admin cannot reset admin accounts)
  app.post('/api/members/:id/reset-password', requireAuth(store), requireMemberManager, (req: AuthedRequest, res) => {
    const member = store.members.find((m) => m.id === req.params.id);
    if (!member || member.status === 'anonymized') {
      res.status(404).json({ error: 'Active member not found.' });
      return;
    }
    if (member.role !== 'member' && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: '관리자 및 결재자 계정의 비밀번호는 관리자만 재발급할 수 있습니다.' });
      return;
    }
    const tempPassword = generateStrongPassword();
    store.memberCredentials[member.loginId] = hashPassword(tempPassword);
    store.memberSessionVersions[member.id] = (store.memberSessionVersions[member.id] ?? 0) + 1;
    store.memberMustChangePassword[member.id] = true;
    member.updatedAt = new Date().toISOString();
    for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
      if (rec.memberId === member.id) {
        delete store.passwordResetTokens[k];
      }
    }
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'password_reset',
      targetId: member.id,
      detail: `Re-issued temporary password for ${member.loginId}`,
      jurisdiction: member.jurisdiction,
    });
    saveStore(store);
    res.json({ issuedCredentials: { loginId: member.loginId, temporaryPassword: tempPassword } });
  });

  // Anonymize member record (Admin & Author; non-admin cannot anonymize admin accounts)
  app.post('/api/members/:id/anonymize', requireAuth(store), requireMemberManager, (req: AuthedRequest, res) => {
    const idx = store.members.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const original = store.members[idx];
    if (original.role !== 'member' && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: '관리자 및 결재자 계정은 관리자만 파기(익명화)할 수 있습니다.' });
      return;
    }
    const anonymized = anonymizeMemberRecord(original, new Date().toISOString());
    store.members[idx] = anonymized;
    store.memberSessionVersions[original.id] = (store.memberSessionVersions[original.id] ?? 0) + 1;
    delete store.memberCredentials[original.loginId];
    delete store.memberMustChangePassword[original.id];
    for (const [k, rec] of Object.entries(store.passwordResetTokens)) {
      if (rec.memberId === original.id) {
        delete store.passwordResetTokens[k];
      }
    }
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'member_anonymized',
      targetId: original.id,
      detail: `Anonymized PII for ${original.loginId} per PIPA / UU PDP erasure request`,
      jurisdiction: original.jurisdiction,
    });
    saveStore(store);
    res.json({ member: anonymized });
  });

  // Log audited PII unmask or export action
  app.post('/api/privacy/audit', requireAuth(store), (req: AuthedRequest, res) => {
    const action = req.body?.action === 'pii_unmasked' ? 'pii_unmasked' : 'data_exported';
    const targetId = String(req.body?.targetId || 'roster').slice(0, 64);
    const detail = String(req.body?.detail || '').slice(0, 240);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action,
      targetId,
      detail,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    const scopedAuditLogs =
      req.authUser!.role === 'admin'
        ? store.auditLogs
        : store.auditLogs.filter((l) => l.actorLoginId === req.authUser!.loginId);
    res.json({ auditLogs: scopedAuditLogs });
  });

  app.post('/api/translate', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    if (process.env.NODE_ENV === 'production') {
      res.status(503).json({ error: 'Translation service is not configured. Draft translations manually.' });
      return;
    }
    const { title, htmlContent, sourceLang, targetLang } = req.body ?? {};
    if (typeof title !== 'string' || typeof htmlContent !== 'string' ||
        !isDocumentLanguage(sourceLang) || !isDocumentLanguage(targetLang) || sourceLang === targetLang) {
      res.status(400).json({ error: 'Invalid translation request.' });
      return;
    }
    res.json({
      translatedTitle: `[MOCK-${targetLang}] ${title}`,
      translatedHtml: `[MOCK-${targetLang}] ${htmlContent}`,
      mock: true,
    });
  });

  // Official Documents: Create or Update
  app.post('/api/documents', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const b = req.body ?? {};
    const now = new Date().toISOString();
    const branchCode = String(b.branchCode || req.authUser!.branchCode || 'HQ').toUpperCase().slice(0, 6);
    if (b.id !== undefined && (typeof b.id !== 'string' || !b.id.trim())) {
      res.status(400).json({ error: 'Document ID must be a non-empty string.' });
      return;
    }
    const existingIdx = typeof b.id === 'string' ? store.documents.findIndex((d) => d.id === b.id) : -1;

    if (typeof b.id === 'string' && existingIdx < 0) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    let languages: ReturnType<typeof languagesForSave>;
    try {
      languages = languagesForSave(b, existingIdx >= 0 ? store.documents[existingIdx] : undefined);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid document languages.' });
      return;
    }
    const defaultContent = languages.translations[languages.defaultLang]!;
    const title = defaultContent.title;

    if (existingIdx >= 0) {
      const prev = store.documents[existingIdx];
      if (!canMutateDocument(prev, req.authUser!)) {
        res.status(403).json({ error: 'You do not have permission to edit this document.' });
        return;
      }
      if (!isDocumentEditable(prev.status)) {
        res.status(409).json({
          error:
            '결재 상신 중이거나 승인·발송 완료된 공문은 수정할 수 없습니다. 초안 또는 반려 상태에서만 편집 가능합니다.',
        });
        return;
      }
      const existingVersions = Array.isArray(prev.versions) ? [...prev.versions] : [];
      if (existingVersions.length === 0) {
        existingVersions.push(
          createVersionSnapshot(prev, {
            savedBy: prev.createdBy,
            savedAt: prev.updatedAt,
            changeSummary: 'Initial draft',
            versionNumber: 1,
          })
        );
      }

      // Prevent bypassing electronic approval workflow via direct status overwrite
      const requestedStatus = b.status === 'draft' || b.status === 'pending_approval' ? b.status : prev.status;

      const updated: OfficialDocument = {
        ...prev,
        docNumber: String(b.docNumber || prev.docNumber).trim(),
        branchCode,
        category: String(b.category || prev.category).trim(),
        tags: b.tags !== undefined ? normalizeTags(b.tags) : prev.tags ?? [],
        title,
        ...languages,
        senderName: String(b.senderName || prev.senderName).trim(),
        senderOrg: String(b.senderOrg || prev.senderOrg).trim(),
        recipientName: String(b.recipientName || '').trim(),
        recipientOrg: String(b.recipientOrg || '').trim(),
        recipientEmail: String(b.recipientEmail || '').trim(),
        recipientMemberIds: Array.isArray(b.recipientMemberIds) ? b.recipientMemberIds : prev.recipientMemberIds,
        ccLine: String(b.ccLine || '').trim(),
        bodyHtml: defaultContent.bodyHtml,
        securityLevel: b.securityLevel || prev.securityLevel,
        status: requestedStatus,
        design: sanitizeDocumentDesign(b.design, prev.design),
        approvalSteps: Array.isArray(b.approvalSteps)
          ? sanitizeSubmittedApprovalSteps(b.approvalSteps, store.members)
          : prev.approvalSteps,
        attachments: Array.isArray(b.attachments) ? b.attachments : prev.attachments,
        versions: existingVersions,
        updatedAt: now,
      };

      const diff = computeVersionDiff(prev, updated);
      const snapshot = createVersionSnapshot(updated, {
        savedBy: req.authUser!.loginId,
        savedAt: now,
        changeSummary: diff.summary,
      });
      updated.versions = [snapshot, ...existingVersions].slice(0, 50);

      store.documents[existingIdx] = updated;
      if (prev.status !== 'pending_approval' && updated.status === 'pending_approval') {
        const firstApprover = updated.approvalSteps.find((step) => step.status === 'pending');
        if (firstApprover) {
          addNotification(store, firstApprover.approverId, updated.id, 'approval_requested', `Approval requested: ${updated.docNumber}`);
        }
      }
      saveStore(store);
      res.json({ document: updated });
      return;
    }

    const docNumber =
      typeof b.docNumber === 'string' && b.docNumber.trim()
        ? b.docNumber.trim()
        : generateOfficialDocNumber({
            branchCode,
            year: new Date().getFullYear(),
            existingDocNumbers: store.documents.map((d) => d.docNumber),
          });

    const created: OfficialDocument = {
      id: `doc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      docNumber,
      branchCode,
      direction: b.direction === 'inbound' ? 'inbound' : 'outbound',
      category: String(b.category || '일반공문').trim(),
      tags: normalizeTags(b.tags),
      title,
      ...languages,
      senderName: String(b.senderName || req.authUser!.fullName).trim(),
      senderOrg: String(b.senderOrg || '한국센터글로벌네트워크').trim(),
      recipientName: String(b.recipientName || '').trim(),
      recipientOrg: String(b.recipientOrg || '').trim(),
      recipientEmail: String(b.recipientEmail || '').trim(),
      recipientMemberIds: Array.isArray(b.recipientMemberIds) ? b.recipientMemberIds : [],
      ccLine: String(b.ccLine || '').trim(),
      bodyHtml: defaultContent.bodyHtml,
      securityLevel: b.securityLevel || 'internal',
      status: b.status === 'pending_approval' ? 'pending_approval' : 'draft',
      design: sanitizeDocumentDesign(b.design, {
        ...DEFAULT_DOCUMENT_DESIGN,
        ...store.designLibrary.defaultDesign,
      }),
      approvalSteps: sanitizeSubmittedApprovalSteps(b.approvalSteps, store.members),
      accessMemberIds: [],
      accessMode: 'inherit',
      attachments: Array.isArray(b.attachments) ? b.attachments : [],
      dispatches: [],
      versions: [],
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };

    created.versions = [
      createVersionSnapshot(created, {
        savedBy: req.authUser!.loginId,
        savedAt: now,
        changeSummary: 'Initial draft',
        versionNumber: 1,
      }),
    ];

    store.documents.unshift(created);
    if (created.status === 'pending_approval') {
      const firstApprover = created.approvalSteps.find((step) => step.status === 'pending');
      if (firstApprover) {
        addNotification(store, firstApprover.approverId, created.id, 'approval_requested', `Approval requested: ${created.docNumber}`);
      }
    }
    saveStore(store);
    res.status(201).json({ document: created });
  });

  // Bulk Archive or Delete Official Documents
  app.post('/api/documents/bulk', requireAuth(store), (req: AuthedRequest, res) => {
    const action = req.body?.action;
    if (action !== 'archive' && action !== 'delete') {
      res.status(400).json({ error: 'Action must be "archive" or "delete".' });
      return;
    }
    const rawIds = req.body?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 100) {
      res.status(400).json({ error: 'Provide between 1 and 100 document IDs.' });
      return;
    }
    const ids = rawIds
      .filter((id: unknown): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter((id) => id.length > 0 && id.length <= 80);

    if (ids.length === 0) {
      res.status(400).json({ error: 'No valid document IDs provided.' });
      return;
    }

    const idSet = new Set(ids);
    const matchingDocs = store.documents.filter((d) => idSet.has(d.id));
    if (action === 'delete' && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Only administrators can permanently delete documents.' });
      return;
    }
    if (matchingDocs.some((d) => !canMutateDocument(d, req.authUser!))) {
      res.status(403).json({ error: 'You do not have permission to modify one or more selected documents.' });
      return;
    }
    const affectedDocNumbers = matchingDocs.map((d) => d.docNumber);

    const now = new Date().toISOString();
    const result = applyBulkDocumentAction(store.documents, ids, action, now);
    if (result.affectedIds.length === 0) {
      res.status(404).json({ error: 'No matching documents found.' });
      return;
    }

    store.documents = result.documents;

    if (action === 'delete') {
      const deletedSet = new Set(result.affectedIds);
      for (const [token, link] of Object.entries(store.shareLinks)) {
        if (deletedSet.has(link.documentId)) {
          delete store.shareLinks[token];
        }
      }
    }

    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: action === 'archive' ? 'doc_archived' : 'doc_deleted',
      targetId: result.affectedIds.slice(0, 3).join(','),
      detail: `${action === 'archive' ? 'Archived' : 'Deleted'} ${result.affectedIds.length} document(s): ${affectedDocNumbers.slice(0, 5).join(', ')}`,
      jurisdiction: 'GLOBAL',
    });

    saveStore(store);
    res.json({
      documents: store.documents
        .filter((d) => canAccessDocument(d, req.authUser!))
        .map(withVerificationToken),
      affectedIds: result.affectedIds,
      auditLogs: store.auditLogs,
    });
  });

  app.post('/api/documents/:id/access', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((item) => item.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (!canMutateDocument(doc, req.authUser!)) {
      res.status(403).json({ error: 'Only the document owner or an administrator can manage access.' });
      return;
    }
    const { memberIds, restrictAccess } = req.body ?? {};
    if (!Array.isArray(memberIds) || memberIds.length > 100 || typeof restrictAccess !== 'boolean') {
      res.status(400).json({ error: 'Provide up to 100 member IDs and a restrictAccess flag.' });
      return;
    }
    const rawMemberIds = memberIds as unknown[];
    const normalizedIds: string[] = rawMemberIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim());
    const ids = [...new Set(normalizedIds)];
    if (ids.length !== rawMemberIds.length || ids.some((id) => !id)) {
      res.status(400).json({ error: 'Member IDs must be unique non-empty strings.' });
      return;
    }
    for (const id of ids) {
      if (!store.members.some((member) => member.id === id && member.status === 'active')) {
        res.status(400).json({ error: 'One or more selected members are not active.' });
        return;
      }
    }
    const existing = new Set(doc.accessMemberIds ?? []);
    const newlyGranted = ids.filter((id) => !existing.has(id));
    doc.accessMemberIds = ids;
    doc.accessMode = restrictAccess ? 'restricted' : 'inherit';
    doc.updatedAt = new Date().toISOString();
    for (const memberId of newlyGranted) {
      addNotification(store, memberId, doc.id, 'access_granted', `Access granted: ${doc.docNumber}`);
    }
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'doc_access_updated',
      targetId: doc.id,
      detail: `Updated explicit access for ${doc.docNumber} (${ids.length} member(s))`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ document: withVerificationToken(doc) });
  });

  app.get('/api/documents/:id/review', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((item) => item.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (!canAccessDocument(doc, req.authUser!)) {
      res.status(403).json({ error: 'You do not have access to this document.' });
      return;
    }
    res.json({ items: store.reviewItems.filter((item) => item.documentId === doc.id) });
  });

  app.post('/api/documents/:id/review', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((item) => item.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const user = req.authUser!;
    if (!canAccessDocument(doc, user)) {
      res.status(403).json({ error: 'You do not have access to this document.' });
      return;
    }
    if (!['draft', 'pending_approval', 'rejected'].includes(doc.status)) {
      res.status(409).json({ error: 'Review items can only be added before a document is issued.' });
      return;
    }
    const { kind, parentItemId, assignedTo, dueAt } = req.body ?? {};
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    if (!body || body.length > 4000) {
      res.status(400).json({ error: 'Review text must be between 1 and 4000 characters.' });
      return;
    }
    if (!['comment', 'suggestion', 'task', 'reply'].includes(kind)) {
      res.status(400).json({ error: 'Unsupported review item type.' });
      return;
    }
    if ((kind === 'task' || kind === 'suggestion') && !canWriteDocuments(user)) {
      res.status(403).json({ error: 'Only document authors and approvers can create tasks or suggestions.' });
      return;
    }
    if ((kind === 'reply') !== Boolean(parentItemId)) {
      res.status(400).json({ error: 'Replies must reference a parent review item.' });
      return;
    }
    let parent: DocumentReviewItem | undefined;
    if (parentItemId) {
      parent = store.reviewItems.find((item) => item.id === parentItemId && item.documentId === doc.id);
      if (!parent) {
        res.status(404).json({ error: 'Review thread not found.' });
        return;
      }
      if (parent.parentItemId || parent.status !== 'open') {
        res.status(409).json({ error: 'Replies can only be added to open top-level threads.' });
        return;
      }
    }
    const assigneeId = typeof assignedTo === 'string' ? assignedTo.trim() : '';
    if (kind === 'task' && !assigneeId) {
      res.status(400).json({ error: 'Tasks must be assigned to an active member.' });
      return;
    }
    if (assigneeId && kind !== 'task') {
      res.status(400).json({ error: 'Only tasks can have an assignee.' });
      return;
    }
    const rawMentionInput: unknown = req.body?.mentionedMemberIds;
    if (
      rawMentionInput !== undefined &&
      (!Array.isArray(rawMentionInput) ||
        rawMentionInput.length > 20 ||
        rawMentionInput.some((id: unknown) => typeof id !== 'string' || !id.trim()))
    ) {
      res.status(400).json({ error: 'Mentioned member IDs must be valid strings (maximum 20).' });
      return;
    }
    const rawMentionIds: string[] = Array.isArray(rawMentionInput)
      ? rawMentionInput.map((id: string) => id.trim())
      : [];
    const mentionIds = [...new Set(rawMentionIds)];
    if (mentionIds.length > 20 || mentionIds.length !== rawMentionIds.length) {
      res.status(400).json({ error: 'A review item can mention up to 20 unique members.' });
      return;
    }
    if (kind === 'reply' && (assigneeId || dueAt)) {
      res.status(400).json({ error: 'Replies cannot include task assignment or due dates.' });
      return;
    }
    const recipients = new Set([...mentionIds, ...(assigneeId ? [assigneeId] : [])]);
    for (const memberId of recipients) {
      const member = store.members.find((candidate) => candidate.id === memberId && candidate.status === 'active');
      if (!member || !canAccessDocument(doc, member)) {
        res.status(400).json({ error: 'Every assignee or mentioned member must be active and have document access.' });
        return;
      }
    }
    if (kind === 'task' && !store.members.some((member) => member.id === assigneeId && ['admin', 'approver', 'author'].includes(member.role))) {
      res.status(400).json({ error: 'Tasks can only be assigned to authors, approvers, or administrators.' });
      return;
    }
    const normalizedDueAt = typeof dueAt === 'string' && dueAt.trim() ? dueAt.trim() : undefined;
    if (normalizedDueAt) {
      const parsedDate = new Date(`${normalizedDueAt}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDueAt) || !Number.isFinite(parsedDate.getTime()) ||
          parsedDate.toISOString().slice(0, 10) !== normalizedDueAt ||
          normalizedDueAt < new Date().toISOString().slice(0, 10) || kind !== 'task') {
        res.status(400).json({ error: 'Task due dates must be valid and not in the past.' });
        return;
      }
    }

    const now = new Date().toISOString();
    const item: DocumentReviewItem = {
      id: `rev-${crypto.randomBytes(12).toString('base64url')}`,
      documentId: doc.id,
      parentItemId: parent?.id,
      kind,
      body,
      anchorText: typeof req.body?.anchorText === 'string' ? req.body.anchorText.trim().slice(0, 500) || undefined : undefined,
      assignedTo: assigneeId || undefined,
      dueAt: normalizedDueAt,
      mentionedMemberIds: mentionIds,
      status: 'open',
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    store.reviewItems.push(item);
    if (kind === 'reply' && parent) {
      for (const recipientId of new Set([parent.createdBy, parent.assignedTo, ...mentionIds].filter((id): id is string => Boolean(id)))) {
        if (recipientId !== user.id) {
          addNotification(store, recipientId, doc.id, mentionIds.includes(recipientId) ? 'mentioned' : 'review_reply', `New reply: ${doc.docNumber}`, item.id);
        }
      }
    } else {
      for (const recipientId of recipients) {
        if (recipientId !== user.id) {
          addNotification(
            store,
            recipientId,
            doc.id,
            recipientId === assigneeId ? 'review_assigned' : 'mentioned',
            `${kind === 'task' ? 'Task assigned' : kind === 'suggestion' ? 'Review suggestion' : 'Mention'}: ${doc.docNumber}`,
            item.id
          );
        }
      }
      const author = store.members.find((member) => member.loginId === doc.createdBy && member.status === 'active');
      if (author && author.id !== user.id && !recipients.has(author.id)) {
        addNotification(store, author.id, doc.id, 'review_reply', `New review activity: ${doc.docNumber}`, item.id);
      }
    }
    addAudit(store, {
      actorLoginId: user.loginId,
      action: 'review_item_created',
      targetId: doc.id,
      detail: `Added ${kind} to ${doc.docNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ item });
  });

  app.post('/api/documents/:id/review/:itemId', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((item) => item.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const user = req.authUser!;
    if (!canAccessDocument(doc, user)) {
      res.status(403).json({ error: 'You do not have access to this document.' });
      return;
    }
    const item = store.reviewItems.find((candidate) => candidate.id === req.params.itemId && candidate.documentId === doc.id);
    if (!item) {
      res.status(404).json({ error: 'Review item not found.' });
      return;
    }
    const action = req.body?.action;
    if (!['resolve', 'accept', 'reject'].includes(action)) {
      res.status(400).json({ error: 'Unsupported review action.' });
      return;
    }
    if (item.status !== 'open') {
      res.status(409).json({ error: 'This review item is already closed.' });
      return;
    }
    const isOwner = user.role === 'admin' || doc.createdBy === user.loginId;
    const isParticipant = item.createdBy === user.id || item.assignedTo === user.id;
    if (action === 'resolve' ? !(isOwner || isParticipant) : !isOwner) {
      res.status(403).json({ error: 'You are not allowed to close this review item.' });
      return;
    }
    if (action !== 'resolve' && item.kind !== 'suggestion') {
      res.status(400).json({ error: 'Only suggestions can be accepted or rejected.' });
      return;
    }
    item.status = action === 'resolve' ? 'resolved' : action === 'accept' ? 'accepted' : 'rejected';
    item.updatedAt = new Date().toISOString();
    for (const recipientId of new Set([item.createdBy, ...(item.assignedTo ? [item.assignedTo] : [])])) {
      if (recipientId !== user.id) {
        addNotification(store, recipientId, doc.id, 'review_reply', `Review ${item.status}: ${doc.docNumber}`, item.id);
      }
    }
    addAudit(store, {
      actorLoginId: user.loginId,
      action: 'review_item_updated',
      targetId: doc.id,
      detail: `${item.status} review item ${item.id} for ${doc.docNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ item });
  });

  // Revert Official Document to a previous historical version (non-destructive)
  app.post('/api/documents/:id/versions/:versionId/revert', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.documents.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (!canMutateDocument(store.documents[idx], req.authUser!)) {
      res.status(403).json({ error: 'You do not have permission to revert this document.' });
      return;
    }
    if (!isDocumentEditable(store.documents[idx].status)) {
      res.status(409).json({
        error:
          '결재 상신 중이거나 승인·발송 완료된 공문은 이전 버전으로 복원할 수 없습니다.',
      });
      return;
    }
    const versionId = String(req.params.versionId || '').trim();
    const result = revertDocumentToVersion(
      store.documents[idx],
      versionId,
      req.authUser!.loginId,
      new Date().toISOString()
    );
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    store.documents[idx] = result.document;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'doc_reverted',
      targetId: result.document.id,
      detail: `Reverted ${result.document.docNumber} to v${result.targetVersion.versionNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ document: withVerificationToken(result.document) });
  });

  // Electronic Approval decision
  app.post('/api/documents/:id/approval', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (doc.status !== 'pending_approval') {
      res.status(409).json({ error: 'Only documents awaiting approval can be approved or rejected.' });
      return;
    }
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const comment = typeof req.body?.comment === 'string' ? req.body.comment : '';
    const now = new Date().toISOString();
    const result = applyApprovalDecision({
      steps: doc.approvalSteps,
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      decision,
      comment,
      actedAtIso: now,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    doc.approvalSteps = result.steps;
    doc.status = result.nextDocumentStatus;
    doc.updatedAt = now;

    if (result.nextDocumentStatus === 'approved') {
      doc.issuedAt = doc.issuedAt || now;
      let verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
      if (!verificationToken) {
        verificationToken = crypto.randomBytes(18).toString('base64url');
        const expiresAt = new Date(Date.now() + 365 * 86400 * 1000).toISOString();
        store.shareLinks[verificationToken] = {
          token: verificationToken,
          documentId: doc.id,
          passcodeHash: undefined,
          disableDownload: true,
          expiresAt,
          createdBy: req.authUser!.loginId,
          createdAt: now,
          viewsCount: 0,
        };
        doc.dispatches.unshift({
          id: `disp-qr-${Date.now()}`,
          channel: 'verification_qr',
          target: `#/share/${verificationToken}`,
          dispatchedBy: req.authUser!.loginId,
          dispatchedAt: now,
          shareToken: verificationToken,
          expiresAt,
          passcodeProtected: false,
          disableDownload: true,
          status: 'delivered',
        });
      }
      doc.verificationToken = verificationToken;
    }

    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'approval_acted',
      targetId: doc.id,
      detail: `${doc.docNumber} ${decision}${comment ? ` — ${comment.slice(0, 80)}` : ''}`,
      jurisdiction: 'GLOBAL',
    });
    const author = store.members.find((member) => member.loginId === doc.createdBy && member.status === 'active');
    if (author && author.id !== req.authUser!.id) {
      addNotification(
        store,
        author.id,
        doc.id,
        'approval_updated',
        `${decision === 'approved' ? 'Approval granted' : 'Changes requested'}: ${doc.docNumber}`
      );
    }
    const nextApprover = [...doc.approvalSteps]
      .filter((step) => step.status === 'pending')
      .sort((a, b) => a.order - b.order)[0];
    if (nextApprover && nextApprover.approverId !== req.authUser!.id) {
      addNotification(store, nextApprover.approverId, doc.id, 'approval_requested', `Approval requested: ${doc.docNumber}`);
    }
    saveStore(store);
    res.json({ document: withVerificationToken(doc) });
  });

  // Dispatch official document (Portal / Email / Secure Share Link)
  app.post('/api/documents/:id/dispatch', requireAuth(store), async (req: AuthedRequest, res) => {
    const doc = store.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (!canMutateDocument(doc, req.authUser!)) {
      res.status(403).json({ error: 'You do not have permission to dispatch this document.' });
      return;
    }
    if (!isDocumentDispatchable(doc.status)) {
      res.status(403).json({
        error:
          '최종 전자결재 승인이 완료된 공문만 발송하거나 보안 공유 링크를 생성할 수 있습니다.',
      });
      return;
    }
    const channel = req.body?.channel;
    const now = new Date().toISOString();

    if (channel === 'share_link') {
      const expireDays = Math.min(90, Math.max(1, Number(req.body?.expireDays) || 7));
      const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
      const disableDownload = req.body?.disableDownload !== false;
      const token = crypto.randomBytes(18).toString('base64url');
      const expiresAt = new Date(Date.now() + expireDays * 86400 * 1000).toISOString();

      store.shareLinks[token] = {
        token,
        documentId: doc.id,
        passcodeHash: passcode ? hashPassword(passcode) : undefined,
        disableDownload,
        expiresAt,
        createdBy: req.authUser!.loginId,
        createdAt: now,
        viewsCount: 0,
      };

      const record = {
        id: `disp-${Date.now()}`,
        channel: 'share_link' as const,
        target: `#/share/${token}`,
        dispatchedBy: req.authUser!.loginId,
        dispatchedAt: now,
        shareToken: token,
        expiresAt,
        passcodeProtected: Boolean(passcode),
        disableDownload,
        status: 'delivered' as const,
      };
      doc.dispatches.unshift(record);
      if (doc.status === 'approved') {
        doc.status = 'sent';
        doc.issuedAt = doc.issuedAt || now;
      }
      doc.verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
      doc.updatedAt = now;
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'share_link_created',
        targetId: doc.id,
        detail: `Created secure link for ${doc.docNumber} (expires ${expiresAt.slice(0, 10)})`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      res.json({ document: withVerificationToken(doc), dispatch: record });
      return;
    }

    if (channel === 'email' || channel === 'portal') {
      const target = String(req.body?.target || doc.recipientEmail || doc.recipientOrg || 'All Recipients').trim();
      const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
      const existingArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
      const officialPdfKey = existingArchive.officialPdfKey;
      const officialPdfSha256 = existingArchive.officialPdfSha256;
      let deliveryMode: 'resend' | 'simulated' | undefined;
      let recordStatus: 'delivered' | 'delivered (simulated)' = 'delivered';

      if (channel === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) || target.length > 160) {
          res.status(400).json({ error: '유효한 수신 이메일 주소를 입력해 주세요.' });
          return;
        }

        const rawPdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64.trim() : '';
        if (rawPdfBase64 || officialPdfKey) {
          res.status(503).json({ error: 'Sending client-supplied official PDFs is disabled until trusted PDF generation is available.' });
          return;
        }
        const verificationToken = extractVerificationToken(doc.dispatches, doc.verificationToken);
        const appOrigin = resolveSafeAppOrigin(process.env.APP_URL);
        const verificationUrl = verificationToken
          ? `${appOrigin}/#/share/${encodeURIComponent(verificationToken)}`
          : undefined;
        const emailHtml = buildOfficialTransmittalEmailHtml({
          docNumber: doc.docNumber,
          title: doc.title,
          senderOrg: doc.senderOrg,
          senderName: doc.senderName,
          recipientOrg: doc.recipientOrg,
          recipientName: doc.recipientName,
          issuedAt: doc.issuedAt || now,
          verificationUrl,
          pdfSha256: officialPdfSha256,
        });

        const resendApiKey = process.env.RESEND_API_KEY?.trim();
        if (resendApiKey) {
          const mailFrom = process.env.MAIL_FROM?.trim() || 'KCN Secretariat <official@koreancenter.net>';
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
            res.status(502).json({
              error: `Resend 이메일 발송 실패 (${resendRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`,
            });
            return;
          }
          deliveryMode = 'resend';
          recordStatus = 'delivered';
        } else {
          deliveryMode = 'simulated';
          recordStatus = 'delivered (simulated)';
        }
      }

      const record = {
        id: `disp-${Date.now()}`,
        channel: channel as 'email' | 'portal',
        target,
        dispatchedBy: req.authUser!.loginId,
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
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'doc_dispatched',
        targetId: doc.id,
        detail: `Dispatched ${doc.docNumber} via ${channel}${deliveryMode ? ` (${deliveryMode})` : ''} to ${target}${officialPdfSha256 ? ` [sha256:${officialPdfSha256.slice(0, 12)}]` : ''}`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      res.json({
        document: withVerificationToken(doc),
        dispatch: record,
        officialPdfUrl: officialPdfKey
          ? `/api/documents/${encodeURIComponent(doc.id)}/official-pdf`
          : undefined,
        deliveryMode,
      });
      return;
    }

    res.status(400).json({ error: 'Unsupported dispatch channel.' });
  });

  // Authenticated Official Archived PDF Download (strict path.resolve confinement)
  app.get('/api/documents/:id/official-pdf', requireAuth(store), (req: AuthedRequest, res) => {
    const doc = store.documents.find((d) => d.id === req.params.id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (!canAccessDocument(doc, req.authUser!)) {
      res.status(403).json({ error: 'You do not have permission to access this document.' });
      return;
    }
    const pdfArchive = extractOfficialPdfArchive(doc.dispatches, doc.officialPdfKey, doc.officialPdfSha256);
    if (!pdfArchive.officialPdfKey) {
      res.status(404).json({ error: 'Archived official PDF not found for this document.' });
      return;
    }
    const resolvedPath = path.resolve(R2_DIR, pdfArchive.officialPdfKey);
    if (!resolvedPath.startsWith(R2_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Archived official PDF file not found.' });
      return;
    }
    const safeFileName = `${sanitizePdfPathSegment(doc.docNumber, 'official-document')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.download(resolvedPath, safeFileName);
  });

  // Templates CRUD
  app.post('/api/templates', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Template name is required.' });
      return;
    }
    const tpl: DocumentTemplate = {
      id: `tpl-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name,
      category: String(b.category || '일반공문').trim(),
      description: String(b.description || '').trim(),
      defaultTitle: String(b.defaultTitle || name).trim(),
      bodyHtml: String(b.bodyHtml || '<p></p>'),
      design: b.design,
      securityLevel: b.securityLevel || 'internal',
      tags: normalizeTags(b.tags),
      isSystem: false,
      createdAt: new Date().toISOString(),
    };
    store.templates.unshift(tpl);
    saveStore(store);
    res.status(201).json({ template: tpl });
  });

  app.delete('/api/templates/:id', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    const idx = store.templates.findIndex((t) => t.id === req.params.id && !t.isSystem);
    if (idx === -1) {
      res.status(404).json({ error: 'Custom template not found.' });
      return;
    }
    store.templates.splice(idx, 1);
    saveStore(store);
    res.json({ ok: true });
  });

  // --- Official Document Design Studio APIs (Headers, Footers, Assets, Backgrounds, Defaults) ---
  app.post('/api/design/presets', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const b = req.body ?? {};
    const type = b.type === 'footer' ? 'footer' : b.type === 'header' ? 'header' : null;
    if (!type) {
      res.status(400).json({ error: 'Preset type must be "header" or "footer".' });
      return;
    }
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) {
      res.status(400).json({ error: '프리셋 이름을 입력해 주세요.' });
      return;
    }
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

    const list = type === 'header' ? store.designLibrary.headerPresets : store.designLibrary.footerPresets;
    const existingIdx = typeof b.id === 'string' && b.id.trim()
      ? list.findIndex((p) => p.id === b.id.trim())
      : -1;

    if (isDefault) {
      for (const item of list) {
        item.isDefault = false;
      }
    }

    let saved: DesignSectionPreset;
    if (existingIdx >= 0) {
      saved = {
        ...list[existingIdx],
        name,
        description,
        html,
        logoAssetId,
        logoUrl,
        logoPosition,
        logoHeightPx,
        showDivider,
        isDefault: isDefault || Boolean(list[existingIdx].isDefault),
        updatedAt: now,
      };
      list[existingIdx] = saved;
    } else {
      saved = {
        id: `${type === 'header' ? 'hdr' : 'ftr'}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        type,
        name,
        description,
        html,
        logoAssetId,
        logoUrl,
        logoPosition,
        logoHeightPx,
        showDivider,
        isDefault: isDefault || list.length === 0,
        createdBy: req.authUser!.loginId,
        createdAt: now,
        updatedAt: now,
      };
      list.unshift(saved);
    }

    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'design_updated',
      targetId: saved.id,
      detail: `${existingIdx >= 0 ? 'Updated' : 'Created'} ${type} preset "${saved.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(existingIdx >= 0 ? 200 : 201).json({ preset: saved, designLibrary: store.designLibrary });
  });

  app.delete('/api/design/presets/:id', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const hdrIdx = store.designLibrary.headerPresets.findIndex((p) => p.id === id);
    const ftrIdx = store.designLibrary.footerPresets.findIndex((p) => p.id === id);
    if (hdrIdx === -1 && ftrIdx === -1) {
      res.status(404).json({ error: '프리셋을 찾을 수 없습니다.' });
      return;
    }
    if (hdrIdx >= 0) {
      const [removed] = store.designLibrary.headerPresets.splice(hdrIdx, 1);
      if (store.designLibrary.defaultDesign.headerPresetId === removed.id) {
        store.designLibrary.defaultDesign.headerPresetId = undefined;
        store.designLibrary.defaultDesign.customHeaderHtml = undefined;
      }
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'design_updated',
        targetId: removed.id,
        detail: `Deleted header preset "${removed.name}"`,
        jurisdiction: 'GLOBAL',
      });
    } else if (ftrIdx >= 0) {
      const [removed] = store.designLibrary.footerPresets.splice(ftrIdx, 1);
      if (store.designLibrary.defaultDesign.footerPresetId === removed.id) {
        store.designLibrary.defaultDesign.footerPresetId = undefined;
        store.designLibrary.defaultDesign.customFooterHtml = undefined;
      }
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'design_updated',
        targetId: removed.id,
        detail: `Deleted footer preset "${removed.name}"`,
        jurisdiction: 'GLOBAL',
      });
    }
    saveStore(store);
    res.json({ designLibrary: store.designLibrary });
  });


  app.post('/api/finance/transactions', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const account = store.financeAccounts.find((a) => a.id === b.accountId);
    if (!account) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, account.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to record transactions for this account.' });
      return;
    }
    if (!isValidDateOnly(b.transactionDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const category = typeof b.category === 'string' ? b.category.trim().slice(0, 60) : '';
    if (!category) {
      res.status(400).json({ error: 'Category is required.' });
      return;
    }
    const description = typeof b.description === 'string' ? b.description.trim().slice(0, 300) : '';
    const incomeAmount = normalizeCurrencyAmount(Number(b.incomeAmount ?? 0), account.currency);
    const expenseAmount = normalizeCurrencyAmount(Number(b.expenseAmount ?? 0), account.currency);
    if (incomeAmount < 0 || expenseAmount < 0 || (incomeAmount === 0 && expenseAmount === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    const now = new Date().toISOString();
    const transaction: FinanceTransaction = {
      id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      groupCode: account.groupCode,
      accountId: account.id,
      transactionDate: b.transactionDate,
      category,
      description,
      incomeAmount,
      expenseAmount,
      currency: account.currency,
      referenceInvoiceId:
        typeof b.referenceInvoiceId === 'string' && b.referenceInvoiceId.trim()
          ? b.referenceInvoiceId.trim()
          : null,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.financeTransactions.push(transaction);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_created',
      targetId: transaction.id,
      detail: `Recorded ${account.currency} ${category} (${b.transactionDate}) +${incomeAmount} / -${expenseAmount}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ transaction });
  });

  app.patch('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const tx = store.financeTransactions.find((item) => item.id === req.params.id);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this transaction.' });
      return;
    }
    const b = req.body ?? {};
    const nextAccount = store.financeAccounts.find(
      (a) => a.id === (typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : tx.accountId)
    );
    if (!nextAccount) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, nextAccount.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to move this transaction to the selected account.' });
      return;
    }
    const nextDate = b.transactionDate !== undefined ? b.transactionDate : tx.transactionDate;
    if (!isValidDateOnly(nextDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const nextCategory =
      typeof b.category === 'string' && b.category.trim() ? b.category.trim().slice(0, 60) : tx.category;
    const nextDescription =
      typeof b.description === 'string' ? b.description.trim().slice(0, 300) : tx.description;
    const nextIncome = normalizeCurrencyAmount(
      b.incomeAmount !== undefined ? Number(b.incomeAmount) : tx.incomeAmount,
      nextAccount.currency
    );
    const nextExpense = normalizeCurrencyAmount(
      b.expenseAmount !== undefined ? Number(b.expenseAmount) : tx.expenseAmount,
      nextAccount.currency
    );
    if (nextIncome < 0 || nextExpense < 0 || (nextIncome === 0 && nextExpense === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    tx.groupCode = nextAccount.groupCode;
    tx.accountId = nextAccount.id;
    tx.transactionDate = nextDate;
    tx.category = nextCategory;
    tx.description = nextDescription;
    tx.incomeAmount = nextIncome;
    tx.expenseAmount = nextExpense;
    tx.currency = nextAccount.currency;
    tx.updatedAt = new Date().toISOString();
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_updated',
      targetId: tx.id,
      detail: `Updated ${nextAccount.currency} ${nextCategory} (${nextDate}) +${nextIncome} / -${nextExpense}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ transaction: tx });
  });

  app.delete('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.financeTransactions.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const tx = store.financeTransactions[idx];
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this transaction.' });
      return;
    }
    store.financeTransactions.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_deleted',
      targetId: tx.id,
      detail: `Deleted ${tx.currency} ${tx.category} (${tx.transactionDate})`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });


  // Invoice Management CRUD (Local Dev Parity)
  app.get('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoices = store.invoices
      .filter((inv) => user.role === 'admin' || inv.memberId === user.id || canViewFinanceLocal(user, inv.groupCode))
      .slice()
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.createdAt.localeCompare(a.createdAt));
    res.json({ invoices });
  });

  app.post('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const existing = typeof b.id === 'string' && b.id.trim()
      ? store.invoices.find((inv) => inv.id === b.id.trim()) ?? null
      : null;
    if (typeof b.id === 'string' && b.id.trim() && !existing) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const rawGroupCode =
      b.groupCode !== undefined
        ? typeof b.groupCode === 'string' && b.groupCode.trim()
          ? b.groupCode.trim()
          : null
        : existing?.groupCode ?? null;
    if (!canManageFinanceLocal(req.authUser!, rawGroupCode) || (existing && !canManageFinanceLocal(req.authUser!, existing.groupCode))) {
      res.status(403).json({ error: 'Administrator or group administrator privileges required.' });
      return;
    }
    const memberId = typeof b.memberId === 'string' ? b.memberId.trim() : existing?.memberId || '';
    const member = store.members.find((m) => m.id === memberId);
    if (!member) {
      res.status(400).json({ error: 'Selected member does not exist.' });
      return;
    }
    const currency = b.currency ?? existing?.currency;
    if (!isCurrencyCode(currency)) {
      res.status(400).json({ error: 'Currency must be USD, KRW, or IDR.' });
      return;
    }
    const issueDate = b.issueDate ?? existing?.issueDate;
    const dueDate = b.dueDate ?? existing?.dueDate;
    if (!isValidDateOnly(issueDate) || !isValidDateOnly(dueDate)) {
      res.status(400).json({ error: 'Valid issue date and due date (YYYY-MM-DD) are required.' });
      return;
    }
    const rawItems = Array.isArray(b.lineItems) ? b.lineItems : [];
    const normalizedInputItems = rawItems
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item: Record<string, unknown>, idx: number) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `li-${idx + 1}`,
        description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
        quantity: Number(item.quantity ?? 1),
        unitPrice: Number(item.unitPrice ?? 0),
      }))
      .filter((item: { description: string; quantity: number }) => item.description.length > 0 && item.quantity > 0);
    if (normalizedInputItems.length === 0) {
      res.status(400).json({ error: 'At least one invoice line item with description is required.' });
      return;
    }
    const totals = computeInvoiceTotals(
      normalizedInputItems,
      currency,
      Number(b.discountAmount ?? 0),
      Number(b.taxRate ?? 0)
    );
    const nextStatus = b.status !== undefined && isInvoiceStatus(b.status) ? b.status : existing?.status ?? 'draft';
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
      b.design && typeof b.design === 'object' ? (b.design as Partial<DocumentDesign>) : {},
      existing?.design ?? DEFAULT_DOCUMENT_DESIGN
    );
    const paymentInstructions = typeof b.paymentInstructions === 'string' ? b.paymentInstructions.trim().slice(0, 1000) : '';
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) : '';
    const now = new Date().toISOString();

    if (existing) {
      existing.invoiceNumber =
        typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
          ? b.invoiceNumber.trim().slice(0, 40)
          : existing.invoiceNumber;
      existing.groupCode = rawGroupCode;
      existing.memberId = member.id;
      existing.billTo = billTo;
      existing.currency = currency;
      existing.issueDate = issueDate;
      existing.dueDate = dueDate;
      existing.status = nextStatus;
      existing.lineItems = totals.lineItems;
      existing.subtotalAmount = totals.subtotalAmount;
      existing.discountAmount = totals.discountAmount;
      existing.taxRate = totals.taxRate;
      existing.taxAmount = totals.taxAmount;
      existing.totalAmount = totals.totalAmount;
      existing.paymentInstructions = paymentInstructions;
      existing.notes = notes;
      existing.design = design;
      existing.updatedAt = now;
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'invoice_updated',
        targetId: existing.id,
        detail: `Updated invoice ${existing.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      res.json({ invoice: existing });
      return;
    }

    const invoiceNumber =
      typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
        ? b.invoiceNumber.trim().slice(0, 40)
        : generateInvoiceNumber(
            rawGroupCode ?? member.branchCode,
            store.invoices.map((i) => i.invoiceNumber),
            issueDate
          );
    const invoice: Invoice = {
      id: `inv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      invoiceNumber,
      groupCode: rawGroupCode,
      memberId: member.id,
      billTo,
      currency,
      issueDate,
      dueDate,
      status: nextStatus,
      lineItems: totals.lineItems,
      subtotalAmount: totals.subtotalAmount,
      discountAmount: totals.discountAmount,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      paymentInstructions,
      notes,
      design,
      paidAt: null,
      paidAccountId: null,
      linkedTransactionId: null,
      verificationToken: `invv-${crypto.randomBytes(6).toString('hex')}`,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.invoices.unshift(invoice);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_created',
      targetId: invoice.id,
      detail: `Created invoice ${invoice.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ invoice });
  });

  app.post('/api/invoices/:id/status', requireAuth(store), (req: AuthedRequest, res) => {
    const invoice = store.invoices.find((inv) => inv.id === req.params.id);
    if (!invoice) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this invoice.' });
      return;
    }
    const b = req.body ?? {};
    if (!isInvoiceStatus(b.status)) {
      res.status(400).json({ error: 'Valid invoice status is required.' });
      return;
    }
    const now = new Date().toISOString();
    let createdTx: FinanceTransaction | undefined;
    if (b.status === 'paid') {
      invoice.paidAt = invoice.paidAt || now;
      const accountId = typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : null;
      if (b.recordToFinance && accountId && !invoice.linkedTransactionId) {
        const acc = store.financeAccounts.find((a) => a.id === accountId);
        if (!acc) {
          res.status(400).json({ error: 'Selected finance account does not exist.' });
          return;
        }
        if (acc.currency !== invoice.currency) {
          res.status(400).json({ error: `Account currency (${acc.currency}) must match invoice currency (${invoice.currency}).` });
          return;
        }
        const tx: FinanceTransaction = {
          id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          groupCode: acc.groupCode,
          accountId: acc.id,
          transactionDate: now.slice(0, 10),
          category: '인보이스 수납',
          description: `${invoice.invoiceNumber} · ${invoice.billTo.fullName} (${invoice.billTo.organization})`,
          incomeAmount: invoice.totalAmount,
          expenseAmount: 0,
          currency: acc.currency,
          referenceInvoiceId: invoice.id,
          createdBy: req.authUser!.loginId,
          createdAt: now,
          updatedAt: now,
        };
        store.financeTransactions.push(tx);
        invoice.paidAccountId = acc.id;
        invoice.linkedTransactionId = tx.id;
        createdTx = tx;
      }
    }
    invoice.status = b.status;
    invoice.updatedAt = now;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_status_updated',
      targetId: invoice.id,
      detail: `Changed invoice ${invoice.invoiceNumber} status to ${b.status}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ invoice, ...(createdTx ? { transaction: createdTx } : {}) });
  });

  app.delete('/api/invoices/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.invoices.findIndex((inv) => inv.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const invoice = store.invoices[idx];
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this invoice.' });
      return;
    }
    store.invoices.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_deleted',
      targetId: invoice.id,
      detail: `Deleted invoice ${invoice.invoiceNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });


  // Messenger CRUD (Local Dev Parity)
  const canManageRoomsLocal = (user: AuthSession): boolean => {
    if (user.role === 'admin') return true;
    if (store.messengerManagers.some((m) => m.memberId === user.id)) return true;
    return store.groupMemberships.some((m) => m.memberId === user.id && m.groupRole === 'group_admin');
  };

  const enrichRoomForUser = (room: ChatRoom, userId: string): ChatRoom => {
    const msgs = store.chatMessages.filter((m) => m.roomId === room.id);
    const last = msgs[msgs.length - 1];
    const me = room.members.find((m) => m.memberId === userId);
    const unreadCount = msgs.filter(
      (m) => m.senderId !== userId && !m.deletedAt && (!me?.lastReadAt || m.createdAt > me.lastReadAt)
    ).length;
    return {
      ...room,
      lastMessagePreview: last && !last.deletedAt ? last.body.slice(0, 120) : '',
      unreadCount,
    };
  };

  app.get('/api/messenger/bootstrap', requireAuth(store), (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const rooms = store.chatRooms
      .filter((r) => r.members.some((m) => m.memberId === userId))
      .map((r) => enrichRoomForUser(r, userId))
      .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));
    const totalUnread = rooms.reduce((sum, r) => sum + r.unreadCount, 0);
    res.json({ managers: store.messengerManagers, rooms, totalUnread });
  });

  app.post('/api/messenger/managers', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    const memberId = typeof req.body?.memberId === 'string' ? req.body.memberId.trim() : '';
    const member = store.members.find((m) => m.id === memberId && m.status === 'active');
    if (!member) {
      res.status(404).json({ error: 'Active member not found.' });
      return;
    }
    store.messengerManagers = [
      { memberId, assignedBy: req.authUser!.loginId, assignedAt: new Date().toISOString() },
      ...store.messengerManagers.filter((m) => m.memberId !== memberId),
    ];
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.delete('/api/messenger/managers/:memberId', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    store.messengerManagers = store.messengerManagers.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.post('/api/messenger/rooms', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const b = req.body ?? {};
    const now = new Date().toISOString();

    if (b.roomType === 'dm') {
      const targetId = typeof b.targetMemberId === 'string' ? b.targetMemberId.trim() : '';
      const target = store.members.find((m) => m.id === targetId && m.status === 'active');
      if (!target || target.id === user.id) {
        res.status(400).json({ error: 'Valid target member is required.' });
        return;
      }
      const dmKey = buildDmKey(user.id, target.id);
      const existing = store.chatRooms.find((r) => r.dmKey === dmKey);
      if (existing) {
        res.json({ room: enrichRoomForUser(existing, user.id) });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const room: ChatRoom = {
        id: roomId,
        roomType: 'dm',
        name: '',
        description: '',
        groupCode: null,
        dmKey,
        createdBy: user.id,
        lastMessageAt: null,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'member', lastReadAt: now, muted: false, joinedAt: now },
          { roomId, memberId: target.id, fullName: target.fullName, branchCode: target.branchCode, role: 'member', lastReadAt: null, muted: false, joinedAt: now },
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    if (b.roomType === 'meeting') {
      if (!canManageRoomsLocal(user)) {
        res.status(403).json({ error: 'Administrator, group administrator, or messenger manager privileges required.' });
        return;
      }
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
      if (!name) {
        res.status(400).json({ error: 'Meeting room name is required.' });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const sysMsgId = `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const invitedIds = Array.isArray(b.memberIds) ? b.memberIds.map(String) : [];
      const invited = store.members.filter((m) => m.status === 'active' && m.id !== user.id && invitedIds.includes(m.id));
      const room: ChatRoom = {
        id: roomId,
        roomType: 'meeting',
        name,
        description: typeof b.description === 'string' ? b.description.trim().slice(0, 240) : '',
        groupCode: typeof b.groupCode === 'string' && b.groupCode.trim() ? b.groupCode.trim() : null,
        dmKey: null,
        createdBy: user.id,
        lastMessageAt: now,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'owner', lastReadMessageId: sysMsgId, lastReadAt: now, muted: false, joinedAt: now },
          ...invited.map((m): ChatRoomMember => ({
            roomId,
            memberId: m.id,
            fullName: m.fullName,
            branchCode: m.branchCode,
            role: 'member',
            lastReadAt: null,
            muted: false,
            joinedAt: now,
          })),
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      store.chatMessages.push({
        id: sysMsgId,
        roomId,
        senderId: user.id,
        senderName: user.fullName,
        messageType: 'system',
        body: `${user.fullName} opened "${name}"`,
        attachments: [],
        reactions: [],
        createdAt: now,
      });
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    res.status(400).json({ error: 'Unsupported roomType.' });
  });

  app.post('/api/messenger/rooms/:id/members', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (!me || (me.role !== 'owner' && !canManageRoomsLocal(req.authUser!))) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const ids = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
    const now = new Date().toISOString();
    for (const m of store.members) {
      if (m.status === 'active' && ids.includes(m.id) && !room.members.some((rm) => rm.memberId === m.id)) {
        room.members.push({
          roomId: room.id,
          memberId: m.id,
          fullName: m.fullName,
          branchCode: m.branchCode,
          role: 'member',
          lastReadAt: null,
          muted: false,
          joinedAt: now,
        });
      }
    }
    saveStore(store);
    res.json({ members: room.members });
  });

  app.delete('/api/messenger/rooms/:id/members/:memberId', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (req.params.memberId !== req.authUser!.id && me?.role !== 'owner' && !canManageRoomsLocal(req.authUser!)) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    room.members = room.members.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const messages = store.chatMessages.filter((m) => m.roomId === room.id);
    res.json({ messages, members: room.members });
  });

  app.post('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const textBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    const attachments = Array.isArray(req.body?.attachments) ? (req.body.attachments as ChatMessageAttachment[]) : [];
    if (!textBody && attachments.length === 0) {
      res.status(400).json({ error: 'Message body or attachment is required.' });
      return;
    }
    const now = new Date().toISOString();
    const message: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.id,
      senderId: req.authUser!.id,
      senderName: req.authUser!.fullName,
      messageType: (req.body?.messageType === 'image' || req.body?.messageType === 'entity_link' ? req.body.messageType : 'text') as ChatMessageType,
      body: textBody,
      attachments,
      replyToMessageId: typeof req.body?.replyToMessageId === 'string' ? req.body.replyToMessageId : null,
      reactions: [],
      editedAt: null,
      deletedAt: null,
      createdAt: now,
    };
    store.chatMessages.push(message);
    room.lastMessageAt = now;
    room.updatedAt = now;
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (me) {
      me.lastReadMessageId = message.id;
      me.lastReadAt = now;
    }
    saveStore(store);
    res.status(201).json({ message });
  });

  app.post('/api/messenger/rooms/:id/read', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    const me = room?.members.find((m) => m.memberId === req.authUser!.id);
    const now = new Date().toISOString();
    if (me) {
      if (typeof req.body?.messageId === 'string') me.lastReadMessageId = req.body.messageId;
      me.lastReadAt = now;
      saveStore(store);
    }
    res.json({ ok: true, lastReadAt: now });
  });

  app.post('/api/messenger/messages/:id/reactions', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 16) : '';
    if (!emoji) {
      res.status(400).json({ error: 'emoji is required.' });
      return;
    }
    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      if (existing.memberIds.includes(req.authUser!.id)) {
        existing.memberIds = existing.memberIds.filter((id) => id !== req.authUser!.id);
        if (existing.memberIds.length === 0) {
          msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.memberIds.push(req.authUser!.id);
      }
    } else {
      msg.reactions.push({ emoji, memberIds: [req.authUser!.id] });
    }
    saveStore(store);
    res.json({ reactions: msg.reactions });
  });

  app.patch('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id) {
      res.status(403).json({ error: 'You can only edit your own messages.' });
      return;
    }
    const nextBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    if (!nextBody) {
      res.status(400).json({ error: 'Message body is required.' });
      return;
    }
    msg.body = nextBody;
    msg.editedAt = new Date().toISOString();
    saveStore(store);
    res.json({ message: msg });
  });

  app.delete('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    msg.body = '';
    msg.attachments = [];
    msg.deletedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/design/assets', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const b = req.body ?? {};
    const name = String(b.name || '').trim().slice(0, 80);
    const category = normalizeAssetCategory(b.category);
    const dataUrl = typeof b.dataUrl === 'string' ? b.dataUrl.trim() : '';
    const mimeType = typeof b.mimeType === 'string' ? b.mimeType.trim().toLowerCase() : '';

    if (!name) {
      res.status(400).json({ error: '이미지 이름을 입력해 주세요.' });
      return;
    }
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType) || !isSafeDesignImageUrl(dataUrl)) {
      res.status(400).json({ error: 'PNG, JPG, WebP, GIF 형식의 안전한 이미지만 등록할 수 있습니다.' });
      return;
    }
    if (dataUrl.length > MAX_DESIGN_ASSET_DATA_URL_LENGTH) {
      res.status(413).json({ error: '이미지 크기가 허용 제한을 초과했습니다.' });
      return;
    }

    const asset: DesignAsset = {
      id: `ast-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name,
      category,
      dataUrl,
      mimeType,
      width: typeof b.width === 'number' && Number.isFinite(b.width) ? Math.round(b.width) : undefined,
      height: typeof b.height === 'number' && Number.isFinite(b.height) ? Math.round(b.height) : undefined,
      createdBy: req.authUser!.loginId,
      createdAt: new Date().toISOString(),
    };

    store.designLibrary.assets.unshift(asset);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'design_updated',
      targetId: asset.id,
      detail: `Uploaded ${asset.category} image asset "${asset.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ asset, designLibrary: store.designLibrary });
  });

  app.delete('/api/design/assets/:id', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    const idx = store.designLibrary.assets.findIndex((a) => a.id === id);
    if (idx === -1) {
      res.status(404).json({ error: '이미지를 찾을 수 없습니다.' });
      return;
    }
    const [removed] = store.designLibrary.assets.splice(idx, 1);

    for (const p of [...store.designLibrary.headerPresets, ...store.designLibrary.footerPresets]) {
      if (p.logoAssetId === removed.id) {
        p.logoAssetId = undefined;
        p.logoUrl = undefined;
      }
    }
    if (store.designLibrary.defaultDesign.sealAssetId === removed.id) {
      store.designLibrary.defaultDesign.sealAssetId = undefined;
      store.designLibrary.defaultDesign.sealImageUrl = undefined;
    }
    if (store.designLibrary.defaultDesign.backgroundAssetId === removed.id) {
      store.designLibrary.defaultDesign.backgroundAssetId = undefined;
      store.designLibrary.defaultDesign.backgroundImageUrl = undefined;
    }

    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'design_updated',
      targetId: removed.id,
      detail: `Deleted ${removed.category} image asset "${removed.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ designLibrary: store.designLibrary });
  });


  app.post('/api/finance/transactions', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const account = store.financeAccounts.find((a) => a.id === b.accountId);
    if (!account) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, account.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to record transactions for this account.' });
      return;
    }
    if (!isValidDateOnly(b.transactionDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const category = typeof b.category === 'string' ? b.category.trim().slice(0, 60) : '';
    if (!category) {
      res.status(400).json({ error: 'Category is required.' });
      return;
    }
    const description = typeof b.description === 'string' ? b.description.trim().slice(0, 300) : '';
    const incomeAmount = normalizeCurrencyAmount(Number(b.incomeAmount ?? 0), account.currency);
    const expenseAmount = normalizeCurrencyAmount(Number(b.expenseAmount ?? 0), account.currency);
    if (incomeAmount < 0 || expenseAmount < 0 || (incomeAmount === 0 && expenseAmount === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    const now = new Date().toISOString();
    const transaction: FinanceTransaction = {
      id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      groupCode: account.groupCode,
      accountId: account.id,
      transactionDate: b.transactionDate,
      category,
      description,
      incomeAmount,
      expenseAmount,
      currency: account.currency,
      referenceInvoiceId:
        typeof b.referenceInvoiceId === 'string' && b.referenceInvoiceId.trim()
          ? b.referenceInvoiceId.trim()
          : null,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.financeTransactions.push(transaction);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_created',
      targetId: transaction.id,
      detail: `Recorded ${account.currency} ${category} (${b.transactionDate}) +${incomeAmount} / -${expenseAmount}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ transaction });
  });

  app.patch('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const tx = store.financeTransactions.find((item) => item.id === req.params.id);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this transaction.' });
      return;
    }
    const b = req.body ?? {};
    const nextAccount = store.financeAccounts.find(
      (a) => a.id === (typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : tx.accountId)
    );
    if (!nextAccount) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, nextAccount.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to move this transaction to the selected account.' });
      return;
    }
    const nextDate = b.transactionDate !== undefined ? b.transactionDate : tx.transactionDate;
    if (!isValidDateOnly(nextDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const nextCategory =
      typeof b.category === 'string' && b.category.trim() ? b.category.trim().slice(0, 60) : tx.category;
    const nextDescription =
      typeof b.description === 'string' ? b.description.trim().slice(0, 300) : tx.description;
    const nextIncome = normalizeCurrencyAmount(
      b.incomeAmount !== undefined ? Number(b.incomeAmount) : tx.incomeAmount,
      nextAccount.currency
    );
    const nextExpense = normalizeCurrencyAmount(
      b.expenseAmount !== undefined ? Number(b.expenseAmount) : tx.expenseAmount,
      nextAccount.currency
    );
    if (nextIncome < 0 || nextExpense < 0 || (nextIncome === 0 && nextExpense === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    tx.groupCode = nextAccount.groupCode;
    tx.accountId = nextAccount.id;
    tx.transactionDate = nextDate;
    tx.category = nextCategory;
    tx.description = nextDescription;
    tx.incomeAmount = nextIncome;
    tx.expenseAmount = nextExpense;
    tx.currency = nextAccount.currency;
    tx.updatedAt = new Date().toISOString();
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_updated',
      targetId: tx.id,
      detail: `Updated ${nextAccount.currency} ${nextCategory} (${nextDate}) +${nextIncome} / -${nextExpense}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ transaction: tx });
  });

  app.delete('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.financeTransactions.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const tx = store.financeTransactions[idx];
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this transaction.' });
      return;
    }
    store.financeTransactions.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_deleted',
      targetId: tx.id,
      detail: `Deleted ${tx.currency} ${tx.category} (${tx.transactionDate})`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });


  // Invoice Management CRUD (Local Dev Parity)
  app.get('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoices = store.invoices
      .filter((inv) => user.role === 'admin' || inv.memberId === user.id || canViewFinanceLocal(user, inv.groupCode))
      .slice()
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.createdAt.localeCompare(a.createdAt));
    res.json({ invoices });
  });

  app.post('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const existing = typeof b.id === 'string' && b.id.trim()
      ? store.invoices.find((inv) => inv.id === b.id.trim()) ?? null
      : null;
    if (typeof b.id === 'string' && b.id.trim() && !existing) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const rawGroupCode =
      b.groupCode !== undefined
        ? typeof b.groupCode === 'string' && b.groupCode.trim()
          ? b.groupCode.trim()
          : null
        : existing?.groupCode ?? null;
    if (!canManageFinanceLocal(req.authUser!, rawGroupCode) || (existing && !canManageFinanceLocal(req.authUser!, existing.groupCode))) {
      res.status(403).json({ error: 'Administrator or group administrator privileges required.' });
      return;
    }
    const memberId = typeof b.memberId === 'string' ? b.memberId.trim() : existing?.memberId || '';
    const member = store.members.find((m) => m.id === memberId);
    if (!member) {
      res.status(400).json({ error: 'Selected member does not exist.' });
      return;
    }
    const currency = b.currency ?? existing?.currency;
    if (!isCurrencyCode(currency)) {
      res.status(400).json({ error: 'Currency must be USD, KRW, or IDR.' });
      return;
    }
    const issueDate = b.issueDate ?? existing?.issueDate;
    const dueDate = b.dueDate ?? existing?.dueDate;
    if (!isValidDateOnly(issueDate) || !isValidDateOnly(dueDate)) {
      res.status(400).json({ error: 'Valid issue date and due date (YYYY-MM-DD) are required.' });
      return;
    }
    const rawItems = Array.isArray(b.lineItems) ? b.lineItems : [];
    const normalizedInputItems = rawItems
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item: Record<string, unknown>, idx: number) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `li-${idx + 1}`,
        description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
        quantity: Number(item.quantity ?? 1),
        unitPrice: Number(item.unitPrice ?? 0),
      }))
      .filter((item: { description: string; quantity: number }) => item.description.length > 0 && item.quantity > 0);
    if (normalizedInputItems.length === 0) {
      res.status(400).json({ error: 'At least one invoice line item with description is required.' });
      return;
    }
    const totals = computeInvoiceTotals(
      normalizedInputItems,
      currency,
      Number(b.discountAmount ?? 0),
      Number(b.taxRate ?? 0)
    );
    const nextStatus = b.status !== undefined && isInvoiceStatus(b.status) ? b.status : existing?.status ?? 'draft';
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
      b.design && typeof b.design === 'object' ? (b.design as Partial<DocumentDesign>) : {},
      existing?.design ?? DEFAULT_DOCUMENT_DESIGN
    );
    const paymentInstructions = typeof b.paymentInstructions === 'string' ? b.paymentInstructions.trim().slice(0, 1000) : '';
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) : '';
    const now = new Date().toISOString();

    if (existing) {
      existing.invoiceNumber =
        typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
          ? b.invoiceNumber.trim().slice(0, 40)
          : existing.invoiceNumber;
      existing.groupCode = rawGroupCode;
      existing.memberId = member.id;
      existing.billTo = billTo;
      existing.currency = currency;
      existing.issueDate = issueDate;
      existing.dueDate = dueDate;
      existing.status = nextStatus;
      existing.lineItems = totals.lineItems;
      existing.subtotalAmount = totals.subtotalAmount;
      existing.discountAmount = totals.discountAmount;
      existing.taxRate = totals.taxRate;
      existing.taxAmount = totals.taxAmount;
      existing.totalAmount = totals.totalAmount;
      existing.paymentInstructions = paymentInstructions;
      existing.notes = notes;
      existing.design = design;
      existing.updatedAt = now;
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'invoice_updated',
        targetId: existing.id,
        detail: `Updated invoice ${existing.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      res.json({ invoice: existing });
      return;
    }

    const invoiceNumber =
      typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
        ? b.invoiceNumber.trim().slice(0, 40)
        : generateInvoiceNumber(
            rawGroupCode ?? member.branchCode,
            store.invoices.map((i) => i.invoiceNumber),
            issueDate
          );
    const invoice: Invoice = {
      id: `inv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      invoiceNumber,
      groupCode: rawGroupCode,
      memberId: member.id,
      billTo,
      currency,
      issueDate,
      dueDate,
      status: nextStatus,
      lineItems: totals.lineItems,
      subtotalAmount: totals.subtotalAmount,
      discountAmount: totals.discountAmount,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      paymentInstructions,
      notes,
      design,
      paidAt: null,
      paidAccountId: null,
      linkedTransactionId: null,
      verificationToken: `invv-${crypto.randomBytes(6).toString('hex')}`,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.invoices.unshift(invoice);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_created',
      targetId: invoice.id,
      detail: `Created invoice ${invoice.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ invoice });
  });

  app.post('/api/invoices/:id/status', requireAuth(store), (req: AuthedRequest, res) => {
    const invoice = store.invoices.find((inv) => inv.id === req.params.id);
    if (!invoice) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this invoice.' });
      return;
    }
    const b = req.body ?? {};
    if (!isInvoiceStatus(b.status)) {
      res.status(400).json({ error: 'Valid invoice status is required.' });
      return;
    }
    const now = new Date().toISOString();
    let createdTx: FinanceTransaction | undefined;
    if (b.status === 'paid') {
      invoice.paidAt = invoice.paidAt || now;
      const accountId = typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : null;
      if (b.recordToFinance && accountId && !invoice.linkedTransactionId) {
        const acc = store.financeAccounts.find((a) => a.id === accountId);
        if (!acc) {
          res.status(400).json({ error: 'Selected finance account does not exist.' });
          return;
        }
        if (acc.currency !== invoice.currency) {
          res.status(400).json({ error: `Account currency (${acc.currency}) must match invoice currency (${invoice.currency}).` });
          return;
        }
        const tx: FinanceTransaction = {
          id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          groupCode: acc.groupCode,
          accountId: acc.id,
          transactionDate: now.slice(0, 10),
          category: '인보이스 수납',
          description: `${invoice.invoiceNumber} · ${invoice.billTo.fullName} (${invoice.billTo.organization})`,
          incomeAmount: invoice.totalAmount,
          expenseAmount: 0,
          currency: acc.currency,
          referenceInvoiceId: invoice.id,
          createdBy: req.authUser!.loginId,
          createdAt: now,
          updatedAt: now,
        };
        store.financeTransactions.push(tx);
        invoice.paidAccountId = acc.id;
        invoice.linkedTransactionId = tx.id;
        createdTx = tx;
      }
    }
    invoice.status = b.status;
    invoice.updatedAt = now;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_status_updated',
      targetId: invoice.id,
      detail: `Changed invoice ${invoice.invoiceNumber} status to ${b.status}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ invoice, ...(createdTx ? { transaction: createdTx } : {}) });
  });

  app.delete('/api/invoices/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.invoices.findIndex((inv) => inv.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const invoice = store.invoices[idx];
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this invoice.' });
      return;
    }
    store.invoices.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_deleted',
      targetId: invoice.id,
      detail: `Deleted invoice ${invoice.invoiceNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });


  // Messenger CRUD (Local Dev Parity)
  const canManageRoomsLocal = (user: AuthSession): boolean => {
    if (user.role === 'admin') return true;
    if (store.messengerManagers.some((m) => m.memberId === user.id)) return true;
    return store.groupMemberships.some((m) => m.memberId === user.id && m.groupRole === 'group_admin');
  };

  const enrichRoomForUser = (room: ChatRoom, userId: string): ChatRoom => {
    const msgs = store.chatMessages.filter((m) => m.roomId === room.id);
    const last = msgs[msgs.length - 1];
    const me = room.members.find((m) => m.memberId === userId);
    const unreadCount = msgs.filter(
      (m) => m.senderId !== userId && !m.deletedAt && (!me?.lastReadAt || m.createdAt > me.lastReadAt)
    ).length;
    return {
      ...room,
      lastMessagePreview: last && !last.deletedAt ? last.body.slice(0, 120) : '',
      unreadCount,
    };
  };

  app.get('/api/messenger/bootstrap', requireAuth(store), (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const rooms = store.chatRooms
      .filter((r) => r.members.some((m) => m.memberId === userId))
      .map((r) => enrichRoomForUser(r, userId))
      .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));
    const totalUnread = rooms.reduce((sum, r) => sum + r.unreadCount, 0);
    res.json({ managers: store.messengerManagers, rooms, totalUnread });
  });

  app.post('/api/messenger/managers', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    const memberId = typeof req.body?.memberId === 'string' ? req.body.memberId.trim() : '';
    const member = store.members.find((m) => m.id === memberId && m.status === 'active');
    if (!member) {
      res.status(404).json({ error: 'Active member not found.' });
      return;
    }
    store.messengerManagers = [
      { memberId, assignedBy: req.authUser!.loginId, assignedAt: new Date().toISOString() },
      ...store.messengerManagers.filter((m) => m.memberId !== memberId),
    ];
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.delete('/api/messenger/managers/:memberId', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    store.messengerManagers = store.messengerManagers.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.post('/api/messenger/rooms', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const b = req.body ?? {};
    const now = new Date().toISOString();

    if (b.roomType === 'dm') {
      const targetId = typeof b.targetMemberId === 'string' ? b.targetMemberId.trim() : '';
      const target = store.members.find((m) => m.id === targetId && m.status === 'active');
      if (!target || target.id === user.id) {
        res.status(400).json({ error: 'Valid target member is required.' });
        return;
      }
      const dmKey = buildDmKey(user.id, target.id);
      const existing = store.chatRooms.find((r) => r.dmKey === dmKey);
      if (existing) {
        res.json({ room: enrichRoomForUser(existing, user.id) });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const room: ChatRoom = {
        id: roomId,
        roomType: 'dm',
        name: '',
        description: '',
        groupCode: null,
        dmKey,
        createdBy: user.id,
        lastMessageAt: null,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'member', lastReadAt: now, muted: false, joinedAt: now },
          { roomId, memberId: target.id, fullName: target.fullName, branchCode: target.branchCode, role: 'member', lastReadAt: null, muted: false, joinedAt: now },
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    if (b.roomType === 'meeting') {
      if (!canManageRoomsLocal(user)) {
        res.status(403).json({ error: 'Administrator, group administrator, or messenger manager privileges required.' });
        return;
      }
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
      if (!name) {
        res.status(400).json({ error: 'Meeting room name is required.' });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const sysMsgId = `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const invitedIds = Array.isArray(b.memberIds) ? b.memberIds.map(String) : [];
      const invited = store.members.filter((m) => m.status === 'active' && m.id !== user.id && invitedIds.includes(m.id));
      const room: ChatRoom = {
        id: roomId,
        roomType: 'meeting',
        name,
        description: typeof b.description === 'string' ? b.description.trim().slice(0, 240) : '',
        groupCode: typeof b.groupCode === 'string' && b.groupCode.trim() ? b.groupCode.trim() : null,
        dmKey: null,
        createdBy: user.id,
        lastMessageAt: now,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'owner', lastReadMessageId: sysMsgId, lastReadAt: now, muted: false, joinedAt: now },
          ...invited.map((m): ChatRoomMember => ({
            roomId,
            memberId: m.id,
            fullName: m.fullName,
            branchCode: m.branchCode,
            role: 'member',
            lastReadAt: null,
            muted: false,
            joinedAt: now,
          })),
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      store.chatMessages.push({
        id: sysMsgId,
        roomId,
        senderId: user.id,
        senderName: user.fullName,
        messageType: 'system',
        body: `${user.fullName} opened "${name}"`,
        attachments: [],
        reactions: [],
        createdAt: now,
      });
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    res.status(400).json({ error: 'Unsupported roomType.' });
  });

  app.post('/api/messenger/rooms/:id/members', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (!me || (me.role !== 'owner' && !canManageRoomsLocal(req.authUser!))) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const ids = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
    const now = new Date().toISOString();
    for (const m of store.members) {
      if (m.status === 'active' && ids.includes(m.id) && !room.members.some((rm) => rm.memberId === m.id)) {
        room.members.push({
          roomId: room.id,
          memberId: m.id,
          fullName: m.fullName,
          branchCode: m.branchCode,
          role: 'member',
          lastReadAt: null,
          muted: false,
          joinedAt: now,
        });
      }
    }
    saveStore(store);
    res.json({ members: room.members });
  });

  app.delete('/api/messenger/rooms/:id/members/:memberId', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (req.params.memberId !== req.authUser!.id && me?.role !== 'owner' && !canManageRoomsLocal(req.authUser!)) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    room.members = room.members.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const messages = store.chatMessages.filter((m) => m.roomId === room.id);
    res.json({ messages, members: room.members });
  });

  app.post('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const textBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    const attachments = Array.isArray(req.body?.attachments) ? (req.body.attachments as ChatMessageAttachment[]) : [];
    if (!textBody && attachments.length === 0) {
      res.status(400).json({ error: 'Message body or attachment is required.' });
      return;
    }
    const now = new Date().toISOString();
    const message: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.id,
      senderId: req.authUser!.id,
      senderName: req.authUser!.fullName,
      messageType: (req.body?.messageType === 'image' || req.body?.messageType === 'entity_link' ? req.body.messageType : 'text') as ChatMessageType,
      body: textBody,
      attachments,
      replyToMessageId: typeof req.body?.replyToMessageId === 'string' ? req.body.replyToMessageId : null,
      reactions: [],
      editedAt: null,
      deletedAt: null,
      createdAt: now,
    };
    store.chatMessages.push(message);
    room.lastMessageAt = now;
    room.updatedAt = now;
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (me) {
      me.lastReadMessageId = message.id;
      me.lastReadAt = now;
    }
    saveStore(store);
    res.status(201).json({ message });
  });

  app.post('/api/messenger/rooms/:id/read', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    const me = room?.members.find((m) => m.memberId === req.authUser!.id);
    const now = new Date().toISOString();
    if (me) {
      if (typeof req.body?.messageId === 'string') me.lastReadMessageId = req.body.messageId;
      me.lastReadAt = now;
      saveStore(store);
    }
    res.json({ ok: true, lastReadAt: now });
  });

  app.post('/api/messenger/messages/:id/reactions', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 16) : '';
    if (!emoji) {
      res.status(400).json({ error: 'emoji is required.' });
      return;
    }
    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      if (existing.memberIds.includes(req.authUser!.id)) {
        existing.memberIds = existing.memberIds.filter((id) => id !== req.authUser!.id);
        if (existing.memberIds.length === 0) {
          msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.memberIds.push(req.authUser!.id);
      }
    } else {
      msg.reactions.push({ emoji, memberIds: [req.authUser!.id] });
    }
    saveStore(store);
    res.json({ reactions: msg.reactions });
  });

  app.patch('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id) {
      res.status(403).json({ error: 'You can only edit your own messages.' });
      return;
    }
    const nextBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    if (!nextBody) {
      res.status(400).json({ error: 'Message body is required.' });
      return;
    }
    msg.body = nextBody;
    msg.editedAt = new Date().toISOString();
    saveStore(store);
    res.json({ message: msg });
  });

  app.delete('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    msg.body = '';
    msg.attachments = [];
    msg.deletedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/design/defaults', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const b = (req.body?.design ?? req.body ?? {}) as Partial<DocumentDesign>;
    const next = sanitizeDocumentDesign(b, {
      ...DEFAULT_DOCUMENT_DESIGN,
      ...store.designLibrary.defaultDesign,
    });
    store.designLibrary.defaultDesign = next;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'design_updated',
      targetId: 'default-design',
      detail: 'Updated default official document design configuration',
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ designLibrary: store.designLibrary });
  });

  // Finance Management CRUD (Local Dev Parity)
  const canManageFinanceLocal = (user: AuthSession, groupCode: string | null): boolean => {
    if (user.role === 'admin') return true;
    if (!groupCode) return false;
    return store.groupMemberships.some(
      (m) => m.groupCode === groupCode && m.memberId === user.id && m.groupRole === 'group_admin'
    );
  };

  const canViewFinanceLocal = (user: AuthSession, groupCode: string | null): boolean => {
    if (user.role === 'admin') return true;
    if (!groupCode) return true;
    return (
      user.branchCode === groupCode ||
      store.groupMemberships.some((m) => m.groupCode === groupCode && m.memberId === user.id)
    );
  };

  app.get('/api/finance/ledger', requireAuth(store), (req: AuthedRequest, res) => {
    const accounts = store.financeAccounts.filter((a) => canViewFinanceLocal(req.authUser!, a.groupCode));
    const allowedIds = new Set(accounts.map((a) => a.id));
    const transactions = store.financeTransactions.filter(
      (tx) => allowedIds.has(tx.accountId) && canViewFinanceLocal(req.authUser!, tx.groupCode)
    );
    res.json({ accounts, transactions });
  });

  app.post('/api/finance/accounts', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
    const rawGroupCode = typeof b.groupCode === 'string' && b.groupCode.trim() ? b.groupCode.trim() : null;
    if (!name) {
      res.status(400).json({ error: 'Account name is required.' });
      return;
    }
    if (!isFinanceAccountType(b.accountType)) {
      res.status(400).json({ error: 'Account type must be bank or cash.' });
      return;
    }
    if (!isCurrencyCode(b.currency)) {
      res.status(400).json({ error: 'Currency must be USD, KRW, or IDR.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, rawGroupCode)) {
      res.status(403).json({ error: 'Administrator or group administrator privileges required.' });
      return;
    }
    const openingBalance = normalizeCurrencyAmount(Number(b.openingBalance ?? 0), b.currency);
    const now = new Date().toISOString();
    const account: FinanceAccount = {
      id: `acc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      groupCode: rawGroupCode,
      name,
      accountType: b.accountType,
      currency: b.currency,
      openingBalance,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    store.financeAccounts.push(account);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_account_created',
      targetId: account.id,
      detail: `Created ${account.currency} ${account.accountType} account "${account.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ account });
  });

  app.patch('/api/finance/accounts/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const account = store.financeAccounts.find((a) => a.id === req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Finance account not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, account.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this account.' });
      return;
    }
    const b = req.body ?? {};
    if (typeof b.name === 'string' && b.name.trim()) account.name = b.name.trim().slice(0, 80);
    if (isFinanceAccountType(b.accountType)) account.accountType = b.accountType;
    if (b.openingBalance !== undefined) {
      account.openingBalance = normalizeCurrencyAmount(Number(b.openingBalance), account.currency);
    }
    if (typeof b.isActive === 'boolean') account.isActive = b.isActive;
    account.updatedAt = new Date().toISOString();
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_account_updated',
      targetId: account.id,
      detail: `Updated ${account.currency} account "${account.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ account });
  });

  app.delete('/api/finance/accounts/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.financeAccounts.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Finance account not found.' });
      return;
    }
    const account = store.financeAccounts[idx];
    if (!canManageFinanceLocal(req.authUser!, account.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this account.' });
      return;
    }
    if (store.financeTransactions.some((tx) => tx.accountId === account.id)) {
      res.status(409).json({ error: 'Cannot delete an account that still has ledger transactions.' });
      return;
    }
    store.financeAccounts.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_account_deleted',
      targetId: account.id,
      detail: `Deleted ${account.currency} account "${account.name}"`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/finance/transactions', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const account = store.financeAccounts.find((a) => a.id === b.accountId);
    if (!account) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, account.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to record transactions for this account.' });
      return;
    }
    if (!isValidDateOnly(b.transactionDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const category = typeof b.category === 'string' ? b.category.trim().slice(0, 60) : '';
    if (!category) {
      res.status(400).json({ error: 'Category is required.' });
      return;
    }
    const description = typeof b.description === 'string' ? b.description.trim().slice(0, 300) : '';
    const incomeAmount = normalizeCurrencyAmount(Number(b.incomeAmount ?? 0), account.currency);
    const expenseAmount = normalizeCurrencyAmount(Number(b.expenseAmount ?? 0), account.currency);
    if (incomeAmount < 0 || expenseAmount < 0 || (incomeAmount === 0 && expenseAmount === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    const now = new Date().toISOString();
    const transaction: FinanceTransaction = {
      id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      groupCode: account.groupCode,
      accountId: account.id,
      transactionDate: b.transactionDate,
      category,
      description,
      incomeAmount,
      expenseAmount,
      currency: account.currency,
      referenceInvoiceId:
        typeof b.referenceInvoiceId === 'string' && b.referenceInvoiceId.trim()
          ? b.referenceInvoiceId.trim()
          : null,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.financeTransactions.push(transaction);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_created',
      targetId: transaction.id,
      detail: `Recorded ${account.currency} ${category} (${b.transactionDate}) +${incomeAmount} / -${expenseAmount}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ transaction });
  });

  app.patch('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const tx = store.financeTransactions.find((item) => item.id === req.params.id);
    if (!tx) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this transaction.' });
      return;
    }
    const b = req.body ?? {};
    const nextAccount = store.financeAccounts.find(
      (a) => a.id === (typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : tx.accountId)
    );
    if (!nextAccount) {
      res.status(400).json({ error: 'Selected account does not exist.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, nextAccount.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to move this transaction to the selected account.' });
      return;
    }
    const nextDate = b.transactionDate !== undefined ? b.transactionDate : tx.transactionDate;
    if (!isValidDateOnly(nextDate)) {
      res.status(400).json({ error: 'Valid transaction date (YYYY-MM-DD) is required.' });
      return;
    }
    const nextCategory =
      typeof b.category === 'string' && b.category.trim() ? b.category.trim().slice(0, 60) : tx.category;
    const nextDescription =
      typeof b.description === 'string' ? b.description.trim().slice(0, 300) : tx.description;
    const nextIncome = normalizeCurrencyAmount(
      b.incomeAmount !== undefined ? Number(b.incomeAmount) : tx.incomeAmount,
      nextAccount.currency
    );
    const nextExpense = normalizeCurrencyAmount(
      b.expenseAmount !== undefined ? Number(b.expenseAmount) : tx.expenseAmount,
      nextAccount.currency
    );
    if (nextIncome < 0 || nextExpense < 0 || (nextIncome === 0 && nextExpense === 0)) {
      res.status(400).json({ error: 'Enter a positive income or expense amount.' });
      return;
    }
    tx.groupCode = nextAccount.groupCode;
    tx.accountId = nextAccount.id;
    tx.transactionDate = nextDate;
    tx.category = nextCategory;
    tx.description = nextDescription;
    tx.incomeAmount = nextIncome;
    tx.expenseAmount = nextExpense;
    tx.currency = nextAccount.currency;
    tx.updatedAt = new Date().toISOString();
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_updated',
      targetId: tx.id,
      detail: `Updated ${nextAccount.currency} ${nextCategory} (${nextDate}) +${nextIncome} / -${nextExpense}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ transaction: tx });
  });

  app.delete('/api/finance/transactions/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.financeTransactions.findIndex((item) => item.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }
    const tx = store.financeTransactions[idx];
    if (!canManageFinanceLocal(req.authUser!, tx.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this transaction.' });
      return;
    }
    store.financeTransactions.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'finance_transaction_deleted',
      targetId: tx.id,
      detail: `Deleted ${tx.currency} ${tx.category} (${tx.transactionDate})`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // Invoice Management CRUD (Local Dev Parity)
  app.get('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const invoices = store.invoices
      .filter((inv) => user.role === 'admin' || inv.memberId === user.id || canViewFinanceLocal(user, inv.groupCode))
      .slice()
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.createdAt.localeCompare(a.createdAt));
    res.json({ invoices });
  });

  app.post('/api/invoices', requireAuth(store), (req: AuthedRequest, res) => {
    const b = req.body ?? {};
    const existing = typeof b.id === 'string' && b.id.trim()
      ? store.invoices.find((inv) => inv.id === b.id.trim()) ?? null
      : null;
    if (typeof b.id === 'string' && b.id.trim() && !existing) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const rawGroupCode =
      b.groupCode !== undefined
        ? typeof b.groupCode === 'string' && b.groupCode.trim()
          ? b.groupCode.trim()
          : null
        : existing?.groupCode ?? null;
    if (!canManageFinanceLocal(req.authUser!, rawGroupCode) || (existing && !canManageFinanceLocal(req.authUser!, existing.groupCode))) {
      res.status(403).json({ error: 'Administrator or group administrator privileges required.' });
      return;
    }
    const memberId = typeof b.memberId === 'string' ? b.memberId.trim() : existing?.memberId || '';
    const member = store.members.find((m) => m.id === memberId);
    if (!member) {
      res.status(400).json({ error: 'Selected member does not exist.' });
      return;
    }
    const currency = b.currency ?? existing?.currency;
    if (!isCurrencyCode(currency)) {
      res.status(400).json({ error: 'Currency must be USD, KRW, or IDR.' });
      return;
    }
    const issueDate = b.issueDate ?? existing?.issueDate;
    const dueDate = b.dueDate ?? existing?.dueDate;
    if (!isValidDateOnly(issueDate) || !isValidDateOnly(dueDate)) {
      res.status(400).json({ error: 'Valid issue date and due date (YYYY-MM-DD) are required.' });
      return;
    }
    const rawItems = Array.isArray(b.lineItems) ? b.lineItems : [];
    const normalizedInputItems = rawItems
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item: Record<string, unknown>, idx: number) => ({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `li-${idx + 1}`,
        description: typeof item.description === 'string' ? item.description.trim().slice(0, 200) : '',
        quantity: Number(item.quantity ?? 1),
        unitPrice: Number(item.unitPrice ?? 0),
      }))
      .filter((item: { description: string; quantity: number }) => item.description.length > 0 && item.quantity > 0);
    if (normalizedInputItems.length === 0) {
      res.status(400).json({ error: 'At least one invoice line item with description is required.' });
      return;
    }
    const totals = computeInvoiceTotals(
      normalizedInputItems,
      currency,
      Number(b.discountAmount ?? 0),
      Number(b.taxRate ?? 0)
    );
    const nextStatus = b.status !== undefined && isInvoiceStatus(b.status) ? b.status : existing?.status ?? 'draft';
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
      b.design && typeof b.design === 'object' ? (b.design as Partial<DocumentDesign>) : {},
      existing?.design ?? DEFAULT_DOCUMENT_DESIGN
    );
    const paymentInstructions = typeof b.paymentInstructions === 'string' ? b.paymentInstructions.trim().slice(0, 1000) : '';
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) : '';
    const now = new Date().toISOString();

    if (existing) {
      existing.invoiceNumber =
        typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
          ? b.invoiceNumber.trim().slice(0, 40)
          : existing.invoiceNumber;
      existing.groupCode = rawGroupCode;
      existing.memberId = member.id;
      existing.billTo = billTo;
      existing.currency = currency;
      existing.issueDate = issueDate;
      existing.dueDate = dueDate;
      existing.status = nextStatus;
      existing.lineItems = totals.lineItems;
      existing.subtotalAmount = totals.subtotalAmount;
      existing.discountAmount = totals.discountAmount;
      existing.taxRate = totals.taxRate;
      existing.taxAmount = totals.taxAmount;
      existing.totalAmount = totals.totalAmount;
      existing.paymentInstructions = paymentInstructions;
      existing.notes = notes;
      existing.design = design;
      existing.updatedAt = now;
      addAudit(store, {
        actorLoginId: req.authUser!.loginId,
        action: 'invoice_updated',
        targetId: existing.id,
        detail: `Updated invoice ${existing.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
        jurisdiction: 'GLOBAL',
      });
      saveStore(store);
      res.json({ invoice: existing });
      return;
    }

    const invoiceNumber =
      typeof b.invoiceNumber === 'string' && b.invoiceNumber.trim()
        ? b.invoiceNumber.trim().slice(0, 40)
        : generateInvoiceNumber(
            rawGroupCode ?? member.branchCode,
            store.invoices.map((i) => i.invoiceNumber),
            issueDate
          );
    const invoice: Invoice = {
      id: `inv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      invoiceNumber,
      groupCode: rawGroupCode,
      memberId: member.id,
      billTo,
      currency,
      issueDate,
      dueDate,
      status: nextStatus,
      lineItems: totals.lineItems,
      subtotalAmount: totals.subtotalAmount,
      discountAmount: totals.discountAmount,
      taxRate: totals.taxRate,
      taxAmount: totals.taxAmount,
      totalAmount: totals.totalAmount,
      paymentInstructions,
      notes,
      design,
      paidAt: null,
      paidAccountId: null,
      linkedTransactionId: null,
      verificationToken: `invv-${crypto.randomBytes(6).toString('hex')}`,
      createdBy: req.authUser!.loginId,
      createdAt: now,
      updatedAt: now,
    };
    store.invoices.unshift(invoice);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_created',
      targetId: invoice.id,
      detail: `Created invoice ${invoice.invoiceNumber} (${currency} ${totals.totalAmount}) for ${member.fullName}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.status(201).json({ invoice });
  });

  app.post('/api/invoices/:id/status', requireAuth(store), (req: AuthedRequest, res) => {
    const invoice = store.invoices.find((inv) => inv.id === req.params.id);
    if (!invoice) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to update this invoice.' });
      return;
    }
    const b = req.body ?? {};
    if (!isInvoiceStatus(b.status)) {
      res.status(400).json({ error: 'Valid invoice status is required.' });
      return;
    }
    const now = new Date().toISOString();
    let createdTx: FinanceTransaction | undefined;
    if (b.status === 'paid') {
      invoice.paidAt = invoice.paidAt || now;
      const accountId = typeof b.accountId === 'string' && b.accountId.trim() ? b.accountId.trim() : null;
      if (b.recordToFinance && accountId && !invoice.linkedTransactionId) {
        const acc = store.financeAccounts.find((a) => a.id === accountId);
        if (!acc) {
          res.status(400).json({ error: 'Selected finance account does not exist.' });
          return;
        }
        if (acc.currency !== invoice.currency) {
          res.status(400).json({ error: `Account currency (${acc.currency}) must match invoice currency (${invoice.currency}).` });
          return;
        }
        const tx: FinanceTransaction = {
          id: `ftx-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          groupCode: acc.groupCode,
          accountId: acc.id,
          transactionDate: now.slice(0, 10),
          category: '인보이스 수납',
          description: `${invoice.invoiceNumber} · ${invoice.billTo.fullName} (${invoice.billTo.organization})`,
          incomeAmount: invoice.totalAmount,
          expenseAmount: 0,
          currency: acc.currency,
          referenceInvoiceId: invoice.id,
          createdBy: req.authUser!.loginId,
          createdAt: now,
          updatedAt: now,
        };
        store.financeTransactions.push(tx);
        invoice.paidAccountId = acc.id;
        invoice.linkedTransactionId = tx.id;
        createdTx = tx;
      }
    }
    invoice.status = b.status;
    invoice.updatedAt = now;
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_status_updated',
      targetId: invoice.id,
      detail: `Changed invoice ${invoice.invoiceNumber} status to ${b.status}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ invoice, ...(createdTx ? { transaction: createdTx } : {}) });
  });

  app.delete('/api/invoices/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const idx = store.invoices.findIndex((inv) => inv.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    const invoice = store.invoices[idx];
    if (!canManageFinanceLocal(req.authUser!, invoice.groupCode)) {
      res.status(403).json({ error: 'You do not have permission to delete this invoice.' });
      return;
    }
    store.invoices.splice(idx, 1);
    addAudit(store, {
      actorLoginId: req.authUser!.loginId,
      action: 'invoice_deleted',
      targetId: invoice.id,
      detail: `Deleted invoice ${invoice.invoiceNumber}`,
      jurisdiction: 'GLOBAL',
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // Messenger CRUD (Local Dev Parity)
  const canManageRoomsLocal = (user: AuthSession): boolean => {
    if (user.role === 'admin') return true;
    if (store.messengerManagers.some((m) => m.memberId === user.id)) return true;
    return store.groupMemberships.some((m) => m.memberId === user.id && m.groupRole === 'group_admin');
  };

  const enrichRoomForUser = (room: ChatRoom, userId: string): ChatRoom => {
    const msgs = store.chatMessages.filter((m) => m.roomId === room.id);
    const last = msgs[msgs.length - 1];
    const me = room.members.find((m) => m.memberId === userId);
    const unreadCount = msgs.filter(
      (m) => m.senderId !== userId && !m.deletedAt && (!me?.lastReadAt || m.createdAt > me.lastReadAt)
    ).length;
    return {
      ...room,
      lastMessagePreview: last && !last.deletedAt ? last.body.slice(0, 120) : '',
      unreadCount,
    };
  };

  app.get('/api/messenger/bootstrap', requireAuth(store), (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const rooms = store.chatRooms
      .filter((r) => r.members.some((m) => m.memberId === userId))
      .map((r) => enrichRoomForUser(r, userId))
      .sort((a, b) => (b.lastMessageAt || b.updatedAt).localeCompare(a.lastMessageAt || a.updatedAt));
    const totalUnread = rooms.reduce((sum, r) => sum + r.unreadCount, 0);
    res.json({ managers: store.messengerManagers, rooms, totalUnread });
  });

  app.post('/api/messenger/managers', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    const memberId = typeof req.body?.memberId === 'string' ? req.body.memberId.trim() : '';
    const member = store.members.find((m) => m.id === memberId && m.status === 'active');
    if (!member) {
      res.status(404).json({ error: 'Active member not found.' });
      return;
    }
    store.messengerManagers = [
      { memberId, assignedBy: req.authUser!.loginId, assignedAt: new Date().toISOString() },
      ...store.messengerManagers.filter((m) => m.memberId !== memberId),
    ];
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.delete('/api/messenger/managers/:memberId', requireAuth(store), requireAdmin, (req: AuthedRequest, res) => {
    store.messengerManagers = store.messengerManagers.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ managers: store.messengerManagers });
  });

  app.post('/api/messenger/rooms', requireAuth(store), (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const b = req.body ?? {};
    const now = new Date().toISOString();

    if (b.roomType === 'dm') {
      const targetId = typeof b.targetMemberId === 'string' ? b.targetMemberId.trim() : '';
      const target = store.members.find((m) => m.id === targetId && m.status === 'active');
      if (!target || target.id === user.id) {
        res.status(400).json({ error: 'Valid target member is required.' });
        return;
      }
      const dmKey = buildDmKey(user.id, target.id);
      const existing = store.chatRooms.find((r) => r.dmKey === dmKey);
      if (existing) {
        res.json({ room: enrichRoomForUser(existing, user.id) });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const room: ChatRoom = {
        id: roomId,
        roomType: 'dm',
        name: '',
        description: '',
        groupCode: null,
        dmKey,
        createdBy: user.id,
        lastMessageAt: null,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'member', lastReadAt: now, muted: false, joinedAt: now },
          { roomId, memberId: target.id, fullName: target.fullName, branchCode: target.branchCode, role: 'member', lastReadAt: null, muted: false, joinedAt: now },
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    if (b.roomType === 'meeting') {
      if (!canManageRoomsLocal(user)) {
        res.status(403).json({ error: 'Administrator, group administrator, or messenger manager privileges required.' });
        return;
      }
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
      if (!name) {
        res.status(400).json({ error: 'Meeting room name is required.' });
        return;
      }
      const roomId = `room-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const sysMsgId = `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const invitedIds = Array.isArray(b.memberIds) ? b.memberIds.map(String) : [];
      const invited = store.members.filter((m) => m.status === 'active' && m.id !== user.id && invitedIds.includes(m.id));
      const room: ChatRoom = {
        id: roomId,
        roomType: 'meeting',
        name,
        description: typeof b.description === 'string' ? b.description.trim().slice(0, 240) : '',
        groupCode: typeof b.groupCode === 'string' && b.groupCode.trim() ? b.groupCode.trim() : null,
        dmKey: null,
        createdBy: user.id,
        lastMessageAt: now,
        unreadCount: 0,
        members: [
          { roomId, memberId: user.id, fullName: user.fullName, branchCode: user.branchCode, role: 'owner', lastReadMessageId: sysMsgId, lastReadAt: now, muted: false, joinedAt: now },
          ...invited.map((m): ChatRoomMember => ({
            roomId,
            memberId: m.id,
            fullName: m.fullName,
            branchCode: m.branchCode,
            role: 'member',
            lastReadAt: null,
            muted: false,
            joinedAt: now,
          })),
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.chatRooms.unshift(room);
      store.chatMessages.push({
        id: sysMsgId,
        roomId,
        senderId: user.id,
        senderName: user.fullName,
        messageType: 'system',
        body: `${user.fullName} opened "${name}"`,
        attachments: [],
        reactions: [],
        createdAt: now,
      });
      saveStore(store);
      res.status(201).json({ room: enrichRoomForUser(room, user.id) });
      return;
    }

    res.status(400).json({ error: 'Unsupported roomType.' });
  });

  app.post('/api/messenger/rooms/:id/members', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (!me || (me.role !== 'owner' && !canManageRoomsLocal(req.authUser!))) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    const ids = Array.isArray(req.body?.memberIds) ? req.body.memberIds.map(String) : [];
    const now = new Date().toISOString();
    for (const m of store.members) {
      if (m.status === 'active' && ids.includes(m.id) && !room.members.some((rm) => rm.memberId === m.id)) {
        room.members.push({
          roomId: room.id,
          memberId: m.id,
          fullName: m.fullName,
          branchCode: m.branchCode,
          role: 'member',
          lastReadAt: null,
          muted: false,
          joinedAt: now,
        });
      }
    }
    saveStore(store);
    res.json({ members: room.members });
  });

  app.delete('/api/messenger/rooms/:id/members/:memberId', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id && r.roomType === 'meeting');
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (req.params.memberId !== req.authUser!.id && me?.role !== 'owner' && !canManageRoomsLocal(req.authUser!)) {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    room.members = room.members.filter((m) => m.memberId !== req.params.memberId);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const messages = store.chatMessages.filter((m) => m.roomId === room.id);
    res.json({ messages, members: room.members });
  });

  app.post('/api/messenger/rooms/:id/messages', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    if (!room || !room.members.some((m) => m.memberId === req.authUser!.id)) {
      res.status(403).json({ error: 'You are not a member of this chat room.' });
      return;
    }
    const textBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    const attachments = Array.isArray(req.body?.attachments) ? (req.body.attachments as ChatMessageAttachment[]) : [];
    if (!textBody && attachments.length === 0) {
      res.status(400).json({ error: 'Message body or attachment is required.' });
      return;
    }
    const now = new Date().toISOString();
    const message: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.id,
      senderId: req.authUser!.id,
      senderName: req.authUser!.fullName,
      messageType: (req.body?.messageType === 'image' || req.body?.messageType === 'entity_link' ? req.body.messageType : 'text') as ChatMessageType,
      body: textBody,
      attachments,
      replyToMessageId: typeof req.body?.replyToMessageId === 'string' ? req.body.replyToMessageId : null,
      reactions: [],
      editedAt: null,
      deletedAt: null,
      createdAt: now,
    };
    store.chatMessages.push(message);
    room.lastMessageAt = now;
    room.updatedAt = now;
    const me = room.members.find((m) => m.memberId === req.authUser!.id);
    if (me) {
      me.lastReadMessageId = message.id;
      me.lastReadAt = now;
    }
    saveStore(store);
    res.status(201).json({ message });
  });

  app.post('/api/messenger/rooms/:id/read', requireAuth(store), (req: AuthedRequest, res) => {
    const room = store.chatRooms.find((r) => r.id === req.params.id);
    const me = room?.members.find((m) => m.memberId === req.authUser!.id);
    const now = new Date().toISOString();
    if (me) {
      if (typeof req.body?.messageId === 'string') me.lastReadMessageId = req.body.messageId;
      me.lastReadAt = now;
      saveStore(store);
    }
    res.json({ ok: true, lastReadAt: now });
  });

  app.post('/api/messenger/messages/:id/reactions', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 16) : '';
    if (!emoji) {
      res.status(400).json({ error: 'emoji is required.' });
      return;
    }
    const existing = msg.reactions.find((r) => r.emoji === emoji);
    if (existing) {
      if (existing.memberIds.includes(req.authUser!.id)) {
        existing.memberIds = existing.memberIds.filter((id) => id !== req.authUser!.id);
        if (existing.memberIds.length === 0) {
          msg.reactions = msg.reactions.filter((r) => r.emoji !== emoji);
        }
      } else {
        existing.memberIds.push(req.authUser!.id);
      }
    } else {
      msg.reactions.push({ emoji, memberIds: [req.authUser!.id] });
    }
    saveStore(store);
    res.json({ reactions: msg.reactions });
  });

  app.patch('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id) {
      res.status(403).json({ error: 'You can only edit your own messages.' });
      return;
    }
    const nextBody = typeof req.body?.body === 'string' ? req.body.body.trim().slice(0, 4000) : '';
    if (!nextBody) {
      res.status(400).json({ error: 'Message body is required.' });
      return;
    }
    msg.body = nextBody;
    msg.editedAt = new Date().toISOString();
    saveStore(store);
    res.json({ message: msg });
  });

  app.delete('/api/messenger/messages/:id', requireAuth(store), (req: AuthedRequest, res) => {
    const msg = store.chatMessages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    msg.body = '';
    msg.attachments = [];
    msg.deletedAt = new Date().toISOString();
    saveStore(store);
    res.json({ ok: true });
  });

  // R2-compatible Attachment Upload / Download (strict path.resolve confinement)
  app.post('/api/r2/upload', requireAuth(store), (req: AuthedRequest, res) => {
    if (!canWriteDocuments(req.authUser!)) {
      res.status(403).json({ error: 'Document author or higher role is required.' });
      return;
    }
    const fileName = String(req.body?.fileName || 'attachment.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const contentType = String(req.body?.contentType || 'application/octet-stream').slice(0, 120);
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
    const buf = Buffer.from(dataBase64, 'base64');
    if (buf.byteLength > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Attachment exceeds 5MB limit.' });
      return;
    }
    const key = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${fileName}`;
    const resolvedPath = path.resolve(R2_DIR, key);
    if (!resolvedPath.startsWith(R2_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid storage key.' });
      return;
    }
    ensureStorageDirs();
    fs.writeFileSync(resolvedPath, buf);
    res.status(201).json({
      key,
      fileName,
      sizeBytes: buf.byteLength,
      contentType,
      uploadedAt: new Date().toISOString(),
    });
  });

  app.get('/api/r2/:key', requireAuth(store), (req: AuthedRequest, res) => {
    const key = String(req.params.key || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(key)) {
      res.status(400).json({ error: 'Invalid key.' });
      return;
    }
    if (!canDownloadR2Attachment(key, req.authUser!, store.documents, canAccessDocument)) {
      res.status(403).json({ error: 'You do not have permission to access this attachment.' });
      return;
    }
    const resolvedPath = path.resolve(R2_DIR, key);
    if (!resolvedPath.startsWith(R2_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(resolvedPath, key);
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev or static dist in production
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const compressStatic = compression();
    app.use((req, res, next) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      compressStatic(req, res, next);
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[KCN Portal] portal.koreancenter.net dev server listening on http://localhost:${PORT}`);
  });
}

startServer();
