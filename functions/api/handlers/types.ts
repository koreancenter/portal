import type {
  AuthUser,
  FinanceAccount,
  FinanceTransaction,
  GroupRole,
  Member,
  PrivacyAuditEntry,
} from '../../../src/types';
import { isCurrencyCode } from '../../../src/utils/finance';

export interface D1PreparedStatement {
  bind: (...values: unknown[]) => D1PreparedStatement;
  first: <T = Record<string, unknown>>() => Promise<T | null>;
  all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
  run: () => Promise<D1Result>;
}

export interface D1Result {
  success: boolean;
  meta?: { changes?: number };
}

export interface D1Database {
  prepare: (query: string) => D1PreparedStatement;
  batch: (statements: D1PreparedStatement[]) => Promise<D1Result[]>;
}

export interface R2Bucket {
  put: (
    key: string,
    value: ArrayBuffer | ReadableStream | string,
    options?: { httpMetadata?: { contentType?: string } }
  ) => Promise<unknown>;
  get: (key: string) => Promise<{ body: ReadableStream; httpMetadata?: { contentType?: string } } | null>;
}

export interface CloudflareHandlerEnv {
  DB?: D1Database;
  R2_DOCS?: R2Bucket;
  APP_URL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export interface ApiHandlerContext {
  db: D1Database;
  env: CloudflareHandlerEnv;
  request: Request;
  url: URL;
  path: string;
  method: string;
  user: AuthUser;
  isAdmin: boolean;
  groupRoles: Map<string, GroupRole>;
  json: (data: unknown, status?: number) => Response;
  readJsonObject: (req: Request) => Promise<Record<string, unknown> | null>;
  insertAudit: (
    db: D1Database,
    entry: Omit<PrivacyAuditEntry, 'id' | 'timestamp'>
  ) => Promise<void>;
  safeParseJson: <T>(raw: string, fallback: T) => T;
  toHex: (bytes: Uint8Array) => string;
  rowToMember: (row: Record<string, unknown>) => Member;
}

export function canManageFinanceScope(ctx: ApiHandlerContext, groupCode: string | null): boolean {
  if (ctx.user.role === 'admin') return true;
  if (!groupCode) return false;
  return ctx.groupRoles.get(groupCode) === 'group_admin';
}

export function canViewFinanceScope(ctx: ApiHandlerContext, groupCode: string | null): boolean {
  if (ctx.user.role === 'admin') return true;
  if (!groupCode) return true;
  return ctx.groupRoles.has(groupCode) || ctx.user.branchCode === groupCode;
}

export function mapFinanceAccountRow(row: Record<string, unknown>): FinanceAccount {
  return {
    id: String(row.id),
    groupCode: row.group_code ? String(row.group_code) : null,
    name: String(row.name),
    accountType: row.account_type === 'cash' ? 'cash' : 'bank',
    currency: isCurrencyCode(row.currency) ? row.currency : 'KRW',
    openingBalance: Number(row.opening_balance) || 0,
    isActive: Number(row.is_active) !== 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapFinanceTxRow(row: Record<string, unknown>): FinanceTransaction {
  return {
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
  };
}
