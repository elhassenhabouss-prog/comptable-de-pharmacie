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
  CreditCard,
  Edit3,
  FileSpreadsheet,
  Info,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Trash2,
  Wallet,
  Link2,
  X,
} from 'lucide-react';
import { DateText, FintechCard, MoneyText } from '../components/FintechPrimitives';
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

  const inputClasses =
    'w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm text-[#131B18] dark:text-[#F1F5F3] placeholder:text-[#8E9B95] focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669] transition-colors';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Pharmacy Identity Strip + Primary Action Triggers */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-base sm:text-lg font-bold text-[#131B18] dark:text-[#F1F5F3] truncate">
            {pharmacyName}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-[#5C6863] dark:text-[#94A29C]">
            <Calendar className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 shrink-0" />
            <span>{t(lang, 'todaySummaryTitle')}</span>
            <span aria-hidden="true">·</span>
            <DateText isoDate={date} className="font-semibold text-[#131B18] dark:text-[#E5EBE8]" />
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleQuickFocusEntry}
            className="flex-1 sm:flex-initial min-h-[44px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 active:scale-[0.985] transition-all whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t(lang, 'quickEntryAction')}</span>
          </button>
          <button
            type="button"
            onClick={onGoToReports}
            className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] hover:border-[#059669] text-[#131B18] dark:text-[#F1F5F3] text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 active:scale-[0.985] transition-all whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0" />
            <span>{t(lang, 'viewReportsAction')}</span>
          </button>
        </div>
      </div>

      {/* Hero Financial Overview + 3 Core KPI Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* Hero Card: Cash Sales + Total Daily Sales + Real Previous Day Comparison */}
        <FintechCard className="lg:col-span-5 p-4 sm:p-5 bg-gradient-to-br from-[#ECFDF5]/85 via-white to-[#F0FDFA]/70 dark:from-emerald-950/30 dark:via-[#131917] dark:to-teal-950/20 border-emerald-200/80 dark:border-emerald-800/40 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#047857] dark:text-emerald-300">
                {t(lang, 'totalDailySales')}
              </span>
              <span className="text-[11px] font-num text-[#5C6863] dark:text-[#94A29C]">
                {formatDateDisplay(date)}
              </span>
            </div>
            <div className="pt-0.5">
              <MoneyText
                amount={totalDailySales}
                currency={currency}
                className="text-2xl sm:text-3xl font-bold text-[#131B18] dark:text-white tracking-tight"
                currencyClassName="text-sm font-semibold text-[#059669] dark:text-emerald-400"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-emerald-200/60 dark:border-emerald-800/35 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'vsPrevRecordedDay')}</span>
            {comparisonVsPrev ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className={`inline-flex items-center gap-0.5 font-bold font-num ${
                    comparisonVsPrev.diff > 0
                      ? 'text-[#059669] dark:text-emerald-400'
                      : comparisonVsPrev.diff < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-[#5C6863] dark:text-[#94A29C]'
                  }`}
                >
                  {comparisonVsPrev.diff > 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : comparisonVsPrev.diff < 0 ? (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  ) : null}
                  <span>
                    {comparisonVsPrev.diff > 0
                      ? `+${formatMoney(comparisonVsPrev.diff)}`
                      : formatMoney(comparisonVsPrev.diff)}
                  </span>
                  {comparisonVsPrev.pct !== null && (
                    <span className="opacity-85">
                      ({comparisonVsPrev.pct > 0 ? '+' : ''}
                      {comparisonVsPrev.pct}%)
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-[#5C6863] dark:text-[#94A29C] font-num">
                  · {formatDateDisplay(comparisonVsPrev.prevDate)}
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'noPrevDayComparison')}
              </span>
            )}
          </div>
        </FintechCard>

        {/* 3 Independent Metric Cards (Non-Truncated Financial Values) */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <FintechCard className="p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'cashSalesResult')}
              </span>
              <span className="w-8 h-8 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <div>
              <MoneyText
                amount={cashSalesResult}
                currency={currency}
                className={`text-lg sm:text-xl font-bold ${
                  cashSalesResult >= 0
                    ? 'text-[#131B18] dark:text-white'
                    : 'text-red-600 dark:text-red-400'
                }`}
              />
              <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] mt-1 leading-snug">
                {t(lang, 'cashFormulaHint')}
              </div>
            </div>
          </FintechCard>

          <FintechCard className="p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'bankAppsTotalLabel')}
              </span>
              <span className="w-8 h-8 rounded-xl bg-[#F0FDFA] dark:bg-teal-500/15 text-[#0D9488] dark:text-teal-400 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </span>
            </div>
            <div>
              <MoneyText
                amount={bankAppsTotal}
                currency={currency}
                className="text-lg sm:text-xl font-bold text-[#0D9488] dark:text-teal-300"
              />
              <button
                type="button"
                onClick={onGoToBanking}
                className="mt-1 text-[11px] font-semibold text-[#059669] dark:text-emerald-400 hover:underline"
              >
                {t(lang, 'navBanking')} →
              </button>
            </div>
          </FintechCard>

          <FintechCard className="p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]">
                {t(lang, 'totalExpenses')}
              </span>
              <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
            </div>
            <div>
              <MoneyText
                amount={totalExpenses}
                currency={currency}
                className="text-lg sm:text-xl font-bold text-amber-700 dark:text-amber-300"
              />
              <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] mt-1 font-num">
                {expenses.length + linkedLines.length} {t(lang, 'dailyExpenses')}
              </div>
            </div>
          </FintechCard>
        </div>
      </div>

      {/* Real-Data Interactive Mini Sales Trend Chart */}
      <FintechCard className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#131B18] dark:text-[#F1F5F3]">
              {t(lang, 'recentTrendTitle')}
            </h2>
            <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
              {t(lang, 'recordedDaysWindow')} ·{' '}
              <span className="font-num font-semibold">{consolidatedDays.length}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToAnalytics}
            className="min-h-[36px] px-3 rounded-lg bg-[#F3F5F3] dark:bg-[#1A2220] hover:bg-[#E7ECE9] dark:hover:bg-[#232D2A] text-xs font-semibold text-[#059669] dark:text-emerald-400 flex items-center gap-1.5 transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>{t(lang, 'viewAnalyticsAction')}</span>
          </button>
        </div>

        {homeTrendData.length === 0 ? (
          <div className="py-8 px-4 rounded-xl border border-dashed border-[#DCE2DE] dark:border-[#26312E] text-center text-xs text-[#5C6863] dark:text-[#94A29C]">
            {t(lang, 'noTrendDataYet')}
          </div>
        ) : (
          <div className="w-full h-44 sm:h-48" dir="ltr">
            <Suspense fallback={<div className="w-full h-full rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] animate-pulse" />}>
              <HomeTrendChart
                data={homeTrendData}
                currency={currency}
                totalLabel={t(lang, 'totalDailySales')}
                cashLabel={t(lang, 'cashSalesResult')}
              />
            </Suspense>
          </div>
        )}
      </FintechCard>

      {/* Main 2-Column Operations Grid: Cash Box Input Form + Live Accounting Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <form ref={cashFormRef} onSubmit={handleSubmit} className="lg:col-span-7 scroll-mt-16">
          <FintechCard className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
              <h2 className="text-base font-bold text-[#131B18] dark:text-[#F1F5F3]">
                {t(lang, 'cashBoxTitle')}
              </h2>
              {existingRecord && (
                <span className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400">
                  {lang === 'ar' ? 'تعديل سجل محفوظ' : 'Modification'}
                </span>
              )}
            </div>

            {existingRecord && (
              <div className="rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-700/40 px-3 py-2 text-xs font-semibold text-[#065F46] dark:text-emerald-300 flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0 text-[#059669] dark:text-emerald-400" />
                <span>{t(lang, 'existingRecordNotice')}</span>
              </div>
            )}

            {draftRestored && isDirty && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Info className="w-4 h-4 shrink-0" />
                  {t(lang, 'draftRestored')}
                </span>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="min-h-[32px] px-2.5 rounded-lg bg-white/80 dark:bg-[#131917] border border-amber-200 dark:border-amber-800 hover:border-amber-400 text-[11px] font-bold"
                >
                  {t(lang, 'discardDraft')}
                </button>
              </div>
            )}

            {/* Cash Box Primary Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="daily-date"
                  className="block text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] mb-1.5"
                >
                  {t(lang, 'date')}
                </label>
                <input
                  id="daily-date"
                  type="date"
                  dir="ltr"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-sm font-num text-[#131B18] dark:text-[#F1F5F3] focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669] transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <label
                    htmlFor="yesterday-balance"
                    className="text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] truncate"
                  >
                    {t(lang, 'yesterdayBalance')}
                  </label>
                  {previousDaySuggestion && yesterdayStr.trim() !== String(previousDaySuggestion.currentBalance) && (
                    <button
                      type="button"
                      onClick={() => {
                        setYesterdayStr(String(previousDaySuggestion.currentBalance));
                        setAutoFilledFrom(previousDaySuggestion.date);
                      }}
                      className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 hover:underline flex items-center gap-0.5 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'جلب' : 'Auto'}</span>
                    </button>
                  )}
                </div>
                <input
                  ref={yesterdayInputRef}
                  id="yesterday-balance"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={yesterdayStr}
                  onChange={(e) => {
                    setYesterdayStr(e.target.value);
                    setAutoFilledFrom(null);
                  }}
                  placeholder="230640"
                  className={`${inputClasses} font-num`}
                />
                {autoFilledFrom && !existingRecord && (
                  <p className="mt-1 text-[10.5px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                    {t(lang, 'autoFilledFrom')}{' '}
                    <span dir="ltr" className="font-num font-semibold">{formatDateDisplay(autoFilledFrom)}</span>
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="current-balance"
                  className="block text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] mb-1.5"
                >
                  {t(lang, 'currentBalance')}
                </label>
                <input
                  id="current-balance"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={currentStr}
                  onChange={(e) => setCurrentStr(e.target.value)}
                  placeholder="235600"
                  className={`${inputClasses} font-num`}
                />
              </div>
            </div>

            {continuityIssue && (
              <div
                role="alert"
                className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1.5"
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Info className="w-4 h-4 shrink-0" />
                  {t(lang, 'continuityWarnTitle')}
                </div>
                <p className="leading-relaxed">
                  {t(lang, 'continuityWarnBody')} (
                  <span dir="ltr" className="font-num">{formatDateDisplay(continuityIssue.previousDate)}</span>).
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 font-semibold">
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
                  className="min-h-[32px] px-2.5 rounded-lg bg-white/80 dark:bg-[#131917] border border-amber-300 dark:border-amber-800 hover:border-amber-500 text-[11px] font-bold"
                >
                  {t(lang, 'continuityUseExpected')}
                </button>
              </div>
            )}

            {/* Daily Expenses Sub-section */}
            <div className="pt-3 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#131B18] dark:text-[#F1F5F3]">
                  {t(lang, 'dailyExpenses')}
                </h3>
                <span className="text-xs font-bold text-[#059669] dark:text-emerald-400">
                  {t(lang, 'totalExpenses')}: <MoneyText amount={totalExpenses} currency={currency} />
                </span>
              </div>

              <div className="grid grid-cols-12 gap-2">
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
                  className="col-span-6 sm:col-span-6 h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-xs sm:text-sm text-[#131B18] dark:text-[#F1F5F3] placeholder:text-[#8E9B95] focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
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
                  className="col-span-4 sm:col-span-3 h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-xs sm:text-sm font-num text-[#131B18] dark:text-[#F1F5F3] placeholder:text-[#8E9B95] focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                />
                <button
                  type="button"
                  onClick={handleAddExpense}
                  className="col-span-2 sm:col-span-3 h-[44px] px-2.5 rounded-xl bg-[#18221E] dark:bg-[#23312C] hover:bg-[#25332E] dark:hover:bg-[#2D3E38] text-white text-xs font-bold flex items-center justify-center gap-1 active:scale-[0.985] transition-all"
                  aria-label={t(lang, 'addExpense')}
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{t(lang, 'add')}</span>
                </button>
              </div>

              {expError && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">{expError}</p>
              )}

              {expenses.length === 0 && linkedLines.length === 0 ? (
                <p className="text-xs text-[#5C6863] dark:text-[#94A29C] py-3 text-center border border-dashed border-[#DCE2DE] dark:border-[#26312E] rounded-xl">
                  {t(lang, 'noExpenses')}
                </p>
              ) : (
                <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                  {linkedLines.map((item) => (
                    <div
                      key={item.id}
                      className="px-3 py-2 bg-teal-50/60 dark:bg-teal-950/20 flex items-center justify-between gap-2"
                      title={t(lang, 'linkedExpenseHint')}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Link2 className="w-3.5 h-3.5 shrink-0 text-[#0D9488] dark:text-teal-400" />
                        <span className="text-xs sm:text-sm font-medium text-[#131B18] dark:text-[#E5EBE8] truncate">{item.title}</span>
                        <span className="shrink-0 rounded-md bg-white/80 dark:bg-[#131917] border border-teal-200 dark:border-teal-800 px-1.5 text-[10px] font-bold text-[#0F766E] dark:text-teal-300">
                          {t(lang, 'linkedExpenseBadge')}
                        </span>
                      </span>
                      <MoneyText amount={item.amount} currency={currency} className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white" />
                    </div>
                  ))}
                  {expenses.map((item) => (
                    <div
                      key={item.id}
                      className="px-3 py-2 bg-[#FAF9F6] dark:bg-[#0F1513] flex items-center justify-between gap-2"
                    >
                      {editingExpId === item.id ? (
                        <div className="flex-1 flex flex-wrap items-center gap-2">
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
                            className="flex-1 min-w-[110px] h-[40px] px-2.5 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs"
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
                            className="w-24 h-[40px] px-2.5 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs font-num"
                          />
                          <button
                            type="button"
                            onClick={handleConfirmEditExpense}
                            className="h-[40px] w-[40px] flex items-center justify-center rounded-lg bg-[#059669] text-white"
                            aria-label={t(lang, 'save')}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingExpId(null)}
                            className="h-[40px] w-[40px] flex items-center justify-center rounded-lg bg-[#E3E7E4] dark:bg-[#232D2A] text-[#131B18] dark:text-[#F1F5F3]"
                            aria-label={t(lang, 'cancel')}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="text-xs sm:text-sm font-medium text-[#131B18] dark:text-[#E5EBE8] truncate">
                            {item.title}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <MoneyText
                              amount={item.amount}
                              currency={currency}
                              className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleStartEditExpense(item)}
                              className="h-[38px] w-[38px] flex items-center justify-center rounded-lg text-[#5C6863] dark:text-[#94A29C] hover:text-[#059669] hover:bg-[#ECFDF5] dark:hover:bg-emerald-500/15 transition-colors"
                              aria-label={t(lang, 'edit')}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(item.id)}
                              className="h-[38px] w-[38px] flex items-center justify-center rounded-lg text-[#5C6863] dark:text-[#94A29C] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                              aria-label={t(lang, 'delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {formError && (
              <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto sm:min-w-[200px] h-[44px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
              >
                <Save className="w-4 h-4" />
                <span>{existingRecord ? t(lang, 'update') : t(lang, 'save')}</span>
              </button>
            </div>
          </FintechCard>
        </form>

        {/* Live Equation Breakdown Card */}
        <div className="lg:col-span-5 space-y-3">
          <FintechCard className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-[#131B18] dark:text-[#F1F5F3]">
                  {t(lang, 'dailyResultCard')}
                </h3>
              </div>
              <DateText isoDate={date} className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C]" />
            </div>

            <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] text-sm">
              <div className="py-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'yesterdayBalance')}</span>
                  <MoneyText amount={yesterdayNum} currency={currency} className="font-semibold text-[#131B18] dark:text-[#E5EBE8]" />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'currentBalance')}</span>
                  <MoneyText amount={currentNum} currency={currency} className="font-semibold text-[#131B18] dark:text-[#E5EBE8]" />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'totalExpenses')}</span>
                  <MoneyText amount={totalExpenses} currency={currency} className="font-semibold text-amber-600 dark:text-amber-400" />
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#131B18] dark:text-[#F1F5F3]">
                    {t(lang, 'cashSalesResult')}
                  </div>
                  <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'cashFormulaHint')}
                  </div>
                </div>
                <MoneyText
                  amount={cashSalesResult}
                  currency={currency}
                  className={`text-base font-bold ${
                    cashSalesResult >= 0
                      ? 'text-[#131B18] dark:text-white'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                />
              </div>

              <div className="py-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-[#5C6863] dark:text-[#D5DDD9]">
                    {t(lang, 'bankAppsTotalLabel')}
                  </div>
                  <button
                    type="button"
                    onClick={onGoToBanking}
                    className="text-[11px] font-semibold text-[#0D9488] dark:text-teal-400 hover:underline"
                  >
                    {t(lang, 'navBanking')}
                  </button>
                </div>
                <MoneyText
                  amount={bankAppsTotal}
                  currency={currency}
                  className="text-sm font-bold text-[#0D9488] dark:text-teal-300"
                />
              </div>

              <div className="pt-3">
                <div className="rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 px-3.5 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-bold text-[#065F46] dark:text-emerald-200">
                    {t(lang, 'totalDailySales')}
                  </span>
                  <MoneyText
                    amount={totalDailySales}
                    currency={currency}
                    className="text-lg sm:text-xl font-bold text-[#059669] dark:text-emerald-400"
                  />
                </div>
              </div>
            </div>
          </FintechCard>

          <FintechCard className="p-3.5 text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-relaxed flex items-start gap-2">
            <Info className="w-4 h-4 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
            <span>{t(lang, 'accountingSeparationNote')}</span>
          </FintechCard>
        </div>
      </div>
    </div>
  );
};
