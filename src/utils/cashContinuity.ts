import { DailyRecord } from '../types/accounting';
import { calculateCashSales } from './accounting';

/**
 * Cash-box continuity helpers.
 *
 * The accounting equation itself is never changed here:
 *   cashSales = currentBalance + totalExpenses - yesterdayBalance
 *
 * These helpers only *check* that the opening balance of a day
 * ("الموجود بالأمس") equals the closing balance ("الموجود الآن") of the
 * previous recorded day. They never modify records on their own.
 */

export interface ContinuityIssue {
  /** Day whose opening balance does not match. */
  date: string;
  recordId: string;
  /** Previous recorded day used as reference. */
  previousDate: string;
  /** Closing balance of the previous recorded day (expected opening). */
  expectedYesterday: number;
  /** Opening balance actually stored on `date`. */
  actualYesterday: number;
  difference: number; // actual - expected
}

function sortAsc(records: DailyRecord[]): DailyRecord[] {
  return records.slice().sort((a, b) => a.date.localeCompare(b.date));
}

/** Latest record strictly before `date` (the reference for "yesterday"). */
export function findPreviousRecord(records: DailyRecord[], date: string): DailyRecord | null {
  let best: DailyRecord | null = null;
  for (const r of records) {
    if (r.date < date && (!best || r.date > best.date)) best = r;
  }
  return best;
}

/** Earliest record strictly after `date`. */
export function findNextRecord(records: DailyRecord[], date: string): DailyRecord | null {
  let best: DailyRecord | null = null;
  for (const r of records) {
    if (r.date > date && (!best || r.date < best.date)) best = r;
  }
  return best;
}

/** Suggested opening balance for a new day: previous day's closing balance. */
export function suggestYesterdayBalance(records: DailyRecord[], date: string): number | null {
  const prev = findPreviousRecord(records, date);
  return prev ? Math.trunc(prev.currentBalance) : null;
}

/** Checks a single (possibly unsaved) opening balance against the previous day. */
export function checkOpeningBalance(
  records: DailyRecord[],
  date: string,
  yesterdayBalance: number,
  excludeId?: string
): ContinuityIssue | null {
  const pool = excludeId ? records.filter((r) => r.id !== excludeId) : records;
  const prev = findPreviousRecord(pool, date);
  if (!prev) return null;
  const expected = Math.trunc(prev.currentBalance);
  const actual = Math.trunc(yesterdayBalance);
  if (expected === actual) return null;
  return {
    date,
    recordId: excludeId ?? '',
    previousDate: prev.date,
    expectedYesterday: expected,
    actualYesterday: actual,
    difference: actual - expected,
  };
}

/** Returns every recorded day whose opening balance breaks the chain. */
export function findContinuityIssues(records: DailyRecord[]): ContinuityIssue[] {
  const sorted = sortAsc(records);
  const issues: ContinuityIssue[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const expected = Math.trunc(prev.currentBalance);
    const actual = Math.trunc(cur.yesterdayBalance);
    if (expected !== actual) {
      issues.push({
        date: cur.date,
        recordId: cur.id,
        previousDate: prev.date,
        expectedYesterday: expected,
        actualYesterday: actual,
        difference: actual - expected,
      });
    }
  }
  return issues;
}

export interface NextDayAdjustmentProposal {
  nextRecord: DailyRecord;
  savedDate: string;
  newOpening: number; // = closing balance of the saved day
  oldOpening: number;
  oldCashSales: number;
  newCashSales: number;
}

/**
 * After a day is saved, checks whether the *following* recorded day still
 * opens with the saved closing balance. Returns a proposal (never applied
 * automatically) when they differ.
 */
export function proposeNextDayAdjustment(
  recordsAfterSave: DailyRecord[],
  saved: Pick<DailyRecord, 'date' | 'currentBalance'>
): NextDayAdjustmentProposal | null {
  const next = findNextRecord(recordsAfterSave, saved.date);
  if (!next) return null;
  const newOpening = Math.trunc(saved.currentBalance);
  if (Math.trunc(next.yesterdayBalance) === newOpening) return null;
  return {
    nextRecord: next,
    savedDate: saved.date,
    newOpening,
    oldOpening: Math.trunc(next.yesterdayBalance),
    oldCashSales: Math.trunc(next.cashSalesResult),
    newCashSales: calculateCashSales(newOpening, next.currentBalance, next.totalExpenses),
  };
}

/** Builds the adjusted next-day record (only used after explicit user approval). */
export function applyNextDayAdjustment(
  proposal: NextDayAdjustmentProposal,
  nowIso: string = new Date().toISOString()
): DailyRecord {
  const r = proposal.nextRecord;
  return {
    ...r,
    yesterdayBalance: proposal.newOpening,
    cashSalesResult: calculateCashSales(proposal.newOpening, r.currentBalance, r.totalExpenses),
    updatedAt: nowIso,
  };
}
