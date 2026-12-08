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
import { AlertTriangle, BarChart3, CalendarDays, CalendarRange, Info, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Badge,
  DateText,
  Dot,
  FieldLabel,
  MoneyText,
  Notice,
  SectionHeader,
  Segmented,
  fieldClass,
} from '../components/FintechPrimitives';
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
        color: app.color || '#3E5BD6',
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

  const periods: Array<{ value: ReportPeriod; label: string }> = [
    { value: 'daily', label: t(lang, 'periodDaily') },
    { value: 'weekly', label: t(lang, 'periodWeekly') },
    { value: 'calendarWeek', label: t(lang, 'periodCalendarWeek') },
    { value: 'monthly', label: t(lang, 'periodMonthly') },
    { value: 'yearly', label: t(lang, 'periodYearly') },
    { value: 'custom', label: t(lang, 'periodCustom') },
  ];

  /* Unified chart palette (same money roles as the rest of the app) */
  const C_CASH = 'var(--c-brand)';
  const C_BANK = 'var(--c-bank)';
  const C_TOTAL = 'var(--c-ink)';
  const C_PREV = 'var(--c-line-strong)';
  const C_GRID = 'var(--c-faint)';

  const tooltipStyle = {
    backgroundColor: '#0F2426',
    border: '1px solid #1C3538',
    borderRadius: '10px',
    color: '#FFFFFF',
    fontSize: '12px',
    boxShadow: '0 4px 12px rgba(11,37,58,0.18)',
  };
  const axisTick = { fontSize: 10, fill: C_GRID };
  const compactTick = (v: number) => {
    const a = Math.abs(v);
    if (a >= 1_000_000) return `${Math.round((v / 1_000_000) * 10) / 10}M`;
    if (a >= 1_000) return `${Math.round(v / 1_000)}k`;
    return String(v);
  };
  const legendStyle = { fontSize: '11px', paddingTop: 6 };

  const ChartEmpty: React.FC<{ text: string }> = ({ text }) => (
    <div className="h-52 flex flex-col items-center justify-center gap-2 text-xs text-muted text-center px-4">
      <span className="w-10 h-10 rounded-xl bg-surface-2 flex items-center justify-center">
        <BarChart3 className="w-5 h-5 text-faint" />
      </span>
      <span>{text}</span>
    </div>
  );

  const toggleChip = (active: boolean, color: string, label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-8 px-2.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1.5 transition-colors ${
        active ? 'bg-surface border-line-strong text-ink' : 'border-transparent bg-surface-2 text-faint line-through'
      }`}
    >
      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: active ? color : 'currentColor' }} />
      {label}
    </button>
  );

  return (
    <div className="space-y-4 ph-enter">
      {/* Period controls */}
      <div className="ph-card p-3.5 sm:p-4 space-y-3">
        <Segmented value={period} onChange={setPeriod} options={periods} size="sm" className="w-full sm:w-auto" />
        <div className="flex flex-wrap items-end justify-between gap-2.5">
          {period !== 'custom' ? (
            <div className="flex-1 min-w-[160px] sm:flex-none sm:w-56">
              <FieldLabel htmlFor="an-ref">{t(lang, 'date')}</FieldLabel>
              <input id="an-ref" type="date" dir="ltr" value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} className={fieldClass('font-num text-sm')} />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 flex-1 sm:flex-none sm:w-[440px]">
              <div>
                <FieldLabel htmlFor="an-from">{t(lang, 'fromDate')}</FieldLabel>
                <input id="an-from" type="date" dir="ltr" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className={fieldClass('font-num text-sm')} />
              </div>
              <div>
                <FieldLabel htmlFor="an-to">{t(lang, 'toDate')}</FieldLabel>
                <input id="an-to" type="date" dir="ltr" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className={fieldClass('font-num text-sm')} />
              </div>
            </div>
          )}
          <Badge className="h-8 px-3 text-[12px]">
            <CalendarRange className="w-3.5 h-3.5" />
            <span dir="ltr" className="font-num">
              {formatDateDisplay(currentRange.startDate)} → {formatDateDisplay(currentRange.endDate)}
            </span>
          </Badge>
        </div>
      </div>

      {/* KPI statement — light, compact */}
      <section className="ph-card p-4 sm:p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-end">
          <div className="lg:col-span-5 min-w-0">
            <div className="text-[13px] text-muted">{t(lang, 'kpiTotalSales')}</div>
            <MoneyText
              amount={summary.totalOverallSales}
              currency={currency}
              className="block mt-1 text-[26px] sm:text-[30px] font-semibold tracking-tight text-ink leading-tight"
              currencyClassName="text-[13px] text-muted ms-1.5 font-medium"
            />
            <div className="mt-3">
              <div className="text-[12px] text-muted mb-1.5">{t(lang, 'paymentMixTitle')}</div>
              <div className="h-1.5 rounded-full bg-surface-3 overflow-hidden flex" dir="ltr" aria-hidden="true">
                <span className="h-full bg-brand transition-all duration-300" style={{ width: `${paymentMix.cashPct}%` }} />
                <span className="h-full bg-bank transition-all duration-300" style={{ width: `${paymentMix.bankPct}%` }} />
              </div>
              {paymentMix.denom === 0 ? (
                <p className="mt-2 text-[12px] text-muted">{t(lang, 'noData')}</p>
              ) : (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
                  <span className="flex items-center gap-1.5">
                    <Dot className="bg-brand" />
                    {t(lang, 'cashShareLabel')} <span className="font-num font-semibold text-ink">{paymentMix.cashPct}%</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Dot className="bg-bank" />
                    {t(lang, 'bankShareLabel')} <span className="font-num font-semibold text-ink">{paymentMix.bankPct}%</span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-line divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-line overflow-hidden">
            {[
              { label: t(lang, 'kpiCashSales'), amount: summary.totalCashSales, dot: 'bg-brand' },
              { label: t(lang, 'kpiBankSales'), amount: summary.totalBankSales, dot: 'bg-bank' },
              { label: t(lang, 'kpiAvgDaily'), amount: summary.averageDailySales, dot: 'bg-accent' },
            ].map((k) => (
              <div key={k.label} className="px-3.5 py-3 flex sm:block items-center justify-between gap-3 min-w-0">
                <div className="text-[12px] text-muted flex items-center gap-1.5">
                  <Dot className={k.dot} />
                  {k.label}
                </div>
                <MoneyText amount={k.amount} currency={currency} className="block sm:mt-1 text-[16px] font-semibold text-ink" currencyClassName="text-[11px] text-muted ms-1" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Secondary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="ph-card p-4">
          <div className="text-[12px] text-muted flex items-center gap-1.5">
            <Dot className="bg-exp" />
            {t(lang, 'kpiExpenses')}
          </div>
          <MoneyText amount={summary.totalExpenses} currency={currency} className="block mt-1.5 text-[17px] font-semibold text-exp" currencyClassName="text-[11px] ms-0.5 opacity-70" />
        </div>
        <div className="ph-card p-4">
          <div className="text-[12px] text-muted flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-brand" />
            {t(lang, 'kpiHighestDay')}
          </div>
          {summary.highestDay ? (
            <>
              <MoneyText amount={summary.highestDay.totalSales} className="block mt-1.5 text-[17px] font-semibold text-ink" />
              <DateText isoDate={summary.highestDay.date} className="block text-[12px] text-muted mt-0.5" />
            </>
          ) : (
            <div className="mt-1.5 text-[17px] font-semibold text-faint">—</div>
          )}
        </div>
        <div className="ph-card p-4">
          <div className="text-[12px] text-muted flex items-center gap-1.5">
            <TrendingDown className="w-3.5 h-3.5 text-exp" />
            {t(lang, 'kpiLowestDay')}
          </div>
          {summary.lowestDay ? (
            <>
              <MoneyText amount={summary.lowestDay.totalSales} className="block mt-1.5 text-[17px] font-semibold text-ink" />
              <DateText isoDate={summary.lowestDay.date} className="block text-[12px] text-muted mt-0.5" />
            </>
          ) : (
            <div className="mt-1.5 text-[17px] font-semibold text-faint">—</div>
          )}
        </div>
        <div className="ph-card p-4">
          <div className="text-[12px] text-muted flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5 text-bank" />
            {t(lang, 'kpiDaysCount')}
          </div>
          <div className="mt-1.5 text-[17px] font-semibold font-num text-ink">{summary.recordedDaysCount}</div>
        </div>
      </div>

      <Notice tone="info" icon={Info}>
        {t(lang, 'analyticsAccountingNotice')}
      </Notice>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily trend */}
        <section className="ph-card p-4 sm:p-5 space-y-3">
          <SectionHeader
            title={t(lang, 'chartSalesTrend')}
            action={
              <Badge>
                <span className="font-num">{summary.recordedDaysCount}</span> {t(lang, 'daysCountLabel')}
              </Badge>
            }
          />
          {trendSeries.length === 0 ? (
            <ChartEmpty text={t(lang, 'noData')} />
          ) : (
            <div className="w-full overflow-x-auto no-scrollbar pb-1" dir="ltr">
              <div className="h-60 sm:h-64" style={{ minWidth: trendSeries.length > 10 ? `${trendSeries.length * 46}px` : '100%' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={C_GRID} strokeOpacity={0.18} />
                    <XAxis dataKey="shortDate" tick={axisTick} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} tickFormatter={compactTick} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      cursor={{ stroke: C_GRID, strokeOpacity: 0.35 }}
                      labelFormatter={(_label, payload) => {
                        const row = payload?.[0]?.payload as { fullDate?: string } | undefined;
                        return row?.fullDate || String(_label ?? '');
                      }}
                      formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`}
                    />
                    <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
                    <Line type="monotone" dataKey="totalSales" name={t(lang, 'totalDailySales')} stroke={C_TOTAL} strokeWidth={2.6} dot={false} activeDot={{ r: 4 }} />
                    <Line type="monotone" dataKey="cashSales" name={t(lang, 'cashSalesResult')} stroke={C_CASH} strokeWidth={2} dot={false} activeDot={{ r: 3.5 }} />
                    <Line type="monotone" dataKey="bankTotal" name={t(lang, 'seriesBankSales')} stroke={C_BANK} strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 3.5 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>

        {/* Monthly */}
        <section className="ph-card p-4 sm:p-5 space-y-3">
          <SectionHeader title={t(lang, 'chartMonthlySales')} />
          <div className="flex flex-wrap items-center gap-1.5">
            {toggleChip(showMonthlyCash, C_CASH, t(lang, 'seriesCashSales'), () => setShowMonthlyCash((v) => !v))}
            {toggleChip(showMonthlyBank, C_BANK, t(lang, 'seriesBankSales'), () => setShowMonthlyBank((v) => !v))}
            {toggleChip(showMonthlyTotal, C_TOTAL, t(lang, 'seriesTotalSales'), () => setShowMonthlyTotal((v) => !v))}
          </div>
          {allTimeMonthly.length === 0 ? (
            <ChartEmpty text={t(lang, 'noData')} />
          ) : (
            <div className="w-full overflow-x-auto no-scrollbar pb-1" dir="ltr">
              <div className="h-60 sm:h-64" style={{ minWidth: allTimeMonthly.length > 6 ? `${allTimeMonthly.length * 64}px` : '100%' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={allTimeMonthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={3}>
                    <CartesianGrid vertical={false} stroke={C_GRID} strokeOpacity={0.18} />
                    <XAxis dataKey="monthLabel" tick={axisTick} tickLine={false} axisLine={false} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} tickFormatter={compactTick} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: C_GRID, fillOpacity: 0.08 }} formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`} />
                    {showMonthlyCash && <Bar dataKey="cashSales" name={t(lang, 'seriesCashSales')} fill={C_CASH} radius={[6, 6, 0, 0]} maxBarSize={28} />}
                    {showMonthlyBank && <Bar dataKey="bankSales" name={t(lang, 'seriesBankSales')} fill={C_BANK} radius={[6, 6, 0, 0]} maxBarSize={28} />}
                    {showMonthlyTotal && <Bar dataKey="totalSales" name={t(lang, 'seriesTotalSales')} fill={C_TOTAL} radius={[6, 6, 0, 0]} maxBarSize={28} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </section>

        {/* Bank distribution */}
        <section className="ph-card p-4 sm:p-5 space-y-3">
          <SectionHeader title={t(lang, 'chartBankDistribution')} />
          {bankDistData.length === 0 ? (
            <ChartEmpty text={t(lang, 'noBankSalesPeriod')} />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-4 items-center">
              <div className="h-48 w-full relative" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={bankDistData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={78} paddingAngle={2} stroke="none" cornerRadius={4}>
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
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] text-muted max-w-[96px] text-center leading-tight">{t(lang, 'kpiBankSales')}</span>
                  <MoneyText amount={summary.totalBankSales} className="text-[14px] font-semibold text-ink" />
                </div>
              </div>
              <ul className="space-y-1.5">
                {bankDistData.map((item) => (
                  <li key={item.id} className="flex items-center gap-2.5 text-[13px]">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="font-medium text-ink truncate flex-1 min-w-0">{item.name}</span>
                    <span dir="ltr" className="font-num text-faint text-[11px] w-12 text-end">
                      {item.share}%
                    </span>
                    <span dir="ltr" className="font-num font-semibold text-ink w-24 text-end">
                      {formatMoney(item.value)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Period comparison */}
        <section className="ph-card p-4 sm:p-5 space-y-3">
          <SectionHeader title={t(lang, 'chartPeriodComparison')} />
          <Segmented
            size="sm"
            className="w-full [&>button]:flex-1 [&>button]:basis-0 [&>button]:whitespace-normal [&>button]:h-auto [&>button]:min-h-9 [&>button]:py-1.5 [&>button]:leading-tight"
            value={compMode}
            onChange={setCompMode}
            options={[
              { value: 'auto', label: t(lang, 'comparisonAutoMode') },
              { value: 'custom', label: t(lang, 'comparisonCustomMode') },
            ]}
          />

          {compMode === 'custom' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-surface-2">
              <div className="space-y-1.5">
                <div className="text-[12px] font-semibold text-ink flex items-center gap-1.5">
                  <Dot color={C_TOTAL} />
                  {t(lang, 'periodALabel')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input type="date" dir="ltr" value={compAStart} onChange={(e) => setCompAStart(e.target.value)} aria-label={`${t(lang, 'periodALabel')} ${t(lang, 'fromDate')}`} className={fieldClass('!h-10 !px-2 text-[12px] font-num bg-surface')} />
                  <input type="date" dir="ltr" value={compAEnd} onChange={(e) => setCompAEnd(e.target.value)} aria-label={`${t(lang, 'periodALabel')} ${t(lang, 'toDate')}`} className={fieldClass('!h-10 !px-2 text-[12px] font-num bg-surface')} />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="text-[12px] font-semibold text-muted flex items-center gap-1.5">
                  <Dot color={C_PREV} />
                  {t(lang, 'periodBLabel')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <input type="date" dir="ltr" value={compBStart} onChange={(e) => setCompBStart(e.target.value)} aria-label={`${t(lang, 'periodBLabel')} ${t(lang, 'fromDate')}`} className={fieldClass('!h-10 !px-2 text-[12px] font-num bg-surface')} />
                  <input type="date" dir="ltr" value={compBEnd} onChange={(e) => setCompBEnd(e.target.value)} aria-label={`${t(lang, 'periodBLabel')} ${t(lang, 'toDate')}`} className={fieldClass('!h-10 !px-2 text-[12px] font-num bg-surface')} />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12px]">
              <div className="rounded-xl bg-surface-2 px-3 py-2">
                <div className="text-muted flex items-center gap-1.5">
                  <Dot color={C_TOTAL} />
                  {t(lang, 'currentPeriod')}
                </div>
                <div dir="ltr" className="font-num text-ink mt-0.5 text-end sm:text-start">
                  {formatDateDisplay(compRangeA.startDate)} → {formatDateDisplay(compRangeA.endDate)}
                </div>
              </div>
              <div className="rounded-xl bg-surface-2 px-3 py-2">
                <div className="text-muted flex items-center gap-1.5">
                  <Dot color={C_PREV} />
                  {t(lang, 'previousPeriod')}
                </div>
                <div dir="ltr" className="font-num text-ink mt-0.5 text-end sm:text-start">
                  {formatDateDisplay(compRangeB.startDate)} → {formatDateDisplay(compRangeB.endDate)}
                </div>
              </div>
            </div>
          )}

          {comparisonResult.daysCountMismatch && (
            <Notice tone="warn" icon={AlertTriangle}>
              {t(lang, 'daysMismatchWarning')} (<span className="font-num">{comparisonResult.currentDaysCount}</span> /{' '}
              <span className="font-num">{comparisonResult.previousDaysCount}</span>)
            </Notice>
          )}

          <div className="h-48 sm:h-52 w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonChartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={4}>
                <CartesianGrid vertical={false} stroke={C_GRID} strokeOpacity={0.18} />
                <XAxis dataKey="name" tick={axisTick} tickLine={false} axisLine={false} />
                <YAxis tick={axisTick} tickLine={false} axisLine={false} width={40} tickFormatter={compactTick} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: C_GRID, fillOpacity: 0.08 }} formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currency}`} />
                <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={8} />
                <Bar dataKey="current" name={t(lang, 'currentPeriod')} fill={C_TOTAL} radius={[6, 6, 0, 0]} maxBarSize={34} />
                <Bar dataKey="previous" name={t(lang, 'previousPeriod')} fill={C_PREV} radius={[6, 6, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="rounded-xl border border-line overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2.5 text-[12px] text-muted bg-surface-2">
              <span>{t(lang, 'daysCountLabel')}</span>
              <span dir="ltr" className="font-num font-semibold text-ink">
                {comparisonResult.currentDaysCount} vs {comparisonResult.previousDaysCount}
              </span>
            </div>
            <ul className="divide-y divide-line-soft">
              {comparisonResult.metrics.map((m) => (
                <li key={m.key} className="px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[13px] font-medium text-ink-2">{metricLabel(m.key)}</span>
                    <span dir="ltr" className="font-num text-[12px] text-muted shrink-0">
                      {m.percentChange === null ? t(lang, 'noPrevDataPercent') : `${m.percentChange > 0 ? '+' : ''}${m.percentChange}%`}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-num text-[13px]">
                    <span dir="ltr">
                      <span className="font-semibold text-ink">{formatMoney(m.current)}</span>
                      <span className="text-faint"> / {formatMoney(m.previous)}</span>
                    </span>
                    <span dir="ltr"
                      className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                        m.diff > 0 ? 'bg-brand-soft text-brand-ink' : m.diff < 0 ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-muted'
                      }`}
                    >
                      {m.diff > 0 ? `+${formatMoney(m.diff)}` : formatMoney(m.diff)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
