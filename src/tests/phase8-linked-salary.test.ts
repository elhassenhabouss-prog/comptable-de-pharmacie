import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createBackupPayload,
  deleteEmployeeAndPayments,
  deleteEmployeePayment,
  deletePartnerTransaction,
  loadFullDataset,
  restoreBackupAtomic,
  saveBankAppEntry,
  saveDailyRecord,
  saveEmployee,
  saveEmployeePayment,
  savePartner,
  savePartnerTransaction,
  validateAndPreviewBackup,
} from '../db/indexedDb';
import { Employee, EmployeePayment, ExpenseItem, PartnerTransaction, SALARY_SINCE_BEGINNING } from '../types/accounting';
import { buildConsolidatedDays, calculateEmployeeMonthSummary } from '../utils/accounting';
import { isLinkedExpense } from '../utils/linkedExpenses';
import { applySalaryChange, removeSalaryEntry, salaryForMonth } from '../utils/salaryHistory';
import { freshDb, makeBank, makeDay } from './helpers';

const emp: Employee = { id: 'emp-1', name: 'أحمد', monthlySalary: 30_000, createdAt: 'x', updatedAt: 'x' };
const pay = (over: Partial<EmployeePayment> = {}): EmployeePayment => ({
  id: 'pay-1',
  employeeId: 'emp-1',
  month: '2026-11',
  amount: 10_000,
  date: '2026-11-10',
  paidFromCash: true,
  createdAt: 'x',
  ...over,
});

async function day(date: string) {
  return (await loadFullDataset()).dailyRecords.find((r) => r.date === date)!;
}
const linked = (r: { expenses: ExpenseItem[] }) => r.expenses.filter(isLinkedExpense);

beforeEach(async () => {
  freshDb();
  await saveEmployee(emp);
  // Reference day: 150,000 + 25,000 − 100,000 = 75,000
  await saveDailyRecord(makeDay('2026-11-10', 100_000, 150_000, [25_000]));
});

describe('Cash-paid salaries become daily expenses exactly once', () => {
  it('adds ONE linked expense line and recomputes cash sales with the approved equation', async () => {
    const r = await saveEmployeePayment(pay());
    expect(r.changedDates).toEqual(['2026-11-10']);
    const d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(linked(d)[0]).toMatchObject({ amount: 10_000, linkedSource: { kind: 'employeePayment', id: 'pay-1' } });
    expect(d.totalExpenses).toBe(35_000);
    expect(d.cashSalesResult).toBe(150_000 + 35_000 - 100_000); // 85,000
  });

  it('payments NOT paid from the cash box are never linked', async () => {
    await saveEmployeePayment(pay({ paidFromCash: false }));
    const d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(0);
    expect(d.cashSalesResult).toBe(75_000);
  });

  it('re-saving the day (even with a forged linked line) never duplicates it', async () => {
    await saveEmployeePayment(pay());
    let d = await day('2026-11-10');
    await saveDailyRecord({ ...d }); // UI sends existing lines back
    await saveDailyRecord({
      ...d,
      expenses: [...d.expenses, { id: 'link:employeePayment:pay-1', title: 'forged', amount: 99_999 }],
    });
    d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(linked(d)[0].amount).toBe(10_000);
    expect(d.totalExpenses).toBe(35_000);
  });

  it('follows edits: amount, date move, unticking, deletion, employee deletion', async () => {
    await saveDailyRecord(makeDay('2026-11-11', 150_000, 160_000));
    await saveEmployeePayment(pay());
    await saveEmployeePayment(pay({ amount: 12_000 }));
    expect(linked(await day('2026-11-10'))[0].amount).toBe(12_000);

    await saveEmployeePayment(pay({ amount: 12_000, date: '2026-11-11' }));
    expect(linked(await day('2026-11-10'))).toHaveLength(0);
    expect(linked(await day('2026-11-11'))).toHaveLength(1);

    await saveEmployeePayment(pay({ amount: 12_000, date: '2026-11-11', paidFromCash: false }));
    expect(linked(await day('2026-11-11'))).toHaveLength(0);

    await saveEmployeePayment(pay({ id: 'pay-2', date: '2026-11-11' }));
    await deleteEmployeePayment('pay-2');
    expect(linked(await day('2026-11-11'))).toHaveLength(0);

    await saveEmployeePayment(pay({ id: 'pay-3' }));
    await deleteEmployeeAndPayments('emp-1');
    const d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(0);
    expect(d.cashSalesResult).toBe(75_000);
  });

  it('when the day is not recorded yet, the line is added once the day is saved', async () => {
    const r = await saveEmployeePayment(pay({ date: '2026-11-20' }));
    expect(r.pendingDates).toContain('2026-11-20');
    await saveDailyRecord(makeDay('2026-11-20', 0, 5_000));
    const d = await day('2026-11-20');
    expect(linked(d)).toHaveLength(1);
    expect(d.cashSalesResult).toBe(15_000);
  });

  it('renaming the employee updates the linked title without duplicating', async () => {
    await saveEmployeePayment(pay());
    await saveEmployee({ ...emp, name: 'أحمد سالم' });
    const l = linked(await day('2026-11-10'));
    expect(l).toHaveLength(1);
    expect(l[0].title).toContain('أحمد سالم');
  });

  it('banking apps stay separate: bank totals never enter cash or expenses', async () => {
    await saveBankAppEntry(makeBank('2026-11-10', 'bankily', 20_000));
    await saveEmployeePayment(pay());
    const ds = await loadFullDataset();
    const [row] = buildConsolidatedDays(ds.dailyRecords, ds.bankAppEntries, undefined, ds.bankApps);
    expect(row.cashSales).toBe(85_000);
    expect(row.expensesTotal).toBe(35_000);
    expect(row.bankTotal).toBe(20_000);
    expect(row.totalSales).toBe(105_000);
  });
});

describe('Partner withdrawals from the cash box', () => {
  const tx = (over: Partial<PartnerTransaction> = {}): PartnerTransaction => ({
    id: 'ptx-1',
    partnerId: 'p-1',
    type: 'withdrawal',
    amount: 8_000,
    date: '2026-11-10',
    paidFromCash: true,
    createdAt: 'x',
    updatedAt: 'x',
    ...over,
  });

  it('links withdrawals only (never deposits) and removes the line on deletion', async () => {
    await savePartner({ id: 'p-1', name: 'الشريك', createdAt: 'x', updatedAt: 'x' });
    await savePartnerTransaction(tx());
    await savePartnerTransaction(tx({ id: 'ptx-2', type: 'deposit', amount: 50_000 }));
    let d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(linked(d)[0]).toMatchObject({ amount: 8_000, linkedSource: { kind: 'partnerWithdrawal', id: 'ptx-1' } });
    expect(d.cashSalesResult).toBe(83_000);
    const stored = (await loadFullDataset()).partnerTransactions.find((t) => t.id === 'ptx-2')!;
    expect(stored.paidFromCash).toBe(false);

    await deletePartnerTransaction('ptx-1');
    d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(0);
    expect(d.cashSalesResult).toBe(75_000);
  });
});

describe('Backups keep links and never double count', () => {
  it('replace & merge restores keep exactly one linked line', async () => {
    await saveEmployeePayment(pay());
    const backup = createBackupPayload(await loadFullDataset());

    // Replace into an empty database
    freshDb();
    let preview = validateAndPreviewBackup(JSON.stringify(backup), await loadFullDataset());
    expect(preview.valid).toBe(true);
    await restoreBackupAtomic(preview.payload!, 'replace');
    let d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(d.totalExpenses).toBe(35_000);
    const p = (await loadFullDataset()).employeePayments[0];
    expect(p.paidFromCash).toBe(true);

    // Merge the same file again
    preview = validateAndPreviewBackup(JSON.stringify(backup), await loadFullDataset());
    await restoreBackupAtomic(preview.payload!, 'merge');
    d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(d.totalExpenses).toBe(35_000);
  });

  it('merging a backup that adds a cash payment to an existing local day links it once', async () => {
    const local = await loadFullDataset();
    const incoming = createBackupPayload({ ...local, employeePayments: [pay()] });
    const preview = validateAndPreviewBackup(JSON.stringify(incoming), local);
    await restoreBackupAtomic(preview.payload!, 'merge');
    const d = await day('2026-11-10');
    expect(linked(d)).toHaveLength(1);
    expect(d.cashSalesResult).toBe(85_000);
  });

  it('old backups (no flags, no history) import exactly as before', async () => {
    const old = {
      app: 'pharmacy-accountant-pwa',
      schemaVersion: 2,
      exportedAt: '2026-01-01T00:00:00.000Z',
      data: {
        dailyRecords: [makeDay('2026-01-05', 0, 1_000, [200])],
        bankAppEntries: [],
        employees: [{ id: 'e', name: 'X', monthlySalary: 5_000, createdAt: 'a', updatedAt: 'a' }],
        employeePayments: [{ id: 'q', employeeId: 'e', month: '2026-01', amount: 200, date: '2026-01-05', createdAt: 'a' }],
        partners: [],
        partnerTransactions: [],
      },
    };
    freshDb();
    const preview = validateAndPreviewBackup(JSON.stringify(old), await loadFullDataset());
    await restoreBackupAtomic(preview.payload!, 'replace');
    const ds = await loadFullDataset();
    expect(linked(ds.dailyRecords[0])).toHaveLength(0);
    expect(ds.dailyRecords[0].cashSalesResult).toBe(1_200);
    expect(salaryForMonth(ds.employees[0], '2020-01')).toBe(5_000);
  });
});

describe('Salary history with effective months', () => {
  it('legacy employees keep one salary for every month', () => {
    expect(salaryForMonth(emp, '2020-01')).toBe(30_000);
    expect(salaryForMonth(emp, '2030-12')).toBe(30_000);
  });

  it('a raise from 2026-11 never changes earlier months', async () => {
    await saveEmployeePayment(pay({ paidFromCash: false, month: '2026-10', date: '2026-10-28', amount: 30_000 }));
    const before = calculateEmployeeMonthSummary(emp, (await loadFullDataset()).employeePayments, '2026-10');
    expect(before).toMatchObject({ monthlySalary: 30_000, remaining: 0 });

    const changed = { ...emp, ...applySalaryChange(emp, 35_000, '2026-11') };
    await saveEmployee(changed);
    const ds = await loadFullDataset();
    const stored = ds.employees[0];
    expect(stored.monthlySalary).toBe(35_000);
    expect(stored.salaryHistory).toEqual([
      { effectiveFrom: SALARY_SINCE_BEGINNING, amount: 30_000 },
      { effectiveFrom: '2026-11', amount: 35_000 },
    ]);
    const oct = calculateEmployeeMonthSummary(stored, ds.employeePayments, '2026-10');
    const nov = calculateEmployeeMonthSummary(stored, ds.employeePayments, '2026-11');
    expect(oct).toMatchObject({ monthlySalary: 30_000, remaining: 0 }); // unchanged
    expect(nov).toMatchObject({ monthlySalary: 35_000, remaining: 35_000 });
  });

  it('supports corrections and removal of a mistaken change', () => {
    let e: Employee = { ...emp, ...applySalaryChange(emp, 35_000, '2026-11') };
    e = { ...e, ...applySalaryChange(e, 36_000, '2026-11') }; // same month → replaced
    expect(e.salaryHistory).toHaveLength(2);
    expect(salaryForMonth(e, '2026-12')).toBe(36_000);
    e = { ...e, ...removeSalaryEntry(e, '2026-11') };
    expect(e.monthlySalary).toBe(30_000);
    expect(() => removeSalaryEntry(e, SALARY_SINCE_BEGINNING)).toThrow();
  });

  it('salary history survives backup export/import', async () => {
    await saveEmployee({ ...emp, ...applySalaryChange(emp, 40_000, '2027-01') });
    const backup = createBackupPayload(await loadFullDataset());
    freshDb();
    const preview = validateAndPreviewBackup(JSON.stringify(backup), await loadFullDataset());
    await restoreBackupAtomic(preview.payload!, 'replace');
    const e = (await loadFullDataset()).employees[0];
    expect(salaryForMonth(e, '2026-12')).toBe(30_000);
    expect(salaryForMonth(e, '2027-01')).toBe(40_000);
  });
});
