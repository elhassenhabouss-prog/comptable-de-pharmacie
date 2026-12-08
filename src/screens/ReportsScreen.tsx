import React, { useMemo, useState } from 'react';
import { CreditCard, FileDown, FileSpreadsheet, FileText, Loader2, Share2 } from 'lucide-react';
import { Button, FieldLabel, MoneyText, Notice, Segmented, fieldClass } from '../components/FintechPrimitives';
import { t } from '../i18n/translations';
import {
  AppSettings,
  BankAppEntry,
  BankAppMeta,
  DailyRecord,
  Employee,
  EmployeePayment,
  Lang,
  Partner,
  PartnerTransaction,
  ReportPeriod,
} from '../types/accounting';
import {
  computeAnalyticsSummary,
  formatDateDisplay,
  getPeriodDateRange,
  getTodayISO,
  resolveBankAppList,
} from '../utils/accounting';

interface ReportsScreenProps {
  lang: Lang;
  settings: AppSettings;
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  employees: Employee[];
  employeePayments: EmployeePayment[];
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  lang,
  settings,
  dailyRecords,
  bankEntries,
  bankApps,
  employees,
  employeePayments,
  partners,
  partnerTransactions,
  onNotify,
}) => {
  const currency = settings.currency;
  const [reportCategory, setReportCategory] = useState<'financial' | 'banking'>('financial');
  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [referenceDate, setReferenceDate] = useState<string>(getTodayISO());
  const [customStart, setCustomStart] = useState<string>(getTodayISO());
  const [customEnd, setCustomEnd] = useState<string>(getTodayISO());
  const [busyPdf, setBusyPdf] = useState(false);

  const range = useMemo(
    () => getPeriodDateRange(period, referenceDate, customStart, customEnd),
    [period, referenceDate, customStart, customEnd]
  );

  const summary = useMemo(
    () => computeAnalyticsSummary(dailyRecords, bankEntries, range, bankApps),
    [dailyRecords, bankEntries, range, bankApps]
  );

  const dailyRecordForRef = useMemo(
    () => dailyRecords.find((r) => r.date === referenceDate) || null,
    [dailyRecords, referenceDate]
  );

  const bankEntriesForRef = useMemo(
    () => bankEntries.filter((b) => b.date === referenceDate),
    [bankEntries, referenceDate]
  );

  const periodBankEntries = useMemo(
    () =>
      bankEntries.filter(
        (b) => b.date >= range.startDate && b.date <= range.endDate
      ),
    [bankEntries, range]
  );

  const resolvedApps = useMemo(
    () => resolveBankAppList(bankApps, periodBankEntries, summary.bankAppTotals),
    [bankApps, periodBankEntries, summary.bankAppTotals]
  );

  const bankingBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of periodBankEntries) {
      counts.set(e.appId, (counts.get(e.appId) || 0) + 1);
    }
    return resolvedApps
      .filter((app) => !app.hidden || (summary.bankAppTotals[app.id] || 0) > 0)
      .map((app) => {
        const amount = summary.bankAppTotals[app.id] || 0;
        const share =
          summary.totalBankSales > 0
            ? Math.round((amount / summary.totalBankSales) * 1000) / 10
            : 0;
        return {
          app,
          amount,
          count: counts.get(app.id) || 0,
          share,
        };
      });
  }, [resolvedApps, periodBankEntries, summary.bankAppTotals, summary.totalBankSales]);

  const periods: Array<{ id: ReportPeriod; label: string }> = [
    { id: 'daily', label: t(lang, 'periodDaily') },
    { id: 'weekly', label: t(lang, 'periodWeekly') },
    { id: 'calendarWeek', label: t(lang, 'periodCalendarWeek') },
    { id: 'monthly', label: t(lang, 'periodMonthly') },
    { id: 'yearly', label: t(lang, 'periodYearly') },
    { id: 'custom', label: t(lang, 'periodCustom') },
  ];

  const handleExportPdf = async (shouldShare: boolean) => {
    if (busyPdf) return;
    try {
      setBusyPdf(true);
      // jsPDF + fonts are loaded only when a report is requested.
      const {
        generateBankingAppsPdfReport,
        generateDailyPdfReport,
        generatePeriodPdfReport,
        shareOrDownloadPdf,
        triggerBlobDownload,
      } = await import('../utils/pdfExport');
      const { blob, filename } =
        reportCategory === 'banking'
          ? await generateBankingAppsPdfReport({
              period,
              range,
              bankEntries,
              bankApps,
              settings,
              lang,
            })
          : period === 'daily'
            ? await generateDailyPdfReport({
                date: referenceDate,
                record: dailyRecordForRef,
                bankEntries: bankEntriesForRef,
                bankApps,
                settings,
                lang,
              })
            : await generatePeriodPdfReport({
                period,
                summary,
                bankApps,
                settings,
                lang,
              });

      if (shouldShare) {
        await shareOrDownloadPdf(blob, filename, settings.pharmacyName);
      } else {
        triggerBlobDownload(blob, filename);
      }
      onNotify('success', t(lang, 'pdfSuccess'));
    } catch {
      onNotify('error', t(lang, 'exportError'));
    } finally {
      setBusyPdf(false);
    }
  };

  const [busyExcel, setBusyExcel] = useState(false);
  const handleExportExcel = async () => {
    if (busyExcel) return;
    try {
      setBusyExcel(true);
      const { exportExcelWorkbookFile } = await import('../utils/excelExport');
      exportExcelWorkbookFile({
        dailyRecords,
        bankEntries,
        bankApps,
        employees,
        employeePayments,
        partners,
        partnerTransactions,
        pharmacyName: settings.pharmacyName,
        currency,
        lang,
      });
      onNotify('success', t(lang, 'excelSuccess'));
    } catch {
      onNotify('error', t(lang, 'exportError'));
    } finally {
      setBusyExcel(false);
    }
  };

  const ar = lang === 'ar';
  const daysCount = summary.days.length;

  const step = (n: number, title: string, body: React.ReactNode) => (
    <div className="flex gap-3">
      <span className="w-6 h-6 rounded-md border border-line-strong text-[12px] font-num font-semibold text-ink-2 flex items-center justify-center shrink-0 mt-0.5">
        {n}
      </span>
      <div className="flex-1 min-w-0">
        <div className="text-[14px] font-semibold text-ink mb-2.5">{title}</div>
        {body}
      </div>
    </div>
  );

  const typeOption = (id: 'financial' | 'banking', Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>, label: string, hint: string) => {
    const active = reportCategory === id;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={active}
        onClick={() => setReportCategory(id)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border text-start transition-colors ${
          active ? 'border-brand bg-brand-soft' : 'border-line hover:border-line-strong'
        }`}
      >
        <span className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${active ? 'border-brand' : 'border-line-strong'}`}>
          {active && <span className="w-2 h-2 rounded-full bg-brand" />}
        </span>
        <Icon className={`w-[18px] h-[18px] shrink-0 ${id === 'banking' ? 'text-bank' : 'text-brand'}`} strokeWidth={1.8} />
        <span className="min-w-0">
          <span className="block text-[14px] font-medium text-ink leading-snug">{label}</span>
          <span className="block text-[12px] text-muted leading-snug">{hint}</span>
        </span>
      </button>
    );
  };

  /** Preview line on the paper sheet: label ···· figure. */
  const paperLine = (label: React.ReactNode, amount: number, cls = 'text-[#0F2426]', strong = false) => (
    <div className="flex items-end gap-2 py-1.5">
      <span className={`text-[13px] ${strong ? 'font-semibold text-[#0F2426]' : 'text-[#2B3F41]'}`}>{label}</span>
      <span className="flex-1 border-b border-dotted border-[#C2CCCA] mb-1" aria-hidden="true" />
      <MoneyText amount={amount} className={`text-[13px] ${strong ? 'font-semibold' : ''} ${cls}`} />
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start ph-enter">
      {/* Composer */}
      <section className="lg:col-span-5 ph-card p-4 sm:p-5 space-y-5" aria-label={ar ? 'إعداد التقرير' : 'Composer le rapport'}>
        {step(
          1,
          t(lang, 'reportCategoryLabel'),
          <div role="radiogroup" className="space-y-2">
            {typeOption('financial', FileText, t(lang, 'reportCategoryFinancial'), ar ? 'الصندوق والمصاريف والتطبيقات والمجموع' : 'Caisse, dépenses, banques et total')}
            {typeOption('banking', CreditCard, t(lang, 'reportCategoryBanking'), ar ? 'التطبيقات البنكية فقط، خارج الصندوق' : 'Applications bancaires seules, hors caisse')}
          </div>
        )}

        {step(
          2,
          t(lang, 'reportType'),
          <Segmented value={period} onChange={setPeriod} size="sm" options={periods.map((p) => ({ value: p.id, label: p.label }))} />
        )}

        {step(
          3,
          period === 'custom' ? (ar ? 'الفترة' : 'Période') : t(lang, 'date'),
          period !== 'custom' ? (
            <div>
              <input
                id="rep-ref"
                type="date"
                dir="ltr"
                aria-label={t(lang, 'date')}
                value={referenceDate}
                onChange={(e) => setReferenceDate(e.target.value)}
                className={fieldClass('text-[14px]')}
              />
              <p className="mt-1.5 text-[12px] text-muted">
                {ar ? 'الفترة المحسوبة' : 'Période calculée'}:{' '}
                <span dir="ltr" className="font-num text-ink-2">
                  {formatDateDisplay(range.startDate)} → {formatDateDisplay(range.endDate)}
                </span>
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <FieldLabel htmlFor="rep-from">{t(lang, 'fromDate')}</FieldLabel>
                <input id="rep-from" type="date" dir="ltr" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className={fieldClass('text-[14px]')} />
              </div>
              <div>
                <FieldLabel htmlFor="rep-to">{t(lang, 'toDate')}</FieldLabel>
                <input id="rep-to" type="date" dir="ltr" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className={fieldClass('text-[14px]')} />
              </div>
            </div>
          )
        )}

        <div className="pt-4 border-t border-line space-y-2">
          {daysCount === 0 && reportCategory === 'financial' && (
            <Notice tone="warn">{ar ? 'لا توجد أيام مسجلة في هذه الفترة؛ سيكون التقرير فارغًا.' : 'Aucun jour enregistré sur cette période : le rapport sera vide.'}</Notice>
          )}
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Button size="lg" disabled={busyPdf} onClick={() => void handleExportPdf(false)}>
              {busyPdf ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <FileDown className="w-[18px] h-[18px]" />}
              {busyPdf ? t(lang, 'exportingWait') : t(lang, 'exportPdfBtn')}
            </Button>
            <Button variant="secondary" size="lg" icon={Share2} disabled={busyPdf} onClick={() => void handleExportPdf(true)}>
              <span className="hidden sm:inline">{t(lang, 'sharePdfBtn')}</span>
            </Button>
          </div>
          <Button variant="ghost" block icon={FileSpreadsheet} disabled={busyExcel} onClick={() => void handleExportExcel()}>
            {t(lang, 'exportExcelBtn')}
          </Button>
        </div>
      </section>

      {/* Paper preview: mirrors the printed sheet */}
      <section className="lg:col-span-7 lg:sticky lg:top-6" aria-label={t(lang, 'reportPreviewTitle')}>
        <div className="flex items-center justify-between mb-2 px-1">
          <span className="ph-eyebrow">{t(lang, 'reportPreviewTitle')}</span>
          <span className="text-[12px] text-muted">
            <span className="font-num">{daysCount}</span> {ar ? 'يوم مسجل' : 'jour(s) enregistré(s)'}
          </span>
        </div>
        <div className="rounded-md bg-surface-3 p-3 sm:p-5">
          <div className="mx-auto max-w-[520px] bg-white text-[#0F2426] rounded-[3px] shadow-[0_1px_3px_rgba(15,36,38,0.15),0_8px_24px_-12px_rgba(15,36,38,0.3)] px-5 sm:px-7 py-6">
            <div className="flex items-start justify-between gap-3 pb-3 border-b-2 border-[#0B5C66]">
              <div className="min-w-0">
                <div className="text-[16px] font-semibold break-words">{settings.pharmacyName}</div>
                <div className="text-[11px] text-[#5E7072] mt-0.5">
                  {reportCategory === 'financial' ? t(lang, 'reportCategoryFinancial') : t(lang, 'reportCategoryBanking')} ·{' '}
                  {periods.find((p) => p.id === period)?.label}
                </div>
              </div>
              <span dir="ltr" className="font-num text-[11px] text-[#2B3F41] shrink-0 pt-1">
                {formatDateDisplay(range.startDate)} → {formatDateDisplay(range.endDate)}
              </span>
            </div>

            {reportCategory === 'financial' ? (
              <div className="pt-3">
                {paperLine(t(lang, 'kpiCashSales'), summary.totalCashSales, 'text-[#0B5C66]')}
                {paperLine(t(lang, 'kpiExpenses'), summary.totalExpenses, 'text-[#B0602A]')}
                {paperLine(t(lang, 'kpiBankSales'), summary.totalBankSales, 'text-[#3E5BD6]')}
                <div className="mt-2 pt-2 border-t-[3px] border-double border-[#C2CCCA]">
                  {paperLine(t(lang, 'kpiTotalSales'), summary.totalOverallSales, 'text-[#0F2426]', true)}
                </div>
              </div>
            ) : (
              <div className="pt-3">
                {bankingBreakdown.length === 0 ? (
                  <p className="text-[12px] text-[#5E7072] py-3">{t(lang, 'noData')}</p>
                ) : (
                  bankingBreakdown.map(({ app, amount, count, share }) => (
                    <div key={app.id} className="flex items-end gap-2 py-1.5">
                      <span className="w-1.5 h-3.5 rounded-[1px] shrink-0 mb-0.5" style={{ backgroundColor: app.color || '#3E5BD6' }} aria-hidden="true" />
                      <span className="text-[13px] text-[#2B3F41]">
                        {ar ? app.nameAr : app.nameFr} <span className="font-num text-[10px] text-[#95A3A4]">({count})</span>
                      </span>
                      <span className="flex-1 border-b border-dotted border-[#C2CCCA] mb-1" aria-hidden="true" />
                      <span dir="ltr" className="font-num text-[10px] text-[#95A3A4] mb-px">
                        {share}%
                      </span>
                      <MoneyText amount={amount} className="text-[13px]" />
                    </div>
                  ))
                )}
                <div className="mt-2 pt-2 border-t-[3px] border-double border-[#C2CCCA]">
                  {paperLine(t(lang, 'kpiBankSales'), summary.totalBankSales, 'text-[#3E5BD6]', true)}
                </div>
                <p className="mt-2 text-[10px] text-[#5E7072]">
                  {ar ? 'عدد العمليات' : 'Opérations'}: <span className="font-num">{periodBankEntries.length}</span>
                </p>
              </div>
            )}

            <div className="mt-5 pt-2 border-t border-[#E9EDEC] flex items-center justify-between text-[10px] text-[#95A3A4]">
              <span>{t(lang, 'appName')}</span>
              <span>{currency}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
