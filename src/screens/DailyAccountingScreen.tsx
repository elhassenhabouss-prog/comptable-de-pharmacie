import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';

// recharts is heavy: load the chart after the form is interactive.
const HomeTrendChart = lazy(() => import('../components/HomeTrendChart'));
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Edit3,
  FileSpreadsheet,
  Info,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Link2,
  X,
} from 'lucide-react';
import {
  AmountField,
  Badge,
  Button,
  DateText,
  FieldLabel,
  IconButton,
  MoneyText,
  Notice,
  SectionHeader,
  fieldClass,
} from '../components/FintechPrimitives';
import { errorMessage, t } from '../i18n/translations';
import { BankAppEntry, BankAppMeta, DailyRecord, ExpenseItem, Lang } from '../types/accounting';
import {
  buildConsolidatedDays,
  calculateBankAppsTotal,
  calculateCashSales,
  calculateTotalDailySales,
  calculateTotalExpenses,
  formatDateDisplay,
  formatMoney,
  generateId,
  getTodayISO,
  isValidISODate,
  parseSafeInteger,
  sanitizeText,
} from '../utils/accounting';
import { checkOpeningBalance, findPreviousRecord } from '../utils/cashContinuity';
import { clearDraft, loadDraft, saveDraft, setUnsaved } from '../utils/unsavedGuard';
import { LinkSources, buildLinkedExpensesForDate, manualExpensesOnly } from '../utils/linkedExpenses';

const DAILY_DRAFT_KEY = 'daily-form';
const DAILY_DIRTY_SOURCE = 'daily-form';

interface DailyDraft {
  date: string;
  baseUpdatedAt: string | null;
  yesterdayStr: string;
  currentStr: string;
  expenses: ExpenseItem[];
  expTitle: string;
  expAmountStr: string;
}

interface DailyAccountingScreenProps {
  lang: Lang;
  currency: string;
  pharmacyName: string;
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  /** Cash-paid salaries / partner withdrawals (shown as read-only linked expenses). */
  linkSources: LinkSources;
  onSaveDailyRecord: (record: DailyRecord) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onGoToBanking: () => void;
  onGoToReports: () => void;
  onGoToAnalytics: () => void;
}

export const DailyAccountingScreen: React.FC<DailyAccountingScreenProps> = ({
  lang,
  currency,
  pharmacyName,
  dailyRecords,
  bankEntries,
  bankApps,
  linkSources,
  onSaveDailyRecord,
  onNotify,
  onGoToBanking,
  onGoToReports,
  onGoToAnalytics,
}) => {
  // Restore an unsaved draft (survives language/theme switches, navigation and reloads).
  const [initialDraft] = useState<DailyDraft | null>(() => loadDraft<DailyDraft>(DAILY_DRAFT_KEY));
  const [date, setDate] = useState<string>(initialDraft?.date ?? getTodayISO());
  const [yesterdayStr, setYesterdayStr] = useState<string>('');
  const [currentStr, setCurrentStr] = useState<string>('');
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [autoFilledFrom, setAutoFilledFrom] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  const loadedKeyRef = useRef<string | null>(null);

  // New expense inputs
  const [expTitle, setExpTitle] = useState('');
  const [expAmountStr, setExpAmountStr] = useState('');
  const [expError, setExpError] = useState<string | null>(null);

  // Inline expense edit
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [editExpTitle, setEditExpTitle] = useState('');
  const [editExpAmountStr, setEditExpAmountStr] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cashFormRef = useRef<HTMLFormElement | null>(null);
  const yesterdayInputRef = useRef<HTMLInputElement | null>(null);

  const existingRecord = useMemo(
    () => dailyRecords.find((r) => r.date === date) || null,
    [dailyRecords, date]
  );

  const previousDaySuggestion = useMemo(
    () => findPreviousRecord(existingRecord ? dailyRecords.filter((r) => r.id !== existingRecord.id) : dailyRecords, date),
    [dailyRecords, date, existingRecord]
  );

  // Reload the form ONLY when the date or the stored record really changes
  // (not on every data refresh, e.g. language/theme switch).
  const recordKey = `${date}|${existingRecord?.id ?? ''}|${existingRecord?.updatedAt ?? ''}`;
  useEffect(() => {
    if (loadedKeyRef.current === recordKey) return;
    const firstLoad = loadedKeyRef.current === null;
    loadedKeyRef.current = recordKey;

    const draft = firstLoad ? initialDraft : loadDraft<DailyDraft>(DAILY_DRAFT_KEY);
    if (draft && draft.date === date && draft.baseUpdatedAt === (existingRecord?.updatedAt ?? null)) {
      setYesterdayStr(draft.yesterdayStr);
      setCurrentStr(draft.currentStr);
      setExpenses(manualExpensesOnly(draft.expenses).map((e) => ({ ...e })));
      setExpTitle(draft.expTitle);
      setExpAmountStr(draft.expAmountStr);
      setAutoFilledFrom(null);
      setDraftRestored(true);
    } else {
      if (draft && draft.date !== date) {
        // Draft belongs to another date the user moved away from: drop it.
        clearDraft(DAILY_DRAFT_KEY);
      }
      setDraftRestored(false);
      setExpTitle('');
      setExpAmountStr('');
      if (existingRecord) {
        setYesterdayStr(String(existingRecord.yesterdayBalance));
        setCurrentStr(String(existingRecord.currentBalance));
        setExpenses(manualExpensesOnly(existingRecord.expenses).map((e) => ({ ...e })));
        setAutoFilledFrom(null);
      } else {
        // New day: fetch yesterday balance automatically from the latest earlier record.
        const prev = findPreviousRecord(dailyRecords, date);
        setYesterdayStr(prev ? String(prev.currentBalance) : '');
        setAutoFilledFrom(prev ? prev.date : null);
        setCurrentStr('');
        setExpenses([]);
      }
    }
    setFormError(null);
    setExpError(null);
    setEditingExpId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordKey]);

  // Dirty tracking + draft persistence.
  const isDirty = useMemo(() => {
    if (expTitle.trim() || expAmountStr.trim() || editingExpId) return true;
    if (existingRecord) {
      return (
        yesterdayStr.trim() !== String(existingRecord.yesterdayBalance) ||
        currentStr.trim() !== String(existingRecord.currentBalance) ||
        JSON.stringify(expenses.map((e) => [e.title, e.amount])) !==
          JSON.stringify(manualExpensesOnly(existingRecord.expenses).map((e) => [e.title, e.amount]))
      );
    }
    return currentStr.trim() !== '' || expenses.length > 0;
  }, [expTitle, expAmountStr, editingExpId, existingRecord, yesterdayStr, currentStr, expenses]);

  useEffect(() => {
    setUnsaved(DAILY_DIRTY_SOURCE, isDirty);
    if (isDirty) {
      saveDraft<DailyDraft>(DAILY_DRAFT_KEY, {
        date,
        baseUpdatedAt: existingRecord?.updatedAt ?? null,
        yesterdayStr,
        currentStr,
        expenses,
        expTitle,
        expAmountStr,
      });
    } else {
      clearDraft(DAILY_DRAFT_KEY);
    }
  }, [isDirty, date, existingRecord, yesterdayStr, currentStr, expenses, expTitle, expAmountStr]);

  const handleDiscardDraft = () => {
    clearDraft(DAILY_DRAFT_KEY);
    setUnsaved(DAILY_DIRTY_SOURCE, false);
    loadedKeyRef.current = null;
    setDraftRestored(false);
    // force reload from stored record / suggestion
    if (existingRecord) {
      setYesterdayStr(String(existingRecord.yesterdayBalance));
      setCurrentStr(String(existingRecord.currentBalance));
      setExpenses(manualExpensesOnly(existingRecord.expenses).map((e) => ({ ...e })));
    } else {
      const prev = findPreviousRecord(dailyRecords, date);
      setYesterdayStr(prev ? String(prev.currentBalance) : '');
      setAutoFilledFrom(prev ? prev.date : null);
      setCurrentStr('');
      setExpenses([]);
    }
    setExpTitle('');
    setExpAmountStr('');
    setEditingExpId(null);
    loadedKeyRef.current = recordKey;
  };

  const dateBankEntries = useMemo(
    () => bankEntries.filter((b) => b.date === date),
    [bankEntries, date]
  );
  const bankAppsTotal = useMemo(
    () => calculateBankAppsTotal(dateBankEntries),
    [dateBankEntries]
  );

  const parsedYesterday = parseSafeInteger(yesterdayStr || '0');
  const parsedCurrent = parseSafeInteger(currentStr || '0');
  const yesterdayNum = parsedYesterday.ok ? parsedYesterday.value : 0;
  const currentNum = parsedCurrent.ok ? parsedCurrent.value : 0;
  // Linked lines (cash-paid salaries / partner withdrawals) are read-only and derived.
  const linkedLines = useMemo(() => buildLinkedExpensesForDate(date, linkSources), [date, linkSources]);
  const totalExpenses = calculateTotalExpenses(expenses) + calculateTotalExpenses(linkedLines);
  const cashSalesResult = calculateCashSales(yesterdayNum, currentNum, totalExpenses);
  const totalDailySales = calculateTotalDailySales(cashSalesResult, bankAppsTotal);

  // Opening balance must equal the previous recorded day's closing balance.
  const continuityIssue = useMemo(() => {
    if (!yesterdayStr.trim() || !parsedYesterday.ok) return null;
    return checkOpeningBalance(dailyRecords, date, parsedYesterday.value, existingRecord?.id);
  }, [yesterdayStr, parsedYesterday.ok, parsedYesterday.ok ? parsedYesterday.value : 0, dailyRecords, date, existingRecord]);

  // Real recorded days across dailyRecords + bankEntries
  const consolidatedDays = useMemo(
    () => buildConsolidatedDays(dailyRecords, bankEntries, undefined, bankApps),
    [dailyRecords, bankEntries, bankApps]
  );

  // Previous recorded day strictly before selected date for real delta comparison
  const previousRecordedDay = useMemo(() => {
    const earlier = consolidatedDays.filter((d) => d.date < date);
    return earlier.length > 0 ? earlier[earlier.length - 1] : null;
  }, [consolidatedDays, date]);

  const hasCurrentInputs =
    Boolean(existingRecord) ||
    yesterdayStr.trim() !== '' ||
    currentStr.trim() !== '' ||
    expenses.length > 0 ||
    bankAppsTotal > 0;

  const comparisonVsPrev = useMemo(() => {
    if (!previousRecordedDay || !hasCurrentInputs) return null;
    const diff = totalDailySales - previousRecordedDay.totalSales;
    const pct =
      previousRecordedDay.totalSales === 0
        ? null
        : Math.round((diff / Math.abs(previousRecordedDay.totalSales)) * 1000) / 10;
    return {
      prevDate: previousRecordedDay.date,
      prevTotal: previousRecordedDay.totalSales,
      diff,
      pct,
    };
  }, [previousRecordedDay, hasCurrentInputs, totalDailySales]);

  // Latest real recorded days for home interactive trend chart (no synthetic zero padding)
  const homeTrendData = useMemo(
    () =>
      consolidatedDays.slice(-10).map((d) => ({
        date: d.date,
        shortDate: formatDateDisplay(d.date).slice(0, 5),
        fullDate: formatDateDisplay(d.date),
        cashSales: d.cashSales,
        bankTotal: d.bankTotal,
        totalSales: d.totalSales,
      })),
    [consolidatedDays]
  );

  const handleQuickFocusEntry = () => {
    cashFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      yesterdayInputRef.current?.focus();
    }, 220);
  };

  const handleAddExpense = () => {
    const cleanTitle = sanitizeText(expTitle, 100);
    if (!cleanTitle) {
      setExpError(t(lang, 'errEmptyField'));
      return;
    }
    const parsed = parseSafeInteger(expAmountStr, { allowZero: false });
    if (!parsed.ok) {
      setExpError(t(lang, 'errInvalidInt'));
      return;
    }
    setExpenses((prev) => [
      ...prev,
      { id: generateId(), title: cleanTitle, amount: parsed.value },
    ]);
    setExpTitle('');
    setExpAmountStr('');
    setExpError(null);
  };

  const handleStartEditExpense = (item: ExpenseItem) => {
    setEditingExpId(item.id);
    setEditExpTitle(item.title);
    setEditExpAmountStr(String(item.amount));
    setExpError(null);
  };

  const handleConfirmEditExpense = () => {
    if (!editingExpId) return;
    const cleanTitle = sanitizeText(editExpTitle, 100);
    if (!cleanTitle) {
      setExpError(t(lang, 'errEmptyField'));
      return;
    }
    const parsed = parseSafeInteger(editExpAmountStr, { allowZero: false });
    if (!parsed.ok) {
      setExpError(t(lang, 'errInvalidInt'));
      return;
    }
    setExpenses((prev) =>
      prev.map((e) =>
        e.id === editingExpId ? { ...e, title: cleanTitle, amount: parsed.value } : e
      )
    );
    setEditingExpId(null);
    setExpError(null);
  };

  const handleDeleteExpense = (id: string) => {
    setExpenses((prev) => prev.filter((e) => e.id !== id));
    if (editingExpId === id) setEditingExpId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    // Never save the day while an expense is half-entered (prevents silently
    // dropping it and overstating/understating cash sales).
    if (expTitle.trim() || expAmountStr.trim()) {
      setFormError(t(lang, 'errPendingExpense'));
      return;
    }
    if (editingExpId) {
      setFormError(t(lang, 'errPendingExpenseEdit'));
      return;
    }

    if (!isValidISODate(date)) {
      setFormError(t(lang, 'errInvalidDate'));
      return;
    }
    const yRes = parseSafeInteger(yesterdayStr, { allowZero: true });
    if (!yRes.ok) {
      setFormError(`${t(lang, 'yesterdayBalance')}: ${t(lang, 'errInvalidInt')}`);
      return;
    }
    const cRes = parseSafeInteger(currentStr, { allowZero: true });
    if (!cRes.ok) {
      setFormError(`${t(lang, 'currentBalance')}: ${t(lang, 'errInvalidInt')}`);
      return;
    }

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const now = new Date().toISOString();
    const preservedNotes = existingRecord?.notes || '';

    const record: DailyRecord = {
      id: existingRecord ? existingRecord.id : generateId(),
      date,
      yesterdayBalance: yRes.value,
      currentBalance: cRes.value,
      expenses,
      totalExpenses,
      cashSalesResult: calculateCashSales(yRes.value, cRes.value, totalExpenses),
      notes: preservedNotes,
      createdAt: existingRecord ? existingRecord.createdAt : now,
      updatedAt: now,
    };

    try {
      setSaving(true);
      await onSaveDailyRecord(record);
      clearDraft(DAILY_DRAFT_KEY);
      setUnsaved(DAILY_DIRTY_SOURCE, false);
      setDraftRestored(false);
      onNotify('success', t(lang, 'saveSuccess'));
    } catch (err) {
      const msg = errorMessage(lang, err);
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const formId = 'daily-cash-form';

  const statementLine = (
    op: '+' | '−' | '=' | null,
    label: React.ReactNode,
    amount: number,
    valueClass: string,
    strong = false
  ) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="flex items-center gap-2 min-w-0">
        <span
          aria-hidden="true"
          className={`w-5 text-center font-num text-[14px] shrink-0 ${op === '=' ? 'text-ink font-semibold' : 'text-faint'}`}
        >
          {op ?? ''}
        </span>
        <span className={`text-[14px] leading-snug ${strong ? 'font-semibold text-ink' : 'text-ink-2'}`}>{label}</span>
      </div>
      <MoneyText amount={amount} className={`text-[15px] ${valueClass}`} />
    </div>
  );

  const metric = (dot: string, label: string, amount: number, valueClass: string, onClick?: () => void) => {
    const body = (
      <>
        <div className="flex items-start gap-1.5 text-[12px] text-muted leading-tight min-h-[30px]">
          <span className={`mt-[5px] w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
          <span>{label}</span>
        </div>
        <MoneyText amount={amount} className={`mt-1 text-[15px] sm:text-[17px] font-semibold ${valueClass}`} />
      </>
    );
    return onClick ? (
      <button type="button" onClick={onClick} className="min-w-0 px-3 py-2.5 text-start hover:bg-surface-2/70 transition-colors">
        {body}
      </button>
    ) : (
      <div className="min-w-0 px-3 py-2.5">{body}</div>
    );
  };

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* ============ Today summary (compact) ============ */}
      <section className="ph-card overflow-hidden" aria-label={t(lang, 'todaySummaryTitle')}>
        <div className="px-4 pt-3.5 pb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] text-muted">
              <span className="truncate">{t(lang, 'todaySummaryTitle')}</span>
              <span aria-hidden="true">·</span>
              <DateText isoDate={date} className="text-ink-2 font-medium" />
            </div>
            <div className="mt-2 text-[13px] text-ink-2">{t(lang, 'totalDailySales')}</div>
            <MoneyText
              amount={totalDailySales}
              currency={currency}
              className="mt-0.5 text-[26px] sm:text-[30px] leading-tight font-semibold text-ink"
              currencyClassName="text-[13px] font-medium text-muted"
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
              {comparisonVsPrev ? (
                <>
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold ${
                      comparisonVsPrev.diff > 0
                        ? 'bg-brand-soft text-brand-ink'
                        : comparisonVsPrev.diff < 0
                          ? 'bg-danger-soft text-danger'
                          : 'bg-surface-2 text-muted'
                    }`}
                  >
                    {comparisonVsPrev.diff > 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : comparisonVsPrev.diff < 0 ? (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    ) : null}
                    <span dir="ltr" className="font-num">
                      {comparisonVsPrev.diff > 0 ? `+${formatMoney(comparisonVsPrev.diff)}` : formatMoney(comparisonVsPrev.diff)}
                      {comparisonVsPrev.pct !== null && (
                        <span className="opacity-75">
                          {' '}
                          ({comparisonVsPrev.pct > 0 ? '+' : ''}
                          {comparisonVsPrev.pct}%)
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="text-muted">
                    {t(lang, 'vsPrevRecordedDay')} <DateText isoDate={comparisonVsPrev.prevDate} />
                  </span>
                </>
              ) : (
                <span className="text-muted">{t(lang, 'noPrevDayComparison')}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0 -me-1.5">
            <IconButton icon={FileSpreadsheet} label={t(lang, 'viewReportsAction')} size="sm" onClick={onGoToReports} />
            <IconButton icon={Plus} label={t(lang, 'quickEntryAction')} size="sm" tone="brand" onClick={handleQuickFocusEntry} />
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-line-soft rtl:divide-x-reverse border-t border-line-soft">
          {metric('bg-brand', t(lang, 'cashSalesResult'), cashSalesResult, cashSalesResult >= 0 ? 'text-ink' : 'text-danger')}
          {metric('bg-bank', t(lang, 'bankAppsTotalLabel'), bankAppsTotal, 'text-bank', onGoToBanking)}
          {metric('bg-exp', t(lang, 'totalExpenses'), totalExpenses, 'text-exp')}
        </div>
      </section>

      {/* ============ Cash box ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        <form id={formId} ref={cashFormRef} onSubmit={handleSubmit} className="lg:col-span-7 scroll-mt-20 ph-card">
          <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3 border-b border-line-soft">
            <h2 className="text-[16px] font-semibold text-ink">{t(lang, 'cashBoxTitle')}</h2>
            {existingRecord ? (
              <Badge tone="brand">
                <Edit3 className="w-3 h-3" />
                {lang === 'ar' ? 'تعديل سجل محفوظ' : 'Modification'}
              </Badge>
            ) : null}
          </div>

          <div className="p-4 space-y-4">
            {existingRecord && (
              <Notice tone="success" icon={Info}>
                {t(lang, 'existingRecordNotice')}
              </Notice>
            )}

            {draftRestored && isDirty && (
              <Notice
                tone="warn"
                icon={Info}
                action={
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="min-h-8 py-1 px-2.5 rounded-lg text-start bg-surface border border-amber-300 dark:border-amber-500/30 text-[12px] font-semibold"
                  >
                    {t(lang, 'discardDraft')}
                  </button>
                }
              >
                {t(lang, 'draftRestored')}
              </Notice>
            )}

            <div>
              <FieldLabel htmlFor="daily-date">{t(lang, 'date')}</FieldLabel>
              <input id="daily-date" type="date" dir="ltr" value={date} onChange={(e) => setDate(e.target.value)} className={fieldClass('font-num')} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <FieldLabel
                  htmlFor="yesterday-balance"
                  hint={
                    previousDaySuggestion && yesterdayStr.trim() !== String(previousDaySuggestion.currentBalance) ? (
                      <button
                        type="button"
                        onClick={() => {
                          setYesterdayStr(String(previousDaySuggestion.currentBalance));
                          setAutoFilledFrom(previousDaySuggestion.date);
                        }}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{lang === 'ar' ? 'جلب' : 'Auto'}</span>
                      </button>
                    ) : undefined
                  }
                >
                  {t(lang, 'yesterdayBalance')}
                </FieldLabel>
                <AmountField
                  ref={yesterdayInputRef}
                  id="yesterday-balance"
                  currency={currency}
                  value={yesterdayStr}
                  onChange={(e) => {
                    setYesterdayStr(e.target.value);
                    setAutoFilledFrom(null);
                  }}
                  placeholder="230640"
                />
              </div>
              <div className="min-w-0">
                <FieldLabel htmlFor="current-balance">{t(lang, 'currentBalance')}</FieldLabel>
                <AmountField
                  id="current-balance"
                  currency={currency}
                  value={currentStr}
                  onChange={(e) => setCurrentStr(e.target.value)}
                  placeholder="235600"
                />
              </div>
            </div>
            {autoFilledFrom && !existingRecord && (
              <p className="-mt-2 text-[12px] text-muted leading-snug">
                {t(lang, 'autoFilledFrom')} <DateText isoDate={autoFilledFrom} className="font-medium text-ink-2" />
              </p>
            )}

            {continuityIssue && (
              <Notice tone="warn" icon={Info} role="alert">
                <div className="font-semibold">{t(lang, 'continuityWarnTitle')}</div>
                <p className="mt-1">
                  {t(lang, 'continuityWarnBody')} (<DateText isoDate={continuityIssue.previousDate} />
                  ).
                </p>
                <div className="mt-2 grid gap-1 font-medium">
                  <span>
                    {t(lang, 'continuityExpected')}: <MoneyText amount={continuityIssue.expectedYesterday} currency={currency} />
                  </span>
                  <span>
                    {t(lang, 'continuityEntered')}: <MoneyText amount={continuityIssue.actualYesterday} currency={currency} />
                  </span>
                  <span>
                    {t(lang, 'continuityDifference')}: <MoneyText amount={continuityIssue.difference} currency={currency} sign="auto" />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setYesterdayStr(String(continuityIssue.expectedYesterday));
                    setAutoFilledFrom(continuityIssue.previousDate);
                  }}
                  className="mt-2.5 min-h-8 py-1 px-3 rounded-lg text-start bg-surface border border-amber-300 dark:border-amber-500/30 text-[12px] font-semibold"
                >
                  {t(lang, 'continuityUseExpected')}
                </button>
              </Notice>
            )}
          </div>

          {/* Expenses */}
          <div className="px-4 pt-3 pb-4 border-t border-line-soft space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'dailyExpenses')}</h3>
              <MoneyText amount={totalExpenses} currency={currency} className="text-[14px] font-semibold text-exp" currencyClassName="text-[11px] font-medium text-muted" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                onKeyDown={(e) => {
                  // Enter adds the expense instead of submitting (and saving) the whole day.
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExpense();
                  }
                }}
                enterKeyHint="next"
                placeholder={t(lang, 'expenseTitle')}
                aria-label={t(lang, 'expenseTitle')}
                className={fieldClass('flex-1 min-w-0 text-[14px]')}
              />
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={expAmountStr}
                onChange={(e) => setExpAmountStr(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExpense();
                  }
                }}
                enterKeyHint="done"
                aria-label={t(lang, 'amount')}
                placeholder="5000"
                className={fieldClass('w-[92px] sm:w-[128px] shrink-0 font-num text-[14px]')}
              />
              <button
                type="button"
                onClick={handleAddExpense}
                className="h-11 w-11 sm:w-auto sm:px-4 shrink-0 rounded-[10px] bg-navy text-on-navy text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.97] transition-transform"
                aria-label={t(lang, 'addExpense')}
              >
                <Plus className="w-5 h-5" strokeWidth={2.2} />
                <span className="hidden sm:inline">{t(lang, 'add')}</span>
              </button>
            </div>

            {expError && <p className="text-[13px] font-medium text-danger">{expError}</p>}

            {expenses.length === 0 && linkedLines.length === 0 ? (
              <p className="text-[13px] text-muted py-2 text-center">{t(lang, 'noExpenses')}</p>
            ) : (
              <ul className="divide-y divide-line-soft rounded-[10px] border border-line overflow-hidden">
                {linkedLines.map((item) => (
                  <li key={item.id} className="px-3 py-2.5 flex items-center justify-between gap-2" title={t(lang, 'linkedExpenseHint')}>
                    <span className="flex items-center gap-2 min-w-0">
                      <Link2 className="w-4 h-4 shrink-0 text-bank" />
                      <span className="text-[14px] text-ink truncate">{item.title}</span>
                      <Badge tone="bank">{t(lang, 'linkedExpenseBadge')}</Badge>
                    </span>
                    <MoneyText amount={item.amount} className="text-[14px] font-semibold text-ink" />
                  </li>
                ))}
                {expenses.map((item) => (
                  <li key={item.id} className="ps-3 pe-1 py-1 flex items-center justify-between gap-2 min-h-[48px]">
                    {editingExpId === item.id ? (
                      <div className="flex-1 flex flex-wrap items-center gap-2 py-1.5 pe-2">
                        <input
                          type="text"
                          value={editExpTitle}
                          onChange={(e) => setEditExpTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleConfirmEditExpense();
                            }
                          }}
                          aria-label={t(lang, 'expenseTitle')}
                          className="ph-field flex-1 min-w-[120px] h-10 px-3 text-[14px]"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          value={editExpAmountStr}
                          onChange={(e) => setEditExpAmountStr(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleConfirmEditExpense();
                            }
                          }}
                          aria-label={t(lang, 'amount')}
                          className="ph-field w-24 h-10 px-3 text-[14px] font-num"
                        />
                        <button
                          type="button"
                          onClick={handleConfirmEditExpense}
                          className="h-10 w-10 flex items-center justify-center rounded-lg bg-brand text-on-brand"
                          aria-label={t(lang, 'save')}
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingExpId(null)}
                          className="h-10 w-10 flex items-center justify-center rounded-lg bg-surface-2 text-ink"
                          aria-label={t(lang, 'cancel')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="text-[14px] text-ink min-w-0 break-words">{item.title}</span>
                        <div className="flex items-center shrink-0">
                          <MoneyText amount={item.amount} className="text-[14px] font-semibold text-ink me-2" />
                          <IconButton icon={Edit3} label={t(lang, 'edit')} size="sm" onClick={() => handleStartEditExpense(item)} />
                          <IconButton icon={Trash2} label={t(lang, 'delete')} tone="danger" size="sm" onClick={() => handleDeleteExpense(item.id)} />
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>

        {/* ============ Result: the formula, then save ============ */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 space-y-3">
          <section className="ph-card">
            <div className="px-4 pt-4 pb-2 flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-semibold text-ink">{t(lang, 'dailyResultCard')}</h2>
              <DateText isoDate={date} className="text-[12px] text-muted" />
            </div>
            <div className="px-4">
              {statementLine(null, t(lang, 'currentBalance'), currentNum, 'text-ink')}
              {statementLine('+', t(lang, 'totalExpenses'), totalExpenses, 'text-exp')}
              {statementLine('−', t(lang, 'yesterdayBalance'), yesterdayNum, 'text-ink')}
              <div className="border-t border-line-soft">
                {statementLine('=', t(lang, 'cashSalesResult'), cashSalesResult, `font-semibold ${cashSalesResult >= 0 ? 'text-brand' : 'text-danger'}`, true)}
              </div>
              {statementLine('+', t(lang, 'bankAppsTotalLabel'), bankAppsTotal, 'text-bank')}
            </div>
            <div className="mx-4 mb-4 mt-1 rounded-[10px] bg-navy-soft px-3.5 py-3 flex items-center justify-between gap-3">
              <span className="text-[14px] font-semibold text-ink">{t(lang, 'totalDailySales')}</span>
              <MoneyText
                amount={totalDailySales}
                currency={currency}
                className="text-[18px] font-semibold text-ink"
                currencyClassName="text-[12px] font-medium text-muted"
              />
            </div>
            <p className="px-4 pb-4 -mt-1 text-[12px] text-muted leading-relaxed">{t(lang, 'accountingSeparationNote')}</p>
          </section>

          {formError && (
            <Notice tone="danger" role="alert">
              {formError}
            </Notice>
          )}

          <Button type="submit" form={formId} size="lg" block disabled={saving} icon={Save}>
            {existingRecord ? t(lang, 'update') : t(lang, 'save')}
          </Button>
        </aside>
      </div>

      {/* ============ Recent trend ============ */}
      <section className="ph-card p-4 sm:p-5">
        <SectionHeader
          title={t(lang, 'recentTrendTitle')}
          subtitle={
            <>
              {t(lang, 'recordedDaysWindow')} · <span className="font-num font-semibold">{consolidatedDays.length}</span>
            </>
          }
          action={
            <Button variant="secondary" size="sm" icon={BarChart3} onClick={onGoToAnalytics}>
              {t(lang, 'viewAnalyticsAction')}
            </Button>
          }
        />
        {homeTrendData.length === 0 ? (
          <div className="mt-4 py-8 px-4 rounded-xl border border-dashed border-line-strong text-center text-[13px] text-muted">
            {t(lang, 'noTrendDataYet')}
          </div>
        ) : (
          <div className="mt-4 w-full h-44 sm:h-56" dir="ltr">
            <Suspense fallback={<div className="w-full h-full rounded-xl bg-surface-2 animate-pulse" />}>
              <HomeTrendChart data={homeTrendData} currency={currency} totalLabel={t(lang, 'totalDailySales')} cashLabel={t(lang, 'cashSalesResult')} />
            </Suspense>
          </div>
        )}
      </section>
    </div>
  );
};
