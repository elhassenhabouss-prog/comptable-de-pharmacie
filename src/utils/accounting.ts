import {
  BANK_APPS,
  BankAppEntry,
  BankAppId,
  BankAppMeta,
  DailyRecord,
  Employee,
  EmployeePayment,
  ExpenseItem,
  Lang,
  Partner,
  PartnerTransaction,
  ReportPeriod,
} from '../types/accounting';
import { salaryForMonth } from './salaryHistory';

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentMonthISO(): string {
  return getTodayISO().slice(0, 7);
}

export function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidISOMonth(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const [, m] = value.split('-').map(Number);
  return m >= 1 && m <= 12;
}

/**
 * Parses a strict non-negative integer monetary value.
 * Rejects decimals, negative values, NaN, Infinity, or unsafe integers.
 */
export function parseSafeInteger(
  raw: string | number,
  options: { allowZero?: boolean } = { allowZero: true }
): { ok: true; value: number } | { ok: false; error: 'empty' | 'invalid' | 'negative' | 'decimal' | 'overflow' } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, error: 'invalid' };
    if (!Number.isInteger(raw)) return { ok: false, error: 'decimal' };
    if (raw < 0 || (!options.allowZero && raw === 0)) {
      return { ok: false, error: 'negative' };
    }
    if (!Number.isSafeInteger(raw)) return { ok: false, error: 'overflow' };
    return { ok: true, value: raw };
  }

  const trimmed = raw.trim().replace(/[\s,،_]/g, '');
  if (!trimmed) return { ok: false, error: 'empty' };
  if (/^-/.test(trimmed)) return { ok: false, error: 'negative' };
  if (/[.٫]/.test(trimmed)) return { ok: false, error: 'decimal' };
  if (!/^\d+$/.test(trimmed)) return { ok: false, error: 'invalid' };

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num)) return { ok: false, error: 'overflow' };
  if (!options.allowZero && num === 0) return { ok: false, error: 'negative' };
  return { ok: true, value: num };
}

export function sanitizeText(input: string, maxLength = 160): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(safe);
}

/**
 * Formats stored YYYY-MM-DD strictly as DD/MM/YYYY with English 0-9 digits
 * so RTL layouts never reverse date segments.
 */
export function formatDateDisplay(isoDate: string, _lang?: Lang): string {
  if (!isValidISODate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function formatMonthDisplay(isoMonth: string, lang: Lang): string {
  if (!isValidISOMonth(isoMonth)) return isoMonth;
  const [y, m] = isoMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  const locale = lang === 'ar' ? 'ar-TN' : 'fr-FR';
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'long',
      numberingSystem: 'latn',
      timeZone: 'UTC',
    } as Intl.DateTimeFormatOptions).format(dt);
  } catch {
    return `${String(m).padStart(2, '0')}/${y}`;
  }
}

export function formatBackupTimestampForFilename(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}-${hh}-${mm}`;
}

// ==========================================
// Core Financial Equations (Integer Exact)
// ==========================================

export function calculateTotalExpenses(expenses: Pick<ExpenseItem, 'amount'>[]): number {
  let sum = 0;
  for (const item of expenses) {
    sum += Math.trunc(item.amount || 0);
  }
  return sum;
}

/**
 * Cash Sales Result = Current Balance + Total Expenses - Yesterday Balance
 * Strictly excludes banking apps.
 */
export function calculateCashSales(
  yesterdayBalance: number,
  currentBalance: number,
  totalExpenses: number
): number {
  return Math.trunc(currentBalance) + Math.trunc(totalExpenses) - Math.trunc(yesterdayBalance);
}

export function calculateBankAppsTotal(entries: Pick<BankAppEntry, 'amount'>[]): number {
  let sum = 0;
  for (const e of entries) {
    sum += Math.trunc(e.amount || 0);
  }
  return sum;
}

/**
 * Total Daily Sales = Cash Sales Result + Banking Apps Total
 */
export function calculateTotalDailySales(
  cashSalesResult: number,
  bankAppsTotal: number
): number {
  return Math.trunc(cashSalesResult) + Math.trunc(bankAppsTotal);
}

// ==========================================
// Employee Salary Calculations (No Advances)
// ==========================================

export interface EmployeeMonthSummary {
  employee: Employee;
  month: string;
  monthlySalary: number;
  totalPaid: number;
  remaining: number; // monthlySalary - totalPaid
  payments: EmployeePayment[];
}

export function calculateEmployeeMonthSummary(
  employee: Employee,
  allPayments: EmployeePayment[],
  month: string
): EmployeeMonthSummary {
  const monthPayments = allPayments
    .filter((p) => p.employeeId === employee.id && p.month === month)
    .sort((a, b) => b.date.localeCompare(a.date));

  let totalPaid = 0;
  for (const p of monthPayments) {
    totalPaid += Math.trunc(p.amount);
  }
  // Salary that applied to THIS month (history-aware; legacy = monthlySalary).
  const salary = salaryForMonth(employee, month);
  const remaining = salary - totalPaid;

  return {
    employee,
    month,
    monthlySalary: salary,
    totalPaid,
    remaining,
    payments: monthPayments,
  };
}

// ==========================================
// Partner Ledger Calculations
// ==========================================

export interface PartnerSummary {
  partner: Partner;
  totalDeposits: number; // مدفوعات الشريك
  totalWithdrawals: number; // مسحوبات الشريك
  netBalance: number; // totalDeposits - totalWithdrawals
  transactions: PartnerTransaction[];
}

export function calculatePartnerSummary(
  partner: Partner,
  allTransactions: PartnerTransaction[]
): PartnerSummary {
  const transactions = allTransactions
    .filter((t) => t.partnerId === partner.id)
    .sort((a, b) => b.date.localeCompare(a.date));

  let totalDeposits = 0;
  let totalWithdrawals = 0;
  for (const t of transactions) {
    if (t.type === 'deposit') totalDeposits += Math.trunc(t.amount);
    else if (t.type === 'withdrawal') totalWithdrawals += Math.trunc(t.amount);
  }

  return {
    partner,
    totalDeposits,
    totalWithdrawals,
    netBalance: totalDeposits - totalWithdrawals,
    transactions,
  };
}

// ==========================================
// Period Range & Analytics Aggregation
// ==========================================

export interface DateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

function addDaysISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getPeriodDateRange(
  period: ReportPeriod,
  referenceDate: string,
  customStart?: string,
  customEnd?: string
): DateRange {
  const ref = isValidISODate(referenceDate) ? referenceDate : getTodayISO();
  if (period === 'daily') {
    return { startDate: ref, endDate: ref };
  }
  if (period === 'weekly') {
    // Rolling window: the 7 days ending on the reference date.
    return { startDate: addDaysISO(ref, -6), endDate: ref };
  }
  if (period === 'calendarWeek') {
    // Calendar week Monday → Sunday containing the reference date.
    const [y, m, d] = ref.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
    const offsetToMonday = (dow + 6) % 7;
    const start = addDaysISO(ref, -offsetToMonday);
    return { startDate: start, endDate: addDaysISO(start, 6) };
  }
  if (period === 'monthly') {
    const [y, m] = ref.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      startDate: `${y}-${String(m).padStart(2, '0')}-01`,
      endDate: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (period === 'yearly') {
    const y = ref.slice(0, 4);
    return { startDate: `${y}-01-01`, endDate: `${y}-12-31` };
  }
  // custom
  const s = customStart && isValidISODate(customStart) ? customStart : ref;
  const e = customEnd && isValidISODate(customEnd) ? customEnd : ref;
  return s <= e ? { startDate: s, endDate: e } : { startDate: e, endDate: s };
}

export function getPreviousEquivalentRange(
  period: ReportPeriod,
  range: DateRange
): DateRange {
  if (period === 'daily') {
    const prev = addDaysISO(range.startDate, -1);
    return { startDate: prev, endDate: prev };
  }
  if (period === 'weekly' || period === 'calendarWeek') {
    return {
      startDate: addDaysISO(range.startDate, -7),
      endDate: addDaysISO(range.endDate, -7),
    };
  }
  if (period === 'monthly') {
    const [y, m] = range.startDate.split('-').map(Number);
    const prevMonth = m === 1 ? 12 : m - 1;
    const prevYear = m === 1 ? y - 1 : y;
    const lastDay = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate();
    return {
      startDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`,
      endDate: `${prevYear}-${String(prevMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (period === 'yearly') {
    const prevYear = Number(range.startDate.slice(0, 4)) - 1;
    return { startDate: `${prevYear}-01-01`, endDate: `${prevYear}-12-31` };
  }
  // custom: shift backward by exact span length in days
  const [sy, sm, sd] = range.startDate.split('-').map(Number);
  const [ey, em, ed] = range.endDate.split('-').map(Number);
  const diffDays =
    Math.round(
      (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / (1000 * 60 * 60 * 24)
    ) + 1;
  return {
    startDate: addDaysISO(range.startDate, -diffDays),
    endDate: addDaysISO(range.startDate, -1),
  };
}

export interface ConsolidatedDayRow {
  date: string;
  dailyRecord: DailyRecord | null;
  cashSales: number;
  expensesTotal: number;
  bankEntries: BankAppEntry[];
  bankByApp: Record<BankAppId, number>;
  bankTotal: number;
  totalSales: number;
}

export interface AnalyticsSummary {
  range: DateRange;
  days: ConsolidatedDayRow[]; // sorted ascending by date for charts
  totalCashSales: number;
  totalBankSales: number;
  totalOverallSales: number;
  totalExpenses: number;
  averageDailySales: number;
  highestDay: { date: string; totalSales: number } | null;
  lowestDay: { date: string; totalSales: number } | null;
  recordedDaysCount: number;
  bankAppTotals: Record<BankAppId, number>;
  monthlySeries: Array<{
    month: string;
    cashSales: number;
    bankSales: number;
    totalSales: number;
    expenses: number;
  }>;
}

export function resolveBankAppList(
  configuredApps?: BankAppMeta[],
  bankEntries: Pick<BankAppEntry, 'appId'>[] = [],
  bankAppTotals?: Record<string, number>
): BankAppMeta[] {
  const base = (configuredApps && configuredApps.length > 0 ? configuredApps : BANK_APPS)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  const seen = new Set(base.map((a) => a.id));
  const extras: BankAppMeta[] = [];
  const palette = ['#6366F1', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316', '#0EA5E9'];
  let extraIdx = 0;

  const ensureId = (appId: string) => {
    if (!appId || seen.has(appId)) return;
    seen.add(appId);
    const defaultMatch = BANK_APPS.find((d) => d.id === appId);
    if (defaultMatch) {
      extras.push({ ...defaultMatch, sortOrder: base.length + extraIdx++ });
    } else {
      extras.push({
        id: appId,
        nameAr: appId,
        nameFr: appId,
        shortName: appId,
        color: palette[extraIdx % palette.length],
        icon: 'credit-card',
        sortOrder: base.length + extraIdx++,
        hidden: true,
        isDefault: false,
      });
    }
  };

  for (const e of bankEntries) {
    ensureId(e.appId);
  }
  if (bankAppTotals) {
    for (const [id, val] of Object.entries(bankAppTotals)) {
      if (val > 0) ensureId(id);
    }
  }

  return [...base, ...extras];
}

export function buildConsolidatedDays(
  dailyRecords: DailyRecord[],
  bankEntries: BankAppEntry[],
  range?: DateRange,
  bankApps?: BankAppMeta[]
): ConsolidatedDayRow[] {
  const recordByDate = new Map<string, DailyRecord>();
  for (const r of dailyRecords) {
    if (range && (r.date < range.startDate || r.date > range.endDate)) continue;
    // Deduplicate by date defensively
    recordByDate.set(r.date, r);
  }

  const bankByDate = new Map<string, BankAppEntry[]>();
  for (const b of bankEntries) {
    if (range && (b.date < range.startDate || b.date > range.endDate)) continue;
    const arr = bankByDate.get(b.date) || [];
    // Prevent duplicate (date, appId) counting
    if (!arr.some((x) => x.appId === b.appId)) {
      arr.push(b);
    }
    bankByDate.set(b.date, arr);
  }

  const allDates = new Set<string>([
    ...Array.from(recordByDate.keys()),
    ...Array.from(bankByDate.keys()),
  ]);

  const knownApps = bankApps && bankApps.length > 0 ? bankApps : BANK_APPS;

  const rows: ConsolidatedDayRow[] = [];
  for (const date of Array.from(allDates).sort((a, b) => a.localeCompare(b))) {
    const rec = recordByDate.get(date) ?? null;
    const entries = bankByDate.get(date) ?? [];
    const bankByApp: Record<BankAppId, number> = {};
    for (const app of knownApps) {
      bankByApp[app.id] = 0;
    }
    let bankTotal = 0;
    for (const e of entries) {
      const amt = Math.trunc(e.amount);
      bankByApp[e.appId] = (bankByApp[e.appId] || 0) + amt;
      bankTotal += amt;
    }
    const cashSales = rec ? Math.trunc(rec.cashSalesResult) : 0;
    const expensesTotal = rec ? Math.trunc(rec.totalExpenses) : 0;
    const totalSales = calculateTotalDailySales(cashSales, bankTotal);

    rows.push({
      date,
      dailyRecord: rec,
      cashSales,
      expensesTotal,
      bankEntries: entries,
      bankByApp,
      bankTotal,
      totalSales,
    });
  }

  return rows;
}

export function computeAnalyticsSummary(
  dailyRecords: DailyRecord[],
  bankEntries: BankAppEntry[],
  range: DateRange,
  bankApps?: BankAppMeta[]
): AnalyticsSummary {
  const days = buildConsolidatedDays(dailyRecords, bankEntries, range, bankApps);

  let totalCashSales = 0;
  let totalBankSales = 0;
  let totalOverallSales = 0;
  let totalExpenses = 0;

  const knownApps = bankApps && bankApps.length > 0 ? bankApps : BANK_APPS;
  const bankAppTotals: Record<BankAppId, number> = {};
  for (const app of knownApps) {
    bankAppTotals[app.id] = 0;
  }

  let highestDay: { date: string; totalSales: number } | null = null;
  let lowestDay: { date: string; totalSales: number } | null = null;

  const monthlyMap = new Map<
    string,
    { month: string; cashSales: number; bankSales: number; totalSales: number; expenses: number }
  >();

  for (const row of days) {
    totalCashSales += row.cashSales;
    totalBankSales += row.bankTotal;
    totalOverallSales += row.totalSales;
    totalExpenses += row.expensesTotal;

    for (const [appId, amt] of Object.entries(row.bankByApp)) {
      bankAppTotals[appId] = (bankAppTotals[appId] || 0) + (amt || 0);
    }

    if (!highestDay || row.totalSales > highestDay.totalSales) {
      highestDay = { date: row.date, totalSales: row.totalSales };
    }
    if (!lowestDay || row.totalSales < lowestDay.totalSales) {
      lowestDay = { date: row.date, totalSales: row.totalSales };
    }

    const monthKey = row.date.slice(0, 7);
    const existingMonth = monthlyMap.get(monthKey) || {
      month: monthKey,
      cashSales: 0,
      bankSales: 0,
      totalSales: 0,
      expenses: 0,
    };
    existingMonth.cashSales += row.cashSales;
    existingMonth.bankSales += row.bankTotal;
    existingMonth.totalSales += row.totalSales;
    existingMonth.expenses += row.expensesTotal;
    monthlyMap.set(monthKey, existingMonth);
  }

  const recordedDaysCount = days.length;
  const averageDailySales =
    recordedDaysCount > 0 ? Math.round(totalOverallSales / recordedDaysCount) : 0;

  const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month)
  );

  return {
    range,
    days,
    totalCashSales,
    totalBankSales,
    totalOverallSales,
    totalExpenses,
    averageDailySales,
    highestDay,
    lowestDay,
    recordedDaysCount,
    bankAppTotals,
    monthlySeries,
  };
}

export interface PeriodComparisonMetric {
  key: 'cashSales' | 'bankSales' | 'totalSales' | 'expenses';
  current: number;
  previous: number;
  diff: number;
  percentChange: number | null; // null when previous === 0
}

export interface PeriodComparisonResult {
  metrics: PeriodComparisonMetric[];
  currentDaysCount: number;
  previousDaysCount: number;
  daysCountMismatch: boolean;
}

function calcMetric(
  key: PeriodComparisonMetric['key'],
  current: number,
  previous: number
): PeriodComparisonMetric {
  const c = Math.trunc(current);
  const p = Math.trunc(previous);
  const diff = c - p;
  const percentChange = p === 0 ? null : Math.round((diff / Math.abs(p)) * 1000) / 10;
  return { key, current: c, previous: p, diff, percentChange };
}

export function computePeriodComparison(
  currentSummary: AnalyticsSummary,
  previousSummary: AnalyticsSummary
): PeriodComparisonResult {
  return {
    metrics: [
      calcMetric('cashSales', currentSummary.totalCashSales, previousSummary.totalCashSales),
      calcMetric('bankSales', currentSummary.totalBankSales, previousSummary.totalBankSales),
      calcMetric('totalSales', currentSummary.totalOverallSales, previousSummary.totalOverallSales),
      calcMetric('expenses', currentSummary.totalExpenses, previousSummary.totalExpenses),
    ],
    currentDaysCount: currentSummary.recordedDaysCount,
    previousDaysCount: previousSummary.recordedDaysCount,
    daysCountMismatch: currentSummary.recordedDaysCount !== previousSummary.recordedDaysCount,
  };
}
