import {
  AppSettings,
  BANK_APPS,
  BackupConflictItem,
  BackupDataPayload,
  BackupPreviewSummary,
  BackupPreviewTotals,
  BackupRejectedRecord,
  BackupSectionKey,
  BackupSourceFormat,
  BankAppEntry,
  BankAppIconKey,
  BankAppId,
  BankAppMeta,
  DailyRecord,
  Employee,
  EmployeePayment,
  ExpenseItem,
  Partner,
  PartnerTransaction,
  PartnerTransactionType,
} from '../types/accounting';
import {
  calculateCashSales,
  calculateTotalExpenses,
  formatMoney,
  isValidISODate,
  isValidISOMonth,
  sanitizeText,
} from './accounting';
import { ChecksumVerificationResult, verifyBackupChecksum } from './checksum';
import { isValidLogoDataUrl } from './logoImage';

export interface DatasetLike {
  dailyRecords: DailyRecord[];
  bankAppEntries: BankAppEntry[];
  bankApps?: BankAppMeta[];
  employees: Employee[];
  employeePayments: EmployeePayment[];
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
  settings: AppSettings;
}

const VALID_BUILT_IN_BANK_IDS = new Set<string>(BANK_APPS.map((a) => a.id));

const VALID_BANK_ICONS = new Set<BankAppIconKey>([
  'smartphone',
  'credit-card',
  'landmark',
  'wallet',
  'building',
  'qr-code',
  'coins',
  'globe',
]);

const EMPTY_COUNTS: Record<BackupSectionKey, number> = {
  dailyRecords: 0,
  bankAppEntries: 0,
  bankApps: 0,
  employees: 0,
  employeePayments: 0,
  partners: 0,
  partnerTransactions: 0,
};

const EMPTY_TOTALS: BackupPreviewTotals = {
  cashSales: 0,
  expenses: 0,
  bankApps: 0,
  employeePayments: 0,
  partnerDeposits: 0,
  partnerWithdrawals: 0,
};

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function parseMaybeJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function pickFieldWithMeta(
  obj: Record<string, unknown>,
  keys: string[]
): { value: unknown; foundKey?: string } {
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) {
      return { value: obj[k], foundKey: k };
    }
    const foundEntry = Object.entries(obj).find(
      ([ek]) => ek.toLowerCase() === k.toLowerCase()
    );
    if (foundEntry && foundEntry[1] !== undefined && foundEntry[1] !== null) {
      return { value: foundEntry[1], foundKey: foundEntry[0] };
    }
  }
  return { value: undefined };
}

function normalizeDate(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  const isoPrefix = trimmed.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoPrefix) && isValidISODate(isoPrefix)) {
    return isoPrefix;
  }

  const slashIso = trimmed.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slashIso) {
    const candidate = `${slashIso[1]}-${slashIso[2]}-${slashIso[3]}`;
    if (isValidISODate(candidate)) return candidate;
  }

  const dmy = trimmed.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) {
    const candidate = `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
    if (isValidISODate(candidate)) return candidate;
  }

  return null;
}

function normalizeMonth(raw: unknown, fallbackDate?: string | null): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (isValidISOMonth(trimmed)) return trimmed;

    const slashYm = trimmed.match(/^(\d{4})\/(\d{2})$/);
    if (slashYm) {
      const candidate = `${slashYm[1]}-${slashYm[2]}`;
      if (isValidISOMonth(candidate)) return candidate;
    }

    const my = trimmed.match(/^(\d{2})[/-](\d{4})$/);
    if (my) {
      const candidate = `${my[2]}-${my[1]}`;
      if (isValidISOMonth(candidate)) return candidate;
    }
  }
  if (fallbackDate && isValidISODate(fallbackDate)) {
    return fallbackDate.slice(0, 7);
  }
  return null;
}

interface ParsedNumberResult {
  value: number | null;
  originalType: string;
  isInteger: boolean;
}

function parseSafeNumber(raw: unknown, min = 0): ParsedNumberResult {
  if (raw === undefined || raw === null) {
    return { value: null, originalType: typeof raw, isInteger: false };
  }
  const t = typeof raw;
  if (t === 'number') {
    if (!Number.isFinite(raw)) {
      return { value: null, originalType: 'number (non-finite)', isInteger: false };
    }
    const isInt = Number.isInteger(raw);
    const numVal = Number(raw);
    if (!isInt || numVal < min) {
      return { value: null, originalType: isInt ? 'number (out of range)' : 'number (decimal)', isInteger: isInt };
    }
    return { value: numVal, originalType: 'number (integer)', isInteger: true };
  }
  if (t === 'string') {
    const trimmed = (raw as string).trim();
    if (!trimmed) {
      return { value: null, originalType: 'string (empty)', isInteger: false };
    }
    const cleaned = trimmed.replace(/[\s,،_]/g, '');
    if (/^-?\d+$/.test(cleaned)) {
      const num = Number(cleaned);
      if (!Number.isSafeInteger(num) || num < min) {
        return { value: null, originalType: `string ("${trimmed}" out of range)`, isInteger: true };
      }
      return { value: num, originalType: `string ("${trimmed}" integer)`, isInteger: true };
    }
    if (/^-?\d+\.\d+$/.test(cleaned)) {
      const num = Number(cleaned);
      const parts = cleaned.split('.');
      const isWholeDecimal = Number(parts[1]) === 0;
      const intVal = Math.trunc(num);
      if (isWholeDecimal && intVal >= min && Number.isSafeInteger(intVal)) {
        return { value: intVal, originalType: `string ("${trimmed}" decimal .0)`, isInteger: true };
      }
      return { value: null, originalType: `string ("${trimmed}" decimal/float)`, isInteger: false };
    }
    return { value: null, originalType: `string ("${trimmed}")`, isInteger: false };
  }
  return { value: null, originalType: t, isInteger: false };
}

function preserveId(rawId: unknown, fallback?: string): string | null {
  if (typeof rawId === 'string' && rawId.trim()) {
    return rawId.trim();
  }
  if (typeof rawId === 'number' && Number.isFinite(rawId)) {
    return String(rawId);
  }
  return fallback ?? null;
}

function normalizeBankAppId(
  raw: unknown,
  allowedIds?: Set<string>
): BankAppId | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const rawTrimmed = String(raw).trim();
  if (!rawTrimmed) return null;

  if (allowedIds && allowedIds.has(rawTrimmed)) {
    return rawTrimmed;
  }

  const normalized = rawTrimmed
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (!normalized) return null;

  if (normalized === 'bankily' || normalized === 'بنكيلي') return 'bankily';
  if (normalized === 'masrvi' || normalized === 'مصرفي') return 'masrvi';
  if (normalized === 'sedad' || normalized === 'سداد' || normalized === 'السداد') return 'sedad';
  if (
    normalized === 'bim' ||
    normalized === 'bimbank' ||
    normalized === 'بيم' ||
    normalized === 'بيمبنك'
  ) {
    return 'bim';
  }
  if (normalized === 'bci' || normalized === 'bcipay') return 'bci';

  if (VALID_BUILT_IN_BANK_IDS.has(normalized)) return normalized;
  if (allowedIds && allowedIds.has(normalized)) return normalized;
  return null;
}

function normalizePartnerTxType(raw: unknown): PartnerTransactionType | null {
  if (typeof raw !== 'string') return null;
  const val = raw.trim().toLowerCase();
  if (
    val === 'deposit' ||
    val === 'versement' ||
    val === 'in' ||
    val === 'credit' ||
    val === 'مدفوع' ||
    val === 'إيداع' ||
    val === 'ايداع' ||
    val === 'دفع'
  ) {
    return 'deposit';
  }
  if (
    val === 'withdrawal' ||
    val === 'retrait' ||
    val === 'out' ||
    val === 'debit' ||
    val === 'مسحوب' ||
    val === 'سحب'
  ) {
    return 'withdrawal';
  }
  return null;
}

const DAILY_KEYS = new Set([
  'pharmacy_daily_records_v1',
  'pharmacy_daily_records',
  'dailyrecords',
  'daily_records',
  'cash_records',
  'pharmacy_cash_records_v1',
]);

const BANK_KEYS = new Set([
  'pharmacy_bank_balances_v1',
  'pharmacy_bank_balances',
  'pharmacy_bank_entries_v1',
  'bankappentries',
  'bank_balances',
  'bankbalances',
  'bank_entries',
]);

const EMPLOYEE_KEYS = new Set([
  'pharmacy_employees_v1',
  'pharmacy_employees',
  'pharmacy_workers_v1',
  'pharmacy_workers',
  'pharmacy_staff_v1',
  'employees',
  'workers',
  'staff',
]);

const EMPLOYEE_PAYMENT_KEYS = new Set([
  'pharmacy_employee_payments_v1',
  'pharmacy_employee_payments',
  'pharmacy_worker_payments_v1',
  'pharmacy_salary_payments_v1',
  'pharmacy_salaries_v1',
  'employeepayments',
  'employee_payments',
  'worker_payments',
  'salary_payments',
  'salaries',
]);

const PARTNER_KEYS = new Set([
  'pharmacy_partners_v1',
  'pharmacy_partners',
  'pharmacy_associates_v1',
  'partners',
  'associates',
]);

const PARTNER_TX_KEYS = new Set([
  'pharmacy_partner_transactions_v1',
  'pharmacy_partner_transactions',
  'pharmacy_partner_movements_v1',
  'pharmacy_partners_ledger_v1',
  'pharmacy_associate_transactions_v1',
  'partnertransactions',
  'partner_transactions',
  'partner_movements',
  'partner_ledger',
]);

const SETTINGS_KEYS = new Set([
  'pharmacy_settings_v1',
  'pharmacy_settings',
  'pharmacy_config_v1',
  'settings',
  'config',
]);

const BANK_APP_META_KEYS = new Set([
  'bankapps',
  'bank_apps',
  'pharmacy_bank_apps_v1',
  'custom_bank_apps',
]);

const METADATA_KEYS = new Set([
  'app',
  'appname',
  'appversion',
  'format',
  'schemaversion',
  'exportedat',
  'version',
  'counts',
  'checksum',
]);

function collectFromLegacyKeySet(
  data: Record<string, unknown>,
  keySet: Set<string>,
  consumedKeys: Set<string>
): unknown[] {
  const collected: unknown[] = [];
  for (const [k, rawVal] of Object.entries(data)) {
    if (!keySet.has(k.toLowerCase())) continue;
    consumedKeys.add(k);
    const val = parseMaybeJson(rawVal);
    if (Array.isArray(val)) {
      for (const item of val) collected.push(item);
    } else if (isPlainObject(val)) {
      for (const [subKey, subVal] of Object.entries(val)) {
        const parsedSub = parseMaybeJson(subVal);
        if (isPlainObject(parsedSub)) {
          collected.push({ __mapKey: subKey, ...parsedSub });
        } else if (Array.isArray(parsedSub)) {
          for (const inner of parsedSub) {
            if (isPlainObject(inner)) {
              collected.push({ __mapKey: subKey, ...inner });
            } else {
              collected.push(inner);
            }
          }
        }
      }
    }
  }
  return collected;
}

interface RawBankItem {
  raw: unknown;
  fallbackDate?: string;
  index: number;
}

function collectLegacyBankItems(
  data: Record<string, unknown>,
  consumedKeys: Set<string>
): RawBankItem[] {
  const items: RawBankItem[] = [];
  let idx = 0;

  for (const [k, rawVal] of Object.entries(data)) {
    if (!BANK_KEYS.has(k.toLowerCase())) continue;
    consumedKeys.add(k);
    const val = parseMaybeJson(rawVal);

    if (Array.isArray(val)) {
      for (const entry of val) {
        if (!isPlainObject(entry)) {
          items.push({ raw: entry, index: idx++ });
          continue;
        }

        const rowDate = pickFieldWithMeta(entry, ['date', 'day', 'recordDate', '__mapKey']).value;

        const rawBalances = pickFieldWithMeta(entry, ['balances', 'apps', 'amounts', 'banks', 'entries', 'items']).value;
        const parsedBalances = parseMaybeJson(rawBalances);

        if (Array.isArray(parsedBalances)) {
          for (const bItem of parsedBalances) {
            if (isPlainObject(bItem)) {
              const bName = pickFieldWithMeta(bItem, ['name', 'appId', 'bank', 'bankApp', 'provider', 'key', 'app']).value;
              const bAmt = pickFieldWithMeta(bItem, ['amount', 'balance', 'montant', 'solde', 'value', 'total']).value;
              const parsedNum = parseSafeNumber(bAmt, 0);
              if (parsedNum.value !== null && parsedNum.value > 0) {
                items.push({
                  raw: {
                    date: rowDate,
                    appId: bName,
                    amount: bAmt,
                    note: pickFieldWithMeta(bItem, ['note', 'notes', 'comment']).value,
                  },
                  fallbackDate: typeof rowDate === 'string' ? rowDate : undefined,
                  index: idx++,
                });
              }
            }
          }
          continue;
        }

        const explicitApp = pickFieldWithMeta(entry, [
          'appId',
          'app',
          'bank',
          'bankApp',
          'provider',
          'platform',
          'service',
          'name',
        ]).value;
        if (explicitApp !== undefined) {
          items.push({ raw: entry, index: idx++ });
          continue;
        }

        const directAppEntries = Object.entries(entry).filter(
          ([ek]) => normalizeBankAppId(ek) !== null
        );
        if (directAppEntries.length > 0) {
          for (const [ek, ev] of directAppEntries) {
            const parsedNum = parseSafeNumber(ev, 0);
            if (parsedNum.value !== null && parsedNum.value > 0) {
              items.push({
                raw: {
                  date: rowDate,
                  appId: ek,
                  amount: ev,
                  note: pickFieldWithMeta(entry, ['note', 'notes', 'comment']).value,
                },
                fallbackDate: typeof rowDate === 'string' ? rowDate : undefined,
                index: idx++,
              });
            }
          }
          continue;
        }

        items.push({ raw: entry, index: idx++ });
      }
    } else if (isPlainObject(val)) {
      for (const [mapKey, mapVal] of Object.entries(val)) {
        const parsedVal = parseMaybeJson(mapVal);
        if (Array.isArray(parsedVal)) {
          for (const sub of parsedVal) {
            if (isPlainObject(sub)) {
              const bName = pickFieldWithMeta(sub, ['name', 'appId', 'bank', 'bankApp', 'provider', 'key', 'app']).value;
              const bAmt = pickFieldWithMeta(sub, ['amount', 'balance', 'montant', 'solde', 'value', 'total']).value;
              const parsedNum = parseSafeNumber(bAmt, 0);
              if (parsedNum.value !== null && parsedNum.value > 0) {
                items.push({
                  raw: {
                    date: mapKey,
                    appId: bName !== undefined ? bName : pickFieldWithMeta(sub, ['appId', 'app', 'bank']).value,
                    amount: bAmt !== undefined ? bAmt : sub,
                    note: pickFieldWithMeta(sub, ['note', 'notes', 'comment']).value,
                  },
                  fallbackDate: mapKey,
                  index: idx++,
                });
              }
            } else {
              const parsedNum = parseSafeNumber(sub, 0);
              if (parsedNum.value !== null && parsedNum.value > 0) {
                items.push({ raw: { date: mapKey, amount: sub }, fallbackDate: mapKey, index: idx++ });
              }
            }
          }
        } else if (isPlainObject(parsedVal)) {
          const nestedBalances = pickFieldWithMeta(parsedVal, ['balances', 'apps', 'amounts', 'banks']).value;
          const parsedNestedBalances = parseMaybeJson(nestedBalances);

          if (Array.isArray(parsedNestedBalances)) {
            for (const bItem of parsedNestedBalances) {
              if (isPlainObject(bItem)) {
                const bName = pickFieldWithMeta(bItem, ['name', 'appId', 'bank', 'bankApp', 'provider', 'key', 'app']).value;
                const bAmt = pickFieldWithMeta(bItem, ['amount', 'balance', 'montant', 'solde', 'value', 'total']).value;
                const parsedNum = parseSafeNumber(bAmt, 0);
                if (parsedNum.value !== null && parsedNum.value > 0) {
                  items.push({
                    raw: {
                      date: mapKey,
                      appId: bName,
                      amount: bAmt,
                      note: pickFieldWithMeta(bItem, ['note', 'notes', 'comment']).value,
                    },
                    fallbackDate: mapKey,
                    index: idx++,
                  });
                }
              }
            }
          } else {
            const explicitApp = pickFieldWithMeta(parsedVal, ['appId', 'app', 'bank', 'bankApp', 'provider']).value;
            if (explicitApp !== undefined) {
              items.push({
                raw: { date: mapKey, ...parsedVal },
                fallbackDate: mapKey,
                index: idx++,
              });
            } else {
              const entries = Object.entries(parsedVal).filter(
                ([nk]) =>
                  nk !== 'date' &&
                  nk !== 'day' &&
                  nk !== 'id' &&
                  nk !== 'note' &&
                  nk !== 'notes' &&
                  nk !== 'createdAt' &&
                  nk !== 'updatedAt' &&
                  nk !== 'balances'
              );
              for (const [appKey, appAmount] of entries) {
                if (normalizeBankAppId(appKey) !== null) {
                  const parsedNum = parseSafeNumber(appAmount, 0);
                  if (parsedNum.value !== null && parsedNum.value > 0) {
                    items.push({
                      raw: {
                        date: mapKey,
                        appId: appKey,
                        amount: appAmount,
                        note: pickFieldWithMeta(parsedVal, ['note', 'notes', 'comment']).value,
                      },
                      fallbackDate: mapKey,
                      index: idx++,
                    });
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  return items;
}

function validateBankAppsList(
  rawBankApps: unknown[],
  rejectedRecords: BackupRejectedRecord[]
): BankAppMeta[] {
  const cleanApps: BankAppMeta[] = [];
  const seenIds = new Set<string>();

  rawBankApps.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'bankApps',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
        detail: 'Bank app metadata is not a plain object',
      });
      return;
    }

    const id = preserveId(raw.id);
    if (!id) {
      rejectedRecords.push({
        section: 'bankApps',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonMissingId',
        fieldName: 'id',
      });
      return;
    }
    if (seenIds.has(id)) {
      rejectedRecords.push({
        section: 'bankApps',
        index,
        identifier: id,
        reasonKey: 'reasonDuplicateInFile',
      });
      return;
    }

    const rawNameAr = typeof raw.nameAr === 'string' ? sanitizeText(raw.nameAr, 60) : '';
    const rawNameFr = typeof raw.nameFr === 'string' ? sanitizeText(raw.nameFr, 60) : '';
    const rawShort = typeof raw.shortName === 'string' ? sanitizeText(raw.shortName, 40) : '';
    const fallbackName = rawNameAr || rawNameFr || rawShort;
    if (!fallbackName) {
      rejectedRecords.push({
        section: 'bankApps',
        index,
        identifier: id,
        reasonKey: 'reasonMissingName',
        fieldName: 'nameAr/nameFr',
      });
      return;
    }

    seenIds.add(id);
    const rawColor =
      typeof raw.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(raw.color.trim())
        ? raw.color.trim()
        : '#009F95';
    const rawIcon =
      typeof raw.icon === 'string' && VALID_BANK_ICONS.has(raw.icon as BankAppIconKey)
        ? (raw.icon as BankAppIconKey)
        : 'credit-card';
    const sortOrder =
      typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder)
        ? Math.trunc(raw.sortOrder)
        : index;

    cleanApps.push({
      id,
      nameAr: rawNameAr || fallbackName,
      nameFr: rawNameFr || fallbackName,
      shortName: rawShort || rawNameFr || rawNameAr || fallbackName,
      color: rawColor,
      icon: rawIcon,
      sortOrder,
      hidden: Boolean(raw.hidden),
      isDefault:
        typeof raw.isDefault === 'boolean'
          ? raw.isDefault
          : VALID_BUILT_IN_BANK_IDS.has(id),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    });
  });

  return cleanApps;
}

export function dailyRecordsEqual(a: DailyRecord, b: DailyRecord): boolean {
  if (
    a.yesterdayBalance !== b.yesterdayBalance ||
    a.currentBalance !== b.currentBalance ||
    a.totalExpenses !== b.totalExpenses ||
    a.cashSalesResult !== b.cashSalesResult
  ) {
    return false;
  }
  if (a.expenses.length !== b.expenses.length) return false;
  for (let i = 0; i < a.expenses.length; i += 1) {
    if (a.expenses[i].title !== b.expenses[i].title || a.expenses[i].amount !== b.expenses[i].amount) {
      return false;
    }
  }
  return true;
}

function validateAndConvertRecords(
  rawDaily: unknown[],
  rawBankItems: RawBankItem[],
  rawBankApps: unknown[],
  rawEmployees: unknown[],
  rawEmployeePayments: unknown[],
  rawPartners: unknown[],
  rawPartnerTxs: unknown[],
  rawSettingsObj: Record<string, unknown>,
  sourceFormat: BackupSourceFormat,
  sourceAppName: string,
  schemaVersion: number,
  exportedAt: string,
  detectedKeys: string[],
  unrecognizedKeys: string[],
  currentDataset: DatasetLike,
  checksumResult: ChecksumVerificationResult
): BackupPreviewSummary {
  const rejectedRecords: BackupRejectedRecord[] = [];
  const cleanBankApps = validateBankAppsList(rawBankApps, rejectedRecords);
  const allowedBankIds = new Set<string>([
    ...Array.from(VALID_BUILT_IN_BANK_IDS),
    ...(currentDataset.bankApps ?? []).map((a) => a.id),
    ...cleanBankApps.map((a) => a.id),
  ]);

  const cleanDailyRecords: DailyRecord[] = [];
  const seenDailyDates = new Set<string>();
  const seenDailyIds = new Set<string>();

  rawDaily.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
        detail: 'Record is not a plain object',
      });
      return;
    }

    const rawDate = pickFieldWithMeta(raw, ['date', 'day', 'recordDate', 'dateStr', 'tariikh', '__mapKey']).value;
    const date = normalizeDate(rawDate);
    const idLabel = date || String(raw.id ?? `#${index + 1}`);

    if (!date) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: String(rawDate ?? idLabel),
        reasonKey: 'reasonInvalidDate',
        fieldName: 'date',
        originalValue: rawDate,
        originalType: typeof rawDate,
        detail: 'Could not normalize date format',
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'recordId']).value,
      sourceFormat === 'pharmacy-accounting-backup' ? `legacy-daily-${date}` : undefined
    );
    if (!id) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonMissingId',
        fieldName: 'id',
      });
      return;
    }

    if (seenDailyDates.has(date) || seenDailyIds.has(id)) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonDuplicateInFile',
        fieldName: 'date',
        originalValue: date,
        detail: 'Duplicate date or id in file',
      });
      return;
    }

    // Previous / yesterday balance
    const prevRes = pickFieldWithMeta(raw, [
      'previous',
      'yesterdayBalance',
      'yesterdayCash',
      'previousBalance',
      'soldeHier',
      'soldePrecedent',
      'openingBalance',
      'cashYesterday',
      'yesterday',
      'initialBalance',
      'soldeInitial',
    ]);
    const parsedPrev = parseSafeNumber(prevRes.value, 0);

    // Current balance
    const currRes = pickFieldWithMeta(raw, [
      'current',
      'currentBalance',
      'currentCash',
      'closingBalance',
      'soldeActuel',
      'soldeAujourdhui',
      'cashNow',
      'todayBalance',
      'finalBalance',
      'soldeFinal',
      'caisse',
    ]);
    const parsedCurr = parseSafeNumber(currRes.value, 0);

    // Sales (cash sales result)
    const salesRes = pickFieldWithMeta(raw, [
      'sales',
      'cashSalesResult',
      'cashSales',
      'netCashSales',
      'ventesEspeces',
      'salesCash',
      'cashResult',
      'result',
      'recetteEspeces',
    ]);
    const parsedSales = parseSafeNumber(salesRes.value, 0);

    // Expenses & expenseItems
    const rawExpensesField = pickFieldWithMeta(raw, [
      'expenses',
      'expenseItems',
      'dailyExpenses',
      'depenses',
      'charges',
      'expItems',
      'expense_items',
    ]).value;
    const rawTotalExpensesField = pickFieldWithMeta(raw, [
      'totalExpenses',
      'expensesTotal',
      'totalDepenses',
    ]).value;

    const expenses: ExpenseItem[] = [];
    let expenseCorrupted = false;
    let expenseErrorDetail = '';

    const parsedExpensesList = parseMaybeJson(rawExpensesField);

    if (typeof parsedExpensesList === 'number') {
      // If expenses field itself is a number (e.g. expenses: 224300)
      if (parsedExpensesList >= 0) {
        expenses.push({
          id: `legacy-exp-${id}-0`,
          title: 'مصاريف',
          amount: parsedExpensesList,
        });
      } else {
        expenseCorrupted = true;
        expenseErrorDetail = 'Expenses amount cannot be negative';
      }
    } else if (Array.isArray(parsedExpensesList)) {
      parsedExpensesList.forEach((ex, expIdx) => {
        if (!isPlainObject(ex)) {
          expenseCorrupted = true;
          expenseErrorDetail = `Expense item at index ${expIdx} is not an object`;
          return;
        }
        const rawTitle = pickFieldWithMeta(ex, ['title', 'name', 'label', 'description', 'libelle', 'motif']).value;
        const rawAmt = pickFieldWithMeta(ex, ['amount', 'montant', 'value', 'price', 'cost']).value;
        const parsedAmt = parseSafeNumber(rawAmt, 0);
        if (typeof rawTitle !== 'string' || !rawTitle.trim() || parsedAmt.value === null) {
          expenseCorrupted = true;
          expenseErrorDetail = `Invalid expense title or amount at index ${expIdx}`;
          return;
        }
        const expId = preserveId(
          pickFieldWithMeta(ex, ['id', '_id']).value,
          sourceFormat === 'pharmacy-accounting-backup' ? `legacy-exp-${id}-${expIdx}` : undefined
        );
        if (!expId) {
          expenseCorrupted = true;
          return;
        }
        const item: ExpenseItem = {
          id: expId,
          title: sanitizeText(rawTitle, 100),
          amount: parsedAmt.value,
        };
        // v2.2+: keep the link of auto-generated cash-payment lines (prevents double counting).
        const ls = (ex as Record<string, unknown>).linkedSource as Record<string, unknown> | undefined;
        if (
          isPlainObject(ls) &&
          (ls.kind === 'employeePayment' || ls.kind === 'partnerWithdrawal') &&
          typeof ls.id === 'string' &&
          ls.id.trim()
        ) {
          item.linkedSource = { kind: ls.kind, id: ls.id.trim() };
        }
        expenses.push(item);
      });
    } else if (rawExpensesField !== undefined && rawExpensesField !== null && rawExpensesField !== '') {
      const singleNum = parseSafeNumber(rawExpensesField, 0);
      if (singleNum.value !== null) {
        expenses.push({
          id: `legacy-exp-${id}-0`,
          title: 'مصاريف',
          amount: singleNum.value,
        });
      } else {
        expenseCorrupted = true;
        expenseErrorDetail = 'Expenses field is neither a valid number nor an array';
      }
    }

    const computedTotalExpenses = calculateTotalExpenses(expenses);

    let totalExpenses = computedTotalExpenses;
    if (rawTotalExpensesField !== undefined && rawTotalExpensesField !== null) {
      const parsedTotalExp = parseSafeNumber(rawTotalExpensesField, 0);
      if (parsedTotalExp.value !== null) {
        if (parsedTotalExp.value !== computedTotalExpenses && expenses.length === 0) {
          expenses.push({
            id: `legacy-exp-${id}-0`,
            title: 'مصاريف',
            amount: parsedTotalExp.value,
          });
          totalExpenses = parsedTotalExp.value;
        } else if (parsedTotalExp.value !== computedTotalExpenses) {
          rejectedRecords.push({
            section: 'dailyRecords',
            index,
            identifier: date,
            reasonKey: 'reasonExpensesMismatch',
            fieldName: 'totalExpenses',
            originalValue: rawTotalExpensesField,
            originalType: typeof rawTotalExpensesField,
            convertedValue: computedTotalExpenses,
            detail: `${String(rawTotalExpensesField)} ≠ ${computedTotalExpenses}`,
          });
          return;
        }
      }
    }

    let yesterdayBalance = parsedPrev.value;
    let currentBalance = parsedCurr.value;
    const salesVal = parsedSales.value;

    if (yesterdayBalance !== null && currentBalance === null && salesVal !== null) {
      currentBalance = salesVal + yesterdayBalance - totalExpenses;
    } else if (yesterdayBalance === null && currentBalance !== null && salesVal !== null) {
      yesterdayBalance = currentBalance + totalExpenses - salesVal;
    }

    if (yesterdayBalance === null || yesterdayBalance < 0) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonInvalidAmount',
        fieldName: prevRes.foundKey || 'previous/yesterdayBalance',
        originalValue: prevRes.value,
        originalType: typeof prevRes.value,
        detail: 'Missing or invalid yesterday/previous balance',
      });
      return;
    }

    if (currentBalance === null || currentBalance < 0) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonInvalidAmount',
        fieldName: currRes.foundKey || 'current/currentBalance',
        originalValue: currRes.value,
        originalType: typeof currRes.value,
        detail: 'Missing or invalid current balance',
      });
      return;
    }

    if (expenseCorrupted) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonCorruptedEntry',
        fieldName: 'expenses',
        originalValue: rawExpensesField,
        originalType: typeof rawExpensesField,
        detail: expenseErrorDetail || 'Corrupted expense items structure',
      });
      return;
    }

    const expectedCashSales = calculateCashSales(
      yesterdayBalance,
      currentBalance,
      totalExpenses
    );

    if (salesVal !== null && salesVal !== expectedCashSales) {
      rejectedRecords.push({
        section: 'dailyRecords',
        index,
        identifier: date,
        reasonKey: 'reasonEquationMismatch',
        fieldName: salesRes.foundKey || 'sales',
        originalValue: salesRes.value,
        originalType: typeof salesRes.value,
        convertedValue: expectedCashSales,
        detail: `Stored sales (${salesVal}) ≠ Computed (${currentBalance} + ${totalExpenses} - ${yesterdayBalance} = ${expectedCashSales})`,
      });
      return;
    }

    seenDailyDates.add(date);
    seenDailyIds.add(id);

    const rawNotes = pickFieldWithMeta(raw, ['notes', 'note', 'comment', 'remarque']).value;
    cleanDailyRecords.push({
      id,
      date,
      yesterdayBalance,
      currentBalance,
      expenses,
      totalExpenses,
      cashSalesResult: expectedCashSales,
      notes: typeof rawNotes === 'string' ? sanitizeText(rawNotes, 300) : '',
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
          ? raw.updatedAt
          : new Date().toISOString(),
    });
  });

  // 2. Banking App Entries
  const cleanBankEntries: BankAppEntry[] = [];
  const seenBankPairs = new Set<string>();
  const seenBankIds = new Set<string>();

  rawBankItems.forEach(({ raw, fallbackDate, index }) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: fallbackDate || `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
        detail: 'Bank entry is not an object',
      });
      return;
    }

    const rawDate = pickFieldWithMeta(raw, ['date', 'day', 'recordDate', '__mapKey']).value ?? fallbackDate;
    const date = normalizeDate(rawDate);
    if (!date) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: String(rawDate ?? `#${index + 1}`),
        reasonKey: 'reasonInvalidDate',
        fieldName: 'date',
        originalValue: rawDate,
      });
      return;
    }

    const rawApp = pickFieldWithMeta(raw, [
      'appId',
      'app',
      'bank',
      'bankApp',
      'provider',
      'platform',
      'service',
      'name',
    ]).value;
    const appId = normalizeBankAppId(rawApp, allowedBankIds);
    if (!appId) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: `${date} (${String(rawApp ?? '?')})`,
        reasonKey: 'reasonUnknownBankApp',
        fieldName: 'appId/name',
        originalValue: rawApp,
        originalType: typeof rawApp,
      });
      return;
    }

    const rawAmount = pickFieldWithMeta(raw, ['amount', 'balance', 'montant', 'solde', 'value', 'total']).value;
    const parsedAmount = parseSafeNumber(rawAmount, 0);
    if (parsedAmount.value === null) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: `${date} - ${appId}`,
        reasonKey: 'reasonInvalidAmount',
        fieldName: 'amount',
        originalValue: rawAmount,
        originalType: typeof rawAmount,
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'entryId']).value,
      sourceFormat === 'pharmacy-accounting-backup' ? `legacy-bank-${date}-${appId}` : undefined
    );
    if (!id) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: `${date} - ${appId}`,
        reasonKey: 'reasonMissingId',
        fieldName: 'id',
      });
      return;
    }

    const pairKey = `${date}__${appId}`;
    if (seenBankPairs.has(pairKey) || seenBankIds.has(id)) {
      rejectedRecords.push({
        section: 'bankAppEntries',
        index,
        identifier: `${date} - ${appId}`,
        reasonKey: 'reasonDuplicateInFile',
        detail: 'Duplicate bank entry for same date and app in file',
      });
      return;
    }

    seenBankPairs.add(pairKey);
    seenBankIds.add(id);

    const rawNote = pickFieldWithMeta(raw, ['note', 'notes', 'comment', 'remarque']).value;
    cleanBankEntries.push({
      id,
      date,
      appId,
      amount: parsedAmount.value,
      note: typeof rawNote === 'string' ? sanitizeText(rawNote, 200) : '',
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
          ? raw.updatedAt
          : new Date().toISOString(),
    });
  });

  // 3. Employees & Embedded Payments
  const cleanEmployees: Employee[] = [];
  const seenEmpIds = new Set<string>();
  const embeddedPayments: unknown[] = [];

  rawEmployees.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'employees',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
      });
      return;
    }

    const rawName = pickFieldWithMeta(raw, ['name', 'fullName', 'nom', 'employeeName']).value;
    if (typeof rawName !== 'string' || !rawName.trim()) {
      rejectedRecords.push({
        section: 'employees',
        index,
        identifier: String(raw.id ?? `#${index + 1}`),
        reasonKey: 'reasonMissingName',
        fieldName: 'name',
        originalValue: rawName,
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'employeeId', '__mapKey']).value,
      sourceFormat === 'pharmacy-accounting-backup' ? `legacy-emp-${index + 1}` : undefined
    );
    if (!id) {
      rejectedRecords.push({
        section: 'employees',
        index,
        identifier: rawName.trim(),
        reasonKey: 'reasonMissingId',
        fieldName: 'id',
      });
      return;
    }

    if (seenEmpIds.has(id)) {
      rejectedRecords.push({
        section: 'employees',
        index,
        identifier: `${rawName.trim()} (${id})`,
        reasonKey: 'reasonDuplicateInFile',
      });
      return;
    }

    const rawSalary = pickFieldWithMeta(raw, [
      'monthlySalary',
      'salary',
      'salaire',
      'salaireMensuel',
      'baseSalary',
    ]).value;
    const parsedSalary = parseSafeNumber(rawSalary, 0);
    if (parsedSalary.value === null) {
      rejectedRecords.push({
        section: 'employees',
        index,
        identifier: rawName.trim(),
        reasonKey: 'reasonInvalidAmount',
        fieldName: 'monthlySalary/salary',
        originalValue: rawSalary,
        originalType: typeof rawSalary,
      });
      return;
    }

    seenEmpIds.add(id);

    const rawRole = pickFieldWithMeta(raw, ['role', 'position', 'poste', 'job', 'title']).value;
    // v2.2+: salary history with effective months (older files: none → legacy behaviour).
    const rawHistory = (raw as Record<string, unknown>).salaryHistory;
    const salaryHistory = Array.isArray(rawHistory)
      ? rawHistory
          .filter(
            (h): h is { effectiveFrom: string; amount: number } =>
              isPlainObject(h) &&
              typeof h.effectiveFrom === 'string' &&
              (h.effectiveFrom === '0000-01' || isValidISOMonth(h.effectiveFrom)) &&
              typeof h.amount === 'number' &&
              Number.isSafeInteger(h.amount) &&
              h.amount >= 0
          )
          .map((h) => ({ effectiveFrom: h.effectiveFrom, amount: h.amount }))
      : [];
    cleanEmployees.push({
      id,
      name: sanitizeText(rawName, 100),
      monthlySalary: parsedSalary.value,
      ...(salaryHistory.length > 0 ? { salaryHistory } : {}),
      role: typeof rawRole === 'string' ? sanitizeText(rawRole, 80) : '',
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
          ? raw.updatedAt
          : new Date().toISOString(),
    });

    const nestedPay = pickFieldWithMeta(raw, ['payments', 'salaryPayments', 'paiements', 'history']).value;
    const parsedNestedPay = parseMaybeJson(nestedPay);
    if (Array.isArray(parsedNestedPay)) {
      parsedNestedPay.forEach((p, pIdx) => {
        if (isPlainObject(p)) {
          embeddedPayments.push({
            employeeId: id,
            id: pickFieldWithMeta(p, ['id', '_id', 'paymentId']).value ?? `legacy-pay-${id}-${pIdx}`,
            ...p,
          });
        } else {
          embeddedPayments.push(p);
        }
      });
    }
  });

  // 4. Employee Payments
  const allRawPayments = [...rawEmployeePayments, ...embeddedPayments];
  const cleanPayments: EmployeePayment[] = [];
  const seenPayIds = new Set<string>();

  allRawPayments.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
      });
      return;
    }

    const empId = preserveId(
      pickFieldWithMeta(raw, ['employeeId', 'workerId', 'employeId', 'staffId', '__mapKey']).value
    );
    const rawDate = pickFieldWithMeta(raw, ['date', 'paymentDate', 'createdAt']).value;
    const date = normalizeDate(rawDate);
    if (!date) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: String(rawDate ?? empId ?? `#${index + 1}`),
        reasonKey: 'reasonInvalidDate',
        fieldName: 'date',
        originalValue: rawDate,
      });
      return;
    }

    const month = normalizeMonth(pickFieldWithMeta(raw, ['month', 'mois', 'period']).value, date);
    if (!month) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: date,
        reasonKey: 'reasonInvalidDate',
        fieldName: 'month',
      });
      return;
    }

    const rawAmt = pickFieldWithMeta(raw, ['amount', 'montant', 'paid', 'value']).value;
    const parsedAmt = parseSafeNumber(rawAmt, 1);
    if (parsedAmt.value === null) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: `${date}`,
        reasonKey: 'reasonInvalidAmount',
        fieldName: 'amount',
        originalValue: rawAmt,
        originalType: typeof rawAmt,
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'paymentId']).value,
      sourceFormat === 'pharmacy-accounting-backup'
        ? `legacy-pay-${empId ?? 'x'}-${date}-${index}`
        : undefined
    );
    if (!id || !empId) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: date,
        reasonKey: 'reasonMissingId',
        fieldName: 'id/employeeId',
      });
      return;
    }

    if (seenPayIds.has(id)) {
      rejectedRecords.push({
        section: 'employeePayments',
        index,
        identifier: `${date} (${id})`,
        reasonKey: 'reasonDuplicateInFile',
      });
      return;
    }

    seenPayIds.add(id);
    const rawNote = pickFieldWithMeta(raw, ['note', 'notes', 'comment', 'remarque']).value;
    cleanPayments.push({
      id,
      employeeId: empId,
      month,
      amount: parsedAmt.value,
      date,
      note: typeof rawNote === 'string' ? sanitizeText(rawNote, 200) : '',
      ...(raw.paidFromCash === true ? { paidFromCash: true } : {}),
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
    });
  });

  // 5. Partners & Embedded Transactions
  const cleanPartners: Partner[] = [];
  const seenPartnerIds = new Set<string>();
  const embeddedPartnerTxs: unknown[] = [];

  rawPartners.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'partners',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
      });
      return;
    }

    const rawName = pickFieldWithMeta(raw, ['name', 'fullName', 'nom', 'partnerName']).value;
    if (typeof rawName !== 'string' || !rawName.trim()) {
      rejectedRecords.push({
        section: 'partners',
        index,
        identifier: String(raw.id ?? `#${index + 1}`),
        reasonKey: 'reasonMissingName',
        fieldName: 'name',
        originalValue: rawName,
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'partnerId', '__mapKey']).value,
      sourceFormat === 'pharmacy-accounting-backup' ? `legacy-partner-${index + 1}` : undefined
    );
    if (!id) {
      rejectedRecords.push({
        section: 'partners',
        index,
        identifier: rawName.trim(),
        reasonKey: 'reasonMissingId',
        fieldName: 'id',
      });
      return;
    }

    if (seenPartnerIds.has(id)) {
      rejectedRecords.push({
        section: 'partners',
        index,
        identifier: `${rawName.trim()} (${id})`,
        reasonKey: 'reasonDuplicateInFile',
      });
      return;
    }

    seenPartnerIds.add(id);
    const rawNote = pickFieldWithMeta(raw, ['note', 'notes', 'comment', 'remarque']).value;
    cleanPartners.push({
      id,
      name: sanitizeText(rawName, 100),
      note: typeof rawNote === 'string' ? sanitizeText(rawNote, 200) : '',
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
          ? raw.updatedAt
          : new Date().toISOString(),
    });

    const nestedTxs = pickFieldWithMeta(raw, ['transactions', 'movements', 'operations', 'ledger']).value;
    const parsedNestedTxs = parseMaybeJson(nestedTxs);
    if (Array.isArray(parsedNestedTxs)) {
      parsedNestedTxs.forEach((tx, txIdx) => {
        if (isPlainObject(tx)) {
          embeddedPartnerTxs.push({
            partnerId: id,
            id: pickFieldWithMeta(tx, ['id', '_id', 'txId']).value ?? `legacy-ptx-${id}-${txIdx}`,
            ...tx,
          });
        } else {
          embeddedPartnerTxs.push(tx);
        }
      });
    }
  });

  // 6. Partner Transactions
  const allRawPartnerTxs = [...rawPartnerTxs, ...embeddedPartnerTxs];
  const cleanPartnerTxs: PartnerTransaction[] = [];
  const seenPartnerTxIds = new Set<string>();

  allRawPartnerTxs.forEach((raw, index) => {
    if (!isPlainObject(raw)) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: `#${index + 1}`,
        reasonKey: 'reasonCorruptedEntry',
      });
      return;
    }

    const partnerId = preserveId(
      pickFieldWithMeta(raw, ['partnerId', 'associateId', 'associeId', '__mapKey']).value
    );
    const rawDate = pickFieldWithMeta(raw, ['date', 'transactionDate', 'createdAt']).value;
    const date = normalizeDate(rawDate);
    if (!date) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: String(rawDate ?? partnerId ?? `#${index + 1}`),
        reasonKey: 'reasonInvalidDate',
        fieldName: 'date',
        originalValue: rawDate,
      });
      return;
    }

    const type = normalizePartnerTxType(
      pickFieldWithMeta(raw, ['type', 'movementType', 'operation', 'kind']).value
    );
    if (!type) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: date,
        reasonKey: 'reasonInvalidType',
        fieldName: 'type',
        originalValue: pickFieldWithMeta(raw, ['type', 'movementType', 'operation', 'kind']).value,
      });
      return;
    }

    const rawAmt = pickFieldWithMeta(raw, ['amount', 'montant', 'value']).value;
    const parsedAmt = parseSafeNumber(rawAmt, 1);
    if (parsedAmt.value === null) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: date,
        reasonKey: 'reasonInvalidAmount',
        fieldName: 'amount',
        originalValue: rawAmt,
        originalType: typeof rawAmt,
      });
      return;
    }

    const id = preserveId(
      pickFieldWithMeta(raw, ['id', '_id', 'txId']).value,
      sourceFormat === 'pharmacy-accounting-backup'
        ? `legacy-ptx-${partnerId ?? 'x'}-${date}-${index}`
        : undefined
    );
    if (!id || !partnerId) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: date,
        reasonKey: 'reasonMissingId',
        fieldName: 'id/partnerId',
      });
      return;
    }

    if (seenPartnerTxIds.has(id)) {
      rejectedRecords.push({
        section: 'partnerTransactions',
        index,
        identifier: `${date} (${id})`,
        reasonKey: 'reasonDuplicateInFile',
      });
      return;
    }

    seenPartnerTxIds.add(id);
    const rawNote = pickFieldWithMeta(raw, ['note', 'notes', 'description', 'remarque']).value;
    cleanPartnerTxs.push({
      id,
      partnerId,
      type,
      amount: parsedAmt.value,
      date,
      note: typeof rawNote === 'string' ? sanitizeText(rawNote, 200) : '',
      ...(raw.paidFromCash === true && type === 'withdrawal' ? { paidFromCash: true } : {}),
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt.trim()
          ? raw.createdAt
          : new Date().toISOString(),
      updatedAt:
        typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
          ? raw.updatedAt
          : new Date().toISOString(),
    });
  });

  const counts: Record<BackupSectionKey, number> = {
    dailyRecords: cleanDailyRecords.length,
    bankAppEntries: cleanBankEntries.length,
    bankApps: cleanBankApps.length,
    employees: cleanEmployees.length,
    employeePayments: cleanPayments.length,
    partners: cleanPartners.length,
    partnerTransactions: cleanPartnerTxs.length,
  };

  const totalValidRecords = Object.values(counts).reduce((acc, n) => acc + n, 0);

  const existingDailyByDate = new Map(currentDataset.dailyRecords.map((r) => [r.date, r]));
  const existingDailyById = new Map(currentDataset.dailyRecords.map((r) => [r.id, r]));
  const existingBankByPair = new Map(
    currentDataset.bankAppEntries.map((b) => [`${b.date}__${b.appId}`, b])
  );
  const existingBankById = new Map(currentDataset.bankAppEntries.map((b) => [b.id, b]));
  const existingBankAppIds = new Set((currentDataset.bankApps ?? []).map((a) => a.id));
  const existingEmpIds = new Set(currentDataset.employees.map((e) => e.id));
  const existingPayIds = new Set(currentDataset.employeePayments.map((p) => p.id));
  const existingPartnerIds = new Set(currentDataset.partners.map((p) => p.id));
  const existingTxIds = new Set(currentDataset.partnerTransactions.map((t) => t.id));

  const conflicts: BackupConflictItem[] = [];

  for (const r of cleanDailyRecords) {
    const existing = existingDailyByDate.get(r.date) ?? existingDailyById.get(r.id);
    if (existing && !dailyRecordsEqual(existing, r)) {
      conflicts.push({
        section: 'dailyRecords',
        identifier: r.date,
        date: r.date,
        reason: existing.date === r.date ? 'sameDateDifferentValues' : 'sameIdDifferentValues',
        existingSummary: `${formatMoney(existing.cashSalesResult)} (${formatMoney(existing.currentBalance)} / ${formatMoney(existing.totalExpenses)})`,
        incomingSummary: `${formatMoney(r.cashSalesResult)} (${formatMoney(r.currentBalance)} / ${formatMoney(r.totalExpenses)})`,
      });
    }
  }

  for (const b of cleanBankEntries) {
    const existing = existingBankByPair.get(`${b.date}__${b.appId}`) ?? existingBankById.get(b.id);
    if (existing && Math.trunc(existing.amount) !== Math.trunc(b.amount)) {
      conflicts.push({
        section: 'bankAppEntries',
        identifier: `${b.date} (${b.appId})`,
        date: b.date,
        appId: b.appId,
        reason:
          existing.date === b.date && existing.appId === b.appId
            ? 'sameDateDifferentValues'
            : 'sameIdDifferentValues',
        existingSummary: formatMoney(existing.amount),
        incomingSummary: formatMoney(b.amount),
      });
    }
  }

  // Detect custom bank app display name collisions across different immutable IDs
  const nameCollisionWarnings: string[] = [];
  const existingApps = currentDataset.bankApps ?? BANK_APPS;
  for (let i = 0; i < cleanBankApps.length; i += 1) {
    const incomingApp = cleanBankApps[i];
    const pool = existingBankAppIds.has(incomingApp.id)
      ? cleanBankApps.slice(0, i)
      : [...existingApps, ...cleanBankApps.slice(0, i)];
    const matchByName = pool.find(
      (ex) =>
        ex.id !== incomingApp.id &&
        (ex.nameAr.trim().toLowerCase() === incomingApp.nameAr.trim().toLowerCase() ||
          ex.nameFr.trim().toLowerCase() === incomingApp.nameFr.trim().toLowerCase())
    );
    if (matchByName) {
      nameCollisionWarnings.push(`${incomingApp.nameAr} (${incomingApp.id} ≠ ${matchByName.id})`);
    }
  }

  const duplicates: Record<BackupSectionKey, number> = {
    dailyRecords: cleanDailyRecords.filter(
      (r) => existingDailyByDate.has(r.date) || existingDailyById.has(r.id)
    ).length,
    bankAppEntries: cleanBankEntries.filter(
      (b) => existingBankByPair.has(`${b.date}__${b.appId}`) || existingBankById.has(b.id)
    ).length,
    bankApps: cleanBankApps.filter((a) => existingBankAppIds.has(a.id)).length,
    employees: cleanEmployees.filter((e) => existingEmpIds.has(e.id)).length,
    employeePayments: cleanPayments.filter((p) => existingPayIds.has(p.id)).length,
    partners: cleanPartners.filter((p) => existingPartnerIds.has(p.id)).length,
    partnerTransactions: cleanPartnerTxs.filter((t) => existingTxIds.has(t.id)).length,
  };

  const totals: BackupPreviewTotals = {
    cashSales: cleanDailyRecords.reduce((sum, r) => sum + r.cashSalesResult, 0),
    expenses: cleanDailyRecords.reduce((sum, r) => sum + r.totalExpenses, 0),
    bankApps: cleanBankEntries.reduce((sum, b) => sum + b.amount, 0),
    employeePayments: cleanPayments.reduce((sum, p) => sum + p.amount, 0),
    partnerDeposits: cleanPartnerTxs
      .filter((t) => t.type === 'deposit')
      .reduce((sum, t) => sum + t.amount, 0),
    partnerWithdrawals: cleanPartnerTxs
      .filter((t) => t.type === 'withdrawal')
      .reduce((sum, t) => sum + t.amount, 0),
  };

  if (checksumResult.status === 'mismatch') {
    return {
      valid: false,
      sourceFormat,
      sourceAppName,
      schemaVersion,
      detectedKeys,
      unrecognizedKeys,
      errorKey: 'backupChecksumMismatch',
      exportedAt,
      checksumStatus: 'mismatch',
      checksumExpected: checksumResult.expected,
      checksumActual: checksumResult.actual,
      counts,
      duplicates,
      conflicts,
      nameCollisionWarnings,
      totals,
      rejectedRecords,
    };
  }

  if (totalValidRecords === 0 && rejectedRecords.length > 0) {
    return {
      valid: false,
      sourceFormat,
      sourceAppName,
      schemaVersion,
      detectedKeys,
      unrecognizedKeys,
      errorKey: 'backupCorruptedRecords',
      exportedAt,
      checksumStatus: checksumResult.status,
      checksumExpected: checksumResult.status === 'valid' ? checksumResult.expected : undefined,
      checksumActual: checksumResult.status === 'valid' ? checksumResult.actual : undefined,
      counts,
      duplicates,
      conflicts,
      nameCollisionWarnings,
      totals,
      rejectedRecords,
    };
  }

  const rawPharmacyName =
    typeof rawSettingsObj.pharmacyName === 'string'
      ? sanitizeText(rawSettingsObj.pharmacyName, 80)
      : undefined;
  const safePharmacyName =
    rawPharmacyName && rawPharmacyName !== 'صيدلية الشفاء' ? rawPharmacyName : undefined;

  const rawNameFrSource =
    rawSettingsObj.pharmacyNameFr ?? rawSettingsObj.nameFr ?? rawSettingsObj.pharmacy_name_fr;
  const rawPharmacyNameFr =
    typeof rawNameFrSource === 'string' ? sanitizeText(rawNameFrSource, 80) : undefined;

  const rawPhoneSource =
    rawSettingsObj.pharmacyPhone ??
    rawSettingsObj.phone ??
    rawSettingsObj.tel ??
    rawSettingsObj.telephone;
  const rawPharmacyPhone =
    typeof rawPhoneSource === 'string' ? sanitizeText(rawPhoneSource, 40) : undefined;

  const rawAddressSource =
    rawSettingsObj.pharmacyAddress ?? rawSettingsObj.address ?? rawSettingsObj.adresse;
  const rawPharmacyAddress =
    typeof rawAddressSource === 'string' ? sanitizeText(rawAddressSource, 160) : undefined;

  const rawLogoSource =
    rawSettingsObj.pharmacyLogo ?? rawSettingsObj.logo ?? rawSettingsObj.logoDataUrl;
  const safePharmacyLogo = isValidLogoDataUrl(rawLogoSource) ? rawLogoSource.trim() : undefined;

  const rawCurrency =
    typeof rawSettingsObj.currency === 'string'
      ? sanitizeText(rawSettingsObj.currency, 16)
      : undefined;

  const parsedSettings: Partial<AppSettings> = {};
  if (safePharmacyName) parsedSettings.pharmacyName = safePharmacyName;
  if (rawPharmacyNameFr) parsedSettings.pharmacyNameFr = rawPharmacyNameFr;
  if (rawPharmacyPhone) parsedSettings.pharmacyPhone = rawPharmacyPhone;
  if (rawPharmacyAddress) parsedSettings.pharmacyAddress = rawPharmacyAddress;
  if (safePharmacyLogo) parsedSettings.pharmacyLogo = safePharmacyLogo;
  if (rawCurrency) parsedSettings.currency = rawCurrency;
  if (rawSettingsObj.language === 'ar' || rawSettingsObj.language === 'fr') {
    parsedSettings.language = rawSettingsObj.language;
  }
  if (rawSettingsObj.theme === 'light' || rawSettingsObj.theme === 'dark') {
    parsedSettings.theme = rawSettingsObj.theme;
  }
  if (
    typeof rawSettingsObj.backupReminderDays === 'number' &&
    Number.isInteger(rawSettingsObj.backupReminderDays) &&
    rawSettingsObj.backupReminderDays >= 0 &&
    rawSettingsObj.backupReminderDays <= 365
  ) {
    parsedSettings.backupReminderDays = rawSettingsObj.backupReminderDays;
  }

  const payload: BackupDataPayload = {
    app: 'pharmacy-accountant-pwa',
    schemaVersion: schemaVersion === 2 ? 2 : 1,
    exportedAt,
    counts,
    data: {
      dailyRecords: cleanDailyRecords,
      bankAppEntries: cleanBankEntries,
      bankApps: cleanBankApps.length > 0 ? cleanBankApps : undefined,
      employees: cleanEmployees,
      employeePayments: cleanPayments,
      partners: cleanPartners,
      partnerTransactions: cleanPartnerTxs,
      settings: parsedSettings,
    },
  };

  return {
    valid: true,
    sourceFormat,
    sourceAppName,
    schemaVersion,
    detectedKeys,
    unrecognizedKeys,
    exportedAt,
    checksumStatus: checksumResult.status,
    checksumExpected: checksumResult.status === 'valid' ? checksumResult.expected : undefined,
    checksumActual: checksumResult.status === 'valid' ? checksumResult.actual : undefined,
    counts,
    duplicates,
    conflicts,
    nameCollisionWarnings,
    totals,
    rejectedRecords,
    payload,
  };
}

export function validateAndConvertBackup(
  rawText: string,
  currentDataset: DatasetLike
): BackupPreviewSummary {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      valid: false,
      errorKey: 'backupInvalidJson',
      counts: { ...EMPTY_COUNTS },
      duplicates: { ...EMPTY_COUNTS },
      conflicts: [],
      totals: { ...EMPTY_TOTALS },
      rejectedRecords: [],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      valid: false,
      errorKey: 'backupInvalidStructure',
      counts: { ...EMPTY_COUNTS },
      duplicates: { ...EMPTY_COUNTS },
      conflicts: [],
      totals: { ...EMPTY_TOTALS },
      rejectedRecords: [],
    };
  }

  const obj = parsed;
  const checksumResult = verifyBackupChecksum(obj);
  const schemaNum =
    obj.schemaVersion === undefined ? undefined : Number(obj.schemaVersion);
  const exportedAt =
    typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
      ? obj.exportedAt
      : new Date().toISOString();

  if (
    obj.app === 'pharmacy-accountant-pwa' &&
    (schemaNum === 1 || schemaNum === 2) &&
    isPlainObject(obj.data)
  ) {
    const data = obj.data;
    const requiredArrays = [
      'dailyRecords',
      'bankAppEntries',
      'employees',
      'employeePayments',
      'partners',
      'partnerTransactions',
    ] as const;

    for (const key of requiredArrays) {
      if (!Array.isArray(data[key])) {
        return {
          valid: false,
          sourceFormat: 'pharmacy-accountant-pwa',
          schemaVersion: schemaNum,
          errorKey: 'backupInvalidStructure',
          counts: { ...EMPTY_COUNTS },
          duplicates: { ...EMPTY_COUNTS },
          conflicts: [],
          totals: { ...EMPTY_TOTALS },
          rejectedRecords: [],
        };
      }
    }

    const rawBankItems: RawBankItem[] = (data.bankAppEntries as unknown[]).map((raw, index) => ({
      raw,
      index,
    }));
    const rawBankApps = Array.isArray(data.bankApps) ? (data.bankApps as unknown[]) : [];
    const rawSettingsObj = isPlainObject(data.settings) ? data.settings : {};

    return validateAndConvertRecords(
      data.dailyRecords as unknown[],
      rawBankItems,
      rawBankApps,
      data.employees as unknown[],
      data.employeePayments as unknown[],
      data.partners as unknown[],
      data.partnerTransactions as unknown[],
      rawSettingsObj,
      'pharmacy-accountant-pwa',
      'pharmacy-accountant-pwa',
      schemaNum,
      exportedAt,
      Object.keys(data),
      [],
      currentDataset,
      checksumResult
    );
  }

  const isLegacySignature =
    obj.format === 'pharmacy-accounting-backup' ||
    obj.app === 'Comptable de Pharmacie' ||
    obj.appName === 'Comptable de Pharmacie';

  if (
    isLegacySignature &&
    (schemaNum === undefined || schemaNum === 1) &&
    isPlainObject(obj.data)
  ) {
    const data = obj.data;
    const consumedKeys = new Set<string>();

    const rawDaily = collectFromLegacyKeySet(data, DAILY_KEYS, consumedKeys);
    const rawBankItems = collectLegacyBankItems(data, consumedKeys);
    const rawBankApps = collectFromLegacyKeySet(data, BANK_APP_META_KEYS, consumedKeys);
    const rawEmployees = collectFromLegacyKeySet(data, EMPLOYEE_KEYS, consumedKeys);
    const rawEmployeePayments = collectFromLegacyKeySet(data, EMPLOYEE_PAYMENT_KEYS, consumedKeys);
    const rawPartners = collectFromLegacyKeySet(data, PARTNER_KEYS, consumedKeys);
    const rawPartnerTxs = collectFromLegacyKeySet(data, PARTNER_TX_KEYS, consumedKeys);

    let rawSettingsObj: Record<string, unknown> = {};
    for (const [k, rawVal] of Object.entries(data)) {
      if (SETTINGS_KEYS.has(k.toLowerCase())) {
        consumedKeys.add(k);
        const parsedSettings = parseMaybeJson(rawVal);
        if (isPlainObject(parsedSettings)) {
          rawSettingsObj = { ...rawSettingsObj, ...parsedSettings };
        }
      }
    }

    const detectedKeys = Object.keys(data);
    const unrecognizedKeys = detectedKeys.filter(
      (k) => !consumedKeys.has(k) && !METADATA_KEYS.has(k.toLowerCase())
    );

    if (consumedKeys.size === 0) {
      return {
        valid: false,
        sourceFormat: 'pharmacy-accounting-backup',
        sourceAppName:
          typeof obj.app === 'string'
            ? obj.app
            : typeof obj.appName === 'string'
            ? obj.appName
            : 'Comptable de Pharmacie',
        schemaVersion: 1,
        detectedKeys,
        unrecognizedKeys,
        errorKey: 'backupInvalidStructure',
        counts: { ...EMPTY_COUNTS },
        duplicates: { ...EMPTY_COUNTS },
        conflicts: [],
        totals: { ...EMPTY_TOTALS },
        rejectedRecords: [],
      };
    }

    const sourceAppName =
      typeof obj.app === 'string' && obj.app.trim()
        ? obj.app
        : typeof obj.appName === 'string' && obj.appName.trim()
        ? obj.appName
        : 'Comptable de Pharmacie';

    return validateAndConvertRecords(
      rawDaily,
      rawBankItems,
      rawBankApps,
      rawEmployees,
      rawEmployeePayments,
      rawPartners,
      rawPartnerTxs,
      rawSettingsObj,
      'pharmacy-accounting-backup',
      sourceAppName,
      1,
      exportedAt,
      detectedKeys,
      unrecognizedKeys,
      currentDataset,
      checksumResult
    );
  }

  return {
    valid: false,
    errorKey: 'backupIncompatible',
    counts: { ...EMPTY_COUNTS },
    duplicates: { ...EMPTY_COUNTS },
    conflicts: [],
    totals: { ...EMPTY_TOTALS },
    rejectedRecords: [],
  };
}
