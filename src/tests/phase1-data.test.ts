import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  deleteDailyRecord,
  deleteEmployeeAndPayments,
  loadDatasetParts,
  loadFullDataset,
  normalizeDbError,
  openDatabase,
  saveBankAppEntry,
  saveDailyRecord,
  saveDailyRecordsAtomic,
  saveEmployee,
  saveEmployeePayment,
  saveAppSettings,
  resetDbConnectionForTest,
} from '../db/indexedDb';
import {
  buildConsolidatedDays,
  calculateBankAppsTotal,
  calculateCashSales,
  calculateTotalDailySales,
  calculateTotalExpenses,
  parseSafeInteger,
} from '../utils/accounting';
import {
  applyNextDayAdjustment,
  checkOpeningBalance,
  findContinuityIssues,
  proposeNextDayAdjustment,
  suggestYesterdayBalance,
} from '../utils/cashContinuity';
import { evaluateLowSpace, readStorageStatus, requestPersistentStorage } from '../utils/storageStatus';
import {
  clearDraft,
  hasUnsavedChanges,
  loadDraft,
  resetUnsavedForTest,
  saveDraft,
  setUnsaved,
  subscribeUnsaved,
} from '../utils/unsavedGuard';
import { freshDb, makeBank, makeDay } from './helpers';

beforeEach(() => {
  freshDb();
  resetUnsavedForTest();
});

describe('Phase 1 · Reference accounting test (cash equation & bank separation)', () => {
  it('150,000 + 25,000 − 100,000 = 75,000 cash; + 20,000 bank = 95,000 total', async () => {
    const day = makeDay('2026-11-10', 100_000, 150_000, [25_000]);
    expect(day.totalExpenses).toBe(25_000);
    expect(calculateCashSales(100_000, 150_000, 25_000)).toBe(75_000);

    const saved = await saveDailyRecord(day);
    expect(saved.cashSalesResult).toBe(75_000);
    await saveBankAppEntry(makeBank('2026-11-10', 'bankily', 20_000));

    const ds = await loadFullDataset();
    const [row] = buildConsolidatedDays(ds.dailyRecords, ds.bankAppEntries, undefined, ds.bankApps);
    expect(row.cashSales).toBe(75_000);
    expect(row.bankTotal).toBe(20_000);
    expect(row.totalSales).toBe(95_000);
  });

  it('changing bank sales never changes the cash sales result', async () => {
    const day = makeDay('2026-11-10', 100_000, 150_000, [25_000]);
    await saveDailyRecord(day);
    const bank = makeBank('2026-11-10', 'bankily', 20_000);
    await saveBankAppEntry(bank);
    await saveBankAppEntry({ ...bank, amount: 999_999 });
    await saveBankAppEntry(makeBank('2026-11-10', 'masrvi', 5_000));

    const ds = await loadFullDataset();
    expect(ds.dailyRecords[0].cashSalesResult).toBe(75_000);
    const [row] = buildConsolidatedDays(ds.dailyRecords, ds.bankAppEntries, undefined, ds.bankApps);
    expect(row.cashSales).toBe(75_000);
    expect(row.bankTotal).toBe(1_004_999);
    expect(row.totalSales).toBe(75_000 + 1_004_999);
    expect(calculateTotalDailySales(75_000, calculateBankAppsTotal([{ amount: 20_000 }]))).toBe(95_000);
  });
});

describe('Phase 1 · Save / edit / delete & duplicate protection (IndexedDB)', () => {
  it('saves, edits (recomputes equation in DB layer) and deletes a day', async () => {
    const day = makeDay('2026-11-01', 1000, 5000, [500]);
    // Tamper with the client-side result: DB layer must recompute.
    await saveDailyRecord({ ...day, cashSalesResult: 123, totalExpenses: 1 });
    let ds = await loadFullDataset();
    expect(ds.dailyRecords[0].totalExpenses).toBe(500);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(4500);

    await saveDailyRecord({ ...day, currentBalance: 6000 });
    ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(5500);

    await deleteDailyRecord(day.id);
    ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(0);
  });

  it('rejects a second record for the same date (index-checked, atomic)', async () => {
    await saveDailyRecord(makeDay('2026-11-02', 0, 100));
    await expect(saveDailyRecord(makeDay('2026-11-02', 0, 200))).rejects.toThrow('DUPLICATE_DAILY_DATE');
    const ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].currentBalance).toBe(100);
  });

  it('rejects duplicate (date, app) bank entries', async () => {
    await saveBankAppEntry(makeBank('2026-11-02', 'bankily', 10));
    await expect(saveBankAppEntry(makeBank('2026-11-02', 'bankily', 20))).rejects.toThrow('DUPLICATE_BANK_ENTRY');
    await saveBankAppEntry(makeBank('2026-11-02', 'sedad', 20)); // other app is fine
    const ds = await loadFullDataset();
    expect(ds.bankAppEntries).toHaveLength(2);
  });

  it('saves expenses together with the day', async () => {
    const day = makeDay('2026-11-03', 10_000, 12_000, [1500, 2500, 1000]);
    await saveDailyRecord(day);
    const ds = await loadFullDataset();
    expect(ds.dailyRecords[0].expenses.map((e) => e.amount)).toEqual([1500, 2500, 1000]);
    expect(ds.dailyRecords[0].totalExpenses).toBe(5000);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(7000);
  });

  it('partial reload returns only requested stores', async () => {
    await saveDailyRecord(makeDay('2026-11-03', 0, 10));
    const parts = await loadDatasetParts(['dailyRecords']);
    expect(parts.dailyRecords).toHaveLength(1);
    expect(parts.bankAppEntries).toBeUndefined();
    expect(parts.settings).toBeUndefined();
  });

  it('deletes an employee and ALL their payments in one transaction', async () => {
    const emp = { id: 'e1', name: 'A', monthlySalary: 10_000, createdAt: 'x', updatedAt: 'x' };
    await saveEmployee(emp);
    await saveEmployee({ ...emp, id: 'e2', name: 'B' });
    for (let i = 0; i < 3; i += 1) {
      await saveEmployeePayment({ id: `p${i}`, employeeId: 'e1', month: '2026-11', amount: 1000, date: '2026-11-05', createdAt: 'x' });
    }
    await saveEmployeePayment({ id: 'q', employeeId: 'e2', month: '2026-11', amount: 1000, date: '2026-11-05', createdAt: 'x' });
    await deleteEmployeeAndPayments('e1');
    const ds = await loadFullDataset();
    expect(ds.employees.map((e) => e.id)).toEqual(['e2']);
    expect(ds.employeePayments.map((p) => p.id)).toEqual(['q']);
  });
});

describe('Phase 1 · Financial input validation', () => {
  it('UI parser rejects decimals, negatives, text and overflow', () => {
    expect(parseSafeInteger('12.5')).toEqual({ ok: false, error: 'decimal' });
    expect(parseSafeInteger('-5')).toEqual({ ok: false, error: 'negative' });
    expect(parseSafeInteger('abc')).toEqual({ ok: false, error: 'invalid' });
    expect(parseSafeInteger('99999999999999999999')).toEqual({ ok: false, error: 'overflow' });
    expect(parseSafeInteger('150,000')).toEqual({ ok: true, value: 150000 });
  });

  it('DB layer refuses invalid amounts/dates even if the UI is bypassed', async () => {
    await expect(saveDailyRecord({ ...makeDay('2026-11-04', 0, 10), currentBalance: 10.5 })).rejects.toThrow('INVALID_AMOUNT');
    await expect(saveDailyRecord({ ...makeDay('2026-11-04', 0, 10), yesterdayBalance: -1 })).rejects.toThrow('INVALID_AMOUNT');
    await expect(saveDailyRecord({ ...makeDay('2026-11-04', 0, 10), date: '2026-02-30' })).rejects.toThrow('INVALID_DATE');
    await expect(
      saveDailyRecord(makeDay('2026-11-04', 0, 10, [{ id: 'x', title: 't', amount: Number.NaN }]))
    ).rejects.toThrow('INVALID_AMOUNT');
    await expect(saveBankAppEntry({ ...makeBank('2026-11-04', 'bankily', 1), amount: -3 })).rejects.toThrow('INVALID_AMOUNT');
    const ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(0);
    expect(ds.bankAppEntries).toHaveLength(0);
  });
});

describe('Phase 1 · Cash-box continuity between days', () => {
  const records = [
    makeDay('2026-11-01', 0, 10_000),
    makeDay('2026-11-02', 10_000, 12_000),
    makeDay('2026-11-04', 11_000, 15_000), // breaks chain: expected 12,000
  ];

  it('suggests yesterday balance from the latest earlier record (gaps allowed)', () => {
    expect(suggestYesterdayBalance(records, '2026-11-03')).toBe(12_000);
    expect(suggestYesterdayBalance(records, '2026-11-01')).toBeNull();
  });

  it('detects opening balance mismatches without modifying data', () => {
    const issues = findContinuityIssues(records);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ date: '2026-11-04', expectedYesterday: 12_000, actualYesterday: 11_000, difference: -1000 });
    expect(checkOpeningBalance(records, '2026-11-03', 12_000)).toBeNull();
    expect(checkOpeningBalance(records, '2026-11-03', 9_000)?.difference).toBe(-3000);
  });

  it('proposes (never applies) a next-day adjustment after editing an old day', async () => {
    for (const r of records.slice(0, 2)) await saveDailyRecord(r);
    const next = makeDay('2026-11-03', 12_000, 20_000);
    await saveDailyRecord(next);

    // Edit 2026-11-02 closing balance: 12,000 -> 13,000
    await saveDailyRecord({ ...records[1], currentBalance: 13_000 });
    let ds = await loadFullDataset();
    const proposal = proposeNextDayAdjustment(ds.dailyRecords, { date: '2026-11-02', currentBalance: 13_000 });
    expect(proposal).not.toBeNull();
    expect(proposal!.oldOpening).toBe(12_000);
    expect(proposal!.newOpening).toBe(13_000);
    expect(proposal!.oldCashSales).toBe(8_000);
    expect(proposal!.newCashSales).toBe(7_000);
    // Not applied automatically:
    expect(ds.dailyRecords.find((r) => r.date === '2026-11-03')!.yesterdayBalance).toBe(12_000);

    // Applied only after approval:
    await saveDailyRecordsAtomic([applyNextDayAdjustment(proposal!)]);
    ds = await loadFullDataset();
    const fixed = ds.dailyRecords.find((r) => r.date === '2026-11-03')!;
    expect(fixed.yesterdayBalance).toBe(13_000);
    expect(fixed.cashSalesResult).toBe(7_000);
    expect(findContinuityIssues(ds.dailyRecords)).toHaveLength(0);
  });
});

describe('Phase 1 · Storage durability & failure handling', () => {
  it('reports the real persist() result and never claims protection on denial', async () => {
    expect(await requestPersistentStorage(null)).toBe('unsupported');
    expect(await requestPersistentStorage({ persisted: async () => false, persist: async () => false })).toBe('denied');
    expect(await requestPersistentStorage({ persisted: async () => false, persist: async () => true })).toBe('granted');
    expect(await requestPersistentStorage({ persist: async () => { throw new Error('x'); } })).toBe('unknown');
  });

  it('flags low free space from the storage estimate', async () => {
    expect(evaluateLowSpace(95, 100)).toBe(true);
    expect(evaluateLowSpace(10 * 1024 ** 2, 10 * 1024 ** 3)).toBe(false);
    const status = await readStorageStatus({
      persisted: async () => true,
      estimate: async () => ({ usage: 980 * 1024 ** 2, quota: 1000 * 1024 ** 2 }),
    });
    expect(status.persistence).toBe('granted');
    expect(status.lowSpace).toBe(true);
  });

  it('maps quota & constraint failures to clear error codes', () => {
    expect(normalizeDbError({ name: 'QuotaExceededError' }).message).toBe('STORAGE_FULL');
    expect(normalizeDbError({ name: 'ConstraintError' }, 'DUPLICATE_DAILY_DATE').message).toBe('DUPLICATE_DAILY_DATE');
  });

  it('a failed atomic multi-record write leaves NO partial data', async () => {
    await saveDailyRecord(makeDay('2026-11-10', 0, 10));
    const ok = makeDay('2026-11-11', 10, 20);
    const clash = makeDay('2026-11-10', 0, 999); // same date, different id → unique index violation
    await expect(saveDailyRecordsAtomic([ok, clash])).rejects.toThrow();
    const ds = await loadFullDataset();
    expect(ds.dailyRecords.map((r) => r.date)).toEqual(['2026-11-10']);
    expect(ds.dailyRecords[0].currentBalance).toBe(10);
  });

  it('reports INDEXEDDB_UNAVAILABLE when no IndexedDB exists', async () => {
    const g = globalThis as { indexedDB?: IDBFactory };
    const saved = g.indexedDB;
    resetDbConnectionForTest();
    g.indexedDB = undefined;
    try {
      await expect(openDatabase()).rejects.toThrow('INDEXEDDB_UNAVAILABLE');
    } finally {
      g.indexedDB = saved;
      freshDb();
    }
  });

  it('data survives closing and reopening the database (app restart)', async () => {
    const factory = freshDb();
    await saveDailyRecord(makeDay('2026-11-12', 100, 300, [50]));
    await saveAppSettings({ language: 'fr', theme: 'dark' });
    const db = await openDatabase();
    db.close();
    resetDbConnectionForTest(factory); // same underlying storage, new connection
    const ds = await loadFullDataset();
    expect(ds.dailyRecords).toHaveLength(1);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(250);
    expect(ds.settings.language).toBe('fr');
    expect(ds.settings.theme).toBe('dark');
  });
});

describe('Phase 1 · Unsaved input protection (language/theme/navigation/update)', () => {
  it('drafts survive a screen unmount and are cleared after save', () => {
    const draft = { date: '2026-11-15', yesterdayStr: '100', currentStr: '250', expTitle: 'كهرباء', expAmountStr: '50' };
    saveDraft('daily', draft);
    expect(loadDraft('daily')).toEqual(draft);
    clearDraft('daily');
    expect(loadDraft('daily')).toBeNull();
  });

  it('dirty registry notifies listeners (used to postpone app updates)', () => {
    const events: boolean[] = [];
    const unsub = subscribeUnsaved((d) => events.push(d));
    setUnsaved('daily', true);
    setUnsaved('bank', true);
    expect(hasUnsavedChanges()).toBe(true);
    setUnsaved('daily', false);
    expect(hasUnsavedChanges()).toBe(true);
    setUnsaved('bank', false);
    expect(hasUnsavedChanges()).toBe(false);
    expect(events).toEqual([true, false]);
    unsub();
  });

  it('expense totals stay integer-exact', () => {
    expect(calculateTotalExpenses([{ amount: 1 }, { amount: 2 }, { amount: 3 }])).toBe(6);
  });
});
