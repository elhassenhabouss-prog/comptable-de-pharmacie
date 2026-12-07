import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';

// recharts is heavy: load the chart after the form is interactive.
const HomeTrendChart = lazy(() => import('../components/HomeTrendChart'));
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calculator,
  Calendar,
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

  const operatorBadge = (op: '+' | '−' | '=') => (
    <span
      aria-hidden="true"
      className={`w-6 h-6 rounded-lg flex items-center justify-center text-[13px] font-semibold font-num shrink-0 ${
        op === '=' ? 'bg-night text-white' : 'bg-surface-2 text-muted'
      }`}
    >
      {op}
    </span>
  );

  const receiptLine = (
    op: '+' | '−' | '=' | null,
    label: React.ReactNode,
    amount: number,
    valueClass: string,
    sub?: React.ReactNode
  ) => (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        {op ? operatorBadge(op) : <span className="w-6 shrink-0" aria-hidden="true" />}
        <div className="min-w-0">
          <div className="text-[13px] text-ink-2 leading-snug">{label}</div>
          {sub ? <div className="text-[11px] text-faint leading-snug mt-0.5">{sub}</div> : null}
        </div>
      </div>
      <MoneyText amount={amount} currency={currency} className={`text-[15px] ${valueClass}`} />
    </div>
  );

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* ============ Daily statement (signature panel) ============ */}
      <section className="ph-night p-5 sm:p-7 shadow-[0_24px_48px_-28px_rgba(22,24,27,0.85)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-white/55 truncate">{pharmacyName}</div>
            <div className="mt-1 flex items-center gap-2 text-[12.5px] text-white/80">
              <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{t(lang, 'todaySummaryTitle')}</span>
              <span aria-hidden="true" className="text-white/30">·</span>
              <DateText isoDate={date} className="font-semibold text-white" />
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToReports}
            className="h-9 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white/90 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{t(lang, 'viewReportsAction')}</span>
          </button>
        </div>

        <div className="mt-6 sm:mt-8">
          <div className="text-[12.5px] font-medium text-white/60">{t(lang, 'totalDailySales')}</div>
          <MoneyText
            amount={totalDailySales}
            currency={currency}
            className="mt-1.5 text-[40px] sm:text-[52px] leading-none font-semibold tracking-tight text-white"
            currencyClassName="text-[15px] font-medium text-[#F2BE5F] tracking-normal"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px]">
            {comparisonVsPrev ? (
              <>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold font-num ${
                    comparisonVsPrev.diff > 0
                      ? 'bg-emerald-400/15 text-emerald-300'
                      : comparisonVsPrev.diff < 0
                        ? 'bg-[#FF8A7E]/15 text-[#FFB3A9]'
                        : 'bg-white/10 text-white/70'
                  }`}
                >
                  {comparisonVsPrev.diff > 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : comparisonVsPrev.diff < 0 ? (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  ) : null}
                  <span dir="ltr">
                    {comparisonVsPrev.diff > 0 ? `+${formatMoney(comparisonVsPrev.diff)}` : formatMoney(comparisonVsPrev.diff)}
                    {comparisonVsPrev.pct !== null && (
                      <span className="opacity-80">
                        {' '}
                        ({comparisonVsPrev.pct > 0 ? '+' : ''}
                        {comparisonVsPrev.pct}%)
                      </span>
                    )}
                  </span>
                </span>
                <span className="text-white/50">
                  {t(lang, 'vsPrevRecordedDay')} · <span className="font-num">{formatDateDisplay(comparisonVsPrev.prevDate)}</span>
                </span>
              </>
            ) : (
              <span className="text-white/50">{t(lang, 'noPrevDayComparison')}</span>
            )}
          </div>
        </div>

        {/* Composition: cash · bank · expenses */}
        <div className="mt-6 grid grid-cols-3 gap-px rounded-2xl overflow-hidden bg-white/[0.08]">
          <div className="bg-night/60 p-3 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] text-white/55 leading-tight">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
              <span className="truncate">{t(lang, 'cashSalesResult')}</span>
            </div>
            <MoneyText
              amount={cashSalesResult}
              className={`mt-1.5 text-[15px] sm:text-[18px] font-semibold ${cashSalesResult >= 0 ? 'text-white' : 'text-[#FFB3A9]'}`}
            />
          </div>
          <button
            type="button"
            onClick={onGoToBanking}
            title={t(lang, 'navBanking')}
            className="bg-night/60 p-3 sm:p-4 text-start hover:bg-white/[0.04] transition-colors"
          >
            <div className="flex items-center gap-1.5 text-[11px] text-white/55 leading-tight">
              <span className="w-1.5 h-1.5 rounded-full bg-[#8C9BFF] shrink-0" />
              <span className="truncate">{t(lang, 'bankAppsTotalLabel')}</span>
            </div>
            <MoneyText amount={bankAppsTotal} className="mt-1.5 text-[15px] sm:text-[18px] font-semibold text-[#C4CBFF]" />
          </button>
          <div className="bg-night/60 p-3 sm:p-4">
            <div className="flex items-center gap-1.5 text-[11px] text-white/55 leading-tight">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F2A064] shrink-0" />
              <span className="truncate">{t(lang, 'totalExpenses')}</span>
            </div>
            <MoneyText amount={totalExpenses} className="mt-1.5 text-[15px] sm:text-[18px] font-semibold text-[#F8C79F]" />
            <div className="text-[10.5px] text-white/40 mt-0.5 font-num">
              {expenses.length + linkedLines.length} {t(lang, 'dailyExpenses')}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleQuickFocusEntry}
          className="mt-4 w-full h-[52px] rounded-2xl bg-emerald-400 hover:bg-[#52D09E] text-[#04231A] text-[15px] font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.99] transition-all"
        >
          <Plus className="w-5 h-5" strokeWidth={2.4} />
          <span>{t(lang, 'quickEntryAction')}</span>
        </button>
      </section>

      {/* ============ Cash box form + receipt ============ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
        <form ref={cashFormRef} onSubmit={handleSubmit} className="lg:col-span-7 scroll-mt-20">
          <div className="ph-card p-4 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-semibold text-ink">{t(lang, 'cashBoxTitle')}</h2>
                <p className="text-[12px] text-muted mt-1">{t(lang, 'cashFormulaHint')}</p>
              </div>
              {existingRecord ? (
                <Badge tone="brand">
                  <Edit3 className="w-3 h-3" />
                  {lang === 'ar' ? 'تعديل سجل محفوظ' : 'Modification'}
                </Badge>
              ) : null}
            </div>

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
                    className="h-8 px-3 rounded-lg bg-surface border border-amber-300 dark:border-amber-500/30 text-[11.5px] font-semibold"
                  >
                    {t(lang, 'discardDraft')}
                  </button>
                }
              >
                {t(lang, 'draftRestored')}
              </Notice>
            )}

            {/* Date */}
            <div>
              <FieldLabel htmlFor="daily-date">{t(lang, 'date')}</FieldLabel>
              <input
                id="daily-date"
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={fieldClass('font-num')}
              />
            </div>

            {/* Balances */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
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
                        className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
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
                  big
                  currency={currency}
                  value={yesterdayStr}
                  onChange={(e) => {
                    setYesterdayStr(e.target.value);
                    setAutoFilledFrom(null);
                  }}
                  placeholder="230640"
                />
                {autoFilledFrom && !existingRecord && (
                  <p className="mt-1.5 text-[11px] text-muted leading-snug">
                    {t(lang, 'autoFilledFrom')}{' '}
                    <span dir="ltr" className="font-num font-semibold text-ink-2">
                      {formatDateDisplay(autoFilledFrom)}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <FieldLabel htmlFor="current-balance">{t(lang, 'currentBalance')}</FieldLabel>
                <AmountField
                  id="current-balance"
                  big
                  currency={currency}
                  value={currentStr}
                  onChange={(e) => setCurrentStr(e.target.value)}
                  placeholder="235600"
                />
              </div>
            </div>

            {continuityIssue && (
              <Notice tone="warn" icon={Info} role="alert">
                <div className="font-semibold">{t(lang, 'continuityWarnTitle')}</div>
                <p className="mt-1">
                  {t(lang, 'continuityWarnBody')} (
                  <span dir="ltr" className="font-num">
                    {formatDateDisplay(continuityIssue.previousDate)}
                  </span>
                  ).
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-medium">
                  <span>
                    {t(lang, 'continuityExpected')}: <MoneyText amount={continuityIssue.expectedYesterday} currency={currency} />
                  </span>
                  <span>
                    {t(lang, 'continuityEntered')}: <MoneyText amount={continuityIssue.actualYesterday} currency={currency} />
                  </span>
                  <span>
                    {t(lang, 'continuityDifference')}:{' '}
                    <MoneyText amount={continuityIssue.difference} currency={currency} sign="auto" />
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setYesterdayStr(String(continuityIssue.expectedYesterday));
                    setAutoFilledFrom(continuityIssue.previousDate);
                  }}
                  className="mt-2.5 h-8 px-3 rounded-lg bg-surface border border-amber-300 dark:border-amber-500/30 text-[11.5px] font-semibold"
                >
                  {t(lang, 'continuityUseExpected')}
                </button>
              </Notice>
            )}

            {/* Expenses */}
            <div className="rounded-2xl border border-line bg-surface-2/50 dark:bg-field p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-ink flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-exp" />
                  {t(lang, 'dailyExpenses')}
                </h3>
                <span className="text-[12px] text-muted">
                  {t(lang, 'totalExpenses')}:{' '}
                  <MoneyText amount={totalExpenses} currency={currency} className="font-semibold text-exp" />
                </span>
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
                  className={fieldClass('flex-1 min-w-0 bg-surface text-[14px]')}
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
                  className={fieldClass('w-[104px] sm:w-[140px] shrink-0 bg-surface font-num text-[14px]')}
                />
                <button
                  type="button"
                  onClick={handleAddExpense}
                  className="h-12 w-12 sm:w-auto sm:px-4 shrink-0 rounded-[14px] bg-night text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.97] transition-transform"
                  aria-label={t(lang, 'addExpense')}
                >
                  <Plus className="w-5 h-5" strokeWidth={2.2} />
                  <span className="hidden sm:inline">{t(lang, 'add')}</span>
                </button>
              </div>

              {expError && <p className="text-[12px] font-medium text-danger">{expError}</p>}

              {expenses.length === 0 && linkedLines.length === 0 ? (
                <p className="text-[12px] text-muted py-4 text-center">{t(lang, 'noExpenses')}</p>
              ) : (
                <ul className="divide-y divide-line-soft rounded-xl bg-surface border border-line-soft overflow-hidden">
                  {linkedLines.map((item) => (
                    <li key={item.id} className="px-3 py-2.5 flex items-center justify-between gap-2" title={t(lang, 'linkedExpenseHint')}>
                      <span className="flex items-center gap-2 min-w-0">
                        <Link2 className="w-4 h-4 shrink-0 text-bank" />
                        <span className="text-[13.5px] text-ink truncate">{item.title}</span>
                        <Badge tone="bank">{t(lang, 'linkedExpenseBadge')}</Badge>
                      </span>
                      <MoneyText amount={item.amount} currency={currency} className="text-[14px] font-semibold text-ink" />
                    </li>
                  ))}
                  {expenses.map((item) => (
                    <li key={item.id} className="px-3 py-2 flex items-center justify-between gap-2 min-h-[52px]">
                      {editingExpId === item.id ? (
                        <div className="flex-1 flex flex-wrap items-center gap-2 py-1">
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
                            className="ph-field flex-1 min-w-[120px] h-10 px-3 text-[13.5px]"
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
                            className="ph-field w-28 h-10 px-3 text-[13.5px] font-num"
                          />
                          <button
                            type="button"
                            onClick={handleConfirmEditExpense}
                            className="h-10 w-10 flex items-center justify-center rounded-xl bg-brand text-on-brand"
                            aria-label={t(lang, 'save')}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingExpId(null)}
                            className="h-10 w-10 flex items-center justify-center rounded-xl bg-surface-2 text-ink"
                            aria-label={t(lang, 'cancel')}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="text-[13.5px] text-ink truncate">{item.title}</span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <MoneyText amount={item.amount} currency={currency} className="text-[14px] font-semibold text-ink me-1.5" />
                            <IconButton icon={Edit3} label={t(lang, 'edit')} tone="brand" size="sm" onClick={() => handleStartEditExpense(item)} />
                            <IconButton icon={Trash2} label={t(lang, 'delete')} tone="danger" size="sm" onClick={() => handleDeleteExpense(item.id)} />
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {formError && (
              <Notice tone="danger" role="alert">
                {formError}
              </Notice>
            )}

            <Button type="submit" size="lg" block disabled={saving} icon={Save}>
              {existingRecord ? t(lang, 'update') : t(lang, 'save')}
            </Button>
          </div>
        </form>

        {/* Receipt: the formula, line by line */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-3">
          <div className="ph-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-dashed border-line-strong">
              <h3 className="text-[15px] font-semibold text-ink flex items-center gap-2">
                <Calculator className="w-4 h-4 text-muted" />
                {t(lang, 'dailyResultCard')}
              </h3>
              <DateText isoDate={date} className="text-[12px] font-medium text-muted" />
            </div>

            <div className="pt-1">
              {receiptLine(null, t(lang, 'currentBalance'), currentNum, 'font-medium text-ink')}
              {receiptLine('+', t(lang, 'totalExpenses'), totalExpenses, 'font-medium text-exp')}
              {receiptLine('−', t(lang, 'yesterdayBalance'), yesterdayNum, 'font-medium text-ink')}
            </div>
            <div className="border-t border-line-soft">
              {receiptLine(
                '=',
                <span className="font-semibold text-ink">{t(lang, 'cashSalesResult')}</span>,
                cashSalesResult,
                `font-semibold ${cashSalesResult >= 0 ? 'text-brand' : 'text-danger'}`,
                t(lang, 'cashFormulaHint')
              )}
              {receiptLine(
                '+',
                <button type="button" onClick={onGoToBanking} className="hover:underline text-start">
                  {t(lang, 'bankAppsTotalLabel')}
                </button>,
                bankAppsTotal,
                'font-medium text-bank'
              )}
            </div>

            <div className="mt-2 rounded-2xl bg-night text-white px-4 py-3.5 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium text-white/75">{t(lang, 'totalDailySales')}</span>
              <MoneyText
                amount={totalDailySales}
                currency={currency}
                className="text-[22px] font-semibold tracking-tight"
                currencyClassName="text-[12px] font-medium text-[#F2BE5F]"
              />
            </div>
          </div>

          <Notice tone="info" icon={Info}>
            {t(lang, 'accountingSeparationNote')}
          </Notice>
        </aside>
      </div>

      {/* ============ Recent trend ============ */}
      <section className="ph-card p-4 sm:p-6">
        <SectionHeader
          title={t(lang, 'recentTrendTitle')}
          subtitle={
            <>
              {t(lang, 'recordedDaysWindow')} · <span className="font-num font-semibold">{consolidatedDays.length}</span>
            </>
          }
          action={
            <Button variant="soft" size="sm" icon={BarChart3} onClick={onGoToAnalytics}>
              {t(lang, 'viewAnalyticsAction')}
            </Button>
          }
        />
        {homeTrendData.length === 0 ? (
          <div className="mt-4 py-10 px-4 rounded-2xl border border-dashed border-line-strong text-center text-[12.5px] text-muted">
            {t(lang, 'noTrendDataYet')}
          </div>
        ) : (
          <div className="mt-4 w-full h-48 sm:h-56" dir="ltr">
            <Suspense fallback={<div className="w-full h-full rounded-2xl bg-surface-2 animate-pulse" />}>
              <HomeTrendChart
                data={homeTrendData}
                currency={currency}
                totalLabel={t(lang, 'totalDailySales')}
                cashLabel={t(lang, 'cashSalesResult')}
              />
            </Suspense>
          </div>
        )}
      </section>
    </div>
  );
};
