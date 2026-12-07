import {
  AppSettings,
  BackupDataPayload,
  BackupImportReport,
  BackupPreviewSummary,
  BackupRejectedRecord,
  BackupSectionKey,
  BackupSourceFormat,
  BankAppEntry,
  BankAppMeta,
  DailyRecord,
  DEFAULT_BANK_APPS,
  Employee,
  EmployeePayment,
  Partner,
  PartnerTransaction,
  RollbackSnapshotRecord,
  RollbackStatus,
} from '../types/accounting';
import {
  calculateCashSales,
  calculateTotalExpenses,
  isValidISODate,
  isValidISOMonth,
} from '../utils/accounting';
import { dailyRecordsEqual, validateAndConvertBackup } from '../utils/backupMigration';
import { canonicalizeJson, computeBackupChecksumValue, sha256HexSync } from '../utils/checksum';
import { isValidLogoDataUrl } from '../utils/logoImage';
import {
  LinkSources,
  needsReconcile,
  pendingLinkedDates,
  reconcileDailyRecord,
} from '../utils/linkedExpenses';
import { normalizeSalaryHistory } from '../utils/salaryHistory';

// IMPORTANT: name & version are part of the installed app's data contract.
// Changing them requires an explicit migration plan (see DEVELOPMENT_REPORT.md).
const DB_NAME = 'PharmacyAccountantDB';
const DB_VERSION = 2;

export const STORES = {
  DAILY_RECORDS: 'dailyRecords',
  BANK_ENTRIES: 'bankAppEntries',
  BANK_APPS: 'bankApps',
  EMPLOYEES: 'employees',
  EMPLOYEE_PAYMENTS: 'employeePayments',
  PARTNERS: 'partners',
  PARTNER_TRANSACTIONS: 'partnerTransactions',
  SETTINGS: 'settings',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const DATA_STORES: StoreName[] = [
  STORES.DAILY_RECORDS,
  STORES.BANK_ENTRIES,
  STORES.BANK_APPS,
  STORES.EMPLOYEES,
  STORES.EMPLOYEE_PAYMENTS,
  STORES.PARTNERS,
  STORES.PARTNER_TRANSACTIONS,
];

const ALL_STORES: StoreName[] = [...DATA_STORES, STORES.SETTINGS];

export const DEFAULT_SETTINGS: AppSettings = {
  pharmacyName: 'محاسب الصيدلية',
  pharmacyNameFr: '',
  pharmacyPhone: '',
  pharmacyAddress: '',
  pharmacyLogo: null,
  currency: 'MRU',
  language: 'ar',
  theme: 'light',
  lastBackupAt: null,
  lastBackupStatus: null,
  lastBackupAttemptAt: null,
  backupReminderDays: 7,
  autoLockMinutes: 0,
};

/** Placeholder name shipped by an early demo build; never treated as a real name. */
export const LEGACY_DEMO_PHARMACY_NAME = 'صيدلية الشفاء';

/** Settings keys that describe the pharmacy identity (cleared on "replace" restore). */
const PROFILE_SETTING_KEYS = [
  'pharmacyName',
  'pharmacyNameFr',
  'pharmacyPhone',
  'pharmacyAddress',
  'pharmacyLogo',
] as const;

/** Settings keys never written by restore (device-local or security). */
export const SECURITY_SETTINGS_KEY = 'securityPin';
const ROLLBACK_SETTINGS_KEY = 'preImportRollbackSnapshot';
export const ROLLBACK_TTL_DAYS = 7;

// ==========================================
// Error helpers
// ==========================================

export type DbErrorCode =
  | 'DUPLICATE_DAILY_DATE'
  | 'DUPLICATE_BANK_ENTRY'
  | 'INVALID_AMOUNT'
  | 'INVALID_DATE'
  | 'STORAGE_FULL'
  | 'INDEXEDDB_UNAVAILABLE'
  | 'TX_FAILED'
  | 'CANNOT_DELETE_DEFAULT_BANK_APP'
  | 'BANK_APP_HAS_ENTRIES'
  | 'NO_ROLLBACK_SNAPSHOT'
  | 'ROLLBACK_EXPIRED'
  | 'ROLLBACK_HAS_NEWER_CHANGES';

function dbError(code: DbErrorCode): Error {
  return new Error(code);
}

/** Maps low-level DOMExceptions to stable app error codes. */
export function normalizeDbError(err: unknown, constraintCode?: DbErrorCode): Error {
  const name = (err as { name?: string } | null)?.name;
  if (name === 'QuotaExceededError') return dbError('STORAGE_FULL');
  if (name === 'ConstraintError' && constraintCode) return dbError(constraintCode);
  if (err instanceof Error) return err;
  return dbError('TX_FAILED');
}

function assertMoney(value: unknown, allowZero = true): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw dbError('INVALID_AMOUNT');
  }
  if (!allowZero && value === 0) throw dbError('INVALID_AMOUNT');
  return value;
}

function assertDate(value: unknown): string {
  if (typeof value !== 'string' || !isValidISODate(value)) throw dbError('INVALID_DATE');
  return value;
}

// ==========================================
// Connection & multi-tab coordination
// ==========================================

let dbPromise: Promise<IDBDatabase> | null = null;
let idbFactoryOverride: IDBFactory | null = null;

export function resetDbConnectionForTest(factory?: IDBFactory): void {
  dbPromise = null;
  idbFactoryOverride = factory ?? null;
}

export function openDatabase(idbFactory?: IDBFactory): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const factory =
    idbFactory ??
    idbFactoryOverride ??
    (typeof indexedDB !== 'undefined' ? indexedDB : (undefined as unknown as IDBFactory));

  dbPromise = new Promise((resolve, reject) => {
    if (!factory) {
      dbPromise = null;
      reject(dbError('INDEXEDDB_UNAVAILABLE'));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB_NAME, DB_VERSION);
    } catch (err) {
      dbPromise = null;
      reject(normalizeDbError(err));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.DAILY_RECORDS)) {
        const store = db.createObjectStore(STORES.DAILY_RECORDS, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: true });
      }

      if (!db.objectStoreNames.contains(STORES.BANK_ENTRIES)) {
        const store = db.createObjectStore(STORES.BANK_ENTRIES, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('date_app', ['date', 'appId'], { unique: true });
      }

      if (!db.objectStoreNames.contains(STORES.EMPLOYEES)) {
        db.createObjectStore(STORES.EMPLOYEES, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.EMPLOYEE_PAYMENTS)) {
        const store = db.createObjectStore(STORES.EMPLOYEE_PAYMENTS, { keyPath: 'id' });
        store.createIndex('employeeId', 'employeeId', { unique: false });
        store.createIndex('month', 'month', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.PARTNERS)) {
        db.createObjectStore(STORES.PARTNERS, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORES.PARTNER_TRANSACTIONS)) {
        const store = db.createObjectStore(STORES.PARTNER_TRANSACTIONS, { keyPath: 'id' });
        store.createIndex('partnerId', 'partnerId', { unique: false });
        store.createIndex('date', 'date', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.BANK_APPS)) {
        const bankAppsStore = db.createObjectStore(STORES.BANK_APPS, { keyPath: 'id' });
        for (const app of DEFAULT_BANK_APPS) {
          bankAppsStore.put({ ...app });
        }
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      // Another tab is upgrading the schema: release our connection so it can proceed.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      // Browser closed the connection unexpectedly (e.g. storage cleared): reopen next time.
      (db as IDBDatabase & { onclose: (() => void) | null }).onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(normalizeDbError(request.error) || dbError('TX_FAILED'));
    };

    request.onblocked = () => {
      // An older connection in another tab has not closed yet; the request stays
      // pending until it does. Nothing is lost while waiting.
    };
  });

  return dbPromise;
}

export type DataPart =
  | 'dailyRecords'
  | 'bankAppEntries'
  | 'bankApps'
  | 'employees'
  | 'employeePayments'
  | 'partners'
  | 'partnerTransactions'
  | 'settings';

const CHANNEL_NAME = 'pharmacy-accountant-db';
type ChangeListener = (parts: DataPart[]) => void;
const changeListeners = new Set<ChangeListener>();
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === 'undefined') return null;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (ev: MessageEvent) => {
      const parts = (ev.data as { parts?: DataPart[] } | null)?.parts;
      if (Array.isArray(parts)) {
        for (const l of changeListeners) l(parts);
      }
    };
  } catch {
    channel = null;
  }
  return channel;
}

/** Notifies *other* tabs/windows that data changed so they can reload it. */
function notifyOtherTabs(parts: DataPart[]): void {
  const ch = getChannel();
  if (!ch) return;
  try {
    ch.postMessage({ parts, at: Date.now() });
  } catch {
    // ignore
  }
}

/** Subscribe to data changes made in other tabs/windows. */
export function subscribeExternalChanges(listener: ChangeListener): () => void {
  getChannel();
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

// ==========================================
// Low-level transaction helpers
// ==========================================

function getAllFromStore<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeName, 'readonly');
    } catch (err) {
      reject(normalizeDbError(err));
      return;
    }
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(normalizeDbError(req.error));
  });
}

/**
 * Runs a readwrite transaction. The executor may chain requests; calling
 * `fail(err)` aborts the whole transaction atomically (nothing is written).
 */
function runWriteTx<R = void>(
  db: IDBDatabase,
  storeNames: string[],
  executor: (
    stores: Record<string, IDBObjectStore>,
    ctx: { tx: IDBTransaction; fail: (err: Error) => void; setResult: (r: R) => void }
  ) => void,
  constraintCode?: DbErrorCode
): Promise<R> {
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeNames, 'readwrite');
    } catch (err) {
      reject(normalizeDbError(err));
      return;
    }
    const stores: Record<string, IDBObjectStore> = {};
    for (const name of storeNames) {
      stores[name] = tx.objectStore(name);
    }

    let failure: Error | null = null;
    let result: R | undefined;

    const fail = (err: Error) => {
      if (!failure) failure = err;
      try {
        tx.abort();
      } catch {
        // already finished
      }
    };

    tx.oncomplete = () => {
      if (failure) reject(failure);
      else resolve(result as R);
    };
    tx.onerror = (ev) => {
      // Do NOT call preventDefault(): the failing request must abort the whole
      // transaction so that nothing is partially written.
      if (!failure) failure = normalizeDbError((ev.target as IDBRequest | null)?.error ?? tx.error, constraintCode);
    };
    tx.onabort = () => {
      reject(failure ?? normalizeDbError(tx.error, constraintCode));
    };

    try {
      executor(stores, { tx, fail, setResult: (r) => (result = r) });
    } catch (err) {
      fail(err instanceof Error ? err : dbError('TX_FAILED'));
    }
  });
}

const LINK_SOURCE_STORES: StoreName[] = [
  STORES.DAILY_RECORDS,
  STORES.EMPLOYEE_PAYMENTS,
  STORES.PARTNER_TRANSACTIONS,
  STORES.EMPLOYEES,
  STORES.PARTNERS,
];

/**
 * Regenerates the linked (cash-paid salary / partner withdrawal) expense lines of
 * every daily record inside the CURRENT transaction (reads happen after the
 * writes already queued in it). Only records whose linked lines differ are rewritten.
 */
function reconcileLinkedInTx(
  stores: Record<string, IDBObjectStore>,
  onDone: (result: { changedDates: string[]; pendingDates: string[] }) => void,
  onError: (err: Error) => void
): void {
  readStoresInTx(
    stores,
    LINK_SOURCE_STORES,
    (data) => {
      const sources: LinkSources = {
        employeePayments: (data[STORES.EMPLOYEE_PAYMENTS] as EmployeePayment[]) ?? [],
        partnerTransactions: (data[STORES.PARTNER_TRANSACTIONS] as PartnerTransaction[]) ?? [],
        employees: (data[STORES.EMPLOYEES] as Employee[]) ?? [],
        partners: (data[STORES.PARTNERS] as Partner[]) ?? [],
      };
      const daily = (data[STORES.DAILY_RECORDS] as DailyRecord[]) ?? [];
      const changedDates: string[] = [];
      for (const rec of daily) {
        if (needsReconcile(rec, sources)) {
          stores[STORES.DAILY_RECORDS].put(reconcileDailyRecord(rec, sources));
          changedDates.push(rec.date);
        }
      }
      onDone({ changedDates, pendingDates: pendingLinkedDates(daily, sources) });
    },
    onError
  );
}

export interface LinkSyncResult {
  /** Days whose expenses were updated with a linked cash payment. */
  changedDates: string[];
  /** Cash payments whose day has no cash record yet (added automatically when it is recorded). */
  pendingDates: string[];
}

/**
 * Writes some records then reconciles linked expenses — all in ONE atomic transaction.
 * `write` must call `proceed()` once all its requests are QUEUED (for cascades that
 * first look up keys, only after the deletions are queued), so the reconciliation
 * reads are ordered after every write.
 */
async function writeWithLinkSync(
  extraStores: StoreName[],
  write: (stores: Record<string, IDBObjectStore>, proceed: () => void, fail: (err: Error) => void) => void,
  parts: DataPart[]
): Promise<LinkSyncResult> {
  const db = await openDatabase();
  const storeNames = Array.from(new Set([...LINK_SOURCE_STORES, ...extraStores]));
  const result = await runWriteTx<LinkSyncResult>(db, storeNames, (stores, { fail, setResult }) => {
    write(stores, () => reconcileLinkedInTx(stores, (r) => setResult(r), fail), fail);
  });
  notifyOtherTabs(Array.from(new Set<DataPart>([...parts, 'dailyRecords'])));
  return result ?? { changedDates: [], pendingDates: [] };
}

/** Reads several stores inside an existing transaction, then calls back once. */
function readStoresInTx(
  stores: Record<string, IDBObjectStore>,
  names: string[],
  onDone: (data: Record<string, unknown[]>) => void,
  onError: (err: Error) => void
): void {
  const out: Record<string, unknown[]> = {};
  let pending = names.length;
  if (pending === 0) {
    onDone(out);
    return;
  }
  for (const name of names) {
    const req = stores[name].getAll();
    req.onsuccess = () => {
      out[name] = (req.result as unknown[]) || [];
      pending -= 1;
      if (pending === 0) onDone(out);
    };
    req.onerror = () => onError(normalizeDbError(req.error));
  }
}

// ==========================================
// Dataset loading
// ==========================================

export interface FullDataset {
  dailyRecords: DailyRecord[];
  bankAppEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  employees: Employee[];
  employeePayments: EmployeePayment[];
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
  settings: AppSettings;
}

export function settingsFromRaw(rawSettings: { key: string; value: unknown }[]): AppSettings {
  const settingsMap = new Map<string, unknown>();
  for (const item of rawSettings) {
    settingsMap.set(item.key, item.value);
  }
  const str = (k: string): string | undefined => {
    const v = settingsMap.get(k);
    return typeof v === 'string' ? v : undefined;
  };
  const intIn = (k: string, min: number, max: number, def: number): number => {
    const v = settingsMap.get(k);
    return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : def;
  };

  const rawName = str('pharmacyName')?.trim();
  const rawLogo = settingsMap.get('pharmacyLogo');
  const backupStatus = settingsMap.get('lastBackupStatus');

  return {
    pharmacyName:
      rawName && rawName !== LEGACY_DEMO_PHARMACY_NAME ? (str('pharmacyName') as string) : DEFAULT_SETTINGS.pharmacyName,
    pharmacyNameFr: str('pharmacyNameFr')?.trim() ?? '',
    pharmacyPhone: str('pharmacyPhone')?.trim() ?? '',
    pharmacyAddress: str('pharmacyAddress')?.trim() ?? '',
    pharmacyLogo: isValidLogoDataUrl(rawLogo) ? rawLogo : null,
    currency: str('currency')?.trim() ? (str('currency') as string) : DEFAULT_SETTINGS.currency,
    language: settingsMap.get('language') === 'fr' ? 'fr' : 'ar',
    theme: settingsMap.get('theme') === 'dark' ? 'dark' : 'light',
    lastBackupAt: str('lastBackupAt') ?? null,
    lastBackupStatus:
      backupStatus === 'confirmed' || backupStatus === 'unconfirmed' ? backupStatus : null,
    lastBackupAttemptAt: str('lastBackupAttemptAt') ?? null,
    backupReminderDays: intIn('backupReminderDays', 0, 365, DEFAULT_SETTINGS.backupReminderDays ?? 7),
    autoLockMinutes: intIn('autoLockMinutes', 0, 1440, 0),
  };
}

function sortDataset(raw: {
  dailyRecords: DailyRecord[];
  bankAppEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  employees: Employee[];
  employeePayments: EmployeePayment[];
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
}): Omit<FullDataset, 'settings'> {
  return {
    dailyRecords: raw.dailyRecords.slice().sort((a, b) => b.date.localeCompare(a.date)),
    bankAppEntries: raw.bankAppEntries.slice().sort((a, b) => b.date.localeCompare(a.date)),
    bankApps: raw.bankApps.slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    employees: raw.employees.slice().sort((a, b) => a.name.localeCompare(b.name)),
    employeePayments: raw.employeePayments.slice().sort((a, b) => b.date.localeCompare(a.date)),
    partners: raw.partners.slice().sort((a, b) => a.name.localeCompare(b.name)),
    partnerTransactions: raw.partnerTransactions.slice().sort((a, b) => b.date.localeCompare(a.date)),
  };
}

async function ensureDefaultBankApps(db: IDBDatabase, stored: BankAppMeta[]): Promise<BankAppMeta[]> {
  const map = new Map<string, BankAppMeta>();
  for (const app of stored) map.set(app.id, app);
  const missing: BankAppMeta[] = [];
  for (const def of DEFAULT_BANK_APPS) {
    if (!map.has(def.id)) {
      const seeded = { ...def };
      map.set(def.id, seeded);
      missing.push(seeded);
    }
  }
  if (missing.length > 0) {
    await runWriteTx(db, [STORES.BANK_APPS], (stores) => {
      for (const app of missing) stores[STORES.BANK_APPS].put(app);
    });
  }
  return Array.from(map.values()).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

/** Loads only the requested parts (used to avoid reloading every store after a small edit). */
export async function loadDatasetParts(parts: DataPart[]): Promise<Partial<FullDataset>> {
  const db = await openDatabase();
  const unique = Array.from(new Set(parts));
  const out: Partial<FullDataset> = {};
  await Promise.all(
    unique.map(async (part) => {
      if (part === 'settings') {
        const raw = await getAllFromStore<{ key: string; value: unknown }>(db, STORES.SETTINGS);
        out.settings = settingsFromRaw(raw);
        return;
      }
      const rows = await getAllFromStore<unknown>(db, part);
      if (part === 'bankApps') {
        out.bankApps = await ensureDefaultBankApps(db, rows as BankAppMeta[]);
        return;
      }
      (out as Record<string, unknown>)[part] = rows;
    })
  );
  const sorted = sortDataset({
    dailyRecords: out.dailyRecords ?? [],
    bankAppEntries: out.bankAppEntries ?? [],
    bankApps: out.bankApps ?? [],
    employees: out.employees ?? [],
    employeePayments: out.employeePayments ?? [],
    partners: out.partners ?? [],
    partnerTransactions: out.partnerTransactions ?? [],
  });
  const result: Partial<FullDataset> = {};
  for (const part of unique) {
    if (part === 'settings') result.settings = out.settings;
    else (result as Record<string, unknown>)[part] = (sorted as Record<string, unknown>)[part];
  }
  return result;
}

export async function loadFullDataset(): Promise<FullDataset> {
  const parts = await loadDatasetParts([
    'dailyRecords',
    'bankAppEntries',
    'bankApps',
    'employees',
    'employeePayments',
    'partners',
    'partnerTransactions',
    'settings',
  ]);
  return parts as FullDataset;
}

// ==========================================
// CRUD Operations (Atomic, index-based, duplicate-safe)
// ==========================================

/** Validates & normalizes a daily record. The cash equation is always recomputed here. */
export function normalizeDailyRecord(record: DailyRecord): DailyRecord {
  assertDate(record.date);
  const yesterdayBalance = assertMoney(record.yesterdayBalance);
  const currentBalance = assertMoney(record.currentBalance);
  if (!Array.isArray(record.expenses)) throw dbError('INVALID_AMOUNT');
  const expenses = record.expenses.map((e) => {
    const item: DailyRecord['expenses'][number] = {
      id: String(e.id),
      title: String(e.title ?? ''),
      amount: assertMoney(e.amount),
    };
    const ls = e.linkedSource;
    if (ls && (ls.kind === 'employeePayment' || ls.kind === 'partnerWithdrawal') && typeof ls.id === 'string') {
      item.linkedSource = { kind: ls.kind, id: ls.id };
    }
    return item;
  });
  const totalExpenses = calculateTotalExpenses(expenses);
  if (!Number.isSafeInteger(totalExpenses)) throw dbError('INVALID_AMOUNT');
  const cashSalesResult = calculateCashSales(yesterdayBalance, currentBalance, totalExpenses);
  return {
    ...record,
    yesterdayBalance,
    currentBalance,
    expenses,
    totalExpenses,
    cashSalesResult,
  };
}

export async function saveDailyRecord(record: DailyRecord): Promise<DailyRecord> {
  const normalized = normalizeDailyRecord(record);
  const db = await openDatabase();
  const saved = await runWriteTx<DailyRecord>(
    db,
    LINK_SOURCE_STORES,
    (stores, { fail, setResult }) => {
      const store = stores[STORES.DAILY_RECORDS];
      // Same transaction: check the unique date index, then write (no race window).
      const req = store.index('date').get(normalized.date);
      req.onsuccess = () => {
        const existing = req.result as DailyRecord | undefined;
        if (existing && existing.id !== normalized.id) {
          fail(dbError('DUPLICATE_DAILY_DATE'));
          return;
        }
        // Linked (cash-paid salary/withdrawal) lines are regenerated from their
        // sources: manual input can never duplicate or alter them.
        readStoresInTx(
          stores,
          [STORES.EMPLOYEE_PAYMENTS, STORES.PARTNER_TRANSACTIONS, STORES.EMPLOYEES, STORES.PARTNERS],
          (data) => {
            const finalRecord = reconcileDailyRecord(normalized, {
              employeePayments: (data[STORES.EMPLOYEE_PAYMENTS] as EmployeePayment[]) ?? [],
              partnerTransactions: (data[STORES.PARTNER_TRANSACTIONS] as PartnerTransaction[]) ?? [],
              employees: (data[STORES.EMPLOYEES] as Employee[]) ?? [],
              partners: (data[STORES.PARTNERS] as Partner[]) ?? [],
            });
            store.put(finalRecord);
            setResult(finalRecord);
          },
          fail
        );
      };
    },
    'DUPLICATE_DAILY_DATE'
  );
  notifyOtherTabs(['dailyRecords']);
  return saved ?? normalized;
}

/** Saves several daily records in ONE atomic transaction (used for approved chain fixes). */
export async function saveDailyRecordsAtomic(records: DailyRecord[]): Promise<void> {
  const normalized = records.map(normalizeDailyRecord);
  await writeWithLinkSync(
    [],
    (stores, proceed) => {
      for (const r of normalized) stores[STORES.DAILY_RECORDS].put(r);
      proceed();
    },
    ['dailyRecords']
  );
}

export async function deleteDailyRecord(id: string): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.DAILY_RECORDS], (stores) => {
    stores[STORES.DAILY_RECORDS].delete(id);
  });
  notifyOtherTabs(['dailyRecords']);
}

export async function saveBankAppEntry(entry: BankAppEntry): Promise<void> {
  assertDate(entry.date);
  const amount = assertMoney(entry.amount);
  if (typeof entry.appId !== 'string' || !entry.appId) throw dbError('INVALID_AMOUNT');
  const normalized: BankAppEntry = { ...entry, amount };
  const db = await openDatabase();
  await runWriteTx(
    db,
    [STORES.BANK_ENTRIES],
    (stores, { fail }) => {
      const store = stores[STORES.BANK_ENTRIES];
      const req = store.index('date_app').get([normalized.date, normalized.appId]);
      req.onsuccess = () => {
        const existing = req.result as BankAppEntry | undefined;
        if (existing && existing.id !== normalized.id) {
          fail(dbError('DUPLICATE_BANK_ENTRY'));
          return;
        }
        store.put(normalized);
      };
    },
    'DUPLICATE_BANK_ENTRY'
  );
  notifyOtherTabs(['bankAppEntries']);
}

export async function deleteBankAppEntry(id: string): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.BANK_ENTRIES], (stores) => {
    stores[STORES.BANK_ENTRIES].delete(id);
  });
  notifyOtherTabs(['bankAppEntries']);
}

export async function saveBankApp(app: BankAppMeta): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.BANK_APPS], (stores) => {
    stores[STORES.BANK_APPS].put({ ...app });
  });
  notifyOtherTabs(['bankApps']);
}

export async function saveBankAppsOrder(apps: BankAppMeta[]): Promise<void> {
  const db = await openDatabase();
  const now = new Date().toISOString();
  await runWriteTx(db, [STORES.BANK_APPS], (stores) => {
    apps.forEach((app, idx) => {
      stores[STORES.BANK_APPS].put({
        ...app,
        sortOrder: idx,
        updatedAt: now,
      });
    });
  });
  notifyOtherTabs(['bankApps']);
}

export async function deleteCustomBankApp(appId: string): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.BANK_APPS, STORES.BANK_ENTRIES], (stores, { fail }) => {
    const appReq = stores[STORES.BANK_APPS].get(appId);
    appReq.onsuccess = () => {
      const target = appReq.result as BankAppMeta | undefined;
      if (!target) return;
      if (target.isDefault || DEFAULT_BANK_APPS.some((d) => d.id === appId)) {
        fail(dbError('CANNOT_DELETE_DEFAULT_BANK_APP'));
        return;
      }
      const cursorReq = stores[STORES.BANK_ENTRIES].openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if ((cursor.value as BankAppEntry).appId === appId) {
            fail(dbError('BANK_APP_HAS_ENTRIES'));
            return;
          }
          cursor.continue();
          return;
        }
        stores[STORES.BANK_APPS].delete(appId);
      };
    };
  });
  notifyOtherTabs(['bankApps']);
}

export async function saveEmployee(employee: Employee): Promise<LinkSyncResult> {
  assertMoney(employee.monthlySalary);
  // Keep monthlySalary = latest salary (compatibility) and a clean history.
  const salaryHistory = normalizeSalaryHistory(employee);
  const normalized: Employee = {
    ...employee,
    salaryHistory,
    monthlySalary: salaryHistory[salaryHistory.length - 1].amount,
  };
  // Name changes update the titles of linked expense lines → reconcile.
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.EMPLOYEES].put(normalized); proceed(); }, ['employees']);
}

export async function deleteEmployeeAndPayments(employeeId: string): Promise<LinkSyncResult> {
  return writeWithLinkSync(
    [],
    (stores, proceed, fail) => {
      stores[STORES.EMPLOYEES].delete(employeeId);
      // Look up the keys first, queue every deletion, THEN reconcile (ordered after deletes).
      const req = stores[STORES.EMPLOYEE_PAYMENTS].index('employeeId').getAllKeys(IDBKeyRange.only(employeeId));
      req.onsuccess = () => {
        for (const key of req.result) stores[STORES.EMPLOYEE_PAYMENTS].delete(key);
        proceed();
      };
      req.onerror = () => fail(normalizeDbError(req.error));
    },
    ['employees', 'employeePayments']
  );
}

export async function saveEmployeePayment(payment: EmployeePayment): Promise<LinkSyncResult> {
  const amount = assertMoney(payment.amount, false);
  assertDate(payment.date);
  if (!isValidISOMonth(payment.month)) throw dbError('INVALID_DATE');
  const normalized: EmployeePayment = { ...payment, amount, paidFromCash: payment.paidFromCash === true };
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.EMPLOYEE_PAYMENTS].put(normalized); proceed(); }, ['employeePayments']);
}

export async function deleteEmployeePayment(id: string): Promise<LinkSyncResult> {
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.EMPLOYEE_PAYMENTS].delete(id); proceed(); }, ['employeePayments']);
}

export async function savePartner(partner: Partner): Promise<LinkSyncResult> {
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.PARTNERS].put(partner); proceed(); }, ['partners']);
}

export async function deletePartnerAndTransactions(partnerId: string): Promise<LinkSyncResult> {
  return writeWithLinkSync(
    [],
    (stores, proceed, fail) => {
      stores[STORES.PARTNERS].delete(partnerId);
      const req = stores[STORES.PARTNER_TRANSACTIONS].index('partnerId').getAllKeys(IDBKeyRange.only(partnerId));
      req.onsuccess = () => {
        for (const key of req.result) stores[STORES.PARTNER_TRANSACTIONS].delete(key);
        proceed();
      };
      req.onerror = () => fail(normalizeDbError(req.error));
    },
    ['partners', 'partnerTransactions']
  );
}

export async function savePartnerTransaction(txItem: PartnerTransaction): Promise<LinkSyncResult> {
  const amount = assertMoney(txItem.amount, false);
  assertDate(txItem.date);
  if (txItem.type !== 'deposit' && txItem.type !== 'withdrawal') throw dbError('INVALID_AMOUNT');
  // Only WITHDRAWALS can be taken from the cash box as an expense.
  const normalized: PartnerTransaction = {
    ...txItem,
    amount,
    paidFromCash: txItem.type === 'withdrawal' && txItem.paidFromCash === true,
  };
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.PARTNER_TRANSACTIONS].put(normalized); proceed(); }, ['partnerTransactions']);
}

export async function deletePartnerTransaction(id: string): Promise<LinkSyncResult> {
  return writeWithLinkSync([], (stores, proceed) => { stores[STORES.PARTNER_TRANSACTIONS].delete(id); proceed(); }, ['partnerTransactions']);
}

export async function saveAppSettings(partial: Partial<AppSettings>): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.SETTINGS], (stores) => {
    for (const [key, value] of Object.entries(partial)) {
      if (value === undefined) continue;
      if (key === SECURITY_SETTINGS_KEY || key === ROLLBACK_SETTINGS_KEY) continue;
      if (value === null) {
        stores[STORES.SETTINGS].delete(key);
      } else {
        stores[STORES.SETTINGS].put({ key, value });
      }
    }
  });
  notifyOtherTabs(['settings']);
}

// Raw key/value access (used by the PIN lock module).
export async function readSettingValue<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.SETTINGS, 'readonly');
    const req = tx.objectStore(STORES.SETTINGS).get(key);
    req.onsuccess = () => {
      const row = req.result as { key: string; value: T } | undefined;
      resolve(row ? row.value : null);
    };
    req.onerror = () => reject(normalizeDbError(req.error));
  });
}

export async function writeSettingValue(key: string, value: unknown | null): Promise<void> {
  const db = await openDatabase();
  await runWriteTx(db, [STORES.SETTINGS], (stores) => {
    if (value === null) stores[STORES.SETTINGS].delete(key);
    else stores[STORES.SETTINGS].put({ key, value });
  });
}

// ==========================================
// Backup Export, Validation, Preview & Restore
// ==========================================

export function createBackupPayload(dataset: FullDataset): BackupDataPayload {
  const bankApps = dataset.bankApps && dataset.bankApps.length > 0 ? dataset.bankApps : DEFAULT_BANK_APPS;
  const counts: Record<BackupSectionKey, number> = {
    dailyRecords: dataset.dailyRecords.length,
    bankAppEntries: dataset.bankAppEntries.length,
    bankApps: bankApps.length,
    employees: dataset.employees.length,
    employeePayments: dataset.employeePayments.length,
    partners: dataset.partners.length,
    partnerTransactions: dataset.partnerTransactions.length,
  };

  // Security settings (PIN) and device-local backup bookkeeping are intentionally excluded.
  const backupSettings: Partial<AppSettings> = {
    pharmacyName: dataset.settings.pharmacyName,
    currency: dataset.settings.currency,
    language: dataset.settings.language,
    theme: dataset.settings.theme,
  };
  if (typeof dataset.settings.backupReminderDays === 'number') {
    backupSettings.backupReminderDays = dataset.settings.backupReminderDays;
  }
  if (dataset.settings.pharmacyNameFr?.trim()) {
    backupSettings.pharmacyNameFr = dataset.settings.pharmacyNameFr.trim();
  }
  if (dataset.settings.pharmacyPhone?.trim()) {
    backupSettings.pharmacyPhone = dataset.settings.pharmacyPhone.trim();
  }
  if (dataset.settings.pharmacyAddress?.trim()) {
    backupSettings.pharmacyAddress = dataset.settings.pharmacyAddress.trim();
  }
  if (isValidLogoDataUrl(dataset.settings.pharmacyLogo)) {
    backupSettings.pharmacyLogo = dataset.settings.pharmacyLogo;
  }

  const basePayload: Omit<BackupDataPayload, 'checksum'> = {
    app: 'pharmacy-accountant-pwa',
    appName: 'محاسب الصيدلية | Comptable de Pharmacie',
    appVersion: '2.2.0',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    counts,
    data: {
      dailyRecords: dataset.dailyRecords,
      bankAppEntries: dataset.bankAppEntries,
      bankApps,
      employees: dataset.employees,
      employeePayments: dataset.employeePayments,
      partners: dataset.partners,
      partnerTransactions: dataset.partnerTransactions,
      settings: backupSettings,
    },
  };

  const hash = computeBackupChecksumValue(basePayload as unknown as Record<string, unknown>);
  return {
    ...basePayload,
    checksum: {
      algorithm: 'SHA-256',
      value: hash,
    },
  };
}

export function validateAndPreviewBackup(
  rawText: string,
  currentDataset: FullDataset
): BackupPreviewSummary {
  return validateAndConvertBackup(rawText, currentDataset);
}

type RawStoreData = Record<string, unknown[]>;

function datasetFromRaw(raw: RawStoreData): FullDataset {
  const sorted = sortDataset({
    dailyRecords: (raw[STORES.DAILY_RECORDS] as DailyRecord[]) ?? [],
    bankAppEntries: (raw[STORES.BANK_ENTRIES] as BankAppEntry[]) ?? [],
    bankApps: (raw[STORES.BANK_APPS] as BankAppMeta[]) ?? [],
    employees: (raw[STORES.EMPLOYEES] as Employee[]) ?? [],
    employeePayments: (raw[STORES.EMPLOYEE_PAYMENTS] as EmployeePayment[]) ?? [],
    partners: (raw[STORES.PARTNERS] as Partner[]) ?? [],
    partnerTransactions: (raw[STORES.PARTNER_TRANSACTIONS] as PartnerTransaction[]) ?? [],
  });
  return {
    ...sorted,
    settings: settingsFromRaw((raw[STORES.SETTINGS] as { key: string; value: unknown }[]) ?? []),
  };
}

/**
 * Deterministic fingerprint of all financial data stores. Used to detect
 * whether anything changed after an import (so rollback never silently
 * discards newer work).
 */
export function computeDataFingerprint(raw: RawStoreData): string {
  const normalized: Record<string, unknown[]> = {};
  for (const name of DATA_STORES) {
    const rows = ((raw[name] ?? []) as Array<{ id?: string }>).slice();
    rows.sort((a, b) => String(a.id ?? '').localeCompare(String(b.id ?? '')));
    normalized[name] = rows;
  }
  return sha256HexSync(canonicalizeJson(normalized));
}

function addDaysIso(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export async function loadRollbackSnapshot(): Promise<RollbackSnapshotRecord | null> {
  const value = await readSettingValue<unknown>(ROLLBACK_SETTINGS_KEY);
  if (!value || typeof value !== 'object') return null;
  const val = value as Partial<RollbackSnapshotRecord>;
  if (!val.snapshot || typeof val.snapshot !== 'object' || !val.snapshot.data) {
    return null;
  }
  return val as RollbackSnapshotRecord;
}

export function isRollbackExpired(record: RollbackSnapshotRecord, now: Date = new Date()): boolean {
  const expiresAt = record.expiresAt ?? addDaysIso(record.createdAt, ROLLBACK_TTL_DAYS);
  return now.getTime() > new Date(expiresAt).getTime();
}

/** Counts records created or edited after `sinceIso` (best-effort, from timestamps). */
export function countChangesSince(dataset: Omit<FullDataset, 'settings'>, sinceIso: string): number {
  let n = 0;
  const check = (item: { createdAt?: string; updatedAt?: string }) => {
    if ((item.updatedAt && item.updatedAt > sinceIso) || (item.createdAt && item.createdAt > sinceIso)) n += 1;
  };
  dataset.dailyRecords.forEach(check);
  dataset.bankAppEntries.forEach(check);
  dataset.employees.forEach(check);
  dataset.employeePayments.forEach(check);
  dataset.partners.forEach(check);
  dataset.partnerTransactions.forEach(check);
  return n;
}

export async function getRollbackStatus(now: Date = new Date()): Promise<RollbackStatus | null> {
  const record = await loadRollbackSnapshot();
  if (!record) return null;
  const db = await openDatabase();
  const raw: RawStoreData = {};
  await Promise.all(
    DATA_STORES.map(async (name) => {
      raw[name] = await getAllFromStore<unknown>(db, name);
    })
  );
  const currentFingerprint = computeDataFingerprint(raw);
  const changedSinceImport = record.postImportFingerprint
    ? record.postImportFingerprint !== currentFingerprint
    : true; // legacy snapshot without fingerprint: assume changes may exist
  const ds = datasetFromRaw(raw);
  return {
    record,
    expired: isRollbackExpired(record, now),
    changedSinceImport,
    changesCountEstimate: countChangesSince(ds, record.createdAt),
  };
}

export async function discardRollbackSnapshot(): Promise<void> {
  await writeSettingValue(ROLLBACK_SETTINGS_KEY, null);
}

const EMPTY_SECTION_COUNTS = (): Record<BackupSectionKey, number> => ({
  dailyRecords: 0,
  bankAppEntries: 0,
  bankApps: 0,
  employees: 0,
  employeePayments: 0,
  partners: 0,
  partnerTransactions: 0,
});

/**
 * Restores a validated backup atomically.
 *
 * The *current* data is read inside the same readwrite transaction that writes
 * the import, so the rollback snapshot and duplicate detection are always
 * consistent with what is really in the database (even with several tabs open).
 */
export async function restoreBackupAtomic(
  payload: BackupDataPayload,
  mode: 'merge' | 'replace',
  options?: {
    sourceFormat?: BackupSourceFormat;
    rejectedRecords?: BackupRejectedRecord[];
    checksumStatus?: 'valid' | 'mismatch' | 'absent';
    conflictCount?: number;
    now?: Date;
  }
): Promise<BackupImportReport> {
  const db = await openDatabase();
  const now = options?.now ?? new Date();
  const executedAt = now.toISOString();
  const sourceFormat: BackupSourceFormat = options?.sourceFormat ?? 'pharmacy-accountant-pwa';

  const imported = EMPTY_SECTION_COUNTS();
  const skippedDuplicates = EMPTY_SECTION_COUNTS();
  let skippedConflicts = 0;

  await runWriteTx(db, ALL_STORES, (stores, { fail }) => {
    readStoresInTx(
      stores,
      ALL_STORES,
      (before) => {
        const currentDataset = datasetFromRaw(before);
        const rollbackSnapshot = createBackupPayload(currentDataset);

        if (mode === 'replace') {
          for (const s of [
            STORES.DAILY_RECORDS,
            STORES.BANK_ENTRIES,
            STORES.EMPLOYEES,
            STORES.EMPLOYEE_PAYMENTS,
            STORES.PARTNERS,
            STORES.PARTNER_TRANSACTIONS,
          ]) {
            stores[s].clear();
          }
          if (payload.data.bankApps && payload.data.bankApps.length > 0) {
            stores[STORES.BANK_APPS].clear();
            const seenIds = new Set<string>();
            for (const app of payload.data.bankApps) {
              stores[STORES.BANK_APPS].put(app);
              seenIds.add(app.id);
              imported.bankApps += 1;
            }
            for (const def of DEFAULT_BANK_APPS) {
              if (!seenIds.has(def.id)) stores[STORES.BANK_APPS].put({ ...def });
            }
          }
          for (const r of payload.data.dailyRecords) {
            stores[STORES.DAILY_RECORDS].put(r);
            imported.dailyRecords += 1;
          }
          for (const b of payload.data.bankAppEntries) {
            stores[STORES.BANK_ENTRIES].put(b);
            imported.bankAppEntries += 1;
          }
          for (const e of payload.data.employees) {
            stores[STORES.EMPLOYEES].put(e);
            imported.employees += 1;
          }
          for (const p of payload.data.employeePayments) {
            stores[STORES.EMPLOYEE_PAYMENTS].put(p);
            imported.employeePayments += 1;
          }
          for (const pr of payload.data.partners) {
            stores[STORES.PARTNERS].put(pr);
            imported.partners += 1;
          }
          for (const tx of payload.data.partnerTransactions) {
            stores[STORES.PARTNER_TRANSACTIONS].put(tx);
            imported.partnerTransactions += 1;
          }
        } else {
          const existingByDate = new Map(currentDataset.dailyRecords.map((r) => [r.date, r]));
          const existingDailyIds = new Set(currentDataset.dailyRecords.map((r) => r.id));
          const existingBankPairs = new Map(
            currentDataset.bankAppEntries.map((b) => [`${b.date}__${b.appId}`, b])
          );
          const existingBankIds = new Set(currentDataset.bankAppEntries.map((b) => b.id));
          const existingBankAppIds = new Set(currentDataset.bankApps.map((a) => a.id));
          const existingEmpIds = new Set(currentDataset.employees.map((e) => e.id));
          const existingPayIds = new Set(currentDataset.employeePayments.map((p) => p.id));
          const existingPartnerIds = new Set(currentDataset.partners.map((p) => p.id));
          const existingTxIds = new Set(currentDataset.partnerTransactions.map((t) => t.id));

          for (const app of payload.data.bankApps ?? []) {
            if (!existingBankAppIds.has(app.id)) {
              stores[STORES.BANK_APPS].put(app);
              existingBankAppIds.add(app.id);
              imported.bankApps += 1;
            } else {
              skippedDuplicates.bankApps += 1;
            }
          }
          for (const r of payload.data.dailyRecords) {
            const sameDate = existingByDate.get(r.date);
            if (!sameDate && !existingDailyIds.has(r.id)) {
              stores[STORES.DAILY_RECORDS].put(r);
              existingByDate.set(r.date, r);
              existingDailyIds.add(r.id);
              imported.dailyRecords += 1;
            } else {
              skippedDuplicates.dailyRecords += 1;
              if (sameDate && !dailyRecordsEqual(sameDate, r)) skippedConflicts += 1;
            }
          }
          for (const b of payload.data.bankAppEntries) {
            const pair = `${b.date}__${b.appId}`;
            const samePair = existingBankPairs.get(pair);
            if (!samePair && !existingBankIds.has(b.id)) {
              stores[STORES.BANK_ENTRIES].put(b);
              existingBankPairs.set(pair, b);
              existingBankIds.add(b.id);
              imported.bankAppEntries += 1;
            } else {
              skippedDuplicates.bankAppEntries += 1;
              if (samePair && Math.trunc(samePair.amount) !== Math.trunc(b.amount)) skippedConflicts += 1;
            }
          }
          for (const e of payload.data.employees) {
            if (!existingEmpIds.has(e.id)) {
              stores[STORES.EMPLOYEES].put(e);
              existingEmpIds.add(e.id);
              imported.employees += 1;
            } else {
              skippedDuplicates.employees += 1;
            }
          }
          for (const p of payload.data.employeePayments) {
            if (!existingPayIds.has(p.id)) {
              stores[STORES.EMPLOYEE_PAYMENTS].put(p);
              existingPayIds.add(p.id);
              imported.employeePayments += 1;
            } else {
              skippedDuplicates.employeePayments += 1;
            }
          }
          for (const pr of payload.data.partners) {
            if (!existingPartnerIds.has(pr.id)) {
              stores[STORES.PARTNERS].put(pr);
              existingPartnerIds.add(pr.id);
              imported.partners += 1;
            } else {
              skippedDuplicates.partners += 1;
            }
          }
          for (const tx of payload.data.partnerTransactions) {
            if (!existingTxIds.has(tx.id)) {
              stores[STORES.PARTNER_TRANSACTIONS].put(tx);
              existingTxIds.add(tx.id);
              imported.partnerTransactions += 1;
            } else {
              skippedDuplicates.partnerTransactions += 1;
            }
          }
        }

        applyImportedSettings(stores[STORES.SETTINGS], payload.data.settings, mode, currentDataset.settings);

        // Make linked cash-payment expense lines consistent with the merged data
        // (idempotent: never adds a line twice), then fingerprint the final state.
        reconcileLinkedInTx(
          stores,
          () =>
            readStoresInTx(
              stores,
              DATA_STORES,
              (after) => {
                const record: RollbackSnapshotRecord = {
                  createdAt: executedAt,
                  expiresAt: addDaysIso(executedAt, ROLLBACK_TTL_DAYS),
                  mode,
                  sourceFormat,
                  snapshot: rollbackSnapshot,
                  postImportFingerprint: computeDataFingerprint(after),
                };
                stores[STORES.SETTINGS].put({ key: ROLLBACK_SETTINGS_KEY, value: record });
              },
              fail
            ),
          fail
        );
      },
      fail
    );
  }, 'DUPLICATE_DAILY_DATE');

  notifyOtherTabs(['dailyRecords', 'bankAppEntries', 'bankApps', 'employees', 'employeePayments', 'partners', 'partnerTransactions', 'settings']);

  return {
    executedAt,
    mode,
    sourceFormat,
    checksumStatus: options?.checksumStatus,
    imported,
    skippedDuplicates,
    skippedConflicts: mode === 'merge' ? skippedConflicts : 0,
    rejected: options?.rejectedRecords ?? [],
    rollbackAvailable: true,
  };
}

function applyImportedSettings(
  settingsStore: IDBObjectStore,
  incoming: Partial<AppSettings> | undefined,
  mode: 'merge' | 'replace',
  current: AppSettings
): void {
  const putTrimmed = (key: string, value: string | undefined | null) => {
    const v = typeof value === 'string' ? value.trim() : '';
    if (v) settingsStore.put({ key, value: v });
  };

  if (mode === 'replace') {
    // The pharmacy identity comes ONLY from the restored file: clear the old
    // profile first so a missing phone/address/name is not silently kept.
    for (const key of PROFILE_SETTING_KEYS) settingsStore.delete(key);

    if (incoming?.pharmacyName && incoming.pharmacyName.trim() !== LEGACY_DEMO_PHARMACY_NAME) {
      putTrimmed('pharmacyName', incoming.pharmacyName);
    }
    putTrimmed('pharmacyNameFr', incoming?.pharmacyNameFr);
    putTrimmed('pharmacyPhone', incoming?.pharmacyPhone);
    putTrimmed('pharmacyAddress', incoming?.pharmacyAddress);
    if (isValidLogoDataUrl(incoming?.pharmacyLogo)) {
      settingsStore.put({ key: 'pharmacyLogo', value: incoming!.pharmacyLogo });
    }
    // Currency is a bookkeeping unit, not identity: keep the current one if the file has none.
    if (incoming?.currency) settingsStore.put({ key: 'currency', value: incoming.currency });
    if (incoming?.language === 'ar' || incoming?.language === 'fr') {
      settingsStore.put({ key: 'language', value: incoming.language });
    }
    if (incoming?.theme === 'light' || incoming?.theme === 'dark') {
      settingsStore.put({ key: 'theme', value: incoming.theme });
    }
    if (typeof incoming?.backupReminderDays === 'number') {
      settingsStore.put({ key: 'backupReminderDays', value: incoming.backupReminderDays });
    }
    return;
  }

  if (!incoming) return;
  // Merge: only fill profile fields that are currently empty.
  if (
    incoming.pharmacyName &&
    incoming.pharmacyName !== LEGACY_DEMO_PHARMACY_NAME &&
    current.pharmacyName === DEFAULT_SETTINGS.pharmacyName
  ) {
    putTrimmed('pharmacyName', incoming.pharmacyName);
  }
  if (incoming.pharmacyNameFr?.trim() && !current.pharmacyNameFr?.trim()) {
    putTrimmed('pharmacyNameFr', incoming.pharmacyNameFr);
  }
  if (incoming.pharmacyPhone?.trim() && !current.pharmacyPhone?.trim()) {
    putTrimmed('pharmacyPhone', incoming.pharmacyPhone);
  }
  if (incoming.pharmacyAddress?.trim() && !current.pharmacyAddress?.trim()) {
    putTrimmed('pharmacyAddress', incoming.pharmacyAddress);
  }
  if (isValidLogoDataUrl(incoming.pharmacyLogo) && !isValidLogoDataUrl(current.pharmacyLogo)) {
    settingsStore.put({ key: 'pharmacyLogo', value: incoming.pharmacyLogo });
  }
}

/**
 * Restores the pre-import snapshot atomically.
 *
 * Refuses (without writing anything) when the snapshot expired, or when data
 * changed after the import unless the user explicitly accepted to discard
 * those newer changes.
 */
export async function rollbackLastImportAtomic(options?: {
  allowDiscardNewerChanges?: boolean;
  now?: Date;
}): Promise<void> {
  const db = await openDatabase();
  const now = options?.now ?? new Date();

  await runWriteTx(db, ALL_STORES, (stores, { fail }) => {
    readStoresInTx(
      stores,
      ALL_STORES,
      (current) => {
        const rawSettings = (current[STORES.SETTINGS] as { key: string; value: unknown }[]) ?? [];
        const found = rawSettings.find((s) => s.key === ROLLBACK_SETTINGS_KEY);
        const rollback = found?.value as RollbackSnapshotRecord | undefined;
        if (!rollback || !rollback.snapshot?.data) {
          fail(dbError('NO_ROLLBACK_SNAPSHOT'));
          return;
        }
        if (isRollbackExpired(rollback, now)) {
          fail(dbError('ROLLBACK_EXPIRED'));
          return;
        }
        const changed = rollback.postImportFingerprint
          ? rollback.postImportFingerprint !== computeDataFingerprint(current)
          : true;
        if (changed && !options?.allowDiscardNewerChanges) {
          fail(dbError('ROLLBACK_HAS_NEWER_CHANGES'));
          return;
        }

        for (const s of [
          STORES.DAILY_RECORDS,
          STORES.BANK_ENTRIES,
          STORES.EMPLOYEES,
          STORES.EMPLOYEE_PAYMENTS,
          STORES.PARTNERS,
          STORES.PARTNER_TRANSACTIONS,
        ]) {
          stores[s].clear();
        }

        const { data } = rollback.snapshot;
        if (data.bankApps && data.bankApps.length > 0) {
          stores[STORES.BANK_APPS].clear();
          for (const app of data.bankApps) stores[STORES.BANK_APPS].put(app);
        }
        for (const r of data.dailyRecords) stores[STORES.DAILY_RECORDS].put(r);
        for (const b of data.bankAppEntries) stores[STORES.BANK_ENTRIES].put(b);
        for (const e of data.employees) stores[STORES.EMPLOYEES].put(e);
        for (const p of data.employeePayments) stores[STORES.EMPLOYEE_PAYMENTS].put(p);
        for (const pr of data.partners) stores[STORES.PARTNERS].put(pr);
        for (const tx of data.partnerTransactions) stores[STORES.PARTNER_TRANSACTIONS].put(tx);

        const settingsStore = stores[STORES.SETTINGS];
        for (const key of PROFILE_SETTING_KEYS) settingsStore.delete(key);
        const s = data.settings;
        if (s?.pharmacyName) settingsStore.put({ key: 'pharmacyName', value: s.pharmacyName });
        if (s?.pharmacyNameFr?.trim()) settingsStore.put({ key: 'pharmacyNameFr', value: s.pharmacyNameFr.trim() });
        if (s?.pharmacyPhone?.trim()) settingsStore.put({ key: 'pharmacyPhone', value: s.pharmacyPhone.trim() });
        if (s?.pharmacyAddress?.trim()) settingsStore.put({ key: 'pharmacyAddress', value: s.pharmacyAddress.trim() });
        if (isValidLogoDataUrl(s?.pharmacyLogo)) settingsStore.put({ key: 'pharmacyLogo', value: s!.pharmacyLogo });
        if (s?.currency) settingsStore.put({ key: 'currency', value: s.currency });
        if (s?.language) settingsStore.put({ key: 'language', value: s.language });
        if (s?.theme) settingsStore.put({ key: 'theme', value: s.theme });

        settingsStore.delete(ROLLBACK_SETTINGS_KEY);
      },
      fail
    );
  });

  notifyOtherTabs(['dailyRecords', 'bankAppEntries', 'bankApps', 'employees', 'employeePayments', 'partners', 'partnerTransactions', 'settings']);
}
