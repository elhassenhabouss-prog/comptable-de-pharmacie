import React, { useMemo, useState } from 'react';
import { CreditCard, FileDown, FileSpreadsheet, FileText, Loader2, Share2 } from 'lucide-react';
import { Button, FieldLabel, MoneyText, fieldClass } from '../components/FintechPrimitives';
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

  const categoryTile = (
    id: 'financial' | 'banking',
    Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>,
    label: string,
    tone: 'brand' | 'bank'
  ) => {
    const active = reportCategory === id;
    return (
      <button
        type="button"
        onClick={() => setReportCategory(id)}
        aria-pressed={active}
        className={`relative p-3.5 rounded-2xl border text-start transition-all flex flex-col sm:flex-row items-start sm:items-center gap-2.5 sm:gap-3 min-h-[104px] sm:min-h-0 ${
          active ? 'bg-night border-night text-white shadow-[0_10px_24px_-16px_rgba(22,24,27,0.8)]' : 'bg-surface-2 border-transparent text-ink hover:border-line-strong'
        }`}
      >
        <span
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            active ? (tone === 'brand' ? 'bg-[#3CC48E] text-[#04231A]' : 'bg-[#8C9BFF] text-[#10163A]') : tone === 'brand' ? 'bg-brand-soft text-brand' : 'bg-bank-soft text-bank'
          }`}
        >
          <Icon className="w-5 h-5" strokeWidth={1.9} />
        </span>
        <span className="text-[13px] font-semibold leading-snug">{label}</span>
      </button>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start ph-enter">
      {/* Configuration */}
      <div className="lg:col-span-5 ph-card p-4 sm:p-5 space-y-5">
        <div>
          <div className="ph-eyebrow mb-2">{t(lang, 'reportCategoryLabel')}</div>
          <div className="grid grid-cols-2 gap-2">
            {categoryTile('financial', FileText, t(lang, 'reportCategoryFinancial'), 'brand')}
            {categoryTile('banking', CreditCard, t(lang, 'reportCategoryBanking'), 'bank')}
          </div>
        </div>

        <div>
          <div className="ph-eyebrow mb-2">{t(lang, 'reportType')}</div>
          <div className="grid grid-cols-3 gap-1.5">
            {periods.map((p) => {
              const active = period === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  aria-pressed={active}
                  className={`min-h-10 px-2 py-1.5 rounded-xl text-[12px] font-semibold leading-tight transition-colors ${
                    active ? 'bg-ink text-canvas' : 'bg-surface-2 text-muted hover:text-ink'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {period !== 'custom' ? (
          <div>
            <FieldLabel htmlFor="rep-ref">{t(lang, 'date')}</FieldLabel>
            <input id="rep-ref" type="date" dir="ltr" value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} className={fieldClass('font-num text-sm')} />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <FieldLabel htmlFor="rep-from">{t(lang, 'fromDate')}</FieldLabel>
              <input id="rep-from" type="date" dir="ltr" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className={fieldClass('font-num text-sm')} />
            </div>
            <div>
              <FieldLabel htmlFor="rep-to">{t(lang, 'toDate')}</FieldLabel>
              <input id="rep-to" type="date" dir="ltr" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className={fieldClass('font-num text-sm')} />
            </div>
          </div>
        )}

        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-2">
            <Button variant="night" size="lg" disabled={busyPdf} onClick={() => void handleExportPdf(false)}>
              {busyPdf ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <FileDown className="w-[18px] h-[18px] text-accent" />}
              {busyPdf ? t(lang, 'exportingWait') : t(lang, 'exportPdfBtn')}
            </Button>
            <Button variant="bank" size="lg" icon={Share2} disabled={busyPdf} onClick={() => void handleExportPdf(true)}>
              {t(lang, 'sharePdfBtn')}
            </Button>
          </div>
          <Button variant="secondary" size="lg" block icon={FileSpreadsheet} disabled={busyExcel} onClick={() => void handleExportExcel()}>
            {t(lang, 'exportExcelBtn')}
          </Button>
        </div>
      </div>

      {/* Preview — rendered like the PDF sheet */}
      <section className="lg:col-span-7 lg:sticky lg:top-24">
        <div className="ph-eyebrow mb-2 px-1">{t(lang, 'reportPreviewTitle')}</div>
        <div className="rounded-[1.25rem] bg-surface border border-line overflow-hidden shadow-[0_24px_48px_-32px_rgba(23,24,26,0.45)]">
          {/* sheet header */}
          <div className="bg-night text-white px-5 py-4 flex items-center justify-between gap-3 relative">
            <div className="min-w-0">
              <div className="text-[15px] font-semibold truncate">{settings.pharmacyName}</div>
              <div className="text-[11px] text-white/55 mt-0.5">
                {reportCategory === 'financial' ? t(lang, 'reportCategoryFinancial') : t(lang, 'reportCategoryBanking')} ·{' '}
                {periods.find((p) => p.id === period)?.label}
              </div>
            </div>
            <span dir="ltr" className="font-num text-[11px] text-white/75 rounded-full bg-white/10 px-2.5 py-1 shrink-0">
              {formatDateDisplay(range.startDate)} → {formatDateDisplay(range.endDate)}
            </span>
            <span className="absolute bottom-0 inset-x-0 h-[3px] bg-accent" aria-hidden="true" />
          </div>

          <div className="p-4 sm:p-5 space-y-4">
            {reportCategory === 'financial' ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { label: t(lang, 'kpiCashSales'), amount: summary.totalCashSales, edge: 'bg-brand', cls: 'text-ink' },
                    { label: t(lang, 'kpiBankSales'), amount: summary.totalBankSales, edge: 'bg-bank', cls: 'text-bank' },
                    { label: t(lang, 'kpiExpenses'), amount: summary.totalExpenses, edge: 'bg-exp', cls: 'text-exp' },
                    { label: t(lang, 'kpiTotalSales'), amount: summary.totalOverallSales, edge: 'bg-accent', cls: 'text-ink' },
                  ].map((k) => (
                    <div key={k.label} className="relative rounded-xl bg-surface-2 ps-4 pe-3 py-3 overflow-hidden">
                      <span className={`absolute inset-y-0 start-0 w-1 ${k.edge}`} aria-hidden="true" />
                      <div className="text-[11px] text-muted leading-snug">{k.label}</div>
                      <MoneyText amount={k.amount} currency={currency} className={`block mt-1 text-[15px] sm:text-[16px] font-semibold ${k.cls}`} currencyClassName="text-[10px] text-faint ms-0.5" />
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between rounded-xl bg-night text-white px-4 py-3">
                  <span className="text-[12.5px] text-white/70">{t(lang, 'kpiTotalSales')}</span>
                  <MoneyText amount={summary.totalOverallSales} currency={currency} className="text-[18px] font-semibold text-accent" currencyClassName="text-[10px] text-white/50 ms-1" />
                </div>
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="relative rounded-xl bg-surface-2 ps-4 pe-3 py-3 overflow-hidden">
                    <span className="absolute inset-y-0 start-0 w-1 bg-bank" aria-hidden="true" />
                    <div className="text-[11px] text-muted leading-snug">{t(lang, 'kpiBankSales')}</div>
                    <MoneyText amount={summary.totalBankSales} currency={currency} className="block mt-1 text-[16px] font-semibold text-bank" currencyClassName="text-[10px] text-faint ms-0.5" />
                  </div>
                  <div className="relative rounded-xl bg-surface-2 ps-4 pe-3 py-3 overflow-hidden">
                    <span className="absolute inset-y-0 start-0 w-1 bg-line-strong" aria-hidden="true" />
                    <div className="text-[11px] text-muted leading-snug">{t(lang, 'allRecentBankEntries')}</div>
                    <div className="mt-1 text-[16px] font-semibold font-num text-ink">{periodBankEntries.length}</div>
                  </div>
                </div>

                {bankingBreakdown.length > 0 && (
                  <div className="rounded-xl border border-line overflow-hidden">
                    <ul className="divide-y divide-line-soft">
                      {bankingBreakdown.map(({ app, amount, count, share }) => (
                        <li key={app.id} className="px-3.5 py-2.5 flex items-center gap-2.5 text-[12.5px]">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: app.color || '#3D4FB5' }} />
                          <span className="font-medium text-ink truncate flex-1 min-w-0">
                            {lang === 'ar' ? app.nameAr : app.nameFr}{' '}
                            <span className="font-num text-[11px] text-faint">({count})</span>
                          </span>
                          <span className="hidden sm:block w-20 h-1.5 rounded-full bg-surface-3 overflow-hidden" dir="ltr" aria-hidden="true">
                            <span className="block h-full bg-bank" style={{ width: `${share}%` }} />
                          </span>
                          <span dir="ltr" className="font-num text-[11px] text-faint w-11 text-end">
                            {share}%
                          </span>
                          <MoneyText amount={amount} className="font-semibold text-ink w-20 text-end" />
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center justify-between px-3.5 py-2.5 bg-bank-soft">
                      <span className="text-[12px] font-semibold text-bank-ink">{t(lang, 'kpiBankSales')}</span>
                      <MoneyText amount={summary.totalBankSales} currency={currency} className="text-[14px] font-semibold text-bank-ink" currencyClassName="text-[10px] ms-0.5 opacity-70" />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
