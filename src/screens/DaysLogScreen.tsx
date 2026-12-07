import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Edit3, Eye, Plus, Search, Trash2 } from 'lucide-react';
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
  btnClass,
  fieldClass,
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
    <div className="space-y-4 ph-enter">
      {/* Search bar + count */}
      <div className="flex items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-[18px] h-[18px] text-faint absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchDateOrNote')}
            className={fieldClass('ps-11 text-sm bg-surface')}
          />
        </div>
        <div className="h-12 shrink-0 rounded-[14px] bg-night text-white px-3.5 flex flex-col items-center justify-center leading-none">
          <span className="font-num text-[17px] font-semibold">{filtered.length}</span>
          <span className="text-[10px] text-white/60 mt-1 whitespace-nowrap">{t(lang, 'recordedCount')}</span>
        </div>
      </div>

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
            {/* Column header (desktop) */}
            <div className="hidden md:grid grid-cols-[minmax(190px,1.4fr)_1fr_1fr_1fr_132px] items-center gap-4 px-5 h-11 border-b border-line text-[11.5px] font-medium text-muted">
              <span>{t(lang, 'date')}</span>
              <span className="text-end inline-flex items-center justify-end gap-1.5">
                <Dot className="bg-brand" />
                {t(lang, 'cashSalesResult')}
              </span>
              <span className="text-end inline-flex items-center justify-end gap-1.5">
                <Dot className="bg-bank" />
                {t(lang, 'bankAppsTotalLabel')}
              </span>
              <span className="text-end text-ink font-semibold">{t(lang, 'totalDailySales')}</span>
              <span aria-hidden="true" />
            </div>

            <ul className="divide-y divide-line-soft">
              {visibleRows.map((row) => {
                const issue = continuityByDate.get(row.date);
                const expCount = row.dailyRecord?.expenses.length ?? 0;
                return (
                  <li key={row.date} className="hover:bg-surface-2/60 transition-colors">
                    {/* Mobile row */}
                    <div className="md:hidden flex items-center gap-3 ps-4 pe-2 py-3">
                      <button
                        type="button"
                        onClick={() => setDetailRow(row)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-start rounded-2xl"
                        aria-label={`${t(lang, 'viewDetails')} ${row.date.split('-').reverse().join('/')}`}
                      >
                        <DateTile isoDate={row.date} tone={row.dailyRecord ? 'default' : 'bank'} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <DateText isoDate={row.date} className="text-[13px] font-semibold text-ink" />
                            <MoneyText amount={row.totalSales} currency={currency} className="text-[15px] font-semibold text-ink" currencyClassName="text-[10px] text-faint ms-0.5" />
                          </span>
                          <span className="mt-1 flex items-center gap-3 text-[11.5px]">
                            <span className="inline-flex items-center gap-1.5">
                              <Dot className="bg-brand" />
                              <MoneyText amount={row.cashSales} className="text-muted font-medium" />
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <Dot className="bg-bank" />
                              <MoneyText amount={row.bankTotal} className="text-muted font-medium" />
                            </span>
                          </span>
                          {issue && (
                            <span className="mt-1.5 flex">
                              <Badge tone="warn">
                                <AlertTriangle className="w-3 h-3" />
                                {t(lang, 'continuityBadge')}
                                <span dir="ltr" className="font-num">
                                  ({issue.difference > 0 ? '+' : ''}
                                  {formatMoney(issue.difference)})
                                </span>
                              </Badge>
                            </span>
                          )}
                        </span>
                      </button>
                      {row.dailyRecord ? (
                        <div className="flex flex-col shrink-0 -my-1">
                          <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => openEditModal(row.dailyRecord!)} />
                          <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteRecord(row.dailyRecord!)} />
                        </div>
                      ) : (
                        <span className="w-9 shrink-0" aria-hidden="true" />
                      )}
                    </div>

                    {/* Desktop row */}
                    <div className="hidden md:grid grid-cols-[minmax(190px,1.4fr)_1fr_1fr_1fr_132px] items-center gap-4 px-5 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <DateTile isoDate={row.date} tone={row.dailyRecord ? 'default' : 'bank'} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <DateText isoDate={row.date} className="text-[13.5px] font-semibold text-ink" />
                            {issue && (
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
                            )}
                          </div>
                          {expCount > 0 && (
                            <div className="mt-0.5 text-[11px] text-faint">
                              {t(lang, 'dailyExpenses')}: <span className="font-num">{expCount}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.cashSales} className="text-[13.5px] font-medium text-ink-2" />
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.bankTotal} className="text-[13.5px] font-medium text-bank" />
                      </div>
                      <div className="text-end">
                        <MoneyText amount={row.totalSales} currency={currency} className="text-[15px] font-semibold text-ink" currencyClassName="text-[10px] text-faint ms-0.5" />
                      </div>
                      <div className="flex items-center justify-end gap-0.5">
                        <IconButton size="sm" icon={Eye} label={t(lang, 'viewDetails')} onClick={() => setDetailRow(row)} />
                        {row.dailyRecord && (
                          <>
                            <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => openEditModal(row.dailyRecord!)} />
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
              {lang === 'ar' ? 'عرض المزيد' : 'Afficher plus'}
              <span className="font-num text-muted">
                {visibleRows.length} / {filtered.length}
              </span>
            </Button>
          )}
        </div>
      )}

      {/* Detail sheet */}
      <ModalShell
        open={!!detailRow}
        title={t(lang, 'dayDetailsTitle')}
        subtitle={detailRow ? `${detailRow.date.split('-').reverse().join('/')}` : undefined}
        onClose={() => setDetailRow(null)}
        closeLabel={t(lang, 'close')}
      >
        {detailRow && (
          <div className="space-y-5 text-sm">
            <div className="ph-night p-5">
              <div className="text-[12px] text-white/60">{t(lang, 'totalDailySales')}</div>
              <MoneyText
                amount={detailRow.totalSales}
                currency={currency}
                className="block mt-1 text-[30px] font-semibold tracking-tight text-white"
                currencyClassName="text-[12px] text-accent ms-1"
              />
              <div className="mt-4 grid grid-cols-2 gap-px rounded-2xl overflow-hidden bg-white/10">
                <div className="bg-night px-3.5 py-3">
                  <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                    <Dot className="bg-[#3CC48E]" />
                    {t(lang, 'cashSalesResult')}
                  </div>
                  <MoneyText amount={detailRow.cashSales} className="block mt-1 text-[15px] font-semibold text-white" />
                </div>
                <div className="bg-night px-3.5 py-3">
                  <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                    <Dot className="bg-[#8C9BFF]" />
                    {t(lang, 'bankAppsTotalLabel')}
                  </div>
                  <MoneyText amount={detailRow.bankTotal} className="block mt-1 text-[15px] font-semibold text-white" />
                </div>
              </div>
            </div>

            {detailRow.dailyRecord ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-line divide-y divide-line-soft">
                  <LedgerRow label={t(lang, 'currentBalance')} value={<MoneyText amount={detailRow.dailyRecord.currentBalance} />} />
                  <LedgerRow label={t(lang, 'yesterdayBalance')} value={<MoneyText amount={detailRow.dailyRecord.yesterdayBalance} />} />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[12.5px] font-semibold text-ink">{t(lang, 'expensesList')}</span>
                    <MoneyText amount={detailRow.expensesTotal} currency={currency} className="text-[13px] font-semibold text-exp" currencyClassName="text-[10px]" />
                  </div>
                  {detailRow.dailyRecord.expenses.length === 0 ? (
                    <p className="text-xs text-muted rounded-2xl bg-surface-2 px-3.5 py-3">{t(lang, 'noExpenses')}</p>
                  ) : (
                    <div className="rounded-2xl border border-line divide-y divide-line-soft overflow-hidden">
                      {detailRow.dailyRecord.expenses.map((ex) => (
                        <div key={ex.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                          <span className="flex items-center gap-2 min-w-0">
                            <Dot className="bg-exp" />
                            <span className="truncate">{ex.title}</span>
                          </span>
                          <MoneyText amount={ex.amount} className="font-semibold shrink-0" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted">{t(lang, 'noData')}</p>
            )}

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12.5px] font-semibold text-ink">{t(lang, 'bankAppsTotalLabel')}</span>
                <MoneyText amount={detailRow.bankTotal} currency={currency} className="text-[13px] font-semibold text-bank" currencyClassName="text-[10px]" />
              </div>
              <div className="rounded-2xl border border-line divide-y divide-line-soft overflow-hidden">
                {resolveBankAppList(bankApps, detailRow.bankEntries, detailRow.bankByApp)
                  .filter((app) => !app.hidden || (detailRow.bankByApp[app.id] || 0) > 0)
                  .map((app) => {
                    const baseLabel = getBankAppBaseLabel(app, lang);
                    const amt = detailRow.bankByApp[app.id] || 0;
                    return (
                      <div key={app.id} className="px-3.5 py-2.5 flex items-center justify-between text-[13px] gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-bank-soft text-bank-ink text-[11px] font-semibold flex items-center justify-center shrink-0">
                            {baseLabel.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="truncate">{baseLabel}</span>
                          {app.hidden && <Badge>{t(lang, 'archivedBadge')}</Badge>}
                        </span>
                        <MoneyText amount={amt} className={amt > 0 ? 'font-semibold shrink-0' : 'text-faint shrink-0'} />
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}
      </ModalShell>

      {/* Edit sheet */}
      <ModalShell open={!!editRecord} title={t(lang, 'editDayTitle')} onClose={() => setEditRecord(null)} closeLabel={t(lang, 'close')}>
        {editRecord && (
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="dl-edit-date">{t(lang, 'date')}</FieldLabel>
              <input
                id="dl-edit-date"
                type="date"
                dir="ltr"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className={fieldClass('font-num')}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="dl-edit-cur">{t(lang, 'currentBalance')}</FieldLabel>
                <AmountField id="dl-edit-cur" value={editCurrent} onChange={(e) => setEditCurrent(e.target.value)} currency={currency} />
              </div>
              <div>
                <FieldLabel htmlFor="dl-edit-yest">{t(lang, 'yesterdayBalance')}</FieldLabel>
                <AmountField id="dl-edit-yest" value={editYesterday} onChange={(e) => setEditYesterday(e.target.value)} currency={currency} />
              </div>
            </div>

            <div className="rounded-2xl bg-surface-2 p-3 space-y-2">
              <div className="text-[12.5px] font-semibold text-ink px-0.5">{t(lang, 'dailyExpenses')}</div>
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
                  className={fieldClass('flex-1 min-w-0 h-11 text-sm bg-surface')}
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
                  className={fieldClass('!w-28 h-11 text-sm font-num bg-surface')}
                />
                <button
                  type="button"
                  onClick={handleAddEditExpense}
                  className={btnClass('primary', 'md', '!w-11 !px-0 shrink-0')}
                  aria-label={t(lang, 'add')}
                >
                  <Plus className="w-[18px] h-[18px]" />
                </button>
              </div>

              {(editLinkedLines.length > 0 || editExpenses.length > 0) && (
                <div className="rounded-xl bg-surface border border-line-soft divide-y divide-line-soft overflow-hidden">
                  {editLinkedLines.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between gap-2 px-3 py-2.5 text-[13px]" title={t(lang, 'linkedExpenseHint')}>
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="truncate">{ex.title}</span>
                        <Badge tone="bank">{t(lang, 'linkedExpenseBadge')}</Badge>
                      </span>
                      <span dir="ltr" className="font-semibold font-num shrink-0">
                        {formatMoney(ex.amount)}
                      </span>
                    </div>
                  ))}
                  {editExpenses.map((ex) => (
                    <div key={ex.id} className="flex items-center justify-between gap-2 ps-3 pe-1 py-1 text-[13px]">
                      <span className="flex items-center gap-2 min-w-0">
                        <Dot className="bg-exp" />
                        <span className="truncate">{ex.title}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span dir="ltr" className="font-semibold font-num">
                          {formatMoney(ex.amount)}
                        </span>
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
            </div>

            {editPreviewCash !== null && (
              <div className="flex items-center justify-between rounded-2xl bg-night text-white px-4 py-3">
                <span className="text-[12.5px] text-white/70">{t(lang, 'cashSalesResult')}</span>
                <MoneyText amount={editPreviewCash} currency={currency} className="text-[17px] font-semibold" currencyClassName="text-[10px] text-accent ms-1" />
              </div>
            )}

            {editError && (
              <Notice tone="danger" role="alert">
                {editError}
              </Notice>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="soft" size="lg" onClick={() => setEditRecord(null)}>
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
