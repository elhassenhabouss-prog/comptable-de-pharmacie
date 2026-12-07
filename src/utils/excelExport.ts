import * as XLSX from 'xlsx';
import {
  BankAppEntry,
  BankAppMeta,
  DailyRecord,
  Employee,
  EmployeePayment,
  Lang,
  Partner,
  PartnerTransaction,
} from '../types/accounting';
import { buildConsolidatedDays, calculateEmployeeMonthSummary, getTodayISO, resolveBankAppList } from './accounting';
import { aggregateBankEntriesByApp, shareOfTotal } from './bankApps';
import { triggerAnchorDownload } from './fileSave';
import { bankLabelMap } from './reportModel';

/**
 * Excel export (SheetJS 0.20.3 from the official CDN — the npm 0.18.5 build is
 * unmaintained and affected by CVE-2023-30533 / CVE-2024-22363).
 *
 * - Money is always written as numeric cells (format #,##0) so it stays calculable.
 * - User-entered text is written as plain string cells (never formulas) and
 *   neutralized against formula injection when opened/converted elsewhere.
 * - Days without a cash record leave cash columns EMPTY instead of showing 0.
 */

export interface ExcelExportInput {
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps?: BankAppMeta[];
  employees: Employee[];
  employeePayments: EmployeePayment[];
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
  pharmacyName: string;
  currency: string;
  lang: Lang;
}

type CellValue = string | number | null;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** OWASP CSV/formula-injection guard: prefix risky leading characters with an apostrophe. */
export function sanitizeExcelText(value: string): string {
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
}

function makeSheet(rows: CellValue[][], isRtl: boolean, colWidths: number[], moneyCols: number[]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  let maxC = 0;
  rows.forEach((row, r) => {
    maxC = Math.max(maxC, row.length);
    row.forEach((val, c) => {
      if (val === null || val === undefined || val === '') return;
      const ref = XLSX.utils.encode_cell({ r, c });
      if (typeof val === 'number') {
        ws[ref] = { t: 'n', v: val, z: moneyCols.includes(c) ? '#,##0' : 'General' };
      } else {
        ws[ref] = { t: 's', v: sanitizeExcelText(val) };
      }
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length - 1, 0), c: Math.max(maxC - 1, 0) } });
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  (ws as Record<string, unknown>)['!views'] = [{ RTL: isRtl }];
  return ws;
}

export function buildExcelWorkbook(input: ExcelExportInput): XLSX.WorkBook {
  const { dailyRecords, bankEntries, bankApps, employees, employeePayments, partners, partnerTransactions, currency, lang } = input;
  const ar = lang === 'ar';
  const cur = ` (${currency})`;
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: ar }] };
  wb.Props = { Title: ar ? 'محاسب الصيدلية' : 'Comptable de Pharmacie', Company: input.pharmacyName };

  const resolvedApps = resolveBankAppList(bankApps, bankEntries);
  const appLabel = bankLabelMap(resolvedApps, lang);
  const consolidated = buildConsolidatedDays(dailyRecords, bankEntries, undefined, resolvedApps).sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  // Sheet 1: consolidated daily log
  const dailyRows: CellValue[][] = [
    ar
      ? ['التاريخ', 'الموجود بالأمس' + cur, 'الموجود الآن' + cur, 'إجمالي المصاريف' + cur, 'نتيجة البيع النقدي' + cur, 'صافي التطبيقات البنكية' + cur, 'إجمالي حصيلة اليوم' + cur, 'ملاحظات']
      : ['Date', "Solde d'hier" + cur, 'Solde actuel' + cur, 'Total dépenses' + cur, 'Ventes espèces' + cur, 'Net apps bancaires' + cur, 'Total du jour' + cur, 'Notes'],
  ];
  let tCash = 0;
  let tBank = 0;
  let tExp = 0;
  let tTotal = 0;
  for (const row of consolidated) {
    const rec = row.dailyRecord;
    tCash += row.cashSales;
    tBank += row.bankTotal;
    tExp += row.expensesTotal;
    tTotal += row.totalSales;
    dailyRows.push([
      row.date,
      rec ? rec.yesterdayBalance : null,
      rec ? rec.currentBalance : null,
      rec ? row.expensesTotal : null,
      rec ? row.cashSales : null,
      row.bankTotal,
      row.totalSales,
      rec ? rec.notes || '' : ar ? 'لا يوجد سجل نقدي (حركات بنكية فقط)' : 'Aucune caisse (bancaire uniquement)',
    ]);
  }
  dailyRows.push([ar ? 'المجموع' : 'Total', null, null, tExp, tCash, tBank, tTotal, null]);
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(dailyRows, ar, [14, 18, 18, 18, 20, 22, 20, 34], [1, 2, 3, 4, 5, 6]),
    ar ? 'السجلات اليومية' : 'Journal quotidien'
  );

  // Sheet 2: cash sales only
  const cashRows: CellValue[][] = [
    ar
      ? ['التاريخ', 'الموجود بالأمس' + cur, 'الموجود الآن' + cur, 'المصاريف اليومية' + cur, 'نتيجة البيع النقدي' + cur]
      : ['Date', "Solde d'hier" + cur, 'Solde actuel' + cur, 'Dépenses' + cur, 'Ventes espèces' + cur],
  ];
  let cExp = 0;
  let cCash = 0;
  for (const r of [...dailyRecords].sort((a, b) => b.date.localeCompare(a.date))) {
    cExp += r.totalExpenses;
    cCash += r.cashSalesResult;
    cashRows.push([r.date, r.yesterdayBalance, r.currentBalance, r.totalExpenses, r.cashSalesResult]);
  }
  cashRows.push([ar ? 'المجموع' : 'Total', null, null, cExp, cCash]);
  XLSX.utils.book_append_sheet(wb, makeSheet(cashRows, ar, [14, 18, 18, 20, 22], [1, 2, 3, 4]), ar ? 'المبيعات النقدية' : 'Ventes espèces');

  // Sheet 3: banking apps (independent from the cash box)
  const bankRows: CellValue[][] = [
    ar ? ['التاريخ', 'التطبيق البنكي', 'المبلغ' + cur, 'ملاحظات'] : ['Date', 'Application bancaire', 'Montant' + cur, 'Note'],
  ];
  const sortedBank = [...bankEntries].sort((a, b) => b.date.localeCompare(a.date) || a.appId.localeCompare(b.appId));
  for (const b of sortedBank) {
    bankRows.push([b.date, appLabel.get(b.appId) || b.appId, Math.trunc(b.amount), b.note || '']);
  }
  const { byApp, total: bankTotal } = aggregateBankEntriesByApp(bankEntries);
  bankRows.push([ar ? 'المجموع' : 'Total', null, bankTotal, null]);
  bankRows.push([]);
  bankRows.push(ar ? ['ملخص حسب التطبيق', 'الحركات', 'الإجمالي' + cur, 'النسبة %'] : ['Résumé par application', 'Opérations', 'Total' + cur, 'Part %']);
  for (const app of resolvedApps) {
    const stat = byApp.get(app.id) ?? { amount: 0, count: 0 };
    if (app.hidden && stat.amount === 0) continue;
    bankRows.push([appLabel.get(app.id) || app.id, stat.count, stat.amount, shareOfTotal(stat.amount, bankTotal)]);
  }
  XLSX.utils.book_append_sheet(wb, makeSheet(bankRows, ar, [24, 28, 18, 30], [2]), ar ? 'التطبيقات البنكية' : 'Apps bancaires');

  // Sheet 4: expenses detail
  const expRows: CellValue[][] = [ar ? ['التاريخ', 'اسم المصروف', 'المبلغ' + cur] : ['Date', 'Libellé dépense', 'Montant' + cur]];
  let eTotal = 0;
  for (const r of [...dailyRecords].sort((a, b) => b.date.localeCompare(a.date))) {
    for (const e of r.expenses) {
      eTotal += e.amount;
      expRows.push([r.date, e.title, e.amount]);
    }
  }
  expRows.push([ar ? 'المجموع' : 'Total', null, eTotal]);
  XLSX.utils.book_append_sheet(wb, makeSheet(expRows, ar, [14, 34, 18], [2]), ar ? 'المصاريف' : 'Dépenses');

  // Sheet 5: employees — payments + per-month summary
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const empRows: CellValue[][] = [
    ar
      ? ['العامل', 'الشهر المحاسبي', 'تاريخ الدفعة', 'المبلغ المدفوع' + cur, 'ملاحظات']
      : ['Employé', 'Mois comptable', 'Date paiement', 'Montant payé' + cur, 'Note'],
  ];
  for (const p of [...employeePayments].sort((a, b) => b.date.localeCompare(a.date))) {
    empRows.push([empMap.get(p.employeeId)?.name || p.employeeId, p.month, p.date, p.amount, p.note || '']);
  }
  empRows.push([]);
  empRows.push(
    ar
      ? ['ملخص شهري', 'الشهر', 'الراتب الشهري' + cur, 'المدفوع' + cur, 'المتبقي' + cur]
      : ['Synthèse mensuelle', 'Mois', 'Salaire mensuel' + cur, 'Payé' + cur, 'Reste' + cur]
  );
  const monthsByEmp = new Map<string, Set<string>>();
  for (const p of employeePayments) {
    if (!monthsByEmp.has(p.employeeId)) monthsByEmp.set(p.employeeId, new Set());
    monthsByEmp.get(p.employeeId)!.add(p.month);
  }
  for (const emp of employees) {
    const months = Array.from(monthsByEmp.get(emp.id) ?? []).sort().reverse();
    if (months.length === 0) {
      empRows.push([emp.name, '-', emp.monthlySalary, 0, null]);
      continue;
    }
    for (const m of months) {
      const s = calculateEmployeeMonthSummary(emp, employeePayments, m);
      empRows.push([emp.name, m, s.monthlySalary, s.totalPaid, s.remaining]);
    }
  }
  XLSX.utils.book_append_sheet(wb, makeSheet(empRows, ar, [24, 16, 18, 18, 26], [2, 3, 4]), ar ? 'حسابات العمال' : 'Employés');

  // Sheet 6: partners ledger
  const partnerMap = new Map(partners.map((p) => [p.id, p]));
  const prRows: CellValue[][] = [
    ar ? ['الشريك', 'التاريخ', 'نوع الحركة', 'المبلغ' + cur, 'ملاحظات'] : ['Associé', 'Date', 'Type', 'Montant' + cur, 'Note'],
  ];
  for (const tx of [...partnerTransactions].sort((a, b) => b.date.localeCompare(a.date))) {
    const typeLabel = tx.type === 'deposit' ? (ar ? 'مدفوع' : 'Versement') : ar ? 'مسحوب' : 'Retrait';
    prRows.push([partnerMap.get(tx.partnerId)?.name || tx.partnerId, tx.date, typeLabel, tx.amount, tx.note || '']);
  }
  XLSX.utils.book_append_sheet(wb, makeSheet(prRows, ar, [24, 14, 14, 18, 28], [3]), ar ? 'دفتر الشركاء' : 'Associés');

  // Sheet 7: monthly & yearly analytics
  type Acc = { cash: number; bank: number; total: number; expenses: number; days: number; cashDays: number };
  const empty = (): Acc => ({ cash: 0, bank: 0, total: 0, expenses: 0, days: 0, cashDays: 0 });
  const monthlyMap = new Map<string, Acc>();
  const yearlyMap = new Map<string, Acc>();
  for (const row of consolidated) {
    for (const [map, key] of [
      [monthlyMap, row.date.slice(0, 7)],
      [yearlyMap, row.date.slice(0, 4)],
    ] as const) {
      const acc = map.get(key) || empty();
      acc.cash += row.cashSales;
      acc.bank += row.bankTotal;
      acc.total += row.totalSales;
      acc.expenses += row.expensesTotal;
      acc.days += 1;
      if (row.dailyRecord) acc.cashDays += 1;
      map.set(key, acc);
    }
  }
  const anaRows: CellValue[][] = [
    ar
      ? ['الفترة (شهري / سنوي)', 'الأيام المسجلة', 'أيام بسجل نقدي', 'المبيعات النقدية' + cur, 'صافي التطبيقات البنكية' + cur, 'إجمالي المبيعات' + cur, 'إجمالي المصاريف' + cur]
      : ['Période (Mois / Année)', 'Jours', 'Jours avec caisse', 'Ventes espèces' + cur, 'Net apps bancaires' + cur, 'Total ventes' + cur, 'Dépenses' + cur],
  ];
  for (const [m, v] of Array.from(monthlyMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))) {
    anaRows.push([m, v.days, v.cashDays, v.cash, v.bank, v.total, v.expenses]);
  }
  anaRows.push([]);
  for (const [y, v] of Array.from(yearlyMap.entries()).sort((a, b) => b[0].localeCompare(a[0]))) {
    anaRows.push([`${ar ? 'سنة' : 'Année'} ${y}`, v.days, v.cashDays, v.cash, v.bank, v.total, v.expenses]);
  }
  XLSX.utils.book_append_sheet(
    wb,
    makeSheet(anaRows, ar, [24, 14, 16, 20, 24, 20, 20], [3, 4, 5, 6]),
    ar ? 'التحليلات الشهرية والسنوية' : 'Analyses'
  );

  return wb;
}

export function exportExcelWorkbookFile(input: ExcelExportInput): string {
  const wb = buildExcelWorkbook(input);
  const filename = `pharmacy-accounting-${getTodayISO()}.xlsx`;
  const data = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  triggerAnchorDownload(
    new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename
  );
  return filename;
}
