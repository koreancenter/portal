import type {
  Announcement,
  AnnouncementInput,
  AttachmentRef,
  AttendanceRecord,
  AttendanceStatus,
  AttendanceTodo,
  AttendanceWorkMode,
  AuthUser,
  ChatMessage,
  ChatMessageAttachment,
  ChatMessageReaction,
  ChatMessageType,
  ChatRoom,
  ChatRoomMember,
  DesignAsset,
  DesignAssetCategory,
  DesignLibrary,
  DesignSectionPreset,
  DispatchRecord,
  DocumentDesign,
  DocumentTemplate,
  DocumentReviewItem,
  FinanceAccount,
  FinanceAccountInput,
  FinanceAccountUpdateInput,
  FinanceTransaction,
  FinanceTransactionInput,
  FinanceTransactionUpdateInput,
  Invoice,
  InvoiceInput,
  InvoiceStatus,
  Member,
  MemberGroup,
  MemberUpdatePayload,
  GroupSettings,
  GroupMembership,
  GroupRole,
  MemberRole,
  MessengerManager,
  Locale,
  OfficialDocument,
  PrivacyAuditEntry,
  ScheduleEvent,
  ScheduleEventInput,
  ScheduleEventUpdateInput,
  ShareLinkPayload,
  ShareVerificationPayload,
  UserNotification,
} from '../types';

const AUTH_TOKEN_STORAGE_KEY = 'kcn-portal-auth-token';

function loadStoredAuthToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

let inMemoryToken: string | null = loadStoredAuthToken();

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
  try {
    if (token) {
      sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch (error) {
    console.error('Failed to persist the authentication session.', error);
  }
}

export function hasAuthToken(): boolean {
  return Boolean(inMemoryToken);
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (inMemoryToken) {
    headers['Authorization'] = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'omit', // Strictly zero cookies
  });

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json().catch(() => null) : await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : '') || `Request failed (${res.status})`;
    const err = new Error(message) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  if (data === null) {
    throw new Error('Invalid JSON response from server.');
  }
  return data as T;
}

export const apiClient = {
  getCurrentSession() {
    return apiFetch<{ user: AuthUser }>('/api/auth/session');
  },
  getAuthStatus() {
    return apiFetch<{ initialized: boolean; adminLoginId: string; runtime: string }>('/api/auth/status');
  },
  bootstrapAdmin(password: string, setupSecret: string) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify({ password, setupSecret }),
    });
  },
  login(loginId: string, password: string) {
    return apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ loginId, password }),
    });
  },
  changePassword(currentPassword: string, newPassword: string) {
    return apiFetch<{ ok: boolean; token: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
  forgotPassword(loginId: string, email: string) {
    return apiFetch<{ ok: boolean; expiresInMinutes: number }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ loginId, email }),
    });
  },
  resetPassword(token: string, newPassword: string) {
    return apiFetch<{ ok: boolean; loginId: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, newPassword }),
    });
  },
  getBootstrapData() {
    return apiFetch<{
      groups?: MemberGroup[];
      groupMemberships?: GroupMembership[];
      members: Member[];
      documents: OfficialDocument[];
      templates: DocumentTemplate[];
      designLibrary?: DesignLibrary;
      designLibraries?: Record<string, DesignLibrary>;
      auditLogs: PrivacyAuditEntry[];
      notifications?: UserNotification[];
      announcements?: Announcement[];
    }>('/api/bootstrap');
  },
  listAnnouncements() {
    return apiFetch<{ announcements: Announcement[] }>('/api/announcements');
  },
  saveAnnouncement(input: AnnouncementInput & { id?: string }) {
    return apiFetch<{ announcement: Announcement; announcements: Announcement[] }>('/api/announcements', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  deleteAnnouncement(id: string) {
    return apiFetch<{ announcements: Announcement[] }>(`/api/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  listScheduleEvents(from: string, to: string) {
    const query = new URLSearchParams({ from, to });
    return apiFetch<{ events: ScheduleEvent[] }>(`/api/schedule?${query.toString()}`);
  },
  createScheduleEvent(input: ScheduleEventInput) {
    return apiFetch<{ event: ScheduleEvent }>('/api/schedule', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateScheduleEvent(id: string, input: ScheduleEventUpdateInput) {
    return apiFetch<{ event: ScheduleEvent }>(`/api/schedule/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  deleteScheduleEvent(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/schedule/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  getFinanceLedger() {
    return apiFetch<{ accounts: FinanceAccount[]; transactions: FinanceTransaction[] }>('/api/finance/ledger');
  },
  createFinanceAccount(input: FinanceAccountInput) {
    return apiFetch<{ account: FinanceAccount }>('/api/finance/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateFinanceAccount(id: string, input: FinanceAccountUpdateInput) {
    return apiFetch<{ account: FinanceAccount }>(`/api/finance/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },
  deleteFinanceAccount(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/finance/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  createFinanceTransaction(input: FinanceTransactionInput) {
    return apiFetch<{ transaction: FinanceTransaction }>('/api/finance/transactions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateFinanceTransaction(id: string, input: FinanceTransactionUpdateInput) {
    return apiFetch<{ transaction: FinanceTransaction }>(
      `/api/finance/transactions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },
  deleteFinanceTransaction(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/finance/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  listInvoices() {
    return apiFetch<{ invoices: Invoice[] }>('/api/invoices');
  },
  saveInvoice(input: InvoiceInput) {
    return apiFetch<{ invoice: Invoice }>('/api/invoices', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  updateInvoiceStatus(
    id: string,
    payload: { status: InvoiceStatus; accountId?: string; recordToFinance?: boolean }
  ) {
    return apiFetch<{ invoice: Invoice; transaction?: FinanceTransaction }>(
      `/api/invoices/${encodeURIComponent(id)}/status`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  deleteInvoice(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  getMessengerBootstrap() {
    return apiFetch<{
      managers: MessengerManager[];
      rooms: ChatRoom[];
      totalUnread: number;
    }>('/api/messenger/bootstrap');
  },
  getMessengerUnreadCount() {
    return apiFetch<{ totalUnread: number }>('/api/messenger/unread-count');
  },
  addMessengerManager(memberId: string) {
    return apiFetch<{ managers: MessengerManager[] }>('/api/messenger/managers', {
      method: 'POST',
      body: JSON.stringify({ memberId }),
    });
  },
  removeMessengerManager(memberId: string) {
    return apiFetch<{ managers: MessengerManager[] }>(
      `/api/messenger/managers/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  },
  createChatRoom(
    payload:
      | { roomType: 'dm'; targetMemberId: string }
      | {
          roomType: 'meeting';
          name: string;
          description?: string;
          groupCode?: string | null;
          memberIds: string[];
        }
  ) {
    return apiFetch<{ room: ChatRoom }>('/api/messenger/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  inviteChatRoomMembers(roomId: string, memberIds: string[]) {
    return apiFetch<{ members: ChatRoomMember[] }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify({ memberIds }),
      }
    );
  },
  removeChatRoomMember(roomId: string, memberId: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  },
  listChatMessages(roomId: string, after?: string) {
    const query = after ? `?after=${encodeURIComponent(after)}` : '';
    return apiFetch<{ messages: ChatMessage[]; members: ChatRoomMember[]; incremental?: boolean }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/messages${query}`
    );
  },
  sendChatMessage(
    roomId: string,
    payload: {
      body: string;
      messageType?: ChatMessageType;
      attachments?: ChatMessageAttachment[];
      replyToMessageId?: string | null;
    }
  ) {
    return apiFetch<{ message: ChatMessage }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  editChatMessage(messageId: string, body: string) {
    return apiFetch<{ message: ChatMessage }>(
      `/api/messenger/messages/${encodeURIComponent(messageId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ body }),
      }
    );
  },
  deleteChatMessage(messageId: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/messenger/messages/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' }
    );
  },
  markChatRoomRead(roomId: string, messageId?: string) {
    return apiFetch<{ ok: boolean; lastReadAt: string }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/read`,
      {
        method: 'POST',
        body: JSON.stringify({ messageId }),
      }
    );
  },
  pinChatMessage(roomId: string, messageId: string | null) {
    return apiFetch<{ pinnedMessageId: string | null }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/pin`,
      {
        method: 'POST',
        body: JSON.stringify({ messageId }),
      }
    );
  },
  setChatRoomMuted(roomId: string, muted: boolean) {
    return apiFetch<{ muted: boolean }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/mute`,
      {
        method: 'POST',
        body: JSON.stringify({ muted }),
      }
    );
  },
  toggleChatMessageReaction(messageId: string, emoji: string) {
    return apiFetch<{ reactions: ChatMessageReaction[] }>(
      `/api/messenger/messages/${encodeURIComponent(messageId)}/reactions`,
      {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      }
    );
  },
  uploadChatImage(roomId: string, fileName: string, contentType: string, dataBase64: string) {
    return apiFetch<{ key: string; fileName: string; contentType: string; sizeBytes: number }>(
      `/api/messenger/rooms/${encodeURIComponent(roomId)}/upload`,
      {
        method: 'POST',
        body: JSON.stringify({ fileName, contentType, dataBase64 }),
      }
    );
  },
  async downloadChatImage(key: string): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (inMemoryToken) {
      headers['Authorization'] = `Bearer ${inMemoryToken}`;
    }
    const res = await fetch(`/api/messenger/r2/${encodeURIComponent(key)}`, {
      method: 'GET',
      headers,
      credentials: 'omit',
    });
    if (!res.ok) {
      throw new Error(`Failed to load chat image (${res.status})`);
    }
    return res.blob();
  },
  getVapidPublicKey() {
    return apiFetch<{ publicKey: string | null; enabled: boolean }>('/api/push/vapid-public-key');
  },
  savePushSubscription(payload: { endpoint: string; p256dh: string; auth: string; userAgent?: string }) {
    return apiFetch<{ ok: boolean }>('/api/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deletePushSubscription(endpoint: string) {
    return apiFetch<{ ok: boolean }>('/api/push/subscriptions', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    });
  },
  getAttendanceOverview(today: string, month: string) {
    const q = new URLSearchParams({ today, month });
    return apiFetch<{
      todayRecord: AttendanceRecord | null;
      todayTodos: AttendanceTodo[];
      previousUnfinishedCount: number;
      myRecords: AttendanceRecord[];
      teamTodayRecords: AttendanceRecord[];
      teamMonthRecords: AttendanceRecord[];
    }>(`/api/attendance?${q.toString()}`);
  },
  clockInAttendance(payload: {
    workDate: string;
    workMode: AttendanceWorkMode;
    workLocationNote?: string;
    status?: AttendanceStatus;
  }) {
    return apiFetch<{ record: AttendanceRecord }>('/api/attendance/clock-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  clockOutAttendance(payload: {
    workDate: string;
    breakMinutes?: number;
    dailySummary?: string;
  }) {
    return apiFetch<{ record: AttendanceRecord }>('/api/attendance/clock-out', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateTodayAttendance(payload: {
    workDate: string;
    workMode?: AttendanceWorkMode;
    workLocationNote?: string;
    breakMinutes?: number;
    dailySummary?: string;
    status?: AttendanceStatus;
  }) {
    return apiFetch<{ record: AttendanceRecord }>('/api/attendance/today', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  createAttendanceTodo(workDate: string, title: string) {
    return apiFetch<{ todo: AttendanceTodo }>('/api/attendance/todos', {
      method: 'POST',
      body: JSON.stringify({ workDate, title }),
    });
  },
  updateAttendanceTodo(id: string, payload: { isDone?: boolean; title?: string }) {
    return apiFetch<{ todo: AttendanceTodo }>(`/api/attendance/todos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteAttendanceTodo(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/attendance/todos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  carryOverAttendanceTodos(workDate: string) {
    return apiFetch<{ todos: AttendanceTodo[]; addedCount: number }>('/api/attendance/todos/carry-over', {
      method: 'POST',
      body: JSON.stringify({ workDate }),
    });
  },
  markAnnouncementRead(id: string) {
    return apiFetch<{ announcement: Announcement }>(`/api/announcements/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    });
  },
  listNotifications() {
    return apiFetch<{ notifications: UserNotification[] }>('/api/notifications');
  },
  markNotificationRead(notificationId: string) {
    return apiFetch<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'POST',
    });
  },
  getGroupSettings(code: string) {
    return apiFetch<{ group: GroupSettings }>(`/api/groups/${encodeURIComponent(code)}`);
  },
  listGroupMemberships(code: string) {
    return apiFetch<{ members: Omit<GroupMembership, 'groupCode'>[] }>(
      `/api/groups/${encodeURIComponent(code)}/members`
    );
  },
  listGroupApprovers(code: string) {
    return apiFetch<{ approvers: { id: string; fullName: string }[]; reviewerIds: string[] }>(
      `/api/groups/${encodeURIComponent(code)}/approvers`
    );
  },
  setGroupMembership(code: string, memberId: string, groupRole: GroupRole) {
    return apiFetch<{ ok: boolean }>(
      `/api/groups/${encodeURIComponent(code)}/members/${encodeURIComponent(memberId)}`,
      { method: 'PUT', body: JSON.stringify({ groupRole }) }
    );
  },
  removeGroupMembership(code: string, memberId: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/groups/${encodeURIComponent(code)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' }
    );
  },
  bulkUpdateGroupMemberships(
    code: string,
    payload:
      | { action: 'set_role'; memberIds: string[]; groupRole: GroupRole }
      | { action: 'remove'; memberIds: string[] }
  ) {
    return apiFetch<{
      ok: boolean;
      updatedCount: number;
      members: Omit<GroupMembership, 'groupCode'>[];
    }>(`/api/groups/${encodeURIComponent(code)}/members/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  saveGroup(payload: GroupSettings) {
    return apiFetch<{ groups: MemberGroup[]; group: MemberGroup }>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteGroup(code: string) {
    return apiFetch<{ groups: MemberGroup[] }>(`/api/groups/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    });
  },
  createMember(payload: {
    loginId?: string;
    fullName: string;
    email: string;
    phone: string;
    organization: string;
    branchCode: string;
    branchName: string;
    title: string;
    role: MemberRole;
    jurisdiction: 'KR' | 'ID' | 'GLOBAL';
    consentPipa: boolean;
    consentUuPdp: boolean;
    consentCrossBorder: boolean;
    issueAccount?: boolean;
  }) {
    return apiFetch<{
      member: Member;
      issuedCredentials: { loginId: string; temporaryPassword: string } | null;
    }>('/api/members', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  issueMemberAccount(memberId: string) {
    return apiFetch<{
      member: Member;
      issuedCredentials: { loginId: string; temporaryPassword: string };
    }>(`/api/members/${encodeURIComponent(memberId)}/issue-account`, {
      method: 'POST',
    });
  },
  updateMember(memberId: string, payload: MemberUpdatePayload) {
    return apiFetch<{ member: Member }>(`/api/members/${encodeURIComponent(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  resetMemberPassword(memberId: string) {
    return apiFetch<{
      issuedCredentials: { loginId: string; temporaryPassword: string };
    }>(`/api/members/${encodeURIComponent(memberId)}/reset-password`, {
      method: 'POST',
    });
  },
  anonymizeMember(memberId: string) {
    return apiFetch<{ member: Member }>(`/api/members/${encodeURIComponent(memberId)}/anonymize`, {
      method: 'POST',
    });
  },
  recordPrivacyAudit(action: 'pii_unmasked' | 'data_exported', targetId: string, detail: string) {
    return apiFetch<{ auditLogs: PrivacyAuditEntry[] }>('/api/privacy/audit', {
      method: 'POST',
      body: JSON.stringify({ action, targetId, detail }),
    });
  },
  saveDocument(doc: Partial<OfficialDocument>) {
    return apiFetch<{ document: OfficialDocument }>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(doc),
    });
  },
  listDocumentReviewItems(documentId: string) {
    return apiFetch<{ items: DocumentReviewItem[] }>(
      `/api/documents/${encodeURIComponent(documentId)}/review`
    );
  },
  createDocumentReviewItem(
    documentId: string,
    payload: {
      kind: DocumentReviewItem['kind'];
      body: string;
      parentItemId?: string;
      anchorText?: string;
      assignedTo?: string;
      dueAt?: string;
      mentionedMemberIds?: string[];
    }
  ) {
    return apiFetch<{ item: DocumentReviewItem }>(
      `/api/documents/${encodeURIComponent(documentId)}/review`,
      { method: 'POST', body: JSON.stringify(payload) }
    );
  },
  updateDocumentReviewItem(documentId: string, itemId: string, action: 'resolve' | 'accept' | 'reject') {
    return apiFetch<{ item: DocumentReviewItem }>(
      `/api/documents/${encodeURIComponent(documentId)}/review/${encodeURIComponent(itemId)}`,
      { method: 'POST', body: JSON.stringify({ action }) }
    );
  },
  setDocumentAccess(documentId: string, memberIds: string[], restrictAccess: boolean) {
    return apiFetch<{ document: OfficialDocument }>(
      `/api/documents/${encodeURIComponent(documentId)}/access`,
      { method: 'POST', body: JSON.stringify({ memberIds, restrictAccess }) }
    );
  },
  translateDocument(input: { title: string; htmlContent: string; sourceLang: Locale; targetLang: Locale }) {
    return apiFetch<{ translatedTitle: string; translatedHtml: string; mock: boolean }>('/api/translate', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  revertDocumentVersion(docId: string, versionId: string) {
    return apiFetch<{ document: OfficialDocument }>(
      `/api/documents/${encodeURIComponent(docId)}/versions/${encodeURIComponent(versionId)}/revert`,
      { method: 'POST' }
    );
  },
  bulkDocumentsAction(ids: string[], action: 'archive' | 'delete') {
    return apiFetch<{
      documents: OfficialDocument[];
      affectedIds: string[];
      auditLogs: PrivacyAuditEntry[];
    }>('/api/documents/bulk', {
      method: 'POST',
      body: JSON.stringify({ ids, action }),
    });
  },
  actOnApproval(docId: string, decision: 'approved' | 'rejected', comment: string) {
    return apiFetch<{ document: OfficialDocument }>(`/api/documents/${encodeURIComponent(docId)}/approval`, {
      method: 'POST',
      body: JSON.stringify({ decision, comment }),
    });
  },
  dispatchDocument(
    docId: string,
    payload:
      | { channel: 'email'; target: string }
      | { channel: 'portal'; target: string }
      | { channel: 'share_link'; passcode?: string; expireDays: number; disableDownload: boolean }
  ) {
    return apiFetch<{
      document: OfficialDocument;
      dispatch: DispatchRecord;
      officialPdfUrl?: string;
      deliveryMode?: 'resend' | 'simulated';
    }>(`/api/documents/${encodeURIComponent(docId)}/dispatch`, {
      method: 'POST',
      body: JSON.stringify(payload.channel === 'email' ? { channel: 'email', target: payload.target } : payload),
    });
  },
  async downloadOfficialPdf(docId: string): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (inMemoryToken) {
      headers['Authorization'] = `Bearer ${inMemoryToken}`;
    }
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/official-pdf`, {
      method: 'GET',
      headers,
      credentials: 'omit',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      const message =
        (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : '') || `Failed to download official PDF (${res.status})`;
      throw new Error(message);
    }
    return res.blob();
  },
  async downloadSharedOfficialPdf(token: string, passcode?: string): Promise<Blob> {
    const res = await fetch(`/api/share/${encodeURIComponent(token)}/pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
      credentials: 'omit',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      const message =
        (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
          ? (data as { error: string }).error
          : '') || `Failed to download archived PDF (${res.status})`;
      throw new Error(message);
    }
    return res.blob();
  },
  saveTemplate(tpl: Omit<DocumentTemplate, 'id' | 'createdAt'>) {
    return apiFetch<{ template: DocumentTemplate }>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(tpl),
    });
  },
  deleteTemplate(id: string) {
    return apiFetch<{ ok: boolean }>(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  uploadAttachment(fileName: string, contentType: string, dataBase64: string) {
    return apiFetch<AttachmentRef>('/api/r2/upload', {
      method: 'POST',
      body: JSON.stringify({ fileName, contentType, dataBase64 }),
    });
  },
  saveDesignPreset(
    payload: Partial<DesignSectionPreset> & { type: 'header' | 'footer'; name: string; html: string }
  ) {
    return apiFetch<{ preset: DesignSectionPreset; designLibrary: DesignLibrary }>('/api/design/presets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteDesignPreset(id: string) {
    return apiFetch<{ designLibrary: DesignLibrary }>(`/api/design/presets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  uploadDesignAsset(payload: {
    groupCode?: string | null;
    name: string;
    category: DesignAssetCategory;
    dataUrl: string;
    mimeType: string;
    width?: number;
    height?: number;
  }) {
    return apiFetch<{ asset: DesignAsset; designLibrary: DesignLibrary }>('/api/design/assets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  deleteDesignAsset(id: string) {
    return apiFetch<{ designLibrary: DesignLibrary }>(`/api/design/assets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  saveDefaultDesign(design: DocumentDesign, groupCode?: string | null) {
    return apiFetch<{ designLibrary: DesignLibrary }>('/api/design/defaults', {
      method: 'POST',
      body: JSON.stringify({ design, groupCode }),
    });
  },
  accessShareLink(token: string, passcode?: string) {
    return apiFetch<ShareLinkPayload | ShareVerificationPayload>(`/api/share/${encodeURIComponent(token)}/access`, {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  },
};
