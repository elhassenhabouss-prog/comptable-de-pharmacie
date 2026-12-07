import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { DEFAULT_SETTINGS, loadFullDataset, saveBankAppEntry, saveDailyRecordsAtomic } from '../db/indexedDb';
import { DEFAULT_BANK_APPS } from '../types/accounting';
import { computeAnalyticsSummary, getPeriodDateRange } from '../utils/accounting';
import { buildExcelWorkbook, sanitizeExcelText } from '../utils/excelExport';
import {
  generateBankingAppsPdfReport,
  generateDailyPdfReport,
  generatePeriodPdfReport,
  setPdfFontLoader,
} from '../utils/pdfExport';
import { buildBankingReportModel, buildPeriodReportRows } from '../utils/reportModel';
import { allDaysOfYear, freshDb, makeBank, makeDay } from './helpers';

const FONT_DIR = path.resolve(__dirname, '../../public/fonts');
const OUT_DIR = process.env.PDF_OUT_DIR; // optional: write sample PDFs for visual review

beforeAll(() => {
  setPdfFontLoader(async () => ({
    regular: fs.readFileSync(path.join(FONT_DIR, 'IBMPlexSansArabic-Regular.ttf')).toString('base64'),
    bold: fs.readFileSync(path.join(FONT_DIR, 'IBMPlexSansArabic-Bold.ttf')).toString('base64'),
  }));
});

async function writeSample(name: string, blob: Blob) {
  if (!OUT_DIR) return;
  fs.writeFileSync(path.join(OUT_DIR, name), Buffer.from(await blob.arrayBuffer()));
}

/** 365 days, continuous cash chain, 5 banking apps every day, some bank-only days. */
async function seedYear(year = 2025) {
  freshDb();
  const days = allDaysOfYear(year);
  const records = [];
  let opening = 100_000;
  let expectedCash = 0;
  let expectedExpenses = 0;
  for (let i = 0; i < days.length; i += 1) {
    if (i % 30 === 29) continue; // bank-only day (no cash record)
    const exp = [1_000 + (i % 7) * 250, 500];
    const closing = opening + 20_000 + (i % 11) * 1_000 - exp[0] - exp[1];
    const r = makeDay(days[i], opening, closing, exp);
    expectedCash += r.cashSalesResult;
    expectedExpenses += r.totalExpenses;
    records.push(r);
    opening = closing;
  }
  await saveDailyRecordsAtomic(records);
  let expectedBank = 0;
  for (let i = 0; i < days.length; i += 1) {
    for (const [k, app] of DEFAULT_BANK_APPS.entries()) {
      const amount = 1_000 * (k + 1) + (i % 5) * 100;
      expectedBank += amount;
      await saveBankAppEntry(makeBank(days[i], app.id, amount));
    }
  }
  return { expectedCash, expectedExpenses, expectedBank, days };
}

describe('Phase 3 · Report totals match the database (365 days × 5 banking apps)', () => {
  it('period model, PDF (AR/FR) and Excel agree with stored data', async () => {
    const { expectedCash, expectedExpenses, expectedBank, days } = await seedYear(2025);
    const ds = await loadFullDataset();
    expect(ds.dailyRecords.length).toBe(days.length - 12);
    expect(ds.bankAppEntries.length).toBe(days.length * 5);

    const range = getPeriodDateRange('yearly', '2025-06-01');
    const summary = computeAnalyticsSummary(ds.dailyRecords, ds.bankAppEntries, range, ds.bankApps);
    const { rows, totals } = buildPeriodReportRows(summary);
    expect(rows).toHaveLength(365);
    expect(totals.cashSales).toBe(expectedCash);
    expect(totals.expenses).toBe(expectedExpenses);
    expect(totals.bankTotal).toBe(expectedBank);
    expect(totals.totalSales).toBe(expectedCash + expectedBank);
    expect(totals.cashDays).toBe(353);
    // Bank-only days are flagged (no fabricated cash values)
    expect(rows.filter((r) => !r.hasCashRecord).every((r) => r.cashSales === 0 && r.expenses === 0)).toBe(true);

    const settings = { ...DEFAULT_SETTINGS, pharmacyName: 'صيدلية الاختبار', pharmacyNameFr: 'Pharmacie Test', pharmacyPhone: '+222 22 22 22 22', pharmacyAddress: 'نواكشوط' };
    for (const lang of ['ar', 'fr'] as const) {
      const pdf = await generatePeriodPdfReport({ period: 'yearly', summary, bankApps: ds.bankApps, settings: { ...settings, language: lang }, lang });
      expect(pdf.pageCount).toBeGreaterThan(5); // paginated, not one giant image
      expect(pdf.blob.size).toBeLessThan(1_500_000); // real text keeps files small
      const head = Buffer.from(await pdf.blob.slice(0, 5).arrayBuffer()).toString();
      expect(head).toBe('%PDF-');
      await writeSample(`yearly-${lang}.pdf`, pdf.blob);
    }

    // Multi-page sample (quarter) for visual review of repeated headers & page numbers
    const q = getPeriodDateRange('custom', '2025-01-01', '2025-01-01', '2025-03-31');
    const qSummary = computeAnalyticsSummary(ds.dailyRecords, ds.bankAppEntries, q, ds.bankApps);
    for (const lang of ['ar', 'fr'] as const) {
      const qPdf = await generatePeriodPdfReport({ period: 'custom', summary: qSummary, bankApps: ds.bankApps, settings, lang });
      expect(qPdf.pageCount).toBeGreaterThan(1);
      expect(qPdf.pageCount).toBeLessThanOrEqual(5);
      await writeSample(`quarter-${lang}.pdf`, qPdf.blob);
    }

    const banking = buildBankingReportModel(ds.bankAppEntries, range, ds.bankApps, 'ar');
    expect(banking.total).toBe(expectedBank);
    expect(banking.apps.reduce((s, a) => s + a.amount, 0)).toBe(expectedBank);
    expect(banking.apps.reduce((s, a) => s + a.count, 0)).toBe(365 * 5);
    const bankPdf = await generateBankingAppsPdfReport({ period: 'yearly', range, bankEntries: ds.bankAppEntries, bankApps: ds.bankApps, settings, lang: 'ar' });
    expect(bankPdf.pageCount).toBeGreaterThan(20); // 1,825 rows across many pages
    await writeSample('banking-yearly-ar.pdf', bankPdf.blob);

    const wb = buildExcelWorkbook({
      dailyRecords: ds.dailyRecords,
      bankEntries: ds.bankAppEntries,
      bankApps: ds.bankApps,
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      pharmacyName: settings.pharmacyName,
      currency: 'MRU',
      lang: 'ar',
    });
    const daily = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true }) as unknown[][];
    const totalRow = daily[daily.length - 1];
    expect(totalRow).toContain(expectedCash);
    expect(totalRow).toContain(expectedBank);
    expect(totalRow).toContain(expectedCash + expectedBank);
    // Bank-only day: cash columns left empty (no misleading zeros)
    const bankOnlyDate = days[29];
    const bankOnlyRow = daily.find((r) => r[0] === bankOnlyDate)!;
    expect(bankOnlyRow[1] ?? '').toBe('');
    expect(bankOnlyRow[4] ?? '').toBe('');
    expect(typeof bankOnlyRow[5]).toBe('number');
  }, 120_000);

  it('daily PDF renders the reference example (75,000 cash + 20,000 bank = 95,000)', async () => {
    freshDb();
    const record = makeDay('2026-11-10', 100_000, 150_000, [{ id: 'x', title: 'كهرباء (STEG) الصيدلية', amount: 25_000 }]);
    const pdf = await generateDailyPdfReport({
      date: '2026-11-10',
      record,
      bankEntries: [makeBank('2026-11-10', 'bankily', 20_000)],
      bankApps: DEFAULT_BANK_APPS,
      settings: { ...DEFAULT_SETTINGS, pharmacyName: 'صيدلية الاختبار' },
      lang: 'ar',
    });
    expect(pdf.pageCount).toBe(1);
    expect(pdf.filename).toBe('pharmacy-daily-2026-11-10.pdf');
    await writeSample('daily-ar.pdf', pdf.blob);
  });
});

describe('Phase 3 · Excel safety & compatibility', () => {
  it('neutralizes spreadsheet formula injection in user text', () => {
    expect(sanitizeExcelText('=HYPERLINK("http://x")')).toBe("'=HYPERLINK(\"http://x\")");
    expect(sanitizeExcelText('+1')).toBe("'+1");
    expect(sanitizeExcelText('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeExcelText('كهرباء')).toBe('كهرباء');
  });

  it('keeps money as numbers and user text as plain strings (never formulas)', () => {
    const wb = buildExcelWorkbook({
      dailyRecords: [makeDay('2026-11-10', 100, 300, [{ id: 'e', title: '=cmd|calc', amount: 50 }])],
      bankEntries: [],
      employees: [],
      employeePayments: [],
      partners: [],
      partnerTransactions: [],
      pharmacyName: 'x',
      currency: 'MRU',
      lang: 'fr',
    });
    const expSheet = wb.Sheets[wb.SheetNames[3]];
    const cells = Object.entries(expSheet).filter(([k]) => !k.startsWith('!'));
    expect(cells.some(([, c]) => (c as XLSX.CellObject).f)).toBe(false);
    const titleCell = cells.find(([, c]) => String((c as XLSX.CellObject).v).includes('cmd'))![1] as XLSX.CellObject;
    expect(titleCell.v).toBe("'=cmd|calc");
    const amountCell = cells.find(([, c]) => (c as XLSX.CellObject).v === 50)![1] as XLSX.CellObject;
    expect(amountCell.t).toBe('n');
  });
});

describe('Phase 3 · Periods', () => {
  it('distinguishes the last 7 days from the calendar week (Mon→Sun)', () => {
    expect(getPeriodDateRange('weekly', '2026-11-19')).toEqual({ startDate: '2026-11-13', endDate: '2026-11-19' });
    // 2026-11-19 is a Thursday → week Mon 16 … Sun 22
    expect(getPeriodDateRange('calendarWeek', '2026-11-19')).toEqual({ startDate: '2026-11-16', endDate: '2026-11-22' });
    expect(getPeriodDateRange('calendarWeek', '2026-11-22')).toEqual({ startDate: '2026-11-16', endDate: '2026-11-22' });
    expect(getPeriodDateRange('custom', '2026-11-19', '2026-11-25', '2026-11-01')).toEqual({ startDate: '2026-11-01', endDate: '2026-11-25' });
  });
});
