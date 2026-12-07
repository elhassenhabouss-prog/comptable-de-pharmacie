export type Lang = 'ar' | 'fr';
export type Theme = 'light' | 'dark';

export type ActiveScreen =
  | 'daily'
  | 'daysLog'
  | 'banking'
  | 'analytics'
  | 'employees'
  | 'partners'
  | 'reports'
  | 'pharmacySettings'
  | 'backup';

export type BuiltInBankAppId = 'bankily' | 'masrvi' | 'sedad' | 'bim' | 'bci';
export type BankAppId = string;

export type BankAppIconKey =
  | 'smartphone'
  | 'credit-card'
  | 'landmark'
  | 'wallet'
  | 'building'
  | 'qr-code'
  | 'coins'
  | 'globe';

export interface BankAppMeta {
  id: BankAppId;
  nameAr: string;
  nameFr: string;
  shortName: string;
  color: string;
  icon?: BankAppIconKey;
  sortOrder: number;
  hidden?: boolean;
  isDefault?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_BANK_APPS: BankAppMeta[] = [
  {
    id: 'bankily',
    nameAr: 'بنكيلي',
    nameFr: 'Bankily',
    shortName: 'Bankily',
    color: '#0D9488',
    icon: 'smartphone',
    sortOrder: 0,
    hidden: false,
    isDefault: true,
  },
  {
    id: 'masrvi',
    nameAr: 'مصرفي',
    nameFr: 'Masrvi',
    shortName: 'Masrvi',
    color: '#0284C7',
    icon: 'wallet',
    sortOrder: 1,
    hidden: false,
    isDefault: true,
  },
  {
    id: 'sedad',
    nameAr: 'السداد',
    nameFr: 'Sedad',
    shortName: 'Sedad',
    color: '#059669',
    icon: 'credit-card',
    sortOrder: 2,
    hidden: false,
    isDefault: true,
  },
  {
    id: 'bim',
    nameAr: 'بيم بنك',
    nameFr: 'BIM Bank',
    shortName: 'BIM Bank',
    color: '#0F294A',
    icon: 'building',
    sortOrder: 3,
    hidden: false,
    isDefault: true,
  },
  {
    id: 'bci',
    nameAr: 'BCI PAY',
    nameFr: 'BCI PAY',
    shortName: 'BCI PAY',
    color: '#D97706',
    icon: 'landmark',
    sortOrder: 4,
    hidden: false,
    isDefault: true,
  },
];

export const BANK_APPS: BankAppMeta[] = DEFAULT_BANK_APPS;

/** Source of an expense line generated automatically from a cash payment. */
export interface LinkedExpenseSource {
  kind: 'employeePayment' | 'partnerWithdrawal';
  id: string; // id of the payment / partner transaction
}

export interface ExpenseItem {
  id: string;
  title: string;
  amount: number; // Integer monetary unit
  /**
   * Present only on lines generated from a salary payment / partner withdrawal
   * paid from the cash box. These lines are derived data: they are regenerated
   * from their source and can never be added or edited manually (no double count).
   */
  linkedSource?: LinkedExpenseSource;
}

export interface DailyRecord {
  id: string;
  date: string; // YYYY-MM-DD (unique)
  yesterdayBalance: number;
  currentBalance: number;
  expenses: ExpenseItem[];
  totalExpenses: number;
  cashSalesResult: number; // currentBalance + totalExpenses - yesterdayBalance
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankAppEntry {
  id: string;
  date: string; // YYYY-MM-DD
  appId: BankAppId;
  amount: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

/** A salary amount valid from `effectiveFrom` (YYYY-MM) until the next entry. */
export interface SalaryHistoryEntry {
  /** 'YYYY-MM'. The special value SALARY_SINCE_BEGINNING means "all earlier months". */
  effectiveFrom: string;
  amount: number;
}

export const SALARY_SINCE_BEGINNING = '0000-01';

export interface Employee {
  id: string;
  name: string;
  /** Current (latest) salary — kept for compatibility with older versions/backups. */
  monthlySalary: number;
  /** Salary history; when absent, monthlySalary applies to every month (legacy behaviour). */
  salaryHistory?: SalaryHistoryEntry[];
  role?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeePayment {
  id: string;
  employeeId: string;
  month: string; // YYYY-MM
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string;
  /** Paid from the cash box → also recorded as a linked expense of that day. */
  paidFromCash?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface Partner {
  id: string;
  name: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type PartnerTransactionType = 'withdrawal' | 'deposit';

export interface PartnerTransaction {
  id: string;
  partnerId: string;
  type: PartnerTransactionType;
  amount: number;
  date: string; // YYYY-MM-DD
  note?: string;
  /** Withdrawal taken from the cash box → also recorded as a linked expense of that day. */
  paidFromCash?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  pharmacyName: string;
  pharmacyNameFr?: string;
  pharmacyPhone?: string;
  pharmacyAddress?: string;
  pharmacyLogo?: string | null;
  currency: string;
  language: Lang;
  theme: Theme;
  /** Last backup whose save was confirmed (file picker) or confirmed by the user. */
  lastBackupAt: string | null;
  /** 'confirmed' = save verified; 'unconfirmed' = download started but not verifiable. */
  lastBackupStatus?: 'confirmed' | 'unconfirmed' | null;
  /** Last export attempt (even if the save could not be verified). */
  lastBackupAttemptAt?: string | null;
  /** Reminder interval in days (0 disables the reminder). */
  backupReminderDays?: number;
  /** Auto-lock after N minutes of inactivity when a PIN is set (0 = off). */
  autoLockMinutes?: number;
}

/**
 * 'weekly'       = rolling last 7 days ending on the reference date (legacy behaviour).
 * 'calendarWeek' = calendar week Monday → Sunday containing the reference date.
 */
export type ReportPeriod = 'daily' | 'weekly' | 'calendarWeek' | 'monthly' | 'yearly' | 'custom';

export interface BackupChecksum {
  algorithm: 'SHA-256';
  value: string;
}

export type BackupSectionKey =
  | 'dailyRecords'
  | 'bankAppEntries'
  | 'bankApps'
  | 'employees'
  | 'employeePayments'
  | 'partners'
  | 'partnerTransactions';

export interface BackupDataPayload {
  app: 'pharmacy-accountant-pwa';
  appName?: string;
  appVersion?: string;
  schemaVersion: 1 | 2;
  exportedAt: string;
  counts?: Record<BackupSectionKey, number>;
  checksum?: BackupChecksum;
  data: {
    dailyRecords: DailyRecord[];
    bankAppEntries: BankAppEntry[];
    bankApps?: BankAppMeta[];
    employees: Employee[];
    employeePayments: EmployeePayment[];
    partners: Partner[];
    partnerTransactions: PartnerTransaction[];
    settings?: Partial<AppSettings>;
  };
}

export type BackupSourceFormat = 'pharmacy-accountant-pwa' | 'pharmacy-accounting-backup';

export type BackupRejectionReasonKey =
  | 'reasonInvalidDate'
  | 'reasonInvalidAmount'
  | 'reasonMissingId'
  | 'reasonMissingName'
  | 'reasonEquationMismatch'
  | 'reasonExpensesMismatch'
  | 'reasonUnknownBankApp'
  | 'reasonInvalidType'
  | 'reasonDuplicateInFile'
  | 'reasonCorruptedEntry';

export interface BackupRejectedRecord {
  section: BackupSectionKey;
  index: number;
  identifier: string;
  reasonKey: BackupRejectionReasonKey;
  fieldName?: string;
  originalValue?: unknown;
  originalType?: string;
  convertedValue?: unknown;
  detail?: string;
}

export interface BackupConflictItem {
  section: 'dailyRecords' | 'bankAppEntries';
  identifier: string;
  date: string;
  appId?: string;
  reason: 'sameDateDifferentValues' | 'sameIdDifferentValues';
  existingSummary: string;
  incomingSummary: string;
}

export interface BackupPreviewTotals {
  cashSales: number;
  expenses: number;
  bankApps: number;
  employeePayments: number;
  partnerDeposits: number;
  partnerWithdrawals: number;
}

export interface BackupPreviewSummary {
  valid: boolean;
  sourceFormat?: BackupSourceFormat;
  sourceAppName?: string;
  schemaVersion?: number;
  detectedKeys?: string[];
  unrecognizedKeys?: string[];
  errorKey?: string;
  exportedAt?: string;
  checksumStatus?: 'valid' | 'mismatch' | 'absent';
  checksumExpected?: string;
  checksumActual?: string;
  counts: Record<BackupSectionKey, number>;
  duplicates: Record<BackupSectionKey, number>;
  conflicts: BackupConflictItem[];
  nameCollisionWarnings?: string[];
  totals: BackupPreviewTotals;
  rejectedRecords: BackupRejectedRecord[];
  payload?: BackupDataPayload;
}

export interface BackupImportReport {
  executedAt: string;
  mode: 'merge' | 'replace';
  sourceFormat: BackupSourceFormat;
  checksumStatus?: 'valid' | 'mismatch' | 'absent';
  imported: Record<BackupSectionKey, number>;
  skippedDuplicates: Record<BackupSectionKey, number>;
  skippedConflicts: number;
  rejected: BackupRejectedRecord[];
  rollbackAvailable: boolean;
}

export interface RollbackSnapshotRecord {
  createdAt: string;
  /** After this moment the snapshot can no longer be used to roll back. */
  expiresAt?: string;
  mode: 'merge' | 'replace';
  sourceFormat: BackupSourceFormat;
  snapshot: BackupDataPayload;
  /** SHA-256 fingerprint of the data right after the import (detects later edits). */
  postImportFingerprint?: string;
}

export interface RollbackStatus {
  record: RollbackSnapshotRecord;
  expired: boolean;
  /** True when data changed after the import (rollback would discard these changes). */
  changedSinceImport: boolean;
  /** Records created/edited after the import (best-effort estimate from timestamps). */
  changesCountEstimate: number;
}

