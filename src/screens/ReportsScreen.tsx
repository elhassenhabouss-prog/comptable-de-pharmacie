import React, { useMemo, useState } from 'react';
import { CreditCard, FileSpreadsheet, FileText, Loader2, Share2 } from 'lucide-react';
import { FintechCard, MoneyText } from '../components/FintechPrimitives';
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

  return (
    <div className="space-y-4">
      <FintechCard className="p-4 sm:p-5 space-y-4">
        <div className="space-y-2">
          <span className="block text-xs font-bold text-[#5C6863] dark:text-[#94A29C]">
            {t(lang, 'reportCategoryLabel')}
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setReportCategory('financial')}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                reportCategory === 'financial'
                  ? 'bg-[#18221E] dark:bg-[#23312C] text-white border-[#18221E] dark:border-[#2E3F39]'
                  : 'bg-[#F3F5F3] dark:bg-[#0F1513] text-[#131B18] dark:text-[#E5EBE8] border-[#E3E7E4] dark:border-[#26312E]'
              }`}
            >
              <FileText className="w-4 h-4 text-[#10B981]" />
              <span>{t(lang, 'reportCategoryFinancial')}</span>
            </button>
            <button
              type="button"
              onClick={() => setReportCategory('banking')}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                reportCategory === 'banking'
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : 'bg-[#F3F5F3] dark:bg-[#0F1513] text-[#131B18] dark:text-[#E5EBE8] border-[#E3E7E4] dark:border-[#26312E]'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>{t(lang, 'reportCategoryBanking')}</span>
            </button>
          </div>
        </div>

        <div className="space-y-2.5 pt-3 border-t border-[#EDF0ED] dark:border-[#222D2A]">
          <span className="block text-xs font-bold text-[#5C6863] dark:text-[#94A29C]">
            {t(lang, 'reportType')}
          </span>
          <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] w-fit max-w-full">
            {periods.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                  period === p.id
                    ? 'bg-[#059669] text-white'
                    : 'text-[#5C6863] dark:text-[#94A29C] hover:text-[#131B18] dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period !== 'custom' ? (
            <div className="flex items-center gap-2 pt-1">
              <label className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'date')}:
              </label>
              <input
                type="date"
                dir="ltr"
                value={referenceDate}
                onChange={(e) => setReferenceDate(e.target.value)}
                className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs sm:text-sm font-num"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold">{t(lang, 'fromDate')}</label>
                <input
                  type="date"
                  dir="ltr"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-[44px] px-2.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs font-num"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold">{t(lang, 'toDate')}</label>
                <input
                  type="date"
                  dir="ltr"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-[44px] px-2.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs font-num"
                />
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
          <button
            type="button"
            disabled={busyPdf}
            onClick={() => void handleExportPdf(false)}
            className="h-[44px] px-4 rounded-xl bg-[#18221E] hover:bg-[#23312C] dark:bg-[#23312C] dark:hover:bg-[#2D3E38] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
          >
            {busyPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4 text-[#10B981]" />}
            <span>{busyPdf ? t(lang, 'exportingWait') : t(lang, 'exportPdfBtn')}</span>
          </button>

          <button
            type="button"
            disabled={busyPdf}
            onClick={() => void handleExportPdf(true)}
            className="h-[44px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
          >
            <Share2 className="w-4 h-4" />
            <span>{t(lang, 'sharePdfBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={busyExcel}
            className="h-[44px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{t(lang, 'exportExcelBtn')}</span>
          </button>
        </div>
      </FintechCard>

      <FintechCard className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF0ED] dark:border-[#222D2A] pb-2.5">
          <h3 className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white">
            {t(lang, 'reportPreviewTitle')}
          </h3>
          <span className="text-xs font-num text-[#5C6863] dark:text-[#94A29C]" dir="ltr">
            {formatDateDisplay(range.startDate)} → {formatDateDisplay(range.endDate)}
          </span>
        </div>

        {reportCategory === 'financial' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
              <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                {t(lang, 'kpiCashSales')}
              </div>
              <MoneyText amount={summary.totalCashSales} currency={currency} className="text-sm sm:text-base font-bold mt-1" />
            </div>
            <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
              <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                {t(lang, 'kpiBankSales')}
              </div>
              <MoneyText amount={summary.totalBankSales} currency={currency} className="text-sm sm:text-base font-bold text-[#0D9488] dark:text-teal-300 mt-1" />
            </div>
            <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15">
              <div className="text-[11px] font-semibold text-[#047857] dark:text-emerald-300 leading-snug">
                {t(lang, 'kpiTotalSales')}
              </div>
              <MoneyText amount={summary.totalOverallSales} currency={currency} className="text-sm sm:text-base font-bold text-[#059669] dark:text-emerald-400 mt-1" />
            </div>
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30">
              <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                {t(lang, 'kpiExpenses')}
              </div>
              <MoneyText amount={summary.totalExpenses} currency={currency} className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-300 mt-1" />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15">
                <div className="text-[11px] font-semibold text-[#047857] dark:text-emerald-300 leading-snug">
                  {t(lang, 'kpiBankSales')}
                </div>
                <MoneyText
                  amount={summary.totalBankSales}
                  currency={currency}
                  className="text-sm sm:text-base font-bold text-[#059669] dark:text-emerald-400 mt-1"
                />
              </div>
              <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
                <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                  {t(lang, 'allRecentBankEntries')}
                </div>
                <div className="text-sm sm:text-base font-bold font-num mt-1">
                  {periodBankEntries.length}
                </div>
              </div>
            </div>

            {bankingBreakdown.length > 0 && (
              <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                {bankingBreakdown.map(({ app, amount, count, share }) => (
                  <div key={app.id} className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: app.color || '#059669' }}
                      />
                      <span className="font-bold text-[#131B18] dark:text-white truncate">
                        {lang === 'ar' ? app.nameAr : app.nameFr}
                      </span>
                      <span className="text-[11px] font-num text-[#5C6863] dark:text-[#94A29C]">
                        ({count})
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span dir="ltr" className="text-[11px] font-num text-[#5C6863] dark:text-[#94A29C]">
                        {share}%
                      </span>
                      <MoneyText amount={amount} currency={currency} className="font-bold text-[#059669] dark:text-emerald-400" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </FintechCard>
    </div>
  );
};
