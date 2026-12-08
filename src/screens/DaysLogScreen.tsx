import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Edit3, Eye, FileText, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  AmountField,
  Badge,
  Button,
  DateText,
  DateTile,
  Dot,
  EmptyState,
  FieldLabel,
  IconButton,
  LedgerRow,
  ModalShell,
  MoneyText,
  Notice,
  Segmented,
  btnClass,
  cx,
  fieldClass,
} from '../components/FintechPrimitives';
import { errorMessage, t } from '../i18n/translations';
import { BankAppEntry, BankAppMeta, DailyRecord, ExpenseItem, Lang } from '../types/accounting';
import { getBankAppBaseLabel } from '../utils/bankApps';
import { findContinuityIssues } from '../utils/cashContinuity';
import { setUnsaved } from '../utils/unsavedGuard';

const PAGE_SIZE = 40;
type PeriodFilter = 'all' | 'thisMonth' | 'lastMonth' | 'thisYear' | 'custom';
import {
  buildConsolidatedDays,
  calculateCashSales,
  calculateTotalExpenses,
  ConsolidatedDayRow,
  formatMoney,
  generateId,
  getTodayISO,
  isValidISODate,
  parseSafeInteger,
  resolveBankAppList,
  sanitizeText,
} from '../utils/accounting';
import { LinkSources, buildLinkedExpensesForDate, manualExpensesOnly } from '../utils/linkedExpenses';

interface DaysLogScreenProps {
  lang: Lang;
  currency: string;
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  linkSources: LinkSources;
  onSaveDailyRecord: (record: DailyRecord) => Promise<void>;
  onDeleteDailyRecord: (id: string) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onGoToReports?: () => void;
}

export const DaysLogScreen: React.FC<DaysLogScreenProps> = ({
  lang,
  currency,
  dailyRecords,
  bankEntries,
  bankApps,
  linkSources,
  onSaveDailyRecord,
  onDeleteDailyRecord,
  onNotify,
  onGoToReports,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [detailRow, setDetailRow] = useState<ConsolidatedDayRow | null>(null);
  const [editRecord, setEditRecord] = useState<DailyRecord | null>(null);
  const [deleteRecord, setDeleteRecord] = useState<DailyRecord | null>(null);

  const [editDate, setEditDate] = useState('');
  const [editYesterday, setEditYesterday] = useState('');
  const [editCurrent, setEditCurrent] = useState('');
  const [editExpenses, setEditExpenses] = useState<ExpenseItem[]>([]);
  const [newExpTitle, setNewExpTitle] = useState('');
  const [newExpAmt, setNewExpAmt] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [period, setPeriod] = useState<PeriodFilter>('all');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');

  // An open edit modal counts as unsaved financial input (blocks app updates).
  useEffect(() => {
    setUnsaved('days-log-edit', !!editRecord);
    return () => setUnsaved('days-log-edit', false);
  }, [editRecord]);

  const continuityByDate = useMemo(() => {
    const map = new Map<string, ReturnType<typeof findContinuityIssues>[number]>();
    for (const issue of findContinuityIssues(dailyRecords)) map.set(issue.date, issue);
    return map;
  }, [dailyRecords]);

  const consolidatedNewestFirst = useMemo(() => {
    const all = buildConsolidatedDays(dailyRecords, bankEntries, undefined, bankApps);
    return all.sort((a, b) => b.date.localeCompare(a.date));
  }, [dailyRecords, bankEntries, bankApps]);

  // Period window (inclusive ISO bounds); purely a view filter over stored rows.
  const periodRange = useMemo((): { from: string; to: string } | null => {
    const today = getTodayISO();
    const [y, m] = today.split('-').map(Number);
    const pad = (n: number) => String(n).padStart(2, '0');
    if (period === 'thisMonth') return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-31` };
    if (period === 'lastMonth') {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-31` };
    }
    if (period === 'thisYear') return { from: `${y}-01-01`, to: `${y}-12-31` };
    if (period === 'custom' && (rangeFrom || rangeTo)) return { from: rangeFrom || '0000-01-01', to: rangeTo || '9999-12-31' };
    return null;
  }, [period, rangeFrom, rangeTo]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const inPeriod = periodRange
      ? consolidatedNewestFirst.filter((row) => row.date >= periodRange.from && row.date <= periodRange.to)
      : consolidatedNewestFirst;
    if (!q) return inPeriod;
    return inPeriod.filter((row) => {
      const [y, m, d] = row.date.split('-');
      const ddmmyyyy = `${d}/${m}/${y}`;
      if (row.date.includes(q) || ddmmyyyy.includes(q)) return true;
      if (row.dailyRecord?.notes?.toLowerCase().includes(q)) return true;
      if (row.dailyRecord?.expenses.some((e) => e.title.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [consolidatedNewestFirst, searchQuery]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, periodRange]);

  const visibleRows = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);

  const openEditModal = (rec: DailyRecord) => {
    setEditRecord(rec);
    setEditDate(rec.date);
    setEditYesterday(String(rec.yesterdayBalance));
    setEditCurrent(String(rec.currentBalance));
    setEditExpenses(manualExpensesOnly(rec.expenses).map((e) => ({ ...e })));
    setNewExpTitle('');
    setNewExpAmt('');
    setEditError(null);
  };

  const handleAddEditExpense = () => {
    const cleanTitle = sanitizeText(newExpTitle, 100);
    if (!cleanTitle) {
      setEditError(t(lang, 'errEmptyField'));
      return;
    }
    const parsed = parseSafeInteger(newExpAmt, { allowZero: false });
    if (!parsed.ok) {
      setEditError(t(lang, 'errInvalidInt'));
      return;
    }
    setEditExpenses((prev) => [...prev, { id: generateId(), title: cleanTitle, amount: parsed.value }]);
    setNewExpTitle('');
    setNewExpAmt('');
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editRecord || saving) return;
    setEditError(null);

    if (newExpTitle.trim() || newExpAmt.trim()) {
      setEditError(t(lang, 'errPendingExpense'));
      return;
    }

    if (!isValidISODate(editDate)) {
      setEditError(t(lang, 'errInvalidDate'));
      return;
    }
    const yRes = parseSafeInteger(editYesterday, { allowZero: true });
    const cRes = parseSafeInteger(editCurrent, { allowZero: true });
    if (!yRes.ok || !cRes.ok) {
      setEditError(t(lang, 'errInvalidInt'));
      return;
    }

    const totalExp = calculateTotalExpenses(editExpenses);
    const cashSales = calculateCashSales(yRes.value, cRes.value, totalExp);
    const updated: DailyRecord = {
      ...editRecord,
      date: editDate,
      yesterdayBalance: yRes.value,
      currentBalance: cRes.value,
      expenses: editExpenses,
      totalExpenses: totalExp,
      cashSalesResult: cashSales,
      updatedAt: new Date().toISOString(),
    };

    try {
      setSaving(true);
      await onSaveDailyRecord(updated);
      setEditRecord(null);
      onNotify('success', t(lang, 'saveSuccess'));
    } catch (err) {
      setEditError(errorMessage(lang, err));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteRecord || deleting) return;
    try {
      setDeleting(true);
      await onDeleteDailyRecord(deleteRecord.id);
      setDeleteRecord(null);
      if (detailRow?.dailyRecord?.id === deleteRecord.id) {
        setDetailRow(null);
      }
      onNotify('success', t(lang, 'deleteSuccess'));
    } catch (err) {
      onNotify('error', errorMessage(lang, err));
    } finally {
      setDeleting(false);
    }
  };

  // Linked cash payments for the edited date (read-only, regenerated by the database).
  const editLinkedLines = editRecord && isValidISODate(editDate) ? buildLinkedExpensesForDate(editDate, linkSources) : [];

  const editPreviewCash = (() => {
    const y = parseSafeInteger(editYesterday || '0');
    const c = parseSafeInteger(editCurrent || '0');
    if (!y.ok || !c.ok) return null;
    return calculateCashSales(y.value, c.value, calculateTotalExpenses(editExpenses) + calculateTotalExpenses(editLinkedLines));
  })();

  const ar = lang === 'ar';
  const monthFmt = new Intl.DateTimeFormat(ar ? 'ar-u-nu-latn' : 'fr-FR', { month: 'long', year: 'numeric' });
  const monthLabel = (iso: string) => {
    const [y, m] = iso.split('-').map(Number);
    return Number.isFinite(y) && Number.isFinite(m) ? monthFmt.format(new Date(y, m - 1, 1)) : iso.slice(0, 7);
  };
  const weekday = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(ar ? 'ar' : 'fr-FR', { weekday: 'long', timeZone: 'UTC' });
  };

  // Display totals of the filtered rows (same consolidated rows the reports use).
  const filteredTotals = useMemo(
    () =>
      filtered.reduce(
        (acc, r) => ({
          cash: acc.cash + r.cashSales,
          bank: acc.bank + r.bankTotal,
          total: acc.total + r.totalSales,
          expenses: acc.expenses + r.expensesTotal,
        }),
        { cash: 0, bank: 0, total: 0, expenses: 0 }
      ),
    [filtered]
  );
  const monthTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of filtered) map.set(r.date.slice(0, 7), (map.get(r.date.slice(0, 7)) || 0) + r.totalSales);
    return map;
  }, [filtered]);

  const periodOptions: Array<{ value: PeriodFilter; label: string }> = [
    { value: 'all', label: ar ? 'الكل' : 'Tout' },
    { value: 'thisMonth', label: ar ? 'هذا الشهر' : 'Ce mois' },
    { value: 'lastMonth', label: ar ? 'الشهر الماضي' : 'Mois dernier' },
    { value: 'thisYear', label: ar ? 'هذه السنة' : 'Cette année' },
    { value: 'custom', label: ar ? 'فترة محددة' : 'Période' },
  ];

  const issueBadge = (issue: NonNullable<ReturnType<typeof continuityByDate.get>>) => (
    <Badge
      tone="warn"
      title={`${t(lang, 'continuityExpected')}: ${formatMoney(issue.expectedYesterday)} · ${t(lang, 'continuityEntered')}: ${formatMoney(issue.actualYesterday)}`}
    >
      <AlertTriangle className="w-3 h-3" />
      {t(lang, 'continuityBadge')}
      <span dir="ltr" className="font-num">
        ({issue.difference > 0 ? '+' : ''}
        {formatMoney(issue.difference)})
      </span>
    </Badge>
  );

  const summaryCell = (label: string, amount: number, cls: string, marker?: string) => (
    <div className="min-w-0 px-3 py-2.5">
      <div className="flex items-start gap-1.5 text-[12px] text-muted leading-snug min-h-[32px] sm:min-h-0">
        {marker && <Dot className={cx(marker, "mt-[5px]")} />}
        <span>{label}</span>
      </div>
      <MoneyText amount={amount} className={cx('mt-1 text-[15px] sm:text-[17px] font-semibold', cls)} />
    </div>
  );

  const GRID = 'md:grid-cols-[minmax(170px,1.3fr)_0.9fr_1fr_1fr_1.1fr_112px]';

  return (
    <div className="space-y-4 ph-enter">
      {/* Toolbar: search + period */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-[18px] h-[18px] text-faint absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={ar ? 'ابحث بالتاريخ (05/12) أو المصروف' : 'Date (05/12) ou dépense…'}
              aria-label={t(lang, 'searchDateOrNote')}
              className={fieldClass('ps-10 text-[14px]')}
            />
          </div>
          {onGoToReports && (
            <Button variant="secondary" icon={FileText} onClick={onGoToReports}>
              {t(lang, 'navReports')}
            </Button>
          )}
        </div>

        <Segmented value={period} onChange={setPeriod} options={periodOptions} size="sm" />

        {period === 'custom' && (
          <div className="grid grid-cols-2 gap-2 max-w-md">
            <div>
              <FieldLabel htmlFor="dl-from">{ar ? 'من' : 'Du'}</FieldLabel>
              <input id="dl-from" type="date" dir="ltr" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className={fieldClass('text-[14px]')} />
            </div>
            <div>
              <FieldLabel htmlFor="dl-to">{ar ? 'إلى' : 'Au'}</FieldLabel>
              <input id="dl-to" type="date" dir="ltr" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} className={fieldClass('text-[14px]')} />
            </div>
          </div>
        )}
      </section>

      {/* Filtered summary */}
      <section className="ph-card overflow-hidden" aria-label={ar ? 'ملخص النتائج' : 'Résumé'}>
        <div className="px-3 pt-2.5 flex items-center justify-between gap-2 text-[12px] text-muted">
          <span>
            {t(lang, 'recordedCount')}: <span className="font-num font-semibold text-ink-2">{filtered.length}</span>
          </span>
          {(searchQuery.trim() || period !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setPeriod('all');
              }}
              className="font-semibold text-brand hover:underline"
            >
              {ar ? 'مسح التصفية' : 'Effacer les filtres'}
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-line-soft [&>*]:border-line-soft sm:divide-x rtl:sm:divide-x-reverse">
          {summaryCell(t(lang, 'cashSalesResult'), filteredTotals.cash, 'text-ink', 'bg-brand')}
          {summaryCell(t(lang, 'bankAppsTotalLabel'), filteredTotals.bank, 'text-bank', 'bg-bank')}
          {summaryCell(t(lang, 'totalExpenses'), filteredTotals.expenses, 'text-exp', 'bg-exp')}
          {summaryCell(t(lang, 'totalDailySales'), filteredTotals.total, 'text-ink')}
        </div>
      </section>

      {continuityByDate.size > 0 && (
        <Notice tone="warn" icon={AlertTriangle}>
          {t(lang, 'continuityIssuesSummary')}: <span className="font-num">{continuityByDate.size}</span>
        </Notice>
      )}

      {filtered.length === 0 ? (
        <EmptyState icon={CalendarDays} title={t(lang, 'noData')} subtitle={t(lang, 'daysLogSubtitle')} />
      ) : (
        <div className="space-y-3">
          <div className="ph-card overflow-hidden">
            <div className={cx('hidden md:grid items-center gap-4 px-5 h-10 border-b border-line text-[12px] font-medium text-muted', GRID)}>
              <span>{t(lang, 'date')}</span>
              <span className="text-end">{t(lang, 'totalExpenses')}</span>
              <span className="text-end">{t(lang, 'cashSalesResult')}</span>
              <span className="text-end">{t(lang, 'bankAppsTotalLabel')}</span>
              <span className="text-end text-ink-2">{t(lang, 'totalDailySales')}</span>
              <span aria-hidden="true" />
            </div>

            <ul>
              {visibleRows.map((row, idx) => {
                const issue = continuityByDate.get(row.date);
                const month = row.date.slice(0, 7);
                const newMonth = idx === 0 || visibleRows[idx - 1].date.slice(0, 7) !== month;
                return (
                  <li key={row.date}>
                    {newMonth && (
                      <div
                        className={cx(
                          'px-4 md:px-5 h-9 bg-surface-2 border-b border-line-soft flex items-center justify-between gap-3 text-[12px]',
                          idx > 0 && 'border-t border-line'
                        )}
                      >
                        <span className="font-semibold text-ink-2 capitalize">{monthLabel(row.date)}</span>
                        <MoneyText amount={monthTotals.get(month) || 0} className="text-[12px] font-semibold text-muted" />
                      </div>
                    )}

                    {/* Phone row: tap opens the day sheet (edit/delete live there) */}
                    <button
                      type="button"
                      onClick={() => setDetailRow(row)}
                      className="md:hidden w-full flex items-center gap-3 px-4 py-3 border-b border-line-soft text-start active:bg-surface-2"
                      aria-label={`${t(lang, 'viewDetails')} ${row.date.split('-').reverse().join('/')}`}
                    >
                      <DateTile isoDate={row.date} tone={row.dailyRecord ? 'default' : 'bank'} />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-[13px] text-muted capitalize truncate">{weekday(row.date)}</span>
                          <MoneyText amount={row.totalSales} className="text-[16px] font-semibold text-ink" />
                        </span>
                        <span dir="ltr" className="mt-1 flex justify-end gap-3 font-num text-[12px]">
                          <span className="text-ink-2">
                            <Dot className="bg-brand me-1 align-middle" />
                            {formatMoney(row.cashSales)}
                          </span>
                          <span className="text-bank">
                            <Dot className="bg-bank me-1 align-middle" />
                            {formatMoney(row.bankTotal)}
                          </span>
                        </span>
                        {issue && <span className="mt-1.5 flex">{issueBadge(issue)}</span>}
                      </span>
                    </button>

                    {/* Desktop row */}
                    <div className={cx('hidden md:grid items-center gap-4 px-5 py-2.5 border-b border-line-soft hover:bg-surface-2/60 transition-colors', GRID)}>
                      <button type="button" onClick={() => setDetailRow(row)} className="min-w-0 text-start">
                        <span className="flex flex-wrap items-center gap-2">
                          <DateText isoDate={row.date} className="text-[14px] font-semibold text-ink hover:text-brand" />
                          <span className="text-[12px] text-muted capitalize">{weekday(row.date)}</span>
                        </span>
                        {issue && <span className="mt-1 flex">{issueBadge(issue)}</span>}
                      </button>
                      <div className="text-end">
                        <MoneyText amount={row.expensesTotal} className="text-[14px] text-exp" />
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.cashSales} className="text-[14px] text-ink-2" />
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.bankTotal} className="text-[14px] text-bank" />
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.totalSales} className="text-[15px] font-semibold text-ink" />
                      </div>
                      <div className="flex items-center justify-end gap-0.5">
                        <IconButton size="sm" icon={Eye} label={t(lang, 'viewDetails')} onClick={() => setDetailRow(row)} />
                        {row.dailyRecord && (
                          <>
                            <IconButton size="sm" icon={Edit3} label={t(lang, 'edit')} onClick={() => openEditModal(row.dailyRecord!)} />
                            <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteRecord(row.dailyRecord!)} />
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {filtered.length > visibleRows.length && (
            <Button variant="secondary" block onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
              {ar ? 'عرض المزيد' : 'Afficher plus'}
              <span className="font-num text-muted">
                {visibleRows.length} / {filtered.length}
              </span>
            </Button>
          )}
        </div>
      )}

      {/* Day sheet: statement + actions */}
      <ModalShell
        open={!!detailRow}
        title={t(lang, 'dayDetailsTitle')}
        subtitle={detailRow ? `${weekday(detailRow.date)} · ${detailRow.date.split('-').reverse().join('/')}` : undefined}
        onClose={() => setDetailRow(null)}
        closeLabel={t(lang, 'close')}
      >
        {detailRow && (
          <div className="space-y-4">
            {detailRow.dailyRecord ? (
              <div className="rounded-lg border border-line overflow-hidden">
                <div className="px-4 pt-2.5 pb-1 flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <Dot className="bg-brand" />
                  {t(lang, 'cashBoxTitle')}
                </div>
                <div className="px-4 divide-y divide-line-soft">
                  <LedgerRow label={<>＋ {t(lang, 'currentBalance')}</>} value={<MoneyText amount={detailRow.dailyRecord.currentBalance} className="text-[14px] text-ink" />} />
                  <LedgerRow label={<>＋ {t(lang, 'totalExpenses')}</>} value={<MoneyText amount={detailRow.expensesTotal} className="text-[14px] text-exp" />} />
                  <LedgerRow label={<>－ {t(lang, 'yesterdayBalance')}</>} value={<MoneyText amount={detailRow.dailyRecord.yesterdayBalance} className="text-[14px] text-ink" />} />
                </div>
                <div className="px-4 py-3 border-t-[3px] border-double border-line-strong bg-surface-2/60 flex items-center justify-between gap-3">
                  <span className="text-[14px] font-semibold text-ink">{t(lang, 'cashSalesResult')}</span>
                  <MoneyText amount={detailRow.cashSales} className={cx('text-[18px] font-semibold', detailRow.cashSales >= 0 ? 'text-brand' : 'text-danger')} />
                </div>
              </div>
            ) : (
              <Notice tone="info">{ar ? 'لا يوجد سجل صندوق لهذا اليوم؛ توجد مبالغ بنكية فقط.' : 'Pas de caisse ce jour ; montants bancaires uniquement.'}</Notice>
            )}

            {detailRow.dailyRecord && detailRow.dailyRecord.expenses.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[13px] font-semibold text-ink">{t(lang, 'expensesList')}</span>
                  <MoneyText amount={detailRow.expensesTotal} className="text-[13px] font-semibold text-exp" />
                </div>
                <div className="border-s-2 border-exp/30 divide-y divide-line-soft">
                  {detailRow.dailyRecord.expenses.map((ex) => (
                    <div key={ex.id} className="ps-3 py-2 flex items-center justify-between gap-3 text-[14px]">
                      <span className="min-w-0 break-words text-ink-2">{ex.title}</span>
                      <MoneyText amount={ex.amount} className="text-ink shrink-0" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-lg border border-line overflow-hidden">
              <div className="px-4 pt-2.5 pb-1 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <Dot className="bg-bank" />
                  {t(lang, 'bankAppsTotalLabel')}
                </span>
                <Badge tone="bank">{ar ? 'خارج الصندوق' : 'Hors caisse'}</Badge>
              </div>
              <div className="px-4 divide-y divide-line-soft">
                {resolveBankAppList(bankApps, detailRow.bankEntries, detailRow.bankByApp)
                  .filter((app) => !app.hidden || (detailRow.bankByApp[app.id] || 0) > 0)
                  .map((app) => {
                    const amt = detailRow.bankByApp[app.id] || 0;
                    return (
                      <div key={app.id} className="py-2 flex items-center justify-between text-[14px] gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-1.5 h-4 rounded-[2px] shrink-0" style={{ backgroundColor: app.color || 'var(--c-bank)' }} aria-hidden="true" />
                          <span className="min-w-0 break-words text-ink-2">{getBankAppBaseLabel(app, lang)}</span>
                          {app.hidden && <Badge>{t(lang, 'archivedBadge')}</Badge>}
                        </span>
                        <MoneyText amount={amt} className={amt > 0 ? 'text-ink shrink-0' : 'text-faint shrink-0'} />
                      </div>
                    );
                  })}
              </div>
              <div className="px-4 py-2.5 border-t border-line flex items-center justify-between">
                <span className="text-[13px] text-muted">{ar ? 'المجموع البنكي' : 'Total bancaire'}</span>
                <MoneyText amount={detailRow.bankTotal} className="text-[15px] font-semibold text-bank" />
              </div>
            </div>

            <div className="rounded-lg bg-navy text-on-navy px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold">{t(lang, 'totalDailySales')}</span>
              <MoneyText amount={detailRow.totalSales} currency={currency} className="text-[20px] font-semibold" currencyClassName="text-[11px] font-medium opacity-70 font-sans" />
            </div>

            {detailRow.dailyRecord && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  icon={Edit3}
                  onClick={() => {
                    const rec = detailRow.dailyRecord!;
                    setDetailRow(null);
                    openEditModal(rec);
                  }}
                >
                  {t(lang, 'edit')}
                </Button>
                <Button
                  variant="secondary"
                  icon={Trash2}
                  className="!text-danger"
                  onClick={() => setDeleteRecord(detailRow.dailyRecord!)}
                >
                  {t(lang, 'delete')}
                </Button>
              </div>
            )}
          </div>
        )}
      </ModalShell>

      {/* Edit sheet */}
      <ModalShell
        open={!!editRecord}
        title={t(lang, 'editDayTitle')}
        subtitle={editRecord ? editRecord.date.split('-').reverse().join('/') : undefined}
        onClose={() => setEditRecord(null)}
        closeLabel={t(lang, 'close')}
      >
        {editRecord && (
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="dl-edit-date">{t(lang, 'date')}</FieldLabel>
              <input id="dl-edit-date" type="date" dir="ltr" value={editDate} onChange={(e) => setEditDate(e.target.value)} className={fieldClass()} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <FieldLabel htmlFor="dl-edit-yest">{t(lang, 'yesterdayBalance')}</FieldLabel>
                <AmountField id="dl-edit-yest" value={editYesterday} onChange={(e) => setEditYesterday(e.target.value)} currency={currency} />
              </div>
              <div className="min-w-0">
                <FieldLabel htmlFor="dl-edit-cur">{t(lang, 'currentBalance')}</FieldLabel>
                <AmountField id="dl-edit-cur" value={editCurrent} onChange={(e) => setEditCurrent(e.target.value)} currency={currency} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[14px] font-semibold text-ink">{t(lang, 'dailyExpenses')}</div>
              {(editLinkedLines.length > 0 || editExpenses.length > 0) && (
                <div className="border-s-2 border-exp/30 divide-y divide-line-soft">
                  {editLinkedLines.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between gap-2 ps-3 py-2 text-[14px]" title={t(lang, 'linkedExpenseHint')}>
                      <span className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="break-words text-ink-2">{ex.title}</span>
                        <Badge tone="bank">{t(lang, 'linkedExpenseBadge')}</Badge>
                      </span>
                      <MoneyText amount={ex.amount} className="text-ink" />
                    </div>
                  ))}
                  {editExpenses.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between gap-2 ps-3 py-1 text-[14px]">
                      <span className="min-w-0 break-words text-ink-2">{ex.title}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <MoneyText amount={ex.amount} className="text-ink" />
                        <IconButton
                          size="sm"
                          tone="danger"
                          icon={Trash2}
                          label={t(lang, 'delete')}
                          onClick={() => setEditExpenses((prev) => prev.filter((item) => item.id !== ex.id))}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newExpTitle}
                  onChange={(e) => setNewExpTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEditExpense();
                    }
                  }}
                  placeholder={t(lang, 'expenseTitle')}
                  aria-label={t(lang, 'expenseTitle')}
                  className={fieldClass('flex-1 min-w-0 text-[14px]')}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={newExpAmt}
                  onChange={(e) => setNewExpAmt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddEditExpense();
                    }
                  }}
                  placeholder="0"
                  aria-label={t(lang, 'amount')}
                  className={fieldClass('!w-24 text-[14px] font-num text-end')}
                />
                <button type="button" onClick={handleAddEditExpense} className={btnClass('secondary', 'md', '!w-11 !px-0 shrink-0')} aria-label={t(lang, 'add')}>
                  <Plus className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            {editPreviewCash !== null && (
              <div className="flex items-center justify-between rounded-lg border-t-[3px] border-double border-line-strong bg-surface-2 px-3.5 py-3">
                <span className="text-[14px] font-semibold text-ink">{t(lang, 'cashSalesResult')}</span>
                <MoneyText
                  amount={editPreviewCash}
                  currency={currency}
                  className={cx('text-[18px] font-semibold', editPreviewCash >= 0 ? 'text-brand' : 'text-danger')}
                  currencyClassName="text-[11px] font-medium text-muted font-sans"
                />
              </div>
            )}

            {editError && (
              <Notice tone="danger" role="alert">
                {editError}
              </Notice>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="secondary" size="lg" onClick={() => setEditRecord(null)}>
                {t(lang, 'cancel')}
              </Button>
              <Button size="lg" disabled={saving} onClick={() => void handleSaveEdit()}>
                {saving ? '…' : t(lang, 'update')}
              </Button>
            </div>
          </div>
        )}
      </ModalShell>

      <ConfirmDialog
        open={!!deleteRecord}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => !deleting && setDeleteRecord(null)}
      />
    </div>
  );
};
