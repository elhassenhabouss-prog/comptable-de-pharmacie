import { BankAppEntry, BankAppMeta, DailyRecord, Lang } from '../types/accounting';
import { AnalyticsSummary, DateRange, resolveBankAppList } from './accounting';
import {
  aggregateBankEntriesByApp,
  filterDisplayableApps,
  getBankAppLabel,
  hiddenAppSuffix,
  shareOfTotal,
} from './bankApps';

/**
 * Report models shared by PDF and Excel so that both always show exactly the
 * same figures as the database. Cash and banking stay separate columns; the
 * total is cash + net bank sales only.
 */

export interface PeriodReportRow {
  date: string;
  /** false when the day only has banking entries (no cash record): cash/expenses are shown as "—". */
  hasCashRecord: boolean;
  cashSales: number;
  bankTotal: number;
  expenses: number;
  totalSales: number;
}

export interface PeriodReportTotals {
  cashSales: number;
  bankTotal: number;
  expenses: number;
  totalSales: number;
  recordedDays: number;
  cashDays: number;
}

export function buildPeriodReportRows(summary: AnalyticsSummary): {
  rows: PeriodReportRow[];
  totals: PeriodReportTotals;
} {
  const rows: PeriodReportRow[] = summary.days.map((d) => ({
    date: d.date,
    hasCashRecord: !!d.dailyRecord,
    cashSales: d.cashSales,
    bankTotal: d.bankTotal,
    expenses: d.expensesTotal,
    totalSales: d.totalSales,
  }));
  const totals: PeriodReportTotals = {
    cashSales: 0,
    bankTotal: 0,
    expenses: 0,
    totalSales: 0,
    recordedDays: rows.length,
    cashDays: 0,
  };
  for (const r of rows) {
    totals.cashSales += r.cashSales;
    totals.bankTotal += r.bankTotal;
    totals.expenses += r.expenses;
    totals.totalSales += r.totalSales;
    if (r.hasCashRecord) totals.cashDays += 1;
  }
  return { rows, totals };
}

export interface BankingAppSummaryRow {
  appId: string;
  label: string;
  hidden: boolean;
  count: number;
  amount: number;
  share: number;
}

export interface BankingReportModel {
  entries: BankAppEntry[]; // newest first, within range
  apps: BankingAppSummaryRow[];
  total: number;
  activeDays: number;
  averagePerActiveDay: number;
  topApp: BankingAppSummaryRow | null;
}

export function buildBankingReportModel(
  bankEntries: BankAppEntry[],
  range: DateRange,
  bankApps: BankAppMeta[] | undefined,
  lang: Lang
): BankingReportModel {
  const entries = bankEntries
    .filter((b) => b.date >= range.startDate && b.date <= range.endDate)
    .sort((a, b) => b.date.localeCompare(a.date) || a.appId.localeCompare(b.appId));
  const { byApp, total } = aggregateBankEntriesByApp(entries);
  const resolved = resolveBankAppList(bankApps, entries);
  const apps = filterDisplayableApps(resolved, (id) => byApp.get(id)?.amount ?? 0).map((app) => {
    const stat = byApp.get(app.id) ?? { amount: 0, count: 0 };
    return {
      appId: app.id,
      label: getBankAppLabel(app, lang, hiddenAppSuffix(lang)),
      hidden: !!app.hidden,
      count: stat.count,
      amount: stat.amount,
      share: shareOfTotal(stat.amount, total),
    };
  });
  const activeDays = new Set(entries.map((e) => e.date)).size;
  let topApp: BankingAppSummaryRow | null = null;
  for (const a of apps) {
    if (a.amount > 0 && (!topApp || a.amount > topApp.amount)) topApp = a;
  }
  return {
    entries,
    apps,
    total,
    activeDays,
    averagePerActiveDay: activeDays > 0 ? Math.round(total / activeDays) : 0,
    topApp,
  };
}

export function bankLabelMap(apps: BankAppMeta[], lang: Lang): Map<string, string> {
  return new Map(apps.map((a) => [a.id, getBankAppLabel(a, lang, hiddenAppSuffix(lang))]));
}

/** Daily report model (one date). */
export interface DailyReportModel {
  date: string;
  record: DailyRecord | null;
  yesterday: number;
  current: number;
  expenses: number;
  cashSales: number;
  bankRows: Array<{ appId: string; label: string; amount: number }>;
  bankTotal: number;
  grandTotal: number;
}

export function buildDailyReportModel(
  date: string,
  record: DailyRecord | null,
  bankEntriesForDate: BankAppEntry[],
  bankApps: BankAppMeta[] | undefined,
  lang: Lang
): DailyReportModel {
  const entries = bankEntriesForDate.filter((b) => b.date === date);
  const { byApp, total } = aggregateBankEntriesByApp(entries);
  const resolved = resolveBankAppList(bankApps, entries);
  const bankRows = filterDisplayableApps(resolved, (id) => byApp.get(id)?.amount ?? 0).map((app) => ({
    appId: app.id,
    label: getBankAppLabel(app, lang, hiddenAppSuffix(lang)),
    amount: byApp.get(app.id)?.amount ?? 0,
  }));
  const cashSales = record ? Math.trunc(record.cashSalesResult) : 0;
  return {
    date,
    record,
    yesterday: record?.yesterdayBalance ?? 0,
    current: record?.currentBalance ?? 0,
    expenses: record?.totalExpenses ?? 0,
    cashSales,
    bankRows,
    bankTotal: total,
    grandTotal: cashSales + total,
  };
}
