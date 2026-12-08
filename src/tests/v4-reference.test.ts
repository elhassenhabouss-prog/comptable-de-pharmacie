/**
 * v4 reference tests — lock the accounting engine before/after the redesign.
 * They use isolated in-memory IndexedDB (fake-indexeddb), never real data.
 */
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createBackupPayload,
  deleteDailyRecord,
  loadFullDataset,
  resetDbConnectionForTest,
  restoreBackupAtomic,
  saveBankAppEntry,
  saveDailyRecord,
  validateAndPreviewBackup,
} from '../db/indexedDb';
import {
  buildConsolidatedDays,
  calculateCashSales,
  calculateTotalDailySales,
  computeAnalyticsSummary,
} from '../utils/accounting';
import { freshDb, makeBank, makeDay } from './helpers';

let factory: ReturnType<typeof freshDb>;
beforeEach(() => {
  factory = freshDb();
});

describe('Mandatory accounting example (brief §13)', () => {
  it('yesterday 100,000 / now 150,000 / expenses 20,000 → cash result 70,000', () => {
    expect(calculateCashSales(100_000, 150_000, 20_000)).toBe(70_000);
  });

  it('bank apps (35,000) never change the cash result; only the day total', () => {
    const cash = calculateCashSales(100_000, 150_000, 20_000);
    expect(cash).toBe(70_000);
    expect(calculateTotalDailySales(cash, 35_000)).toBe(105_000);
    for (const bank of [0, 35_000, 999_999]) {
      const rows = buildConsolidatedDays(
        [makeDay('2026-12-01', 100_000, 150_000, [20_000])],
        bank ? [makeBank('2026-12-01', 'bankily', bank)] : []
      );
      expect(rows[0].cashSales).toBe(70_000);
      expect(rows[0].bankTotal).toBe(bank);
      expect(rows[0].totalSales).toBe(70_000 + bank);
    }
  });
});

describe('Persistence lifecycle', () => {
  it('saves a day, survives closing/reopening the database, edits and deletes it', async () => {
    const day = makeDay('2026-12-02', 100_000, 150_000, [20_000]);
    await saveDailyRecord(day);

    // "Close the app": drop the connection, reopen the same underlying store.
    resetDbConnectionForTest(factory);
    let ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(70_000);

    // Edit: new current balance → 80,000 result, same id (no duplicate).
    const edited = makeDay('2026-12-02', 100_000, 160_000, [20_000]);
    await saveDailyRecord({ ...edited, id: day.id, createdAt: day.createdAt });
    ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(80_000);

    await deleteDailyRecord(day.id);
    ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(0);
  });
});

describe('Backup export → import round trip', () => {
  it('re-imports into an empty database with identical records and totals', async () => {
    await saveDailyRecord(makeDay('2026-12-03', 100_000, 150_000, [20_000]));
    await saveDailyRecord(makeDay('2026-12-04', 150_000, 210_000, [5_000, 2_500]));
    await saveBankAppEntry(makeBank('2026-12-03', 'bankily', 35_000));
    await saveBankAppEntry(makeBank('2026-12-04', 'masrvi', 12_000));
    const before = await loadFullDataset();
    const text = JSON.stringify(createBackupPayload(before));

    freshDb(); // brand-new empty device
    const empty = await loadFullDataset();
    expect(empty.dailyRecords).toHaveLength(0);
    const preview = validateAndPreviewBackup(text, empty);
    expect(preview.valid).toBe(true);
    await restoreBackupAtomic(preview.payload!, 'replace', { sourceFormat: preview.sourceFormat });

    const after = await loadFullDataset();
    const key = (r: { date: string; cashSalesResult: number }) => `${r.date}:${r.cashSalesResult}`;
    expect(after.dailyRecords.map(key).sort()).toEqual(before.dailyRecords.map(key).sort());
    expect(after.bankAppEntries.map((b) => `${b.date}:${b.appId}:${b.amount}`).sort()).toEqual(
      before.bankAppEntries.map((b) => `${b.date}:${b.appId}:${b.amount}`).sort()
    );
  });
});

describe('Reports match stored records', () => {
  it('period summary equals the sum of the saved days, without duplicates', () => {
    const days = [
      makeDay('2026-12-01', 100_000, 150_000, [20_000]), // 70,000
      makeDay('2026-12-02', 150_000, 190_000, [10_000]), // 50,000
    ];
    const bank = [
      makeBank('2026-12-01', 'bankily', 35_000),
      makeBank('2026-12-01', 'bankily', 35_000), // duplicate (date, app) must count once
      makeBank('2026-12-02', 'sedad', 5_000),
    ];
    const s = computeAnalyticsSummary(days, bank, { startDate: '2026-12-01', endDate: '2026-12-31' });
    expect(s.totalCashSales).toBe(120_000);
    expect(s.totalBankSales).toBe(40_000);
    expect(s.totalOverallSales).toBe(160_000);
    expect(s.totalExpenses).toBe(30_000);
  });
});
