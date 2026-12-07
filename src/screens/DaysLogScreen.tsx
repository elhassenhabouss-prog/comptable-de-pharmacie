import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Edit3, Eye, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  DateText,
  EmptyState,
  FintechCard,
  ModalShell,
  MoneyText,
} from '../components/FintechPrimitives';
import { errorMessage, t } from '../i18n/translations';
import { BankAppEntry, BankAppMeta, DailyRecord, ExpenseItem, Lang } from '../types/accounting';
import { getBankAppBaseLabel } from '../utils/bankApps';
import { findContinuityIssues } from '../utils/cashContinuity';
import { setUnsaved } from '../utils/unsavedGuard';

const PAGE_SIZE = 40;
import {
  buildConsolidatedDays,
  calculateCashSales,
  calculateTotalExpenses,
  ConsolidatedDayRow,
  formatMoney,
  generateId,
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

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return consolidatedNewestFirst;
    return consolidatedNewestFirst.filter((row) => {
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
  }, [searchQuery]);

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

  return (
    <div className="space-y-4">
      {/* Search & Count Strip */}
      <FintechCard className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5C6863] dark:text-[#94A29C] absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchDateOrNote')}
            className="w-full h-[44px] ps-10 pe-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-sm text-[#131B18] dark:text-[#F1F5F3] placeholder:text-[#8E9B95] focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
          />
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-[#5C6863] dark:text-[#94A29C] shrink-0 px-1">
          <span>{t(lang, 'recordedCount')}:</span>
          <span className="font-num font-bold text-[#131B18] dark:text-white">{filtered.length}</span>
        </div>
      </FintechCard>

      {continuityByDate.size > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {t(lang, 'continuityIssuesSummary')}: <span className="font-num">{continuityByDate.size}</span>
          </span>
        </div>
      )}

      {/* Financial Day Cards */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={t(lang, 'noData')}
          subtitle={t(lang, 'daysLogSubtitle')}
        />
      ) : (
        <div className="space-y-2.5">
          {visibleRows.map((row) => {
            const issue = continuityByDate.get(row.date);
            return (
            <FintechCard key={row.date} className="p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EDF0ED] dark:border-[#222D2A]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <DateText
                    isoDate={row.date}
                    className="text-sm font-bold text-[#131B18] dark:text-[#F1F5F3]"
                  />
                  {issue && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-1.5 py-0.5 text-[10.5px] font-bold text-amber-800 dark:text-amber-300"
                      title={`${t(lang, 'continuityExpected')}: ${formatMoney(issue.expectedYesterday)} · ${t(lang, 'continuityEntered')}: ${formatMoney(issue.actualYesterday)}`}
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {t(lang, 'continuityBadge')}
                      <span dir="ltr" className="font-num">
                        ({issue.difference > 0 ? '+' : ''}
                        {formatMoney(issue.difference)})
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDetailRow(row)}
                    className="h-[38px] px-2.5 rounded-lg bg-[#F3F5F3] dark:bg-[#1A2220] text-[#131B18] dark:text-[#E5EBE8] hover:bg-[#E7ECE9] dark:hover:bg-[#232D2A] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    aria-label={t(lang, 'viewDetails')}
                  >
                    <Eye className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400" />
                    <span className="hidden sm:inline">{t(lang, 'viewDetails')}</span>
                  </button>
                  {row.dailyRecord && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(row.dailyRecord!)}
                        className="h-[38px] w-[38px] flex items-center justify-center rounded-lg bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors"
                        aria-label={t(lang, 'edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteRecord(row.dailyRecord!)}
                        className="h-[38px] w-[38px] flex items-center justify-center rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 hover:bg-red-100 transition-colors"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5">
                <div className="flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'cashSalesResult')}
                  </div>
                  <MoneyText
                    amount={row.cashSales}
                    currency={currency}
                    className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white sm:mt-0.5"
                  />
                </div>
                <div className="flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'bankAppsTotalLabel')}
                  </div>
                  <MoneyText
                    amount={row.bankTotal}
                    currency={currency}
                    className="text-xs sm:text-sm font-bold text-[#0D9488] dark:text-teal-300 sm:mt-0.5"
                  />
                </div>
                <div className="flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400">
                    {t(lang, 'totalDailySales')}
                  </div>
                  <MoneyText
                    amount={row.totalSales}
                    currency={currency}
                    className="text-sm font-bold text-[#059669] dark:text-emerald-400 sm:mt-0.5"
                  />
                </div>
              </div>
            </FintechCard>
            );
          })}
          {filtered.length > visibleRows.length && (
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
              className="w-full min-h-[44px] rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] hover:border-[#059669] text-xs font-bold text-[#131B18] dark:text-[#E5EBE8] transition-colors"
            >
              {lang === 'ar' ? 'عرض المزيد' : 'Afficher plus'} (
              <span className="font-num">
                {visibleRows.length} / {filtered.length}
              </span>
              )
            </button>
          )}
        </div>
      )}

      {/* Detail Modal */}
      <ModalShell
        open={!!detailRow}
        title={t(lang, 'dayDetailsTitle')}
        subtitle={detailRow ? `${detailRow.date.split('-').reverse().join('/')}` : undefined}
        onClose={() => setDetailRow(null)}
        closeLabel={t(lang, 'close')}
      >
        {detailRow && (
          <div className="space-y-4 text-sm">
            {detailRow.dailyRecord ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
                    <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                      {t(lang, 'yesterdayBalance')}
                    </div>
                    <MoneyText
                      amount={detailRow.dailyRecord.yesterdayBalance}
                      currency={currency}
                      className="font-bold text-sm mt-0.5"
                    />
                  </div>
                  <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
                    <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                      {t(lang, 'currentBalance')}
                    </div>
                    <MoneyText
                      amount={detailRow.dailyRecord.currentBalance}
                      currency={currency}
                      className="font-bold text-sm mt-0.5"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-bold text-[#131B18] dark:text-[#F1F5F3] mb-1.5">
                    <span>{t(lang, 'expensesList')}</span>
                    <MoneyText amount={detailRow.expensesTotal} currency={currency} className="text-amber-600 dark:text-amber-400" />
                  </div>
                  {detailRow.dailyRecord.expenses.length === 0 ? (
                    <p className="text-xs text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'noExpenses')}</p>
                  ) : (
                    <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                      {detailRow.dailyRecord.expenses.map((ex) => (
                        <div key={ex.id} className="px-3 py-2 flex justify-between text-xs">
                          <span>{ex.title}</span>
                          <MoneyText amount={ex.amount} currency={currency} className="font-bold" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'noData')}</p>
            )}

            <div>
              <div className="flex items-center justify-between text-xs font-bold text-[#131B18] dark:text-[#F1F5F3] mb-1.5">
                <span>{t(lang, 'bankAppsTotalLabel')}</span>
                <MoneyText amount={detailRow.bankTotal} currency={currency} className="text-[#0D9488] dark:text-teal-300" />
              </div>
              <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                {resolveBankAppList(bankApps, detailRow.bankEntries, detailRow.bankByApp)
                  .filter((app) => !app.hidden || (detailRow.bankByApp[app.id] || 0) > 0)
                  .map((app) => {
                    const baseLabel = getBankAppBaseLabel(app, lang);
                    return (
                      <div key={app.id} className="px-3 py-2 flex justify-between text-xs gap-2">
                        <span className="flex items-center gap-1.5 min-w-0 truncate">
                          <span>{baseLabel}</span>
                          {app.hidden && (
                            <span className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                              · {t(lang, 'archivedBadge')}
                            </span>
                          )}
                        </span>
                        <MoneyText amount={detailRow.bankByApp[app.id] || 0} currency={currency} className="font-bold shrink-0" />
                      </div>
                    );
                  })}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 flex items-center justify-between">
              <span className="text-sm font-bold text-[#065F46] dark:text-emerald-200">
                {t(lang, 'totalDailySales')}
              </span>
              <MoneyText
                amount={detailRow.totalSales}
                currency={currency}
                className="text-lg font-bold text-[#059669] dark:text-emerald-400"
              />
            </div>
          </div>
        )}
      </ModalShell>

      {/* Edit Modal */}
      <ModalShell
        open={!!editRecord}
        title={t(lang, 'editDayTitle')}
        onClose={() => setEditRecord(null)}
        closeLabel={t(lang, 'close')}
      >
        {editRecord && (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold mb-1">{t(lang, 'date')}</label>
              <input
                type="date"
                dir="ltr"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-sm font-num"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">{t(lang, 'yesterdayBalance')}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={editYesterday}
                  onChange={(e) => setEditYesterday(e.target.value)}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">{t(lang, 'currentBalance')}</label>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={editCurrent}
                  onChange={(e) => setEditCurrent(e.target.value)}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold">{t(lang, 'dailyExpenses')}</div>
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
                  className="flex-1 h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-xs"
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
                  placeholder={t(lang, 'amount')}
                  className="w-24 h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-xs font-num"
                />
                <button
                  type="button"
                  onClick={handleAddEditExpense}
                  className="h-[42px] w-[42px] flex items-center justify-center rounded-xl bg-[#059669] hover:bg-[#047857] text-white"
                  aria-label={t(lang, 'add')}
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {editLinkedLines.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-teal-50/70 dark:bg-teal-950/25 text-xs"
                  title={t(lang, 'linkedExpenseHint')}
                >
                  <span className="truncate">
                    {ex.title}{' '}
                    <span className="text-[10px] font-bold text-[#0F766E] dark:text-teal-300">· {t(lang, 'linkedExpenseBadge')}</span>
                  </span>
                  <span dir="ltr" className="font-bold font-num">
                    {formatMoney(ex.amount)}
                  </span>
                </div>
              ))}
              {editExpenses.map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] text-xs"
                >
                  <span>{ex.title}</span>
                  <div className="flex items-center gap-2">
                    <span dir="ltr" className="font-bold font-num">
                      {formatMoney(ex.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditExpenses((prev) => prev.filter((item) => item.id !== ex.id))
                      }
                      className="text-red-600 p-1"
                      aria-label={t(lang, 'delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {editPreviewCash !== null && (
              <div className="flex items-center justify-between rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 px-3 py-2 text-xs font-bold text-[#065F46] dark:text-emerald-200">
                <span>{t(lang, 'cashSalesResult')}</span>
                <MoneyText amount={editPreviewCash} currency={currency} />
              </div>
            )}

            {editError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400">{editError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditRecord(null)}
                className="min-h-[44px] px-4 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-sm font-semibold"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveEdit()}
                className="min-h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold"
              >
                {saving ? '…' : t(lang, 'update')}
              </button>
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
