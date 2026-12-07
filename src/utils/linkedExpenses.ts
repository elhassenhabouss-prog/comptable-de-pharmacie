import {
  DailyRecord,
  Employee,
  EmployeePayment,
  ExpenseItem,
  Partner,
  PartnerTransaction,
} from '../types/accounting';
import { calculateCashSales, calculateTotalExpenses } from './accounting';

/**
 * Cash-paid salaries and partner withdrawals as DAILY EXPENSES — without double counting.
 *
 * Money taken out of the cash drawer lowers "الموجود الآن"; recording it as an
 * expense of that day keeps the approved equation correct:
 *     cashSales = currentBalance + totalExpenses − yesterdayBalance
 *
 * Rules that guarantee each amount is counted exactly once:
 *  1. Only payments explicitly marked `paidFromCash` (and only partner WITHDRAWALS) are linked.
 *  2. Linked lines are DERIVED data: on every save they are removed and regenerated
 *     from their sources with a deterministic id (`link:<kind>:<sourceId>`).
 *  3. Manual input can never create, edit or duplicate a linked line.
 *  4. Deleting/changing the payment removes/updates its line automatically.
 *  5. When no cash record exists yet for that date, the line is added as soon
 *     as the day is recorded (never lost, never added twice).
 */

export const LINK_ID_PREFIX = 'link:';

export function linkedExpenseId(kind: 'employeePayment' | 'partnerWithdrawal', sourceId: string): string {
  return `${LINK_ID_PREFIX}${kind}:${sourceId}`;
}

export function isLinkedExpense(e: Pick<ExpenseItem, 'id' | 'linkedSource'>): boolean {
  return !!e.linkedSource || e.id.startsWith(LINK_ID_PREFIX);
}

export function manualExpensesOnly(expenses: ExpenseItem[]): ExpenseItem[] {
  return expenses.filter((e) => !isLinkedExpense(e));
}

export interface LinkSources {
  employeePayments: EmployeePayment[];
  partnerTransactions: PartnerTransaction[];
  employees: Employee[];
  partners: Partner[];
}

/** Linked expense lines that belong to `date` (sorted, deterministic). */
export function buildLinkedExpensesForDate(date: string, sources: LinkSources): ExpenseItem[] {
  const empName = new Map(sources.employees.map((e) => [e.id, e.name]));
  const partnerName = new Map(sources.partners.map((p) => [p.id, p.name]));
  const lines: ExpenseItem[] = [];
  for (const p of sources.employeePayments) {
    if (!p.paidFromCash || p.date !== date) continue;
    lines.push({
      id: linkedExpenseId('employeePayment', p.id),
      // MM/YYYY keeps its order inside RTL text (YYYY-MM would be visually reversed).
      title: `راتب: ${empName.get(p.employeeId) ?? '—'} (${p.month.slice(5, 7)}/${p.month.slice(0, 4)})`,
      amount: Math.trunc(p.amount),
      linkedSource: { kind: 'employeePayment', id: p.id },
    });
  }
  for (const t of sources.partnerTransactions) {
    if (!t.paidFromCash || t.type !== 'withdrawal' || t.date !== date) continue;
    lines.push({
      id: linkedExpenseId('partnerWithdrawal', t.id),
      title: `مسحوبات الشريك: ${partnerName.get(t.partnerId) ?? '—'}`,
      amount: Math.trunc(t.amount),
      linkedSource: { kind: 'partnerWithdrawal', id: t.id },
    });
  }
  return lines.sort((a, b) => a.id.localeCompare(b.id));
}

/** Manual lines + freshly generated linked lines, with totals recomputed. */
export function reconcileDailyRecord(record: DailyRecord, sources: LinkSources): DailyRecord {
  const expenses = [...manualExpensesOnly(record.expenses), ...buildLinkedExpensesForDate(record.date, sources)];
  const totalExpenses = calculateTotalExpenses(expenses);
  return {
    ...record,
    expenses,
    totalExpenses,
    cashSalesResult: calculateCashSales(record.yesterdayBalance, record.currentBalance, totalExpenses),
  };
}

export function linkedLinesSignature(record: DailyRecord): string {
  return JSON.stringify(
    record.expenses.filter(isLinkedExpense).map((e) => [e.id, e.amount, e.title])
  );
}

/** True when reconciliation would change the stored record. */
export function needsReconcile(record: DailyRecord, sources: LinkSources): boolean {
  return linkedLinesSignature(record) !== linkedLinesSignature(reconcileDailyRecord(record, sources));
}

/** Cash-paid items whose day has no cash record yet (shown as "pending"). */
export function pendingLinkedDates(dailyRecords: DailyRecord[], sources: LinkSources): string[] {
  const recorded = new Set(dailyRecords.map((r) => r.date));
  const dates = new Set<string>();
  for (const p of sources.employeePayments) if (p.paidFromCash && !recorded.has(p.date)) dates.add(p.date);
  for (const t of sources.partnerTransactions) {
    if (t.paidFromCash && t.type === 'withdrawal' && !recorded.has(t.date)) dates.add(t.date);
  }
  return Array.from(dates).sort();
}
