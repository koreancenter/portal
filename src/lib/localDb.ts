import type {
  ChatMessage,
  ChatRoom,
  DesignLibrary,
  DocumentTemplate,
  FinanceAccount,
  FinanceTransaction,
  Invoice,
  Locale,
  Member,
  MemberGroup,
  OfficialDocument,
  PrivacyAuditEntry,
  ScheduleEvent,
  ThemeId,
} from '../types';
import type { ComposerAutosaveDraft } from '../utils/autosave';

const DB_NAME = 'kcn_portal_local_v2';
const DB_VERSION = 9;
let activeUserId: string | null = null;

interface CachedScheduleEvent {
  id: string;
  rangeKey: string;
  kind: 'range' | 'event';
  event?: ScheduleEvent;
}

export interface LocalPreferences {
  id: 'prefs';
  theme: ThemeId;
  locale: Locale;
  maskPii: boolean;
  lastSyncedAt?: string;
}

function openDb(preferences = false): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  const dbName = preferences
    ? `${DB_NAME}_preferences`
    : activeUserId
      ? `${DB_NAME}_user_${encodeURIComponent(activeUserId)}`
      : null;
  if (!dbName) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('members')) {
        db.createObjectStore('members', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('documents')) {
        db.createObjectStore('documents', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('templates')) {
        db.createObjectStore('templates', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('auditLogs')) {
        db.createObjectStore('auditLogs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('prefs')) {
        db.createObjectStore('prefs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('autosaveDrafts')) {
        db.createObjectStore('autosaveDrafts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('groups')) {
        db.createObjectStore('groups', { keyPath: 'code' });
      }
      if (!db.objectStoreNames.contains('designLibrary')) {
        db.createObjectStore('designLibrary', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('financeAccounts')) {
        db.createObjectStore('financeAccounts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('financeTransactions')) {
        db.createObjectStore('financeTransactions', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('invoices')) {
        db.createObjectStore('invoices', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chatRooms')) {
        db.createObjectStore('chatRooms', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('chatMessages')) {
        db.createObjectStore('chatMessages', { keyPath: 'id' });
      }
      if (!preferences) {
        if (!db.objectStoreNames.contains('schedule_events')) {
          const store = db.createObjectStore('schedule_events', { keyPath: 'id' });
          store.createIndex('rangeKey', 'rangeKey', { unique: false });
        } else {
          const store = req.transaction?.objectStore('schedule_events');
          if (store && !store.indexNames.contains('rangeKey')) {
            store.createIndex('rangeKey', 'rangeKey', { unique: false });
          }
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDb();
    if (!db) return [];
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    return [];
  }
}

async function replaceStore<T extends { id: string }>(storeName: string, items: T[]): Promise<void> {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Graceful degradation if IndexedDB is unavailable
  }
}

async function putOne<T extends { id: string }>(storeName: string, item: T): Promise<void> {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Graceful degradation
  }
}

async function deleteOne(storeName: string, id: string): Promise<void> {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // Graceful degradation
  }
}

export const localDb = {
  setUserScope(userId: string | null): void {
    activeUserId = userId;
  },
  async clearActiveUserData(): Promise<void> {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(Array.from(db.objectStoreNames), 'readwrite');
      for (const storeName of Array.from(db.objectStoreNames)) {
        tx.objectStore(storeName).clear();
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    });
  },
  async loadPreferences(): Promise<LocalPreferences | null> {
    const db = await openDb(true);
    if (!db) return null;
    try {
      return await new Promise<LocalPreferences | null>((resolve, reject) => {
        const tx = db.transaction('prefs', 'readonly');
        const req = tx.objectStore('prefs').get('prefs');
        req.onsuccess = () => resolve((req.result as LocalPreferences | undefined) ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  },
  async savePreferences(prefs: LocalPreferences): Promise<void> {
    const db = await openDb(true);
    if (!db) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('prefs', 'readwrite');
        tx.objectStore('prefs').put(prefs);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
    } finally {
      db.close();
    }
  },
  async getGroups(): Promise<MemberGroup[]> {
    return getAllFromStore<MemberGroup>('groups');
  },
  async saveGroups(groups: MemberGroup[]): Promise<void> {
    try {
      const db = await openDb();
      if (!db) return;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('groups', 'readwrite');
        const store = tx.objectStore('groups');
        store.clear();
        for (const item of groups) {
          store.put(item);
        }
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
    } catch {
      // Graceful degradation if IndexedDB is unavailable
    }
  },
  async getMembers(): Promise<Member[]> {
    return getAllFromStore<Member>('members');
  },
  async saveMembers(members: Member[]): Promise<void> {
    await replaceStore('members', members);
  },
  async getDocuments(): Promise<OfficialDocument[]> {
    return getAllFromStore<OfficialDocument>('documents');
  },
  async saveDocuments(docs: OfficialDocument[]): Promise<void> {
    await replaceStore('documents', docs);
  },
  async getTemplates(): Promise<DocumentTemplate[]> {
    return getAllFromStore<DocumentTemplate>('templates');
  },
  async saveTemplates(templates: DocumentTemplate[]): Promise<void> {
    await replaceStore('templates', templates);
  },
  async getAuditLogs(): Promise<PrivacyAuditEntry[]> {
    return getAllFromStore<PrivacyAuditEntry>('auditLogs');
  },
  async saveAuditLogs(logs: PrivacyAuditEntry[]): Promise<void> {
    await replaceStore('auditLogs', logs);
  },
  async getAutosaveDraft(id: string): Promise<ComposerAutosaveDraft | null> {
    const all = await getAllFromStore<ComposerAutosaveDraft>('autosaveDrafts');
    return all.find((d) => d.id === id) ?? null;
  },
  async saveAutosaveDraft(draft: ComposerAutosaveDraft): Promise<void> {
    await putOne('autosaveDrafts', draft);
  },
  async deleteAutosaveDraft(id: string): Promise<void> {
    await deleteOne('autosaveDrafts', id);
  },
  async getDesignLibrary(): Promise<DesignLibrary | null> {
    const all = await getAllFromStore<{ id: string; library: DesignLibrary }>('designLibrary');
    return all.find((row) => row.id === 'library')?.library ?? null;
  },
  async saveDesignLibrary(library: DesignLibrary): Promise<void> {
    await putOne('designLibrary', { id: 'library', library });
  },
  async getFinanceAccounts(): Promise<FinanceAccount[]> {
    return getAllFromStore<FinanceAccount>('financeAccounts');
  },
  async saveFinanceAccounts(accounts: FinanceAccount[]): Promise<void> {
    await replaceStore('financeAccounts', accounts);
  },
  async getFinanceTransactions(): Promise<FinanceTransaction[]> {
    return getAllFromStore<FinanceTransaction>('financeTransactions');
  },
  async saveFinanceTransactions(transactions: FinanceTransaction[]): Promise<void> {
    await replaceStore('financeTransactions', transactions);
  },
  async getInvoices(): Promise<Invoice[]> {
    return getAllFromStore<Invoice>('invoices');
  },
  async saveInvoices(invoices: Invoice[]): Promise<void> {
    await replaceStore('invoices', invoices);
  },
  async getChatRooms(): Promise<ChatRoom[]> {
    return getAllFromStore<ChatRoom>('chatRooms');
  },
  async saveChatRooms(rooms: ChatRoom[]): Promise<void> {
    await replaceStore('chatRooms', rooms);
  },
  async getChatMessages(roomId: string): Promise<ChatMessage[]> {
    const all = await getAllFromStore<{ id: string; messages: ChatMessage[] }>('chatMessages');
    return all.find((row) => row.id === roomId)?.messages ?? [];
  },
  async saveChatMessages(roomId: string, messages: ChatMessage[]): Promise<void> {
    await putOne('chatMessages', { id: roomId, messages });
  },
  async getScheduleEvents(rangeKey: string): Promise<ScheduleEvent[] | null> {
    const db = await openDb();
    if (!db) return null;
    try {
      return await new Promise<ScheduleEvent[] | null>((resolve, reject) => {
        const tx = db.transaction('schedule_events', 'readonly');
        const request = tx.objectStore('schedule_events').index('rangeKey').getAll(rangeKey);
        let cached: ScheduleEvent[] | null = null;
        request.onsuccess = () => {
          const records = request.result as CachedScheduleEvent[];
          if (records.some((record) => record.kind === 'range')) {
            cached = records
              .filter(
                (record): record is CachedScheduleEvent & { event: ScheduleEvent } =>
                  record.kind === 'event' && record.event !== undefined
              )
              .map((record) => record.event);
          }
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve(cached);
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  },
  async saveScheduleEvents(rangeKey: string, events: ScheduleEvent[]): Promise<void> {
    const db = await openDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('schedule_events', 'readwrite');
        const store = tx.objectStore('schedule_events');
        const request = store.index('rangeKey').getAll(rangeKey);
        request.onsuccess = () => {
          for (const record of request.result as CachedScheduleEvent[]) {
            store.delete(record.id);
          }
          store.put({ id: `range:${rangeKey}`, rangeKey, kind: 'range' } satisfies CachedScheduleEvent);
          for (const event of events) {
            store.put({
              id: `event:${rangeKey}:${encodeURIComponent(event.id)}`,
              rangeKey,
              kind: 'event',
              event,
            } satisfies CachedScheduleEvent);
          }
        };
        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  },
};
