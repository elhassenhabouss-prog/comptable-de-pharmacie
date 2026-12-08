import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';

// recharts is heavy: load the chart after the form is interactive.
const HomeTrendChart = lazy(() => import('../components/HomeTrendChart'));
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileText,
  Info,
  Landmark,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  AmountField,
  Badge,
  Button,
  DateText,
  IconButton,
  MoneyText,
  Notice,
  cx,
  fieldClass,
} from '../components/FintechPrimitives';
import { QUICK_ENTRY_EVENT } from '../components/AppShell';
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
import { aggregateBankEntriesByApp, getBankAppBaseLabel } from '../utils/bankApps';
import { checkOpeningBalance, findPreviousRecord } from '../utils/cashContinuity';
import { clearDraft, loadDraft, saveDraft, setUnsaved } from '../utils/unsavedGuard';
import { LinkSources, buildLinkedExpensesForDate, manualExpensesOnly } from '../utils/linkedExpenses';

/** Calendar arithmetic on YYYY-MM-DD strings (UTC, no timezone drift). */
const shiftIsoDate = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
};

const weekdayName = (iso: string, lang: Lang): string => {
  if (!isValidISODate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang === 'ar' ? 'ar' : 'fr-FR', { weekday: 'long', timeZone: 'UTC' });
};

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
  onGoToDaysLog?: () => void;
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
  onGoToDaysLog,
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
  const currentInputRef = useRef<HTMLInputElement | null>(null);
  const expTitleInputRef = useRef<HTMLInputElement | null>(null);
  const expAmountInputRef = useRef<HTMLInputElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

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
  const ar = lang === 'ar';

  // Quick entry ("+" in the shell): focus the first amount still to type.
  useEffect(() => {
    const onQuick = () => {
      cashFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.setTimeout(() => {
        (yesterdayStr.trim() ? currentInputRef.current : yesterdayInputRef.current)?.focus();
      }, 220);
    };
    window.addEventListener(QUICK_ENTRY_EVENT, onQuick);
    return () => window.removeEventListener(QUICK_ENTRY_EVENT, onQuick);
  }, [yesterdayStr]);

  // Display only: until the closing balance is typed on a new day, the result is
  // shown as pending instead of a misleading negative figure (calculation unchanged).
  const resultPending = !existingRecord && currentStr.trim() === '';

  const dayStatus = existingRecord
    ? isDirty
      ? { tone: 'warn' as const, label: ar ? 'تعديلات غير محفوظة' : 'Modifications non enregistrées' }
      : { tone: 'brand' as const, label: ar ? 'محفوظ' : 'Enregistré' }
    : isDirty
      ? { tone: 'warn' as const, label: ar ? 'غير محفوظ بعد' : 'Pas encore enregistré' }
      : { tone: 'neutral' as const, label: ar ? 'يوم جديد' : 'Nouvelle journée' };

  const bankLines = useMemo(() => {
    const { byApp } = aggregateBankEntriesByApp(dateBankEntries);
    return Array.from(byApp.entries()).map(([appId, stat]) => {
      const meta = bankApps.find((a) => a.id === appId);
      return {
        appId,
        label: meta ? getBankAppBaseLabel(meta, lang) : appId,
        color: meta?.color || 'var(--c-bank)',
        amount: stat.amount,
      };
    });
  }, [dateBankEntries, bankApps, lang]);

  const recentDays = useMemo(() => consolidatedDays.slice(-6).reverse(), [consolidatedDays]);
  const today = getTodayISO();
  const PrevIcon = ar ? ChevronRight : ChevronLeft;
  const NextIcon = ar ? ChevronLeft : ChevronRight;

  /** One line of the cash statement: operator · label (+ sub) · figure or input. */
  const line = (op: '+' | '−', label: React.ReactNode, sub: React.ReactNode, control: React.ReactNode, labelFor?: string) => (
    <div className="flex items-center gap-3 px-4 py-3">
      <span aria-hidden="true" className="w-4 shrink-0 text-center font-num text-[16px] text-faint">
        {op}
      </span>
      <div className="flex-1 min-w-0">
        <label htmlFor={labelFor} className="block text-[14px] font-medium text-ink leading-snug">
          {label}
        </label>
        {sub ? <div className="text-[12px] text-muted mt-0.5 leading-snug">{sub}</div> : null}
      </div>
      <div className="w-[min(54%,232px)] shrink-0">{control}</div>
    </div>
  );

  const smallLink = (onClick: () => void, icon: React.ReactNode, text: string) => (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 font-semibold text-brand hover:underline">
      {icon}
      <span>{text}</span>
    </button>
  );

  return (
    <div className="space-y-4 lg:space-y-5 pb-16 lg:pb-0">
      {/* ============ Day header: the page is one accounting day ============ */}
      <section className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3" aria-label={t(lang, 'todaySummaryTitle')}>
        <div className="min-w-0">
          <div className="ph-eyebrow flex flex-wrap items-center gap-x-2">
            <span>{pharmacyName || t(lang, 'appName')}</span>
            {date === today && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-brand">{ar ? 'اليوم' : "Aujourd'hui"}</span>
              </>
            )}
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <IconButton icon={PrevIcon} label={ar ? 'اليوم السابق' : 'Jour précédent'} size="sm" onClick={() => setDate(shiftIsoDate(date, -1))} className="-ms-2.5" />
            <div className="min-w-0">
              <div className="text-[13px] text-muted leading-none capitalize">{weekdayName(date, lang)}</div>
              <DateText isoDate={date} className="text-[22px] sm:text-[24px] font-semibold text-ink leading-tight" />
            </div>
            <IconButton
              icon={NextIcon}
              label={ar ? 'اليوم التالي' : 'Jour suivant'}
              size="sm"
              onClick={() => setDate(shiftIsoDate(date, 1))}
            />
            <span className="relative ms-0.5 inline-flex">
              <IconButton
                icon={CalendarDays}
                label={t(lang, 'date')}
                size="sm"
                className="border border-line-strong"
                onClick={() => {
                  const el = dateInputRef.current;
                  if (!el) return;
                  try {
                    el.showPicker();
                  } catch {
                    el.focus();
                  }
                }}
              />
              <input
                ref={dateInputRef}
                id="daily-date"
                type="date"
                dir="ltr"
                tabIndex={-1}
                aria-label={t(lang, 'date')}
                value={date}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                className="absolute inset-0 opacity-0 pointer-events-none w-full h-full"
              />
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={dayStatus.tone}>
            <span className="w-1.5 h-1.5 rounded-[1px] bg-current" aria-hidden="true" />
            {dayStatus.label}
          </Badge>
          {date !== today && (
            <Button variant="ghost" size="sm" onClick={() => setDate(today)}>
              {ar ? 'العودة لليوم' : "Revenir à aujourd'hui"}
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={FileText} onClick={onGoToReports} aria-label={t(lang, 'viewReportsAction')} title={t(lang, 'viewReportsAction')}>
            <span className="hidden sm:inline">{t(lang, 'viewReportsAction')}</span>
          </Button>
          {onGoToDaysLog && (
            <Button variant="secondary" size="sm" icon={CalendarRange} onClick={onGoToDaysLog} aria-label={t(lang, 'daysLogTitle')} title={t(lang, 'daysLogTitle')}>
              <span className="hidden sm:inline">{t(lang, 'daysLogTitle')}</span>
            </Button>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* ============ Cash box statement (the form) ============ */}
        <form id={formId} ref={cashFormRef} onSubmit={handleSubmit} className="lg:col-span-7 scroll-mt-20 ph-card overflow-hidden">
          <div className="px-4 pt-3.5 pb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-[2px] bg-brand" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-ink">{t(lang, 'cashBoxTitle')}</h2>
            </div>
            <span className="text-[12px] text-muted">{ar ? 'المبالغ بـ' : 'Montants en'} {currency}</span>
          </div>

          {(existingRecord || (draftRestored && isDirty)) && (
            <div className="px-4 pb-3 space-y-2">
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
                    <Button variant="secondary" size="sm" onClick={handleDiscardDraft}>
                      {t(lang, 'discardDraft')}
                    </Button>
                  }
                >
                  {t(lang, 'draftRestored')}
                </Notice>
              )}
            </div>
          )}

          <div className="border-t border-line divide-y divide-line-soft">
            {line(
              '−',
              t(lang, 'yesterdayBalance'),
              autoFilledFrom && !existingRecord ? (
                <>
                  {t(lang, 'autoFilledFrom')} <DateText isoDate={autoFilledFrom} className="text-ink-2" />
                </>
              ) : previousDaySuggestion && yesterdayStr.trim() !== String(previousDaySuggestion.currentBalance) ? (
                smallLink(
                  () => {
                    setYesterdayStr(String(previousDaySuggestion.currentBalance));
                    setAutoFilledFrom(previousDaySuggestion.date);
                  },
                  <RotateCcw className="w-3 h-3" />,
                  ar ? 'جلب رصيد آخر يوم مسجل' : 'Reprendre le dernier solde'
                )
              ) : null,
              <AmountField
                ref={yesterdayInputRef}
                id="yesterday-balance"
                value={yesterdayStr}
                onChange={(e) => {
                  setYesterdayStr(e.target.value);
                  setAutoFilledFrom(null);
                }}
                enterKeyHint="next"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    currentInputRef.current?.focus();
                  }
                }}
                placeholder="0"
              />,
              'yesterday-balance'
            )}

            {continuityIssue && (
              <div className="px-4 py-3">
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
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-2.5"
                    onClick={() => {
                      setYesterdayStr(String(continuityIssue.expectedYesterday));
                      setAutoFilledFrom(continuityIssue.previousDate);
                    }}
                  >
                    {t(lang, 'continuityUseExpected')}
                  </Button>
                </Notice>
              </div>
            )}

            {line(
              '+',
              t(lang, 'currentBalance'),
              ar ? 'عدّ الصندوق عند الإغلاق' : 'Comptage de la caisse à la clôture',
              <AmountField
                ref={currentInputRef}
                id="current-balance"
                big
                value={currentStr}
                onChange={(e) => setCurrentStr(e.target.value)}
                enterKeyHint="next"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    expTitleInputRef.current?.focus();
                  }
                }}
                placeholder="0"
              />,
              'current-balance'
            )}

            {/* Expenses: a sub-ledger inside the statement */}
            <div className="py-3">
              <div className="flex items-center gap-3 px-4">
                <span aria-hidden="true" className="w-4 shrink-0 text-center font-num text-[16px] text-faint">
                  +
                </span>
                <h3 className="flex-1 min-w-0 text-[14px] font-medium text-ink">{t(lang, 'dailyExpenses')}</h3>
                <MoneyText amount={totalExpenses} className="text-[16px] font-semibold text-exp" />
              </div>

              <div className="mt-2 ps-11 pe-4 space-y-2">
                {(expenses.length > 0 || linkedLines.length > 0) && (
                  <ul className="border-s-2 border-exp/30 divide-y divide-line-soft">
                    {linkedLines.map((item) => (
                      <li key={item.id} className="ps-3 py-2 flex items-center justify-between gap-2" title={t(lang, 'linkedExpenseHint')}>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                          <Link2 className="w-3.5 h-3.5 shrink-0 text-bank" />
                          <span className="text-[14px] text-ink-2 break-words">{item.title}</span>
                          <Badge tone="bank">{t(lang, 'linkedExpenseBadge')}</Badge>
                        </span>
                        <MoneyText amount={item.amount} className="text-[14px] text-ink" />
                      </li>
                    ))}
                    {expenses.map((item) => (
                      <li key={item.id} className="ps-3 py-1 flex items-center justify-between gap-2 min-h-[44px]">
                        {editingExpId === item.id ? (
                          <div className="flex-1 flex flex-wrap items-center gap-2 py-1.5">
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
                              className={fieldClass('flex-1 min-w-[120px] h-10 text-[14px]')}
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
                              className={fieldClass('w-24 h-10 text-[14px] font-num text-end')}
                            />
                            <IconButton icon={Check} label={t(lang, 'save')} tone="brand" size="sm" onClick={handleConfirmEditExpense} />
                            <IconButton icon={X} label={t(lang, 'cancel')} size="sm" onClick={() => setEditingExpId(null)} />
                          </div>
                        ) : (
                          <>
                            <span className="text-[14px] text-ink-2 min-w-0 break-words">{item.title}</span>
                            <div className="flex items-center shrink-0">
                              <MoneyText amount={item.amount} className="text-[14px] text-ink me-1" />
                              <IconButton icon={Edit3} label={t(lang, 'edit')} size="sm" onClick={() => handleStartEditExpense(item)} />
                              <IconButton icon={Trash2} label={t(lang, 'delete')} tone="danger" size="sm" onClick={() => handleDeleteExpense(item.id)} />
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="flex gap-2">
                  <input
                    ref={expTitleInputRef}
                    type="text"
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    onKeyDown={(e) => {
                      // Enter adds the expense instead of submitting (and saving) the whole day.
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (expTitle.trim() && !expAmountStr.trim()) expAmountInputRef.current?.focus();
                        else handleAddExpense();
                      }
                    }}
                    enterKeyHint="next"
                    placeholder={t(lang, 'expenseTitle')}
                    aria-label={t(lang, 'expenseTitle')}
                    className={fieldClass('flex-1 min-w-0 text-[14px]')}
                  />
                  <input
                    ref={expAmountInputRef}
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={expAmountStr}
                    onChange={(e) => setExpAmountStr(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddExpense();
                        expTitleInputRef.current?.focus();
                      }
                    }}
                    enterKeyHint="done"
                    aria-label={t(lang, 'amount')}
                    placeholder="0"
                    className={fieldClass('w-[88px] sm:w-[120px] shrink-0 font-num text-[14px] text-end')}
                  />
                  <button
                    type="button"
                    onClick={handleAddExpense}
                    className="h-11 w-11 sm:w-auto sm:px-3.5 shrink-0 rounded-lg border border-line-strong text-ink hover:bg-surface-2 text-[14px] font-semibold inline-flex items-center justify-center gap-1.5"
                    aria-label={t(lang, 'addExpense')}
                  >
                    <Plus className="w-[18px] h-[18px]" strokeWidth={2.2} />
                    <span className="hidden sm:inline">{t(lang, 'add')}</span>
                  </button>
                </div>
                {expError && <p className="text-[13px] font-medium text-danger">{expError}</p>}
              </div>
            </div>
          </div>

          {/* Result: double rule, like the foot of a ledger column */}
          <div className="border-t-[3px] border-double border-line-strong bg-surface-2/60 px-4 py-4">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-ink">{t(lang, 'cashSalesResult')}</div>
                <div dir="ltr" className="font-num text-[12px] text-muted mt-1 text-start rtl:text-end">
                  {formatMoney(currentNum)} + {formatMoney(totalExpenses)} − {formatMoney(yesterdayNum)}
                </div>
              </div>
              {resultPending ? (
                <span className="text-[13px] text-muted text-end">{ar ? 'أدخل الموجود الآن' : 'Saisir le solde actuel'}</span>
              ) : (
                <MoneyText
                  amount={cashSalesResult}
                  currency={currency}
                  className={cx('text-[26px] sm:text-[30px] leading-none font-semibold', cashSalesResult >= 0 ? 'text-brand' : 'text-danger')}
                  currencyClassName="text-[12px] font-medium text-muted font-sans"
                />
              )}
            </div>
          </div>

          <div className="px-4 py-3 border-t border-line space-y-3">
            {formError && (
              <Notice tone="danger" role="alert">
                {formError}
              </Notice>
            )}
            <div className="hidden lg:flex items-center justify-between gap-3">
              <p className="text-[12px] text-muted leading-relaxed max-w-sm">{t(lang, 'accountingSeparationNote')}</p>
              <Button type="submit" size="lg" disabled={saving} icon={Save} className="min-w-[160px]">
                {existingRecord ? t(lang, 'update') : t(lang, 'save')}
              </Button>
            </div>
            <p className="lg:hidden text-[12px] text-muted leading-relaxed">{t(lang, 'accountingSeparationNote')}</p>
          </div>
        </form>

        {/* ============ Side column: outside the cash box ============ */}
        <aside className="lg:col-span-5 space-y-4">
          <section className="ph-card overflow-hidden" aria-label={t(lang, 'bankAppsTotalLabel')}>
            <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-[2px] bg-bank" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-ink truncate">{t(lang, 'bankAppsTotalLabel')}</h2>
              </div>
              <Badge tone="bank">{ar ? 'خارج الصندوق' : 'Hors caisse'}</Badge>
            </div>
            {bankLines.length === 0 ? (
              <p className="px-4 pb-3 text-[13px] text-muted">{ar ? 'لا مبالغ بنكية مسجلة لهذا اليوم.' : 'Aucun montant bancaire pour ce jour.'}</p>
            ) : (
              <ul className="px-4 pb-1">
                {bankLines.map((b) => (
                  <li key={b.appId} className="flex items-center justify-between gap-2 py-1.5">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-1.5 h-4 rounded-[2px] shrink-0" style={{ backgroundColor: b.color }} aria-hidden="true" />
                      <span className="text-[14px] text-ink-2 truncate">{b.label}</span>
                    </span>
                    <MoneyText amount={b.amount} className="text-[14px] text-ink" />
                  </li>
                ))}
              </ul>
            )}
            <div className="px-4 py-3 border-t border-line-soft flex items-center justify-between gap-3">
              <button type="button" onClick={onGoToBanking} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-bank hover:underline">
                <Landmark className="w-4 h-4" />
                {ar ? 'تسجيل المبالغ البنكية' : 'Saisir les montants bancaires'}
              </button>
              <MoneyText amount={bankAppsTotal} className="text-[17px] font-semibold text-bank" />
            </div>
          </section>

          <section className="ph-card p-4" aria-label={t(lang, 'totalDailySales')}>
            <div className="text-[13px] text-muted">{t(lang, 'totalDailySales')}</div>
            <MoneyText
              amount={resultPending ? bankAppsTotal : totalDailySales}
              currency={currency}
              className="mt-1 text-[24px] font-semibold text-ink leading-tight"
              currencyClassName="text-[12px] font-medium text-muted font-sans"
            />
            <div dir="ltr" className="mt-1 font-num text-[12px] text-muted text-start rtl:text-end">
              {resultPending ? '—' : formatMoney(cashSalesResult)} + {formatMoney(bankAppsTotal)}
            </div>
            <div className="mt-3 pt-3 border-t border-line-soft flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
              {comparisonVsPrev && !resultPending ? (
                <>
                  <span
                    className={cx(
                      'inline-flex items-center gap-0.5 font-semibold',
                      comparisonVsPrev.diff > 0 ? 'text-brand' : comparisonVsPrev.diff < 0 ? 'text-danger' : 'text-muted'
                    )}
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
          </section>

          {recentDays.length > 0 && (
            <section className="ph-card overflow-hidden" aria-label={ar ? 'آخر الأيام المسجلة' : 'Derniers jours'}>
              <div className="px-4 pt-3.5 pb-2 flex items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold text-ink">{ar ? 'آخر الأيام المسجلة' : 'Derniers jours enregistrés'}</h2>
                {onGoToDaysLog && smallLink(onGoToDaysLog, null, ar ? 'السجل الكامل' : 'Journal complet')}
              </div>
              <ul className="divide-y divide-line-soft border-t border-line-soft">
                {recentDays.map((d) => (
                  <li key={d.date}>
                    <button
                      type="button"
                      onClick={() => {
                        setDate(d.date);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      aria-current={d.date === date ? 'date' : undefined}
                      className={cx('w-full px-4 py-2.5 flex items-center justify-between gap-3 text-start hover:bg-surface-2 transition-colors', d.date === date && 'bg-brand-soft')}
                    >
                      <span className="min-w-0">
                        <DateText isoDate={d.date} className="text-[14px] text-ink" />
                        <span className="block text-[12px] text-muted capitalize">{weekdayName(d.date, lang)}</span>
                      </span>
                      <span className="text-end">
                        <MoneyText amount={d.totalSales} className="text-[14px] font-semibold text-ink" />
                        <span dir="ltr" className="block font-num text-[11px] text-muted">
                          {formatMoney(d.cashSales)} · <span className="text-bank">{formatMoney(d.bankTotal)}</span>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      {/* ============ Recent trend ============ */}
      <section className="ph-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ink">{t(lang, 'recentTrendTitle')}</h2>
            <p className="text-[12px] text-muted mt-0.5">
              {t(lang, 'recordedDaysWindow')} · <span className="font-num">{consolidatedDays.length}</span>
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={BarChart3} onClick={onGoToAnalytics}>
            {t(lang, 'viewAnalyticsAction')}
          </Button>
        </div>
        {homeTrendData.length === 0 ? (
          <div className="mt-4 py-8 px-4 rounded-lg border border-dashed border-line-strong text-center text-[13px] text-muted">
            {t(lang, 'noTrendDataYet')}
          </div>
        ) : (
          <div className="mt-4 w-full h-44 sm:h-56" dir="ltr">
            <Suspense fallback={<div className="w-full h-full rounded-lg bg-surface-2 animate-pulse" />}>
              <HomeTrendChart data={homeTrendData} currency={currency} totalLabel={t(lang, 'totalDailySales')} cashLabel={t(lang, 'cashSalesResult')} />
            </Suspense>
          </div>
        )}
      </section>

      {/* ============ Mobile save bar (above the bottom navigation) ============ */}
      <div className="lg:hidden fixed inset-x-0 z-30 bottom-[calc(4rem+env(safe-area-inset-bottom))] bg-surface border-t border-line px-4 py-2.5">
        <div className="mx-auto max-w-lg flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] text-muted leading-tight truncate">{t(lang, 'cashSalesResult')}</div>
            {resultPending ? (
              <span className="text-[15px] font-num text-faint">—</span>
            ) : (
              <MoneyText amount={cashSalesResult} className={cx('text-[17px] font-semibold', cashSalesResult >= 0 ? 'text-brand' : 'text-danger')} />
            )}
          </div>
          <Button type="submit" form={formId} disabled={saving} icon={Save} className="min-w-[132px]">
            {existingRecord ? t(lang, 'update') : t(lang, 'save')}
          </Button>
        </div>
      </div>
    </div>
  );
};
