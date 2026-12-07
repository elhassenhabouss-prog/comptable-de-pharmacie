import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createBackupPayload, DEFAULT_SETTINGS, FullDataset, validateAndPreviewBackup } from '../db/indexedDb';
import {
  BankAppEntry,
  BankAppMeta,
  DEFAULT_BANK_APPS,
  DailyRecord,
  Employee,
  EmployeePayment,
  Partner,
  PartnerTransaction,
} from '../types/accounting';
import {
  buildConsolidatedDays,
  calculateBankAppsTotal,
  calculateCashSales,
  calculateEmployeeMonthSummary,
  calculatePartnerSummary,
  calculateTotalDailySales,
  calculateTotalExpenses,
  computeAnalyticsSummary,
  computePeriodComparison,
  formatBackupTimestampForFilename,
  formatDateDisplay,
  formatMoney,
  getPeriodDateRange,
  parseSafeInteger,
} from '../utils/accounting';
import { buildExcelWorkbook } from '../utils/excelExport';
import { isValidLogoDataUrl } from '../utils/logoImage';
import { buildReportHeaderHtml } from '../utils/pdfExport';

describe('Pharmacy Accounting Engine & Integrity Suite', () => {
  it('1. Computes cash box formula with 100% integer precision (prompt example)', () => {
    const yesterdayBalance = 230640;
    const currentBalance = 235600;
    const expenses = [
      { id: '1', title: 'كهرباء', amount: 84100 },
      { id: '2', title: 'توصيل', amount: 50000 },
    ];
    const totalExpenses = calculateTotalExpenses(expenses);
    expect(totalExpenses).toBe(134100);

    const cashSales = calculateCashSales(yesterdayBalance, currentBalance, totalExpenses);
    expect(cashSales).toBe(139060);
  });

  it('2 & 3. Separates banking apps from cash equation and computes total daily sales', () => {
    const cashSales = calculateCashSales(230640, 235600, 134100); // 139,060
    const bankEntries: BankAppEntry[] = [
      { id: 'b1', date: '2026-11-10', appId: 'bankily', amount: 40000, createdAt: '', updatedAt: '' },
      { id: 'b2', date: '2026-11-10', appId: 'masrvi', amount: 15000, createdAt: '', updatedAt: '' },
      { id: 'b3', date: '2026-11-10', appId: 'sedad', amount: 10000, createdAt: '', updatedAt: '' },
      { id: 'b4', date: '2026-11-10', appId: 'bim', amount: 5000, createdAt: '', updatedAt: '' },
      { id: 'b5', date: '2026-11-10', appId: 'bci', amount: 2500, createdAt: '', updatedAt: '' },
    ];
    const bankTotal = calculateBankAppsTotal(bankEntries);
    expect(bankTotal).toBe(72500);
    // Cash sales must remain untouched by banking apps
    expect(cashSales).toBe(139060);
    expect(calculateTotalDailySales(cashSales, bankTotal)).toBe(211560);
  });

  it('4 & 5. Aggregates weekly/monthly/yearly periods accurately and prevents double-counting', () => {
    const dailyRecords: DailyRecord[] = [
      {
        id: 'd1',
        date: '2026-11-08',
        yesterdayBalance: 100000,
        currentBalance: 120000,
        expenses: [{ id: 'e1', title: 'ماء', amount: 10000 }],
        totalExpenses: 10000,
        cashSalesResult: 30000,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'd2',
        date: '2026-11-08', // duplicate date test
        yesterdayBalance: 100000,
        currentBalance: 120000,
        expenses: [{ id: 'e1', title: 'ماء', amount: 10000 }],
        totalExpenses: 10000,
        cashSalesResult: 30000,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'd3',
        date: '2026-11-10',
        yesterdayBalance: 120000,
        currentBalance: 150000,
        expenses: [],
        totalExpenses: 0,
        cashSalesResult: 30000,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const bankEntries: BankAppEntry[] = [
      { id: 'b1', date: '2026-11-08', appId: 'bankily', amount: 20000, createdAt: '', updatedAt: '' },
      { id: 'b1-dup', date: '2026-11-08', appId: 'bankily', amount: 20000, createdAt: '', updatedAt: '' },
      { id: 'b2', date: '2026-11-10', appId: 'sedad', amount: 10000, createdAt: '', updatedAt: '' },
    ];

    const consolidated = buildConsolidatedDays(dailyRecords, bankEntries);
    expect(consolidated.length).toBe(2);

    const monthRange = getPeriodDateRange('monthly', '2026-11-14');
    const summary = computeAnalyticsSummary(dailyRecords, bankEntries, monthRange);
    expect(summary.recordedDaysCount).toBe(2);
    expect(summary.totalCashSales).toBe(60000);
    expect(summary.totalBankSales).toBe(30000);
    expect(summary.totalOverallSales).toBe(90000);
    expect(summary.totalExpenses).toBe(10000);
    expect(summary.averageDailySales).toBe(45000);
  });

  it('6. Computes employee salary and remaining per isolated month', () => {
    const emp: Employee = {
      id: 'emp1',
      name: 'أحمد',
      monthlySalary: 120000,
      createdAt: '',
      updatedAt: '',
    };
    const payments: EmployeePayment[] = [
      { id: 'p1', employeeId: 'emp1', month: '2026-11', amount: 40000, date: '2026-11-05', createdAt: '' },
      { id: 'p2', employeeId: 'emp1', month: '2026-11', amount: 30000, date: '2026-11-12', createdAt: '' },
      { id: 'p3', employeeId: 'emp1', month: '2026-10', amount: 120000, date: '2026-10-28', createdAt: '' },
    ];

    const nov = calculateEmployeeMonthSummary(emp, payments, '2026-11');
    expect(nov.totalPaid).toBe(70000);
    expect(nov.remaining).toBe(50000);

    const oct = calculateEmployeeMonthSummary(emp, payments, '2026-10');
    expect(oct.totalPaid).toBe(120000);
    expect(oct.remaining).toBe(0);
  });

  it('7. Computes partner ledger totals and net balance independently', () => {
    const partner: Partner = { id: 'pr1', name: 'محمد', createdAt: '', updatedAt: '' };
    const txs: PartnerTransaction[] = [
      { id: 't1', partnerId: 'pr1', type: 'deposit', amount: 500000, date: '2026-11-01', createdAt: '', updatedAt: '' },
      { id: 't2', partnerId: 'pr1', type: 'withdrawal', amount: 120000, date: '2026-11-07', createdAt: '', updatedAt: '' },
      { id: 't3', partnerId: 'pr1', type: 'withdrawal', amount: 80000, date: '2026-11-11', createdAt: '', updatedAt: '' },
    ];
    const res = calculatePartnerSummary(partner, txs);
    expect(res.totalDeposits).toBe(500000);
    expect(res.totalWithdrawals).toBe(200000);
    expect(res.netBalance).toBe(300000);
  });

  it('8. Rejects invalid, decimal, and negative numeric inputs', () => {
    expect(parseSafeInteger('12345').ok).toBe(true);
    expect(parseSafeInteger('-500').ok).toBe(false);
    expect(parseSafeInteger('12.5').ok).toBe(false);
    expect(parseSafeInteger('abc').ok).toBe(false);
    expect(parseSafeInteger('').ok).toBe(false);
  });

  it('9. Validates JSON backup structure, detects duplicates, and rejects corrupted files', () => {
    const current: FullDataset = {
      dailyRecords: [
        {
          id: 'd1',
          date: '2026-11-10',
          yesterdayBalance: 1000,
          currentBalance: 2000,
          expenses: [],
          totalExpenses: 0,
          cashSalesResult: 1000,
          createdAt: '',
          updatedAt: '',
        },
      ],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const payload = createBackupPayload(current);
    const preview = validateAndPreviewBackup(JSON.stringify(payload), current);
    expect(preview.valid).toBe(true);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.duplicates.dailyRecords).toBe(1);

    const corrupted = validateAndPreviewBackup('{"bad": true}', current);
    expect(corrupted.valid).toBe(false);

    const invalidJson = validateAndPreviewBackup('{not json', current);
    expect(invalidJson.valid).toBe(false);
  });

  it('12. Builds valid multi-sheet Excel XLSX workbook with numeric values', () => {
    const wb = buildExcelWorkbook({
      dailyRecords: [
        {
          id: 'd1',
          date: '2026-11-10',
          yesterdayBalance: 230640,
          currentBalance: 235600,
          expenses: [{ id: 'e1', title: 'إيجار', amount: 134100 }],
          totalExpenses: 134100,
          cashSalesResult: 139060,
          createdAt: '',
          updatedAt: '',
        },
      ],
      bankEntries: [
        { id: 'b1', date: '2026-11-10', appId: 'bankily', amount: 50000, createdAt: '', updatedAt: '' },
      ],
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      pharmacyName: 'محاسب الصيدلية',
      currency: 'MRU',
      lang: 'ar',
    });

    expect(wb.SheetNames.length).toBe(7);
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    expect(buf.byteLength).toBeGreaterThan(1000);
  });

  it('13. Formats dates as DD/MM/YYYY and money with 0-9 thousands separators', () => {
    expect(formatDateDisplay('2026-11-15', 'ar')).toBe('15/11/2026');
    expect(formatDateDisplay('2026-11-15', 'fr')).toBe('15/11/2026');
    expect(formatMoney(235600)).toBe('235,600');
  });

  it('14. Imports legacy Comptable de Pharmacie (pharmacy-accounting-backup v1) preserving IDs, dates, expenses, and bank separation', () => {
    const emptyDataset: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const legacyBackup = {
      app: 'Comptable de Pharmacie',
      format: 'pharmacy-accounting-backup',
      schemaVersion: 1,
      exportedAt: '2026-11-10T21:00:00.000Z',
      data: {
        pharmacy_daily_records_v1: [
          {
            id: 'old-rec-10',
            date: '2026-11-10',
            yesterdayBalance: 230640,
            currentBalance: 235600,
            expenses: [
              { id: 'old-exp-1', title: 'كهرباء', amount: 84100 },
              { id: 'old-exp-2', title: 'توصيل', amount: 50000 },
            ],
            totalExpenses: 134100,
            cashSalesResult: 139060,
          },
        ],
        pharmacy_bank_balances_v1: [
          {
            id: 'old-bank-1',
            date: '2026-11-10',
            appId: 'bankily',
            amount: 40000,
          },
          {
            id: 'old-bank-2',
            date: '2026-11-10',
            appId: 'masrvi',
            amount: 15000,
          },
        ],
        pharmacy_employees_v1: [
          { id: 'emp-old-1', name: 'سيد أحمد', salary: 120000, role: 'صيدلي' },
        ],
        pharmacy_employee_payments_v1: [
          {
            id: 'pay-old-1',
            employeeId: 'emp-old-1',
            month: '2026-11',
            amount: 40000,
            date: '2026-11-05',
          },
        ],
        pharmacy_partners_v1: [{ id: 'pr-old-1', name: 'الحسن' }],
        pharmacy_partner_transactions_v1: [
          {
            id: 'ptx-old-1',
            partnerId: 'pr-old-1',
            type: 'versement',
            amount: 300000,
            date: '2026-11-02',
          },
        ],
      },
    };

    const preview = validateAndPreviewBackup(JSON.stringify(legacyBackup), emptyDataset);
    expect(preview.valid).toBe(true);
    expect(preview.sourceFormat).toBe('pharmacy-accounting-backup');
    expect(preview.rejectedRecords.length).toBe(0);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.counts.bankAppEntries).toBe(2);
    expect(preview.counts.employees).toBe(1);
    expect(preview.counts.employeePayments).toBe(1);
    expect(preview.counts.partners).toBe(1);
    expect(preview.counts.partnerTransactions).toBe(1);

    // Preserved IDs, dates, expenses, and cash vs bank separation
    const rec = preview.payload!.data.dailyRecords[0];
    expect(rec.id).toBe('old-rec-10');
    expect(rec.date).toBe('2026-11-10');
    expect(rec.expenses.length).toBe(2);
    expect(rec.expenses[0].id).toBe('old-exp-1');
    expect(rec.totalExpenses).toBe(134100);
    expect(rec.cashSalesResult).toBe(139060); // bank balances excluded

    expect(preview.totals.cashSales).toBe(139060);
    expect(preview.totals.expenses).toBe(134100);
    expect(preview.totals.bankApps).toBe(55000);
    expect(preview.totals.employeePayments).toBe(40000);
    expect(preview.totals.partnerDeposits).toBe(300000);
    expect(preview.payload!.data.partnerTransactions[0].type).toBe('deposit');
  });

  it('15. Handles stringified localStorage legacy dumps and per-day bank maps', () => {
    const emptyDataset: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const legacyDump = {
      app: 'Comptable de Pharmacie',
      format: 'pharmacy-accounting-backup',
      schemaVersion: 1,
      data: {
        pharmacy_daily_records_v1: JSON.stringify([
          {
            id: 101,
            date: '10/11/2026',
            soldeHier: 100000,
            soldeActuel: 120000,
            expenses: [{ title: 'ماء', amount: 10000 }],
          },
        ]),
        pharmacy_bank_balances_v1: JSON.stringify({
          '2026-11-10': {
            bankily: 25000,
            sedad: 10000,
            masrvi: 0,
          },
        }),
      },
    };

    const preview = validateAndPreviewBackup(JSON.stringify(legacyDump), emptyDataset);
    expect(preview.valid).toBe(true);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.counts.bankAppEntries).toBe(2);
    expect(preview.payload!.data.dailyRecords[0].id).toBe('101');
    expect(preview.payload!.data.dailyRecords[0].date).toBe('2026-11-10');
    expect(preview.payload!.data.dailyRecords[0].cashSalesResult).toBe(30000);
    expect(preview.totals.bankApps).toBe(35000);
  });

  it('16. Rejects legacy records whose stored cash sales violate the cash box equation or mix banking apps', () => {
    const emptyDataset: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const mixedLegacyBackup = {
      app: 'Comptable de Pharmacie',
      format: 'pharmacy-accounting-backup',
      schemaVersion: 1,
      data: {
        pharmacy_daily_records_v1: [
          {
            id: 'ok-1',
            date: '2026-11-09',
            yesterdayBalance: 100000,
            currentBalance: 120000,
            expenses: [{ id: 'e1', title: 'كهرباء', amount: 10000 }],
            totalExpenses: 10000,
            cashSalesResult: 30000,
          },
          {
            id: 'bad-mixed-1',
            date: '2026-11-10',
            yesterdayBalance: 230640,
            currentBalance: 235600,
            expenses: [{ id: 'e2', title: 'إيجار', amount: 134100 }],
            totalExpenses: 134100,
            // Invalid: mixed 40,000 bankily into cashSalesResult (139060 + 40000 = 179060)
            cashSalesResult: 179060,
          },
        ],
        pharmacy_bank_balances_v1: [
          { id: 'b1', date: '2026-11-10', appId: 'bankily', amount: 40000 },
        ],
      },
    };

    const preview = validateAndPreviewBackup(JSON.stringify(mixedLegacyBackup), emptyDataset);
    expect(preview.valid).toBe(true);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.rejectedRecords.length).toBe(1);
    expect(preview.rejectedRecords[0].identifier).toBe('2026-11-10');
    expect(preview.rejectedRecords[0].reasonKey).toBe('reasonEquationMismatch');
  });

  it('17. Successfully processes legacy record 2026-11-07 (current=190500, expenses=224300, previous=265500, sales=149300) and pharmacy_bank_balances_v1 balances array', () => {
    const emptyDataset: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const legacyBackupTest = {
      app: 'Comptable de Pharmacie',
      format: 'pharmacy-accounting-backup',
      schemaVersion: 1,
      data: {
        pharmacy_daily_records_v1: [
          {
            date: '2026-11-07',
            current: 190500,
            expenses: 224300,
            previous: 265500,
            sales: 149300,
          },
        ],
        pharmacy_bank_balances_v1: [
          {
            date: '2026-11-07',
            balances: [
              { name: 'bankily', amount: 35000 },
              { name: 'masrvi', amount: 15000 },
            ],
          },
        ],
      },
    };

    const preview = validateAndPreviewBackup(JSON.stringify(legacyBackupTest), emptyDataset);
    expect(preview.valid).toBe(true);
    expect(preview.rejectedRecords.length).toBe(0);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.counts.bankAppEntries).toBe(2);

    const rec = preview.payload!.data.dailyRecords[0];
    expect(rec.date).toBe('2026-11-07');
    expect(rec.currentBalance).toBe(190500);
    expect(rec.yesterdayBalance).toBe(265500);
    expect(rec.totalExpenses).toBe(224300);
    expect(rec.cashSalesResult).toBe(149300); // 190500 + 224300 - 265500 = 149300

    expect(preview.totals.bankApps).toBe(50000);
  });

  it('18. Verifies cash-box equation acceptance case (yesterday=230640, current=235600, expenses=5000, bankily=45000)', () => {
    const cashSales = calculateCashSales(230640, 235600, 5000);
    expect(cashSales).toBe(9960);
    expect(calculateTotalDailySales(cashSales, 45000)).toBe(54960);
  });

  it('19. Exports schemaVersion v2 with SHA-256 checksum & detects single-digit tampering', () => {
    const dataset: FullDataset = {
      dailyRecords: [
        {
          id: 'd1',
          date: '2026-11-12',
          yesterdayBalance: 230640,
          currentBalance: 235600,
          expenses: [{ id: 'e1', title: 'كهرباء', amount: 5000 }],
          totalExpenses: 5000,
          cashSalesResult: 9960,
          createdAt: '2026-11-12T10:00:00.000Z',
          updatedAt: '2026-11-12T10:00:00.000Z',
        },
      ],
      bankAppEntries: [
        {
          id: 'b1',
          date: '2026-11-12',
          appId: 'custom-wallet-1',
          amount: 45000,
          createdAt: '2026-11-12T10:00:00.000Z',
          updatedAt: '2026-11-12T10:00:00.000Z',
        },
      ],
      bankApps: [
        ...DEFAULT_BANK_APPS,
        {
          id: 'custom-wallet-1',
          nameAr: 'محفظتي',
          nameFr: 'MyWallet',
          shortName: 'MyWallet',
          color: '#6366F1',
          icon: 'wallet',
          sortOrder: 5,
          hidden: false,
          isDefault: false,
        },
      ],
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const payload = createBackupPayload(dataset);
    expect(payload.schemaVersion).toBe(2);
    expect(payload.checksum?.algorithm).toBe('SHA-256');
    expect(payload.checksum?.value).toMatch(/^[0-9a-f]{64}$/);
    expect(payload.counts?.bankApps).toBe(6);

    const validPreview = validateAndPreviewBackup(JSON.stringify(payload), dataset);
    expect(validPreview.valid).toBe(true);
    expect(validPreview.schemaVersion).toBe(2);
    expect(validPreview.checksumStatus).toBe('valid');

    // Tamper one numeric amount inside JSON after export
    const tampered = JSON.parse(JSON.stringify(payload));
    tampered.data.bankAppEntries[0].amount = 45001;
    const tamperedPreview = validateAndPreviewBackup(JSON.stringify(tampered), dataset);
    expect(tamperedPreview.valid).toBe(false);
    expect(tamperedPreview.errorKey).toBe('backupChecksumMismatch');
    expect(tamperedPreview.checksumStatus).toBe('mismatch');

    const filenameStamp = formatBackupTimestampForFilename(new Date(2026, 10, 15, 9, 5));
    expect(filenameStamp).toBe('2026-11-15-09-05');
  });

  it('20. Detects same-date and same-(date,appId) conflicts when incoming values differ', () => {
    const current: FullDataset = {
      dailyRecords: [
        {
          id: 'd-local',
          date: '2026-11-12',
          yesterdayBalance: 100000,
          currentBalance: 110000,
          expenses: [],
          totalExpenses: 0,
          cashSalesResult: 10000,
          createdAt: '',
          updatedAt: '',
        },
      ],
      bankAppEntries: [
        {
          id: 'b-local',
          date: '2026-11-12',
          appId: 'bankily',
          amount: 20000,
          createdAt: '',
          updatedAt: '',
        },
      ],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const incomingDataset: FullDataset = {
      ...current,
      dailyRecords: [
        {
          id: 'd-remote',
          date: '2026-11-12',
          yesterdayBalance: 100000,
          currentBalance: 125000,
          expenses: [],
          totalExpenses: 0,
          cashSalesResult: 25000,
          createdAt: '',
          updatedAt: '',
        },
      ],
      bankAppEntries: [
        {
          id: 'b-remote',
          date: '2026-11-12',
          appId: 'bankily',
          amount: 35000,
          createdAt: '',
          updatedAt: '',
        },
      ],
    };

    const payload = createBackupPayload(incomingDataset);
    const preview = validateAndPreviewBackup(JSON.stringify(payload), current);
    expect(preview.valid).toBe(true);
    expect(preview.conflicts.length).toBe(2);
    expect(preview.conflicts.some((c) => c.section === 'dailyRecords' && c.date === '2026-11-12')).toBe(true);
    expect(preview.conflicts.some((c) => c.section === 'bankAppEntries' && c.appId === 'bankily')).toBe(true);
  });

  it('21. Isolates custom banking apps by ID even with identical names and propagates them across Analytics & Excel', () => {
    const customApps: BankAppMeta[] = [
      ...DEFAULT_BANK_APPS,
      {
        id: 'custom-1',
        nameAr: 'محفظة سريعة',
        nameFr: 'FastPay',
        shortName: 'FastPay',
        color: '#6366F1',
        icon: 'wallet',
        sortOrder: 5,
        hidden: false,
        isDefault: false,
      },
      {
        id: 'custom-2',
        nameAr: 'محفظة سريعة', // same display name, distinct ID
        nameFr: 'FastPay',
        shortName: 'FastPay',
        color: '#EC4899',
        icon: 'qr-code',
        sortOrder: 6,
        hidden: false,
        isDefault: false,
      },
    ];

    const entries: BankAppEntry[] = [
      { id: 'e1', date: '2026-11-14', appId: 'custom-1', amount: 12000, createdAt: '', updatedAt: '' },
      { id: 'e2', date: '2026-11-14', appId: 'custom-2', amount: 8000, createdAt: '', updatedAt: '' },
    ];

    const range = getPeriodDateRange('monthly', '2026-11-14');
    const summary = computeAnalyticsSummary([], entries, range, customApps);
    expect(summary.totalBankSales).toBe(20000);
    expect(summary.bankAppTotals['custom-1']).toBe(12000);
    expect(summary.bankAppTotals['custom-2']).toBe(8000);

    const wb = buildExcelWorkbook({
      dailyRecords: [],
      bankEntries: entries,
      bankApps: customApps,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      pharmacyName: 'محاسب الصيدلية',
      currency: 'MRU',
      lang: 'ar',
    });
    expect(wb.SheetNames.length).toBe(7);
    const bankSheetRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[2]], { header: 1 }) as unknown[][];
    const flatText = bankSheetRows.flat().map(String).join(' ');
    expect(flatText).toContain('محفظة سريعة');

    // Name collision warning in backup preview
    const ds: FullDataset = {
      dailyRecords: [],
      bankAppEntries: entries,
      bankApps: customApps,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };
    const payload = createBackupPayload(ds);
    const preview = validateAndPreviewBackup(JSON.stringify(payload), ds);
    expect(preview.valid).toBe(true);
    expect(preview.nameCollisionWarnings && preview.nameCollisionWarnings.length).toBeGreaterThan(0);
  });

  it('22. Computes period comparison safely when previous=0 and flags unequal recorded day counts', () => {
    const dailyRecords: DailyRecord[] = [
      {
        id: 'd1',
        date: '2026-11-10',
        yesterdayBalance: 10000,
        currentBalance: 25000,
        expenses: [],
        totalExpenses: 0,
        cashSalesResult: 15000,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'd2',
        date: '2026-11-11',
        yesterdayBalance: 25000,
        currentBalance: 40000,
        expenses: [],
        totalExpenses: 0,
        cashSalesResult: 15000,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const summaryA = computeAnalyticsSummary(
      dailyRecords,
      [],
      { startDate: '2026-11-10', endDate: '2026-11-11' }
    );
    const summaryB = computeAnalyticsSummary(
      dailyRecords,
      [],
      { startDate: '2026-10-01', endDate: '2026-10-31' }
    );

    const comp = computePeriodComparison(summaryA, summaryB);
    expect(comp.currentDaysCount).toBe(2);
    expect(comp.previousDaysCount).toBe(0);
    expect(comp.daysCountMismatch).toBe(true);
    const cashMetric = comp.metrics.find((m) => m.key === 'cashSales')!;
    expect(cashMetric.diff).toBe(30000);
    expect(cashMetric.percentChange).toBeNull();
  });

  it('23. Validates raster logo data URLs (PNG/JPG/WebP) and rejects unsafe or oversized payloads', () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const validJpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQg=';
    const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

    expect(isValidLogoDataUrl(validPng)).toBe(true);
    expect(isValidLogoDataUrl(validJpg)).toBe(true);
    expect(isValidLogoDataUrl(validWebp)).toBe(true);
    expect(isValidLogoDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isValidLogoDataUrl('javascript:alert(1)')).toBe(false);
    expect(isValidLogoDataUrl(null)).toBe(false);
    expect(isValidLogoDataUrl('')).toBe(false);
  });

  it('24. Exports and restores pharmacyLogo and bilingual pharmacy profile in JSON v2 backups with valid SHA-256 checksum', () => {
    const sampleLogo =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const datasetWithLogo: FullDataset = {
      dailyRecords: [
        {
          id: 'd-logo-1',
          date: '2026-11-18',
          yesterdayBalance: 50000,
          currentBalance: 80000,
          expenses: [],
          totalExpenses: 0,
          cashSalesResult: 30000,
          createdAt: '2026-11-18T10:00:00.000Z',
          updatedAt: '2026-11-18T10:00:00.000Z',
        },
      ],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: {
        ...DEFAULT_SETTINGS,
        pharmacyName: 'صيدلية الأمل',
        pharmacyNameFr: 'Pharmacie Al Amal',
        pharmacyPhone: '+222 45 00 11 22',
        pharmacyAddress: 'نواكشوط - تفرغ زينة',
        pharmacyLogo: sampleLogo,
      },
    };

    const payload = createBackupPayload(datasetWithLogo);
    expect(payload.data.settings?.pharmacyLogo).toBe(sampleLogo);
    expect(payload.data.settings?.pharmacyNameFr).toBe('Pharmacie Al Amal');
    expect(payload.data.settings?.pharmacyPhone).toBe('+222 45 00 11 22');
    expect(payload.data.settings?.pharmacyAddress).toBe('نواكشوط - تفرغ زينة');

    const emptyTarget: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const preview = validateAndPreviewBackup(JSON.stringify(payload), emptyTarget);
    expect(preview.valid).toBe(true);
    expect(preview.checksumStatus).toBe('valid');
    expect(preview.payload?.data.settings?.pharmacyLogo).toBe(sampleLogo);
    expect(preview.payload?.data.settings?.pharmacyName).toBe('صيدلية الأمل');
    expect(preview.payload?.data.settings?.pharmacyNameFr).toBe('Pharmacie Al Amal');
    expect(preview.payload?.data.settings?.pharmacyPhone).toBe('+222 45 00 11 22');
    expect(preview.payload?.data.settings?.pharmacyAddress).toBe('نواكشوط - تفرغ زينة');
  });

  it('25. Imports older backups without pharmacyLogo or extra profile fields cleanly without error', () => {
    const emptyDataset: FullDataset = {
      dailyRecords: [],
      bankAppEntries: [],
      bankApps: DEFAULT_BANK_APPS,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      settings: DEFAULT_SETTINGS,
    };

    const oldBackupNoLogo = {
      app: 'pharmacy-accountant-pwa',
      schemaVersion: 1,
      exportedAt: '2026-10-01T12:00:00.000Z',
      data: {
        dailyRecords: [
          {
            id: 'old-1',
            date: '2026-10-01',
            yesterdayBalance: 100000,
            currentBalance: 120000,
            expenses: [],
            totalExpenses: 0,
            cashSalesResult: 20000,
            createdAt: '2026-10-01T12:00:00.000Z',
            updatedAt: '2026-10-01T12:00:00.000Z',
          },
        ],
        bankAppEntries: [],
        employees: [],
        employeePayments: [],
        partners: [],
        partnerTransactions: [],
        settings: {
          pharmacyName: 'صيدلية النور',
          currency: 'MRU',
        },
      },
    };

    const preview = validateAndPreviewBackup(JSON.stringify(oldBackupNoLogo), emptyDataset);
    expect(preview.valid).toBe(true);
    expect(preview.counts.dailyRecords).toBe(1);
    expect(preview.payload?.data.settings?.pharmacyLogo).toBeUndefined();
    expect(preview.payload?.data.settings?.pharmacyName).toBe('صيدلية النور');
  });

  it('26. Generates PDF report headers with logo & bilingual details in AR/FR and renders cleanly without logo', () => {
    const sampleLogo =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

    const withLogoHtmlAr = buildReportHeaderHtml(
      {
        ...DEFAULT_SETTINGS,
        pharmacyName: 'صيدلية الأمل',
        pharmacyNameFr: 'Pharmacie Al Amal',
        pharmacyPhone: '+222 45 00 11 22',
        pharmacyAddress: 'نواكشوط',
        pharmacyLogo: sampleLogo,
      },
      'ar',
      'التقرير المالي الشهري',
      '01/11/2026 → 30/11/2026'
    );
    expect(withLogoHtmlAr).toContain('<img src="data:image/png;base64,');
    expect(withLogoHtmlAr).toContain('صيدلية الأمل');
    expect(withLogoHtmlAr).toContain('Pharmacie Al Amal');
    expect(withLogoHtmlAr).toContain('+222 45 00 11 22');
    expect(withLogoHtmlAr).toContain('نواكشوط');
    expect(withLogoHtmlAr).toContain('التقرير المالي الشهري');
    expect(withLogoHtmlAr).toContain('dir="rtl"');
    // Arabic and French app names must be separated into independent RTL/LTR elements with 0 letter-spacing
    expect(withLogoHtmlAr).toContain('dir="rtl" lang="ar"');
    expect(withLogoHtmlAr).toContain('>محاسب الصيدلية</span>');
    expect(withLogoHtmlAr).toContain('dir="ltr" lang="fr"');
    expect(withLogoHtmlAr).toContain('>Comptable de Pharmacie</span>');
    expect(withLogoHtmlAr).not.toContain('letter-spacing: 0.02em');

    const withLogoHtmlFr = buildReportHeaderHtml(
      {
        ...DEFAULT_SETTINGS,
        pharmacyName: 'صيدلية الأمل',
        pharmacyNameFr: 'Pharmacie Al Amal',
        pharmacyPhone: '+222 45 00 11 22',
        pharmacyAddress: 'Nouakchott',
        pharmacyLogo: sampleLogo,
      },
      'fr',
      'Rapport financier mensuel',
      '01/11/2026 → 30/11/2026'
    );
    expect(withLogoHtmlFr).toContain('<img src="data:image/png;base64,');
    expect(withLogoHtmlFr).toContain('dir="ltr"');
    expect(withLogoHtmlFr).toContain('Rapport financier mensuel');
    expect(withLogoHtmlFr).toContain('dir="rtl" lang="ar"');
    expect(withLogoHtmlFr).toContain('>محاسب الصيدلية</span>');
    expect(withLogoHtmlFr).toContain('dir="ltr" lang="fr"');
    expect(withLogoHtmlFr).toContain('>Comptable de Pharmacie</span>');
    expect(withLogoHtmlFr).not.toContain('letter-spacing: 0.02em');

    const withoutLogoHtml = buildReportHeaderHtml(
      {
        ...DEFAULT_SETTINGS,
        pharmacyName: 'صيدلية الأمل',
        pharmacyLogo: null,
      },
      'ar',
      'التقرير المالي اليومي',
      '18/11/2026'
    );
    expect(withoutLogoHtml).not.toContain('<img');
    expect(withoutLogoHtml).toContain('صيدلية الأمل');
    expect(withoutLogoHtml).toContain('التقرير المالي اليومي');
    expect(withoutLogoHtml).toContain('>محاسب الصيدلية</span>');
  });
});


