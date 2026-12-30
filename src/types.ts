export type Locale = 'ko' | 'en' | 'id';
export interface DocumentContent {
  title: string;
  bodyHtml: string;
}
export type DocumentTranslations = Partial<Record<Locale, DocumentContent>>;

export type ThemeId = 'dark' | 'spring' | 'summer' | 'autumn' | 'winter';

export type MemberRole = 'admin' | 'approver' | 'author' | 'member';
export type GroupRole = 'group_admin' | 'approver' | 'author' | 'viewer';
export type GroupVisibilityMode = 'all' | 'own_group' | 'custom' | 'selected_groups';
export type MemberStatus = 'active' | 'suspended' | 'anonymized';
export type Jurisdiction = 'KR' | 'ID' | 'GLOBAL';

export interface MemberGroup {
  code: string;
  name: string;
}

export interface GroupSettings extends MemberGroup {
  visibilityMode: GroupVisibilityMode;
  visibleMemberIds: string[];
  visibleGroupCodes?: string[];
}

export interface GroupMembership {
  groupCode: string;
  memberId: string;
  groupRole: GroupRole;
  createdAt: string;
}

export interface Member {
  id: string;
  loginId: string;
  fullName: string;
  email: string;
  phone: string;
  organization: string;
  branchCode: string; // e.g., HQ, JKT, SUB, DPS, PUS
  branchName: string;
  title: string;
  role: MemberRole;
  status: MemberStatus;
  hasAccount?: boolean;
  jurisdiction: Jurisdiction;
  consentPipa: boolean;
  consentUuPdp: boolean;
  consentCrossBorder: boolean;
  consentRecordedAt: string;
  retentionUntil: string;
  createdAt: string;
  updatedAt: string;
}

export type MemberUpdatePayload = Pick<Member, 'fullName' | 'email' | 'phone' | 'organization' | 'title'> &
  Partial<Pick<Member, 'branchCode' | 'role'>>;

export type AnnouncementPriority = 'normal' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'published' | 'archived';
export type AnnouncementAudienceScope = 'organization' | 'groups';

export interface Announcement {
  id: string;
  title: string;
  bodyHtml: string;
  authorId: string;
  authorLoginId: string;
  authorName: string;
  audienceScope: AnnouncementAudienceScope;
  groupCodes: string[];
  priority: AnnouncementPriority;
  status: AnnouncementStatus;
  pinned: boolean;
  publishAt?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  readAt?: string;
  canManage: boolean;
}

export type AnnouncementInput = Pick<
  Announcement,
  | 'title'
  | 'bodyHtml'
  | 'audienceScope'
  | 'groupCodes'
  | 'priority'
  | 'status'
  | 'pinned'
  | 'publishAt'
  | 'expiresAt'
>;

export type ScheduleEventScope = 'org' | 'group';

export interface ScheduleDocumentReference {
  id: string;
  docNumber: string;
  title: string;
  status: DocumentStatus;
  branchCode: string;
}

export interface ScheduleEvent {
  id: string;
  title: string;
  description: string;
  isAllDay: boolean;
  startAt: string;
  endAt: string;
  timezone: string;
  scope: ScheduleEventScope;
  groupIds: string[];
  documents: ScheduleDocumentReference[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleEventInput {
  title: string;
  description?: string;
  isAllDay?: boolean;
  startAt: string;
  endAt: string;
  timezone?: string;
  scope?: ScheduleEventScope;
  groupIds?: string[];
  documentIds?: string[];
}

export type ScheduleEventUpdateInput = Partial<ScheduleEventInput>;

export type CurrencyCode = 'USD' | 'KRW' | 'IDR';
export type FinanceAccountType = 'bank' | 'cash';
export type FinanceSettlementPeriod = 'weekly' | 'monthly' | 'quarterly' | 'annual';

export interface FinanceAccount {
  id: string;
  groupCode: string | null;
  name: string;
  accountType: FinanceAccountType;
  currency: CurrencyCode;
  openingBalance: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceAccountInput {
  groupCode?: string | null;
  name: string;
  accountType: FinanceAccountType;
  currency: CurrencyCode;
  openingBalance?: number;
  isActive?: boolean;
}

export type FinanceAccountUpdateInput = Partial<FinanceAccountInput>;

export interface FinanceTransaction {
  id: string;
  groupCode: string | null;
  accountId: string;
  transactionDate: string; // YYYY-MM-DD
  category: string;
  description: string;
  incomeAmount: number;
  expenseAmount: number;
  currency: CurrencyCode;
  referenceInvoiceId?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface FinanceTransactionInput {
  groupCode?: string | null;
  accountId: string;
  transactionDate: string;
  category: string;
  description: string;
  incomeAmount: number;
  expenseAmount: number;
  referenceInvoiceId?: string | null;
}

export type FinanceTransactionUpdateInput = Partial<FinanceTransactionInput>;

export interface FinanceLedgerRow extends FinanceTransaction {
  accountName: string;
  accountType: FinanceAccountType;
  netAmount: number;
  runningBalance: number;
}

export interface FinanceBalanceSummary {
  currency: CurrencyCode;
  bankBalance: number;
  cashBalance: number;
  totalBalance: number;
  totalIncome: number;
  totalExpense: number;
}

export interface FinanceCategoryAggregate {
  category: string;
  income: number;
  expense: number;
  net: number;
}

export interface FinanceSettlementBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  openingBalance: number;
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  closingBalance: number;
  bankClosingBalance: number;
  cashClosingBalance: number;
  transactionCount: number;
  byCategory: FinanceCategoryAggregate[];
}

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'overdue' | 'void';

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface InvoiceBillToSnapshot {
  memberId: string;
  fullName: string;
  organization: string;
  title: string;
  email: string;
  phone: string;
  branchCode: string;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  groupCode: string | null;
  memberId: string;
  billTo: InvoiceBillToSnapshot;
  currency: CurrencyCode;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  status: InvoiceStatus;
  lineItems: InvoiceLineItem[];
  subtotalAmount: number;
  discountAmount: number;
  taxRate: number; // percentage e.g. 10 for 10%
  taxAmount: number;
  totalAmount: number;
  paymentInstructions: string;
  notes: string;
  design: DocumentDesign;
  paidAt?: string | null;
  paidAccountId?: string | null;
  linkedTransactionId?: string | null;
  verificationToken?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceInput {
  id?: string;
  invoiceNumber?: string;
  groupCode?: string | null;
  memberId: string;
  currency: CurrencyCode;
  issueDate: string;
  dueDate: string;
  status?: InvoiceStatus;
  lineItems: Array<{ id?: string; description: string; quantity: number; unitPrice: number }>;
  discountAmount?: number;
  taxRate?: number;
  paymentInstructions?: string;
  notes?: string;
  design: DocumentDesign;
}

export type ChatRoomType = 'dm' | 'meeting';
export type ChatRoomMemberRole = 'owner' | 'member';
export type ChatMessageType = 'text' | 'image' | 'entity_link' | 'system';

export interface ChatEntityRef {
  kind: 'document' | 'schedule' | 'invoice';
  id: string;
  title: string;
  subtitle?: string;
}

export type ChatMessageAttachment =
  | {
      kind: 'image';
      key: string;
      fileName: string;
      contentType: string;
      sizeBytes: number;
    }
  | {
      kind: 'entity_link';
      ref: ChatEntityRef;
    };

export interface ChatMessageReaction {
  emoji: string;
  memberIds: string[];
}

export interface ChatRoomMember {
  roomId: string;
  memberId: string;
  fullName: string;
  branchCode: string;
  role: ChatRoomMemberRole;
  lastReadMessageId?: string | null;
  lastReadAt?: string | null;
  muted: boolean;
  joinedAt: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  messageType: ChatMessageType;
  body: string;
  attachments: ChatMessageAttachment[];
  replyToMessageId?: string | null;
  reactions: ChatMessageReaction[];
  editedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
}

export interface ChatRoom {
  id: string;
  roomType: ChatRoomType;
  name: string;
  description: string;
  groupCode: string | null;
  dmKey?: string | null;
  createdBy: string;
  pinnedMessageId?: string | null;
  lastMessageAt?: string | null;
  lastMessagePreview?: string;
  unreadCount: number;
  members: ChatRoomMember[];
  createdAt: string;
  updatedAt: string;
}

export interface MessengerManager {
  memberId: string;
  assignedBy: string;
  assignedAt: string;
}

export type AttendanceWorkMode = 'office' | 'remote' | 'field';
export type AttendanceStatus = 'working' | 'completed' | 'leave' | 'half_day';

export interface AttendanceTodo {
  id: string;
  recordId: string | null;
  memberId: string;
  workDate: string; // YYYY-MM-DD
  title: string;
  isDone: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  memberId: string;
  memberName: string;
  groupCode: string;
  workDate: string; // YYYY-MM-DD
  workMode: AttendanceWorkMode;
  workLocationNote: string;
  clockInAt: string | null;
  clockOutAt: string | null;
  breakMinutes: number;
  workedMinutes: number;
  status: AttendanceStatus;
  dailySummary: string;
  createdAt: string;
  updatedAt: string;
}

export type SecurityLevel = 'public' | 'internal' | 'confidential' | 'restricted';
export type DocumentDirection = 'outbound' | 'inbound';
export type DocumentStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'sent'
  | 'received'
  | 'archived';

export type DocumentHeaderStyle = 'standard' | 'diplomatic' | 'minimal';
export type DocumentFontStyle = 'sans' | 'serif' | 'times';
export type DesignAssetCategory = 'logo' | 'seal' | 'stamp' | 'background';
export type DesignBackgroundFit = 'cover' | 'contain' | 'center';
export type DesignLogoPosition = 'left' | 'center' | 'right';

export interface DesignAsset {
  id: string;
  groupCode?: string | null;
  name: string;
  category: DesignAssetCategory;
  dataUrl: string;
  mimeType: string;
  width?: number;
  height?: number;
  createdBy: string;
  createdAt: string;
}

export interface DesignSectionPreset {
  id: string;
  groupCode?: string | null;
  type: 'header' | 'footer';
  name: string;
  description: string;
  html: string;
  logoAssetId?: string;
  logoUrl?: string;
  logoPosition?: DesignLogoPosition;
  logoHeightPx?: number;
  bgAssetId?: string;
  bgImageUrl?: string;
  bgOpacity?: number;
  bgFit?: DesignBackgroundFit;
  bgFullBleed?: boolean;
  showDivider?: boolean;
  isDefault?: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type DocumentLayoutPreset = 'kcn-standard' | 'kr-official' | 'id-dinas';

export interface LayoutPresetSectionBinding {
  headerPresetId?: string;
  footerPresetId?: string;
}

export interface DocumentDesign {
  layoutPreset?: DocumentLayoutPreset;
  presetBindings?: Partial<Record<DocumentLayoutPreset, LayoutPresetSectionBinding>>;
  headerStyle: DocumentHeaderStyle;
  fontStyle: DocumentFontStyle;
  organizationTitle: string;
  organizationSubtitle: string;
  addressLine: string;
  contactLine: string;
  showSeal: boolean;
  showApprovalBox?: boolean;
  approvalBoxLabels?: string[];
  sealLabel: string;
  watermarkText: string;
  density: 'compact' | 'standard';
  headerPresetId?: string;
  customHeaderHtml?: string;
  headerLogoUrl?: string;
  headerLogoPosition?: DesignLogoPosition;
  headerLogoHeightPx?: number;
  headerBgAssetId?: string;
  headerBgImageUrl?: string;
  headerBgOpacity?: number;
  headerBgFit?: DesignBackgroundFit;
  headerBgFullBleed?: boolean;
  headerShowDivider?: boolean;
  footerPresetId?: string;
  customFooterHtml?: string;
  footerLogoUrl?: string;
  footerLogoPosition?: DesignLogoPosition;
  footerLogoHeightPx?: number;
  footerBgAssetId?: string;
  footerBgImageUrl?: string;
  footerBgOpacity?: number;
  footerBgFit?: DesignBackgroundFit;
  footerBgFullBleed?: boolean;
  footerShowDivider?: boolean;
  sealAssetId?: string;
  sealImageUrl?: string;
  representativeName?: string;
  representativeTitle?: string;
  representativeSignatureAssetId?: string;
  representativeSignatureUrl?: string;
  issueCity?: string;
  backgroundAssetId?: string;
  backgroundImageUrl?: string;
  backgroundOpacity?: number;
  backgroundFit?: DesignBackgroundFit;
}

export interface DesignLibrary {
  groupCode?: string | null;
  headerPresets: DesignSectionPreset[];
  footerPresets: DesignSectionPreset[];
  assets: DesignAsset[];
  defaultDesign: DocumentDesign;
}

export type ApprovalActionStatus = 'pending' | 'approved' | 'rejected';

export interface ApprovalStep {
  order: number;
  roleLabel: string;
  approverId: string;
  approverName: string;
  status: ApprovalActionStatus;
  comment?: string;
  actedAt?: string;
}

export interface AttachmentRef {
  key: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  uploadedAt: string;
}

export interface DispatchRecord {
  id: string;
  channel: 'portal' | 'email' | 'share_link' | 'verification_qr';
  target: string;
  dispatchedBy: string;
  dispatchedAt: string;
  shareToken?: string;
  expiresAt?: string;
  passcodeProtected?: boolean;
  disableDownload?: boolean;
  pdfKey?: string;
  pdfSha256?: string;
  pdfFileName?: string;
  deliveryMode?: 'resend' | 'simulated';
  status: 'delivered' | 'delivered (simulated)' | 'viewed' | 'expired';
}

export interface DocumentVersion {
  defaultLang?: Locale;
  translations?: DocumentTranslations;
  id: string;
  versionNumber: number;
  docNumber: string;
  title: string;
  category: string;
  senderName: string;
  senderOrg: string;
  recipientName: string;
  recipientOrg: string;
  recipientEmail: string;
  ccLine: string;
  bodyHtml: string;
  securityLevel: SecurityLevel;
  status: DocumentStatus;
  layoutPreset?: DocumentLayoutPreset;
  design: DocumentDesign;
  savedBy: string;
  savedAt: string;
  changeSummary: string;
  tags?: string[];
}

export interface OfficialDocument {
  defaultLang?: Locale;
  translations?: DocumentTranslations;
  id: string;
  docNumber: string;
  branchCode: string;
  direction: DocumentDirection;
  category: string;
  title: string;
  senderName: string;
  senderOrg: string;
  recipientName: string;
  recipientOrg: string;
  recipientEmail: string;
  recipientMemberIds: string[];
  ccLine: string;
  bodyHtml: string;
  securityLevel: SecurityLevel;
  status: DocumentStatus;
  layoutPreset?: DocumentLayoutPreset;
  design: DocumentDesign;
  approvalSteps: ApprovalStep[];
  accessMemberIds?: string[];
  accessMode?: 'inherit' | 'restricted';
  attachments: AttachmentRef[];
  dispatches: DispatchRecord[];
  tags?: string[];
  versions?: DocumentVersion[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  issuedAt?: string;
  verificationToken?: string;
  officialPdfKey?: string;
  officialPdfSha256?: string;
}

export type ReviewItemKind = 'comment' | 'suggestion' | 'task' | 'reply';
export type ReviewItemStatus = 'open' | 'resolved' | 'accepted' | 'rejected';

export interface DocumentReviewItem {
  id: string;
  documentId: string;
  parentItemId?: string;
  kind: ReviewItemKind;
  body: string;
  anchorText?: string;
  assignedTo?: string;
  dueAt?: string;
  mentionedMemberIds: string[];
  status: ReviewItemStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type NotificationKind =
  | 'review_assigned'
  | 'mentioned'
  | 'review_reply'
  | 'approval_requested'
  | 'approval_updated'
  | 'access_granted';

export interface UserNotification {
  id: string;
  recipientId: string;
  documentId: string;
  reviewItemId?: string;
  kind: NotificationKind;
  title: string;
  createdAt: string;
  readAt?: string;
}

export interface DocumentTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  defaultTitle: string;
  bodyHtml: string;
  layoutPreset?: DocumentLayoutPreset;
  design: DocumentDesign;
  securityLevel: SecurityLevel;
  tags?: string[];
  isSystem?: boolean;
  createdAt: string;
}

export interface PrivacyAuditEntry {
  id: string;
  actorLoginId: string;
  action:
    | 'member_created'
    | 'account_issued'
    | 'member_updated'
    | 'password_reset'
    | 'password_changed'
    | 'password_reset_requested'
    | 'password_reset_completed'
    | 'pii_unmasked'
    | 'data_exported'
    | 'member_anonymized'
    | 'doc_dispatched'
    | 'share_link_created'
    | 'approval_acted'
    | 'doc_reverted'
    | 'doc_archived'
    | 'doc_deleted'
    | 'doc_access_updated'
    | 'review_item_created'
    | 'review_item_updated'
    | 'group_updated'
    | 'group_deleted'
    | 'announcement_created'
    | 'announcement_updated'
    | 'announcement_deleted'
    | 'schedule_event_created'
    | 'schedule_event_updated'
    | 'schedule_event_deleted'
    | 'finance_account_created'
    | 'finance_account_updated'
    | 'finance_account_deleted'
    | 'finance_transaction_created'
    | 'finance_transaction_updated'
    | 'finance_transaction_deleted'
    | 'invoice_created'
    | 'invoice_updated'
    | 'invoice_status_updated'
    | 'invoice_deleted'
    | 'messenger_manager_updated'
    | 'chat_room_created'
    | 'chat_room_members_updated'
    | 'attendance_clocked_in'
    | 'attendance_clocked_out'
    | 'design_updated';
  targetId: string;
  detail: string;
  jurisdiction: Jurisdiction;
  timestamp: string;
}

export interface AuthUser {
  id: string;
  loginId: string;
  fullName: string;
  role: MemberRole;
  branchCode: string;
  branchName: string;
  passwordManagedByEnv?: boolean;
  mustChangePassword?: boolean;
}

export interface ShareLinkPayload {
  verificationOnly?: false;
  defaultLang?: Locale;
  translations?: DocumentTranslations;
  token: string;
  docNumber: string;
  title: string;
  senderName: string;
  senderOrg: string;
  recipientName: string;
  recipientOrg: string;
  ccLine: string;
  issuedAt?: string;
  status?: DocumentStatus;
  verificationToken?: string;
  officialPdfKey?: string;
  officialPdfSha256?: string;
  hasArchivedPdf?: boolean;
  securityLevel: SecurityLevel;
  bodyHtml: string;
  design: DocumentDesign;
  approvalSteps: ApprovalStep[];
  disableDownload: boolean;
  expiresAt: string;
  requiresPasscode?: boolean;
}

export interface ShareVerificationPayload {
  verificationOnly: true;
  token: string;
  docNumber: string;
  status: DocumentStatus;
  issuedAt?: string;
  expiresAt: string;
  requiresPasscode?: false;
}
