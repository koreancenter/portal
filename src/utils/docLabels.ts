import type { TranslationDict } from '../i18n/translations';
import type { DocumentStatus, SecurityLevel } from '../types';

export function getDocumentStatusLabel(status: DocumentStatus, t: TranslationDict): string {
  switch (status) {
    case 'draft':
      return t.documents.statusDraft;
    case 'pending_approval':
      return t.documents.statusPending;
    case 'approved':
      return t.documents.statusApproved;
    case 'rejected':
      return t.documents.statusRejected;
    case 'sent':
      return t.documents.statusSent;
    case 'received':
      return t.documents.statusReceived;
    case 'archived':
      return t.documents.statusArchived;
  }
}

export function getSecurityLevelLabel(level: SecurityLevel, t: TranslationDict): string {
  switch (level) {
    case 'public':
      return t.documents.secPublic;
    case 'internal':
      return t.documents.secInternal;
    case 'confidential':
      return t.documents.secConfidential;
    case 'restricted':
      return t.documents.secRestricted;
  }
}
