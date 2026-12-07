import { IDBFactory } from 'fake-indexeddb';
import { resetDbConnectionForTest } from '../db/indexedDb';
import { BankAppEntry, DailyRecord, ExpenseItem } from '../types/accounting';
import { calculateCashSales, calculateTotalExpenses } from '../utils/accounting';

/** Gives every test a brand-new, empty in-memory IndexedDB (never touches real data). */
export function freshDb(): IDBFactory {
  const factory = new IDBFactory();
  resetDbConnectionForTest(factory);
  return factory;
}

let seq = 0;
export function makeDay(
  date: string,
  yesterdayBalance: number,
  currentBalance: number,
  expenses: Array<number | ExpenseItem> = []
): DailyRecord {
  const items: ExpenseItem[] = expenses.map((e, i) =>
    typeof e === 'number' ? { id: `exp-${date}-${i}`, title: `مصروف ${i + 1}`, amount: e } : e
  );
  const totalExpenses = calculateTotalExpenses(items);
  seq += 1;
  return {
    id: `day-${date}-${seq}`,
    date,
    yesterdayBalance,
    currentBalance,
    expenses: items,
    totalExpenses,
    cashSalesResult: calculateCashSales(yesterdayBalance, currentBalance, totalExpenses),
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

export function makeBank(date: string, appId: string, amount: number): BankAppEntry {
  seq += 1;
  return {
    id: `bank-${date}-${appId}-${seq}`,
    date,
    appId,
    amount,
    note: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

/** ISO dates for every day of a year (365/366). */
export function allDaysOfYear(year: number): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(year, 0, 1));
  while (d.getUTCFullYear() === year) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
