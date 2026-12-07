import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FileText,
  Info,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  DateText,
  EmptyState,
  FintechCard,
  ModalShell,
  MoneyText,
} from '../components/FintechPrimitives';
import { errorMessage, t } from '../i18n/translations';
import {
  AppSettings,
  DailyRecord,
  Employee,
  EmployeePayment,
  Lang,
  SALARY_SINCE_BEGINNING,
} from '../types/accounting';
import type { LinkSyncResult } from '../db/indexedDb';
import { manualExpensesOnly } from '../utils/linkedExpenses';
import { applySalaryChange, normalizeSalaryHistory, removeSalaryEntry } from '../utils/salaryHistory';
import {
  calculateEmployeeMonthSummary,
  formatDateDisplay,
  formatMoney,
  generateId,
  getCurrentMonthISO,
  getTodayISO,
  isValidISODate,
  isValidISOMonth,
  parseSafeInteger,
  sanitizeText,
} from '../utils/accounting';

interface EmployeesScreenProps {
  lang: Lang;
  settings: AppSettings;
  employees: Employee[];
  employeePayments: EmployeePayment[];
  /** Used to warn when a cash payment may already have been typed manually as an expense. */
  dailyRecords: DailyRecord[];
  onSaveEmployee: (emp: Employee) => Promise<LinkSyncResult | void>;
  onDeleteEmployee: (id: string) => Promise<LinkSyncResult | void>;
  onSavePayment: (payment: EmployeePayment) => Promise<LinkSyncResult | void>;
  onDeletePayment: (id: string) => Promise<LinkSyncResult | void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const EmployeesScreen: React.FC<EmployeesScreenProps> = ({
  lang,
  settings,
  employees,
  employeePayments,
  dailyRecords,
  onSaveEmployee,
  onDeleteEmployee,
  onSavePayment,
  onDeletePayment,
  onNotify,
}) => {
  const currency = settings.currency;
  const [month, setMonth] = useState<string>(getCurrentMonthISO());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);

  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [empName, setEmpName] = useState('');
  const [empSalaryStr, setEmpSalaryStr] = useState('');
  const [salaryEffectiveMonth, setSalaryEffectiveMonth] = useState<string>(getCurrentMonthISO());
  const [empRole, setEmpRole] = useState('');
  const [empError, setEmpError] = useState<string | null>(null);
  const [savingEmp, setSavingEmp] = useState(false);

  const [editingPayment, setEditingPayment] = useState<EmployeePayment | null>(null);
  const [payAmountStr, setPayAmountStr] = useState('');
  const [payDate, setPayDate] = useState(getTodayISO());
  const [payNote, setPayNote] = useState('');
  const [payFromCash, setPayFromCash] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [savingPay, setSavingPay] = useState(false);
  const [dupConfirmKey, setDupConfirmKey] = useState<string | null>(null);

  const [deleteEmpTarget, setDeleteEmpTarget] = useState<Employee | null>(null);
  const [deletePayTarget, setDeletePayTarget] = useState<EmployeePayment | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q ? employees.filter((e) => e.name.toLowerCase().includes(q)) : employees;
    return list.map((emp) => calculateEmployeeMonthSummary(emp, employeePayments, month));
  }, [employees, employeePayments, month, searchQuery]);

  const activeSummary = useMemo(() => {
    if (!selectedEmpId) return filteredEmployees[0] || null;
    return (
      filteredEmployees.find((s) => s.employee.id === selectedEmpId) ||
      filteredEmployees[0] ||
      null
    );
  }, [filteredEmployees, selectedEmpId]);

  const parsedEmpSalary = parseSafeInteger(empSalaryStr || '', { allowZero: true });
  const salaryChanged =
    !!editingEmp && parsedEmpSalary.ok && parsedEmpSalary.value !== Math.trunc(editingEmp.monthlySalary);

  const notifyLinkResult = (r: LinkSyncResult | void, date?: string) => {
    if (r && date && r.pendingDates.includes(date)) {
      onNotify('success', t(lang, 'linkedPendingNotice'));
    } else if (r && r.changedDates.length > 0) {
      onNotify('success', `${t(lang, 'linkedUpdatedNotice')} ${r.changedDates.map((d) => formatDateDisplay(d)).join('، ')}`);
    } else {
      onNotify('success', t(lang, 'saveSuccess'));
    }
  };

  const openNewEmpModal = () => {
    setEditingEmp(null);
    setEmpName('');
    setEmpSalaryStr('');
    setEmpRole('');
    setEmpError(null);
    setSalaryEffectiveMonth(getCurrentMonthISO());
    setEmpModalOpen(true);
  };

  const openEditEmpModal = (emp: Employee) => {
    setEditingEmp(emp);
    setEmpName(emp.name);
    setEmpSalaryStr(String(emp.monthlySalary));
    setEmpRole(emp.role || '');
    setEmpError(null);
    setSalaryEffectiveMonth(getCurrentMonthISO());
    setEmpModalOpen(true);
  };

  const handleSaveEmployeeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingEmp) return;
    setEmpError(null);
    const cleanName = sanitizeText(empName, 100);
    if (!cleanName) {
      setEmpError(t(lang, 'errEmptyField'));
      return;
    }
    const salaryRes = parseSafeInteger(empSalaryStr, { allowZero: true });
    if (!salaryRes.ok) {
      setEmpError(t(lang, 'errInvalidInt'));
      return;
    }
    const now = new Date().toISOString();
    let salaryFields: Pick<Employee, 'monthlySalary' | 'salaryHistory'>;
    if (!editingEmp) {
      // New employee: one salary valid for all months.
      salaryFields = {
        monthlySalary: salaryRes.value,
        salaryHistory: [{ effectiveFrom: SALARY_SINCE_BEGINNING, amount: salaryRes.value }],
      };
    } else if (salaryChanged) {
      if (!isValidISOMonth(salaryEffectiveMonth)) {
        setEmpError(t(lang, 'errInvalidDate'));
        return;
      }
      // Earlier months keep the salary that applied to them.
      salaryFields = applySalaryChange(editingEmp, salaryRes.value, salaryEffectiveMonth);
    } else {
      const history = normalizeSalaryHistory(editingEmp);
      salaryFields = { monthlySalary: history[history.length - 1].amount, salaryHistory: history };
    }
    const emp: Employee = {
      id: editingEmp ? editingEmp.id : generateId(),
      name: cleanName,
      ...salaryFields,
      role: sanitizeText(empRole, 80),
      createdAt: editingEmp ? editingEmp.createdAt : now,
      updatedAt: now,
    };
    try {
      setSavingEmp(true);
      const r = await onSaveEmployee(emp);
      setEmpModalOpen(false);
      setSelectedEmpId(emp.id);
      notifyLinkResult(r);
    } catch (err) {
      setEmpError(errorMessage(lang, err));
    } finally {
      setSavingEmp(false);
    }
  };

  const handleRemoveSalaryEntry = async (effectiveFrom: string) => {
    if (!editingEmp || savingEmp) return;
    try {
      setSavingEmp(true);
      const fields = removeSalaryEntry(editingEmp, effectiveFrom);
      const updated: Employee = { ...editingEmp, ...fields, updatedAt: new Date().toISOString() };
      await onSaveEmployee(updated);
      setEditingEmp(updated);
      setEmpSalaryStr(String(updated.monthlySalary));
      onNotify('success', t(lang, 'saveSuccess'));
    } catch (err) {
      setEmpError(errorMessage(lang, err));
    } finally {
      setSavingEmp(false);
    }
  };

  const handleStartEditPayment = (p: EmployeePayment) => {
    setEditingPayment(p);
    setPayAmountStr(String(p.amount));
    setPayDate(p.date);
    setPayNote(p.note || '');
    setPayFromCash(!!p.paidFromCash);
    setPayError(null);
  };

  const handleSavePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSummary || savingPay) return;
    setPayError(null);

    if (!isValidISOMonth(month) || !isValidISODate(payDate)) {
      setPayError(t(lang, 'errInvalidDate'));
      return;
    }
    const amtRes = parseSafeInteger(payAmountStr, { allowZero: false });
    if (!amtRes.ok) {
      setPayError(t(lang, 'errInvalidInt'));
      return;
    }

    // No-advances policy: a month can never be paid beyond ITS salary (history-aware).
    const paidExcludingThis = activeSummary.payments
      .filter((p) => !editingPayment || p.id !== editingPayment.id)
      .reduce((s, p) => s + Math.trunc(p.amount), 0);
    const remainingBefore = activeSummary.monthlySalary - paidExcludingThis;
    if (amtRes.value > remainingBefore) {
      setPayError(
        `${t(lang, 'errPaymentExceedsRemaining')} ${formatMoney(Math.max(0, remainingBefore))} ${settings.currency}`
      );
      return;
    }

    // Possible double entry: same month, same date and same amount.
    const duplicate = activeSummary.payments.find(
      (p) => p.id !== editingPayment?.id && p.date === payDate && Math.trunc(p.amount) === amtRes.value
    );
    const dupKey = `${payDate}|${amtRes.value}`;
    if (duplicate && dupConfirmKey !== dupKey) {
      setDupConfirmKey(dupKey);
      setPayError(t(lang, 'warnDuplicatePayment'));
      return;
    }

    // Possible double counting: the same amount was already typed MANUALLY as an expense that day.
    if (payFromCash) {
      const day = dailyRecords.find((r) => r.date === payDate);
      const manualSame = day && manualExpensesOnly(day.expenses).some((x) => Math.trunc(x.amount) === amtRes.value);
      const cashKey = `cash|${payDate}|${amtRes.value}`;
      if (manualSame && dupConfirmKey !== cashKey) {
        setDupConfirmKey(cashKey);
        setPayError(t(lang, 'warnManualExpenseSameAmount'));
        return;
      }
    }
    setDupConfirmKey(null);

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const now = new Date().toISOString();
    const payment: EmployeePayment = {
      id: editingPayment ? editingPayment.id : generateId(),
      employeeId: activeSummary.employee.id,
      month,
      amount: amtRes.value,
      date: payDate,
      note: sanitizeText(payNote, 200),
      paidFromCash: payFromCash,
      createdAt: editingPayment ? editingPayment.createdAt : now,
      updatedAt: now,
    };

    try {
      setSavingPay(true);
      const r = await onSavePayment(payment);
      setEditingPayment(null);
      setPayAmountStr('');
      setPayNote('');
      setPayFromCash(false);
      notifyLinkResult(r, payment.paidFromCash ? payment.date : undefined);
    } catch (err) {
      setPayError(errorMessage(lang, err));
    } finally {
      setSavingPay(false);
    }
  };

  const handleExportEmployeePdf = async () => {
    if (!activeSummary || exportingPdf) return;
    try {
      setExportingPdf(true);
      const { generateEmployeePdfReport, triggerBlobDownload } = await import('../utils/pdfExport');
      const { blob, filename } = await generateEmployeePdfReport({
        summary: activeSummary,
        settings,
        lang,
      });
      triggerBlobDownload(blob, filename);
      onNotify('success', t(lang, 'pdfSuccess'));
    } catch {
      onNotify('error', t(lang, 'exportError'));
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <FintechCard className="p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <label htmlFor="emp-month" className="text-xs font-semibold text-[#5C6863] dark:text-[#94A29C] whitespace-nowrap">
              {t(lang, 'accountingMonth')}:
            </label>
            <input
              id="emp-month"
              type="month"
              dir="ltr"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setEditingPayment(null);
              }}
              className="h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs sm:text-sm font-num"
            />
          </div>

          <button
            type="button"
            onClick={openNewEmpModal}
            className="h-[44px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 active:scale-[0.985] transition-all whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t(lang, 'addEmployee')}</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#5C6863] dark:text-[#94A29C] absolute top-1/2 -translate-y-1/2 start-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchEmployee')}
            className="w-full h-[44px] ps-10 pe-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
          />
        </div>

        <div className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] px-3 py-2 text-[11px] text-[#5C6863] dark:text-[#94A29C] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 shrink-0" />
          <span>{t(lang, 'noAdvancesNote')}</span>
        </div>
      </FintechCard>

      {filteredEmployees.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t(lang, 'noData')}
          subtitle={t(lang, 'employeesSubtitle')}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Employees List */}
          <div className="lg:col-span-5 space-y-2.5">
            {filteredEmployees.map((summary) => {
              const isSelected = activeSummary?.employee.id === summary.employee.id;
              return (
                <div
                  key={summary.employee.id}
                  onClick={() => {
                    setSelectedEmpId(summary.employee.id);
                    setEditingPayment(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedEmpId(summary.employee.id);
                  }}
                  className={`cursor-pointer rounded-2xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'bg-[#ECFDF5] dark:bg-emerald-500/15 border-[#059669] text-[#131B18] dark:text-white'
                      : 'bg-white dark:bg-[#131917] border-[#E3E7E4] dark:border-[#26312E] hover:border-[#059669]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{summary.employee.name}</div>
                      {summary.employee.role && (
                        <div className="text-xs text-[#5C6863] dark:text-[#94A29C] truncate">
                          {summary.employee.role}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openEditEmpModal(summary.employee)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669] hover:bg-white/80 dark:hover:bg-[#1A2220]"
                        aria-label={t(lang, 'edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteEmpTarget(summary.employee)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-[#E3E7E4]/70 dark:border-[#222D2A] grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2 text-xs">
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'monthlySalary')}
                      </div>
                      <MoneyText amount={summary.monthlySalary} className="font-bold sm:mt-0.5" />
                    </div>
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'totalPaidMonth')}
                      </div>
                      <MoneyText
                        amount={summary.totalPaid}
                        className="font-bold text-[#059669] dark:text-emerald-400 sm:mt-0.5"
                      />
                    </div>
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'remainingSalary')}
                      </div>
                      <MoneyText
                        amount={summary.remaining}
                        className="font-bold text-amber-600 dark:text-amber-400 sm:mt-0.5"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Employee Detail */}
          {activeSummary && (
            <FintechCard className="lg:col-span-7 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
                <div>
                  <h3 className="text-base font-bold text-[#131B18] dark:text-white">
                    {activeSummary.employee.name}
                  </h3>
                  <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'accountingMonth')}:{' '}
                    <span dir="ltr" className="font-num font-semibold">
                      {`${month.slice(5, 7)}/${month.slice(0, 4)}`}
                    </span>{' '}
                    · {t(lang, 'remainingFormula')}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportEmployeePdf()}
                  className="h-[42px] px-3.5 rounded-xl bg-[#18221E] dark:bg-[#23312C] text-white text-xs font-bold flex items-center gap-1.5 hover:bg-[#23312C] dark:hover:bg-[#2D3E38] transition-colors"
                >
                  <FileText className="w-4 h-4 text-[#10B981]" />
                  <span>{exportingPdf ? t(lang, 'exportingWait') : t(lang, 'exportEmployeePdf')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'monthlySalary')}</div>
                  <MoneyText amount={activeSummary.monthlySalary} currency={currency} className="text-sm sm:text-base font-bold sm:mt-0.5" />
                </div>
                <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-[#047857] dark:text-emerald-300">{t(lang, 'totalPaidMonth')}</div>
                  <MoneyText amount={activeSummary.totalPaid} currency={currency} className="text-sm sm:text-base font-bold text-[#059669] dark:text-emerald-400 sm:mt-0.5" />
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">{t(lang, 'remainingSalary')}</div>
                  <MoneyText amount={activeSummary.remaining} currency={currency} className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-300 sm:mt-0.5" />
                </div>
              </div>

              <form onSubmit={handleSavePaymentSubmit} className="pt-2 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-2.5">
                <h4 className="text-xs font-bold text-[#131B18] dark:text-white">
                  {editingPayment ? t(lang, 'edit') : t(lang, 'recordPayment')}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={payAmountStr}
                    onChange={(e) => setPayAmountStr(e.target.value)}
                    placeholder={t(lang, 'amount')}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                  />
                  <input
                    type="date"
                    dir="ltr"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                  />
                  <input
                    type="text"
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder={t(lang, 'notes')}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payFromCash}
                    onChange={(e) => {
                      setPayFromCash(e.target.checked);
                      setDupConfirmKey(null);
                    }}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    <span className="font-semibold text-[#131B18] dark:text-[#E5EBE8]">{t(lang, 'paidFromCashLabel')}</span>
                    <span className="block text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'paidFromCashHint')}</span>
                  </span>
                </label>
                {payError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">{payError}</p>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingPay}
                    className="h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 active:scale-[0.985] transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{editingPayment ? t(lang, 'update') : t(lang, 'recordPayment')}</span>
                  </button>
                  {editingPayment && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPayment(null);
                        setPayAmountStr('');
                        setPayNote('');
                      }}
                      className="h-[44px] px-4 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-xs font-semibold"
                    >
                      {t(lang, 'cancel')}
                    </button>
                  )}
                </div>
              </form>

              <div className="space-y-2">
                <h4 className="text-xs font-bold text-[#131B18] dark:text-white">
                  {t(lang, 'paymentHistory')} (
                  <span dir="ltr" className="font-num">
                    {`${month.slice(5, 7)}/${month.slice(0, 4)}`}
                  </span>
                  )
                </h4>
                {activeSummary.payments.length === 0 ? (
                  <p className="text-xs text-[#5C6863] dark:text-[#94A29C] py-3 text-center border border-dashed border-[#DCE2DE] dark:border-[#26312E] rounded-xl">
                    {t(lang, 'noPaymentsMonth')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                    {activeSummary.payments.map((p) => (
                      <div key={p.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <DateText isoDate={p.date} className="text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8]" />
                            {p.paidFromCash && (
                              <span className="rounded-md bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 px-1.5 text-[10px] font-bold text-[#0F766E] dark:text-teal-300">
                                {t(lang, 'fromCashBadge')}
                              </span>
                            )}
                          </span>
                          {p.note && (
                            <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] truncate">
                              {p.note}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <MoneyText
                            amount={p.amount}
                            currency={currency}
                            className="text-xs sm:text-sm font-bold text-[#059669] dark:text-emerald-400"
                          />
                          <button
                            type="button"
                            onClick={() => handleStartEditPayment(p)}
                            className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669]"
                            aria-label={t(lang, 'edit')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletePayTarget(p)}
                            className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600"
                            aria-label={t(lang, 'delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </FintechCard>
          )}
        </div>
      )}

      <ModalShell
        open={empModalOpen}
        title={editingEmp ? t(lang, 'editEmployee') : t(lang, 'addEmployee')}
        onClose={() => setEmpModalOpen(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEmployeeSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">{t(lang, 'employeeName')}</label>
            <input
              type="text"
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              {t(lang, 'monthlySalary')} ({currency})
            </label>
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={empSalaryStr}
              onChange={(e) => setEmpSalaryStr(e.target.value)}
              className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
            />
          </div>

          {editingEmp && salaryChanged && (
            <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 p-3 space-y-2">
              <label className="block text-xs font-semibold text-[#0F766E] dark:text-teal-300">{t(lang, 'salaryEffectiveFrom')}</label>
              <input
                type="month"
                dir="ltr"
                value={salaryEffectiveMonth}
                onChange={(e) => setSalaryEffectiveMonth(e.target.value)}
                className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
              />
              <p className="text-[11px] text-[#0F766E] dark:text-teal-300 leading-relaxed">{t(lang, 'salaryEffectiveHint')}</p>
            </div>
          )}

          {editingEmp && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold">{t(lang, 'salaryHistoryTitle')}</div>
              <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                {normalizeSalaryHistory(editingEmp).map((entry, idx) => (
                  <div key={entry.effectiveFrom} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">
                      {entry.effectiveFrom === SALARY_SINCE_BEGINNING ? (
                        t(lang, 'salarySinceBeginning')
                      ) : (
                        <span dir="ltr" className="font-num">
                          {t(lang, 'salaryFromLabel')} {entry.effectiveFrom.slice(5, 7)}/{entry.effectiveFrom.slice(0, 4)}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <MoneyText amount={entry.amount} currency={currency} className="font-bold" />
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveSalaryEntry(entry.effectiveFrom)}
                          className="h-[32px] w-[32px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600"
                          aria-label={t(lang, 'delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1">{t(lang, 'employeeRole')}</label>
            <input
              type="text"
              value={empRole}
              onChange={(e) => setEmpRole(e.target.value)}
              className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
            />
          </div>

          {empError && <p className="text-xs font-semibold text-red-600">{empError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEmpModalOpen(false)}
              className="min-h-[44px] px-4 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-sm font-semibold"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={savingEmp}
              className="min-h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold"
            >
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={!!deleteEmpTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => {
          if (!deleteEmpTarget) return;
          void onDeleteEmployee(deleteEmpTarget.id)
            .then(() => {
              setDeleteEmpTarget(null);
              onNotify('success', t(lang, 'deleteSuccess'));
            })
            .catch((err) => onNotify('error', errorMessage(lang, err)));
        }}
        onCancel={() => setDeleteEmpTarget(null)}
      />

      <ConfirmDialog
        open={!!deletePayTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => {
          if (!deletePayTarget) return;
          void onDeletePayment(deletePayTarget.id)
            .then((r) => {
              setDeletePayTarget(null);
              onNotify(
                'success',
                r && r.changedDates.length > 0
                  ? `${t(lang, 'deleteSuccess')} — ${t(lang, 'linkedUpdatedNotice')} ${r.changedDates.map((d) => formatDateDisplay(d)).join('، ')}`
                  : t(lang, 'deleteSuccess')
              );
            })
            .catch((err) => onNotify('error', errorMessage(lang, err)));
        }}
        onCancel={() => setDeletePayTarget(null)}
      />
    </div>
  );
};
