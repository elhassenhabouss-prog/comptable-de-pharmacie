import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, BarChart3, Info } from 'lucide-react';
import { DateText, FintechCard, MoneyText } from '../components/FintechPrimitives';
import { t } from '../i18n/translations';
import { BankAppEntry, BankAppMeta, DailyRecord, Lang, ReportPeriod } from '../types/accounting';
import {
  computeAnalyticsSummary,
  computePeriodComparison,
  formatDateDisplay,
  formatMoney,
  getPeriodDateRange,
  getPreviousEquivalentRange,
  getTodayISO,
  resolveBankAppList,
} from '../utils/accounting';

interface AnalyticsScreenProps {
  lang: Lang;
  currency: string;
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
}

export const AnalyticsScreen: React.FC<AnalyticsScreenProps> = ({
  lang,
  currency,
  dailyRecords,
  bankEntries,
  bankApps,
}) => {
  const [period, setPeriod] = useState<ReportPeriod>('monthly');
  const [referenceDate, setReferenceDate] = useState<string>(getTodayISO());
  const [customStart, setCustomStart] = useState<string>(getTodayISO());
  const [customEnd, setCustomEnd] = useState<string>(getTodayISO());

  const [showMonthlyCash, setShowMonthlyCash] = useState(true);
  const [showMonthlyBank, setShowMonthlyBank] = useState(true);
  const [showMonthlyTotal, setShowMonthlyTotal] = useState(true);

  const [compMode, setCompMode] = useState<'auto' | 'custom'>('auto');
  const [compAStart, setCompAStart] = useState<string>(getTodayISO());
  const [compAEnd, setCompAEnd] = useState<string>(getTodayISO());
  const [compBStart, setCompBStart] = useState<string>(getTodayISO());
  const [compBEnd, setCompBEnd] = useState<string>(getTodayISO());

  const currentRange = useMemo(
    () => getPeriodDateRange(period, referenceDate, customStart, customEnd),
    [period, referenceDate, customStart, customEnd]
  );

  const prevRange = useMemo(
    () => getPreviousEquivalentRange(period, currentRange),
    [period, currentRange]
  );

  const summary = useMemo(
    () => computeAnalyticsSummary(dailyRecords, bankEntries, currentRange, bankApps),
    [dailyRecords, bankEntries, currentRange, bankApps]
  );

  const allTimeMonthly = useMemo(
    () =>
      computeAnalyticsSummary(
        dailyRecords,
        bankEntries,
        { startDate: '1970-01-01', endDate: '2999-12-31' },
        bankApps
      ).monthlySeries.map((m) => ({
        ...m,
        monthLabel: `${m.month.slice(5, 7)}/${m.month.slice(0, 4)}`,
      })),
    [dailyRecords, bankEntries, bankApps]
  );

  const trendSeries = useMemo(
    () =>
      summary.days.map((d) => ({
        ...d,
        shortDate: formatDateDisplay(d.date).slice(0, 5),
        fullDate: formatDateDisplay(d.date),
      })),
    [summary.days]
  );

  const resolvedApps = useMemo(
    () => resolveBankAppList(bankApps, bankEntries, summary.bankAppTotals),
    [bankApps, bankEntries, summary.bankAppTotals]
  );

  const bankDistData = useMemo(() => {
    const items = resolvedApps
      .map((app) => ({
        id: app.id,
        name: lang === 'ar' ? app.nameAr : app.nameFr,
        value: summary.bankAppTotals[app.id] || 0,
        color: app.id === 'bankily' ? '#059669' : app.color || '#0D9488',
      }))
      .filter((d) => d.value > 0);
    const total = items.reduce((acc, i) => acc + i.value, 0);
    return items.map((item) => ({
      ...item,
      share: total > 0 ? Math.round((item.value / total) * 1000) / 10 : 0,
    }));
  }, [resolvedApps, summary.bankAppTotals, lang]);

  // Cash vs Bank payment method distribution (from real period totals)
  const paymentMix = useMemo(() => {
    const posCash = Math.max(0, summary.totalCashSales);
    const posBank = Math.max(0, summary.totalBankSales);
    const denom = posCash + posBank;
    const cashPct = denom > 0 ? Math.round((posCash / denom) * 1000) / 10 : 0;
    const bankPct = denom > 0 ? Math.round((posBank / denom) * 1000) / 10 : 0;
    return { denom, cashPct, bankPct };
  }, [summary.totalCashSales, summary.totalBankSales]);

  const compRangeA = useMemo(
    () =>
      compMode === 'auto'
        ? currentRange
        : getPeriodDateRange('custom', referenceDate, compAStart, compAEnd),
    [compMode, currentRange, referenceDate, compAStart, compAEnd]
  );

  const compRangeB = useMemo(
    () =>
      compMode === 'auto'
        ? prevRange
        : getPeriodDateRange('custom', referenceDate, compBStart, compBEnd),
    [compMode, prevRange, referenceDate, compBStart, compBEnd]
  );

  const compSummaryA = useMemo(
    () =>
      compMode === 'auto'
        ? summary
        : computeAnalyticsSummary(dailyRecords, bankEntries, compRangeA, bankApps),
    [compMode, summary, dailyRecords, bankEntries, compRangeA, bankApps]
  );

  const compSummaryB = useMemo(
    () => computeAnalyticsSummary(dailyRecords, bankEntries, compRangeB, bankApps),
    [dailyRecords, bankEntries, compRangeB, bankApps]
  );

  const comparisonResult = useMemo(
    () => computePeriodComparison(compSummaryA, compSummaryB),
    [compSummaryA, compSummaryB]
  );

  const comparisonChartData = useMemo(
    () => [
      {
        name: t(lang, 'seriesCashSales'),
        current: compSummaryA.totalCashSales,
        previous: compSummaryB.totalCashSales,
      },
      {
        name: t(lang, 'seriesBankSales'),
        current: compSummaryA.totalBankSales,
        previous: compSummaryB.totalBankSales,
      },
      {
        name: t(lang, 'seriesTotalSales'),
        current: compSummaryA.totalOverallSales,
        previous: compSummaryB.totalOverallSales,
      },
    ],
    [compSummaryA, compSummaryB, lang]
  );

  const metricLabel = (key: 'cashSales' | 'bankSales' | 'totalSales' | 'expenses') => {
    if (key === 'cashSales') return t(lang, 'seriesCashSales');
    if (key === 'bankSales') return t(lang, 'seriesBankSales');
    if (key === 'totalSales') return t(lang, 'seriesTotalSales');
    return t(lang, 'kpiExpenses');
  };

  const periods: Array<{ id: ReportPeriod; label: string }> = [
    { id: 'daily', label: t(lang, 'periodDaily') },
    { id: 'weekly', label: t(lang, 'periodWeekly') },
    { id: 'calendarWeek', label: t(lang, 'periodCalendarWeek') },
    { id: 'monthly', label: t(lang, 'periodMonthly') },
    { id: 'yearly', label: t(lang, 'periodYearly') },
    { id: 'custom', label: t(lang, 'periodCustom') },
  ];

  const primaryKpis = [
    {
      label: t(lang, 'kpiTotalSales'),
      amount: summary.totalOverallSales,
      accent: 'text-[#059669] dark:text-emerald-400',
      highlight: true,
    },
    {
      label: t(lang, 'kpiCashSales'),
      amount: summary.totalCashSales,
      accent: 'text-[#131B18] dark:text-white',
      highlight: false,
    },
    {
      label: t(lang, 'kpiBankSales'),
      amount: summary.totalBankSales,
      accent: 'text-[#0D9488] dark:text-teal-300',
      highlight: false,
    },
    {
      label: t(lang, 'kpiAvgDaily'),
      amount: summary.averageDailySales,
      accent: 'text-[#131B18] dark:text-[#E5EBE8]',
      highlight: false,
    },
  ];

  const tooltipStyle = {
    backgroundColor: '#131917',
    border: '1px solid #26312E',
    borderRadius: '10px',
    color: '#F1F5F3',
    fontSize: '12px',
  };

  return (
    <div className="space-y-4">
      {/* Period Selector */}
      <FintechCard className="p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
            {periods.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`min-h-[38px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                  period === p.id
                    ? 'bg-[#059669] text-white'
                    : 'text-[#5C6863] dark:text-[#94A29C] hover:text-[#131B18] dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="text-[11px] font-num text-[#5C6863] dark:text-[#94A29C]" dir="ltr">
            {formatDateDisplay(currentRange.startDate)} → {formatDateDisplay(currentRange.endDate)}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {period !== 'custom' ? (
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'date')}
              </label>
              <input
                type="date"
                dir="ltr"
                value={referenceDate}
                onChange={(e) => setReferenceDate(e.target.value)}
                className="h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs sm:text-sm font-num"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold">{t(lang, 'fromDate')}</label>
                <input
                  type="date"
                  dir="ltr"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="h-[42px] px-2.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs font-num"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label className="text-xs font-semibold">{t(lang, 'toDate')}</label>
                <input
                  type="date"
                  dir="ltr"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="h-[42px] px-2.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs font-num"
                />
              </div>
            </div>
          )}
        </div>
      </FintechCard>

      {/* Primary 4 KPI Cards (Non-Truncated) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {primaryKpis.map((kpi) => (
          <FintechCard
            key={kpi.label}
            className={`p-4 ${
              kpi.highlight
                ? 'bg-[#ECFDF5]/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-700/40'
                : ''
            }`}
          >
            <div className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] leading-snug">
              {kpi.label}
            </div>
            <div className={`text-lg sm:text-xl font-bold mt-1.5 ${kpi.accent}`}>
              <MoneyText amount={kpi.amount} currency={currency} />
            </div>
          </FintechCard>
        ))}
      </div>

      {/* Payment Method Mix (Cash vs Bank) + Secondary Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <FintechCard className="lg:col-span-5 p-4 space-y-2.5">
          <div className="text-xs font-bold text-[#131B18] dark:text-white">
            {t(lang, 'paymentMixTitle')}
          </div>
          {paymentMix.denom === 0 ? (
            <p className="text-xs text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'noData')}</p>
          ) : (
            <div className="space-y-2">
              <div className="h-2.5 w-full rounded-full bg-[#F3F5F3] dark:bg-[#1A2220] overflow-hidden flex">
                <div
                  className="h-full bg-[#059669] transition-all duration-300"
                  style={{ width: `${paymentMix.cashPct}%` }}
                />
                <div
                  className="h-full bg-[#0D9488] transition-all duration-300"
                  style={{ width: `${paymentMix.bankPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#059669]" />
                  <span>{t(lang, 'cashShareLabel')}:</span>
                  <span className="font-num font-bold">{paymentMix.cashPct}%</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#0D9488]" />
                  <span>{t(lang, 'bankShareLabel')}:</span>
                  <span className="font-num font-bold">{paymentMix.bankPct}%</span>
                </span>
              </div>
            </div>
          )}
        </FintechCard>

        <FintechCard className="lg:col-span-7 p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <div className="text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'kpiExpenses')}</div>
            <MoneyText
              amount={summary.totalExpenses}
              currency={currency}
              className="font-bold text-amber-600 dark:text-amber-400 mt-0.5"
            />
          </div>
          <div>
            <div className="text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'kpiHighestDay')}</div>
            <div className="font-bold mt-0.5">
              {summary.highestDay ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <MoneyText amount={summary.highestDay.totalSales} currency={currency} className="text-[#059669] dark:text-emerald-400" />
                  <DateText isoDate={summary.highestDay.date} className="text-[11px] text-[#5C6863] dark:text-[#94A29C]" />
                </div>
              ) : (
                '-'
              )}
            </div>
          </div>
          <div>
            <div className="text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'kpiLowestDay')}</div>
            <div className="font-bold mt-0.5">
              {summary.lowestDay ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <MoneyText amount={summary.lowestDay.totalSales} currency={currency} />
                  <DateText isoDate={summary.lowestDay.date} className="text-[11px] text-[#5C6863] dark:text-[#94A29C]" />
                </div>
              ) : (
                '-'
              )}
            </div>
          </div>
          <div>
            <div className="text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'kpiDaysCount')}</div>
            <div className="font-bold font-num text-sm mt-0.5">{summary.recordedDaysCount}</div>
          </div>
        </FintechCard>
      </div>

      {/* Accounting Notice */}
      <FintechCard className="p-3 text-[11px] text-[#5C6863] dark:text-[#94A29C] flex items-start gap-2">
        <Info className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
        <span>{t(lang, 'analyticsAccountingNotice')}</span>
      </FintechCard>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Chart 1: Daily Sales Trend */}
        <FintechCard className="p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
              {t(lang, 'chartSalesTrend')}
            </h3>
            <span className="text-[11px] font-num text-[#5C6863] dark:text-[#94A29C]">
              {summary.recordedDaysCount} {t(lang, 'daysCountLabel')}
            </span>
          </div>
          {trendSeries.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center gap-1.5 text-xs text-[#5C6863] dark:text-[#94A29C]">
              <BarChart3 className="w-5 h-5 text-[#059669]" />
              <span>{t(lang, 'noData')}</span>
            </div>
          ) : (
            <div className="w-full overflow-x-auto pb-1" dir="ltr">
              <div
                className="h-56 sm:h-64"
                style={{
                  minWidth: trendSeries.length > 10 ? `${trendSeries.length * 46}px` : '100%',
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                    <XAxis dataKey="shortDate" tick={{ fontSize: 10, fill: '#5C6863' }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 10, fill: '#5C6863' }} width={52} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelFormatter={(_label, payload) => {
                        const row = payload?.[0]?.payload as { fullDate?: string } | undefined;
                        return row?.fullDate || String(_label ?? '');
                      }}
                      formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Line
                      type="monotone"
                      dataKey="totalSales"
                      name={t(lang, 'totalDailySales')}
                      stroke="#059669"
                      strokeWidth={2.5}
                      dot={{ r: 3 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="cashSales"
                      name={t(lang, 'cashSalesResult')}
                      stroke="#0D9488"
                      strokeWidth={2}
                      dot={{ r: 2 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="bankTotal"
                      name={t(lang, 'seriesBankSales')}
                      stroke="#6366F1"
                      strokeWidth={1.8}
                      dot={{ r: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </FintechCard>

        {/* Chart 2: Monthly Sales */}
        <FintechCard className="p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
              {t(lang, 'chartMonthlySales')}
            </h3>
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => setShowMonthlyCash((v) => !v)}
                className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                  showMonthlyCash
                    ? 'bg-[#1F2925] text-white border-[#1F2925] dark:bg-[#2A3732] dark:border-[#2A3732]'
                    : 'text-[#5C6863] border-[#DCE2DE] dark:border-[#26312E]'
                }`}
              >
                {t(lang, 'seriesCashSales')}
              </button>
              <button
                type="button"
                onClick={() => setShowMonthlyBank((v) => !v)}
                className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                  showMonthlyBank
                    ? 'bg-[#0D9488] text-white border-[#0D9488]'
                    : 'text-[#5C6863] border-[#DCE2DE] dark:border-[#26312E]'
                }`}
              >
                {t(lang, 'seriesBankSales')}
              </button>
              <button
                type="button"
                onClick={() => setShowMonthlyTotal((v) => !v)}
                className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                  showMonthlyTotal
                    ? 'bg-[#059669] text-white border-[#059669]'
                    : 'text-[#5C6863] border-[#DCE2DE] dark:border-[#26312E]'
                }`}
              >
                {t(lang, 'seriesTotalSales')}
              </button>
            </div>
          </div>
          {allTimeMonthly.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center gap-1.5 text-xs text-[#5C6863] dark:text-[#94A29C]">
              <BarChart3 className="w-5 h-5 text-[#059669]" />
              <span>{t(lang, 'noData')}</span>
            </div>
          ) : (
            <div className="w-full overflow-x-auto pb-1" dir="ltr">
              <div
                className="h-56 sm:h-64"
                style={{
                  minWidth: allTimeMonthly.length > 6 ? `${allTimeMonthly.length * 64}px` : '100%',
                }}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={allTimeMonthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                    <XAxis dataKey="monthLabel" tick={{ fontSize: 10, fill: '#5C6863' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#5C6863' }} width={52} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {showMonthlyCash && (
                      <Bar
                        dataKey="cashSales"
                        name={t(lang, 'seriesCashSales')}
                        fill="#334155"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                    {showMonthlyBank && (
                      <Bar
                        dataKey="bankSales"
                        name={t(lang, 'seriesBankSales')}
                        fill="#0D9488"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                    {showMonthlyTotal && (
                      <Bar
                        dataKey="totalSales"
                        name={t(lang, 'seriesTotalSales')}
                        fill="#059669"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </FintechCard>

        {/* Chart 3: Banking Apps Distribution */}
        <FintechCard className="p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
            {t(lang, 'chartBankDistribution')}
          </h3>
          {bankDistData.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center gap-1.5 text-xs text-[#5C6863] dark:text-[#94A29C] text-center px-4">
              <BarChart3 className="w-5 h-5 text-[#059669]" />
              <span>{t(lang, 'noBankSalesPeriod')}</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="h-52 w-full" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={bankDistData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={42}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {bankDistData.map((entry) => (
                        <Cell key={entry.id} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val, _name, item) => {
                        const pct = (item?.payload as { share?: number } | undefined)?.share ?? 0;
                        return `${formatMoney(Number(val ?? 0))} ${currency} (${pct}%)`;
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                {bankDistData.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#F3F5F3] dark:bg-[#0F1513]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold truncate">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-num" dir="ltr">
                      <span className="text-[#5C6863] dark:text-[#94A29C]">{item.share}%</span>
                      <span className="font-bold text-[#059669] dark:text-emerald-400">
                        {formatMoney(item.value)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </FintechCard>

        {/* Chart 4: Period Comparison */}
        <FintechCard className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
              {t(lang, 'chartPeriodComparison')}
            </h3>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#F3F5F3] dark:bg-[#0F1513]">
              <button
                type="button"
                onClick={() => setCompMode('auto')}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                  compMode === 'auto'
                    ? 'bg-[#059669] text-white'
                    : 'text-[#5C6863] dark:text-[#94A29C]'
                }`}
              >
                {t(lang, 'comparisonAutoMode')}
              </button>
              <button
                type="button"
                onClick={() => setCompMode('custom')}
                className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors ${
                  compMode === 'custom'
                    ? 'bg-[#059669] text-white'
                    : 'text-[#5C6863] dark:text-[#94A29C]'
                }`}
              >
                {t(lang, 'comparisonCustomMode')}
              </button>
            </div>
          </div>

          {compMode === 'custom' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] text-[11px]">
              <div className="space-y-1">
                <div className="font-bold text-[#059669] dark:text-emerald-400">{t(lang, 'periodALabel')}</div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    dir="ltr"
                    value={compAStart}
                    onChange={(e) => setCompAStart(e.target.value)}
                    className="flex-1 h-[36px] px-2 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-[11px] font-num"
                  />
                  <input
                    type="date"
                    dir="ltr"
                    value={compAEnd}
                    onChange={(e) => setCompAEnd(e.target.value)}
                    className="flex-1 h-[36px] px-2 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-[11px] font-num"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="font-bold text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'periodBLabel')}</div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    dir="ltr"
                    value={compBStart}
                    onChange={(e) => setCompBStart(e.target.value)}
                    className="flex-1 h-[36px] px-2 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-[11px] font-num"
                  />
                  <input
                    type="date"
                    dir="ltr"
                    value={compBEnd}
                    onChange={(e) => setCompBEnd(e.target.value)}
                    className="flex-1 h-[36px] px-2 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-[11px] font-num"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5C6863] dark:text-[#94A29C]">
              <span>
                {t(lang, 'currentPeriod')}:{' '}
                <span dir="ltr" className="font-num">
                  {formatDateDisplay(compRangeA.startDate)} → {formatDateDisplay(compRangeA.endDate)}
                </span>
              </span>
              <span>
                {t(lang, 'previousPeriod')}:{' '}
                <span dir="ltr" className="font-num">
                  {formatDateDisplay(compRangeB.startDate)} → {formatDateDisplay(compRangeB.endDate)}
                </span>
              </span>
            </div>
          )}

          {comparisonResult.daysCountMismatch && (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {t(lang, 'daysMismatchWarning')} ({comparisonResult.currentDaysCount} /{' '}
                {comparisonResult.previousDaysCount})
              </span>
            </div>
          )}

          <div className="h-48 sm:h-52 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#5C6863' }} />
                <YAxis tick={{ fontSize: 10, fill: '#5C6863' }} width={52} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="current" name={t(lang, 'currentPeriod')} fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="previous" name={t(lang, 'previousPeriod')} fill="#94A3B8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-1.5 text-[11px] pt-1 border-t border-[#EDF0ED] dark:border-[#222D2A]">
            <div className="flex items-center justify-between text-[#5C6863] dark:text-[#94A29C]">
              <span>{t(lang, 'daysCountLabel')}</span>
              <span dir="ltr" className="font-num font-bold text-[#131B18] dark:text-white">
                {comparisonResult.currentDaysCount} vs {comparisonResult.previousDaysCount}
              </span>
            </div>
            {comparisonResult.metrics.map((m) => (
              <div
                key={m.key}
                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#F3F5F3] dark:bg-[#0F1513]"
              >
                <span className="font-bold text-[#131B18] dark:text-[#E5EBE8]">{metricLabel(m.key)}</span>
                <div className="flex items-center gap-2 font-num" dir="ltr">
                  <span className="font-bold text-[#131B18] dark:text-white">{formatMoney(m.current)}</span>
                  <span className="text-[#5C6863] dark:text-[#94A29C]">/ {formatMoney(m.previous)}</span>
                  <span
                    className={`font-bold ${
                      m.diff > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : m.diff < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[#5C6863]'
                    }`}
                  >
                    ({m.diff > 0 ? `+${formatMoney(m.diff)}` : formatMoney(m.diff)})
                  </span>
                  <span className="text-[10px] text-[#5C6863] dark:text-[#94A29C]">
                    {m.percentChange === null
                      ? t(lang, 'noPrevDataPercent')
                      : `${m.percentChange > 0 ? '+' : ''}${m.percentChange}%`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </FintechCard>
      </div>
    </div>
  );
};
