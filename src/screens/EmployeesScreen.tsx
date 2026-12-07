import React, { useMemo, useState } from 'react';
import {
  Edit3,
  FileText,
  Info,
  Plus,
  Save,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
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
  ModalShell,
  MoneyText,
  Notice,
  fieldClass,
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

  const monthLabel = `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join('')
      .toUpperCase() || '·';
  const paidPct = (paid: number, salary: number) => (salary > 0 ? Math.max(0, Math.min(100, (paid / salary) * 100)) : 0);

  return (
    <div className="space-y-4 ph-enter">
      {/* Toolbar */}
      <div className="ph-card p-3.5 sm:p-4 space-y-3">
        <div className="flex items-end gap-2.5">
          <div className="flex-1 min-w-0">
            <FieldLabel htmlFor="emp-month">{t(lang, 'accountingMonth')}</FieldLabel>
            <input
              id="emp-month"
              type="month"
              dir="ltr"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setEditingPayment(null);
              }}
              className={fieldClass('font-num text-sm')}
            />
          </div>
          <Button icon={UserPlus} onClick={openNewEmpModal} className="!h-12 shrink-0">
            {t(lang, 'addEmployee')}
          </Button>
        </div>

        <div className="relative">
          <Search className="w-[18px] h-[18px] text-faint absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchEmployee')}
            className={fieldClass('ps-11 text-sm')}
          />
        </div>

        <p className="flex items-start gap-2 text-[11.5px] text-muted leading-relaxed px-0.5">
          <Info className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
          <span>{t(lang, 'noAdvancesNote')}</span>
        </p>
      </div>

      {filteredEmployees.length === 0 ? (
        <EmptyState icon={Users} title={t(lang, 'noData')} subtitle={t(lang, 'employeesSubtitle')} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Employees list */}
          <ul className="lg:col-span-5 ph-card overflow-hidden divide-y divide-line-soft">
            {filteredEmployees.map((summary) => {
              const isSelected = activeSummary?.employee.id === summary.employee.id;
              const pct = paidPct(summary.totalPaid, summary.monthlySalary);
              return (
                <li
                  key={summary.employee.id}
                  onClick={() => {
                    setSelectedEmpId(summary.employee.id);
                    setEditingPayment(null);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedEmpId(summary.employee.id);
                  }}
                  className={`relative cursor-pointer px-4 py-3.5 transition-colors ${isSelected ? 'bg-brand-soft' : 'hover:bg-surface-2/70'}`}
                >
                  {isSelected && <span className="absolute inset-y-3 start-0 w-1 rounded-e-full bg-brand" aria-hidden="true" />}
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center text-[14px] font-semibold shrink-0 ${
                        isSelected ? 'bg-brand text-on-brand' : 'bg-surface-2 text-ink-2'
                      }`}
                    >
                      {initials(summary.employee.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-ink truncate">{summary.employee.name}</div>
                      {summary.employee.role && <div className="text-[11.5px] text-muted truncate">{summary.employee.role}</div>}
                    </div>
                    <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                      <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => openEditEmpModal(summary.employee)} />
                      <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteEmpTarget(summary.employee)} />
                    </div>
                  </div>

                  <div className="mt-3 h-1.5 rounded-full bg-surface-3 overflow-hidden" dir="ltr" aria-hidden="true">
                    <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-faint">{t(lang, 'monthlySalary')}</div>
                      <MoneyText amount={summary.monthlySalary} className="block text-[12.5px] font-semibold text-ink mt-0.5" />
                    </div>
                    <div>
                      <div className="text-faint">{t(lang, 'totalPaidMonth')}</div>
                      <MoneyText amount={summary.totalPaid} className="block text-[12.5px] font-semibold text-brand mt-0.5" />
                    </div>
                    <div className="text-end">
                      <div className="text-faint">{t(lang, 'remainingSalary')}</div>
                      <MoneyText amount={summary.remaining} className="block text-[12.5px] font-semibold text-exp mt-0.5" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Active employee */}
          {activeSummary && (
            <div className="lg:col-span-7 space-y-4">
              <section className="ph-night p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-12 h-12 rounded-2xl bg-white/10 border border-white/10 text-white flex items-center justify-center text-[15px] font-semibold shrink-0">
                      {initials(activeSummary.employee.name)}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[17px] font-semibold text-white truncate">{activeSummary.employee.name}</h3>
                      <p className="text-[11.5px] text-white/55 mt-0.5">
                        {t(lang, 'accountingMonth')}:{' '}
                        <span dir="ltr" className="font-num text-white/80">
                          {monthLabel}
                        </span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportEmployeePdf()}
                    className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-[12px] font-semibold flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-60"
                  >
                    <FileText className="w-4 h-4 text-accent" />
                    <span className="hidden sm:inline">{exportingPdf ? t(lang, 'exportingWait') : t(lang, 'exportEmployeePdf')}</span>
                    <span className="sm:hidden">{exportingPdf ? '…' : 'PDF'}</span>
                  </button>
                </div>

                <div className="mt-5 text-[12px] text-white/55">{t(lang, 'remainingSalary')}</div>
                <MoneyText
                  amount={activeSummary.remaining}
                  currency={currency}
                  className="block mt-1 text-[32px] font-semibold tracking-tight text-white leading-none"
                  currencyClassName="text-[12px] text-accent ms-1.5 font-medium"
                />
                <p className="mt-2 text-[11px] text-white/45">{t(lang, 'remainingFormula')}</p>

                <div className="mt-4 h-2 rounded-full bg-white/10 overflow-hidden" dir="ltr" aria-hidden="true">
                  <span
                    className="block h-full rounded-full bg-[#3CC48E]"
                    style={{ width: `${paidPct(activeSummary.totalPaid, activeSummary.monthlySalary)}%` }}
                  />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-px rounded-2xl overflow-hidden bg-white/10">
                  <div className="bg-night px-3.5 py-3">
                    <div className="text-[11px] text-white/55">{t(lang, 'monthlySalary')}</div>
                    <MoneyText amount={activeSummary.monthlySalary} className="block mt-1 text-[15px] font-semibold text-white" />
                  </div>
                  <div className="bg-night px-3.5 py-3">
                    <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                      <Dot className="bg-[#3CC48E]" />
                      {t(lang, 'totalPaidMonth')}
                    </div>
                    <MoneyText amount={activeSummary.totalPaid} className="block mt-1 text-[15px] font-semibold text-white" />
                  </div>
                </div>
              </section>

              {/* Payment form */}
              <form onSubmit={handleSavePaymentSubmit} className="ph-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-semibold text-ink">{editingPayment ? t(lang, 'edit') : t(lang, 'recordPayment')}</h4>
                  {editingPayment && <Badge tone="brand">{t(lang, 'edit')}</Badge>}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="pay-amount">{t(lang, 'amount')}</FieldLabel>
                    <AmountField
                      id="pay-amount"
                      big
                      value={payAmountStr}
                      onChange={(e) => setPayAmountStr(e.target.value)}
                      placeholder="0"
                      currency={currency}
                    />
                  </div>
                  <div>
                    <FieldLabel htmlFor="pay-date">{t(lang, 'date')}</FieldLabel>
                    <input id="pay-date" type="date" dir="ltr" value={payDate} onChange={(e) => setPayDate(e.target.value)} className={fieldClass('font-num text-sm')} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="pay-note">{t(lang, 'notes')}</FieldLabel>
                    <input id="pay-note" type="text" value={payNote} onChange={(e) => setPayNote(e.target.value)} className={fieldClass('text-sm')} />
                  </div>
                </div>

                <label
                  className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                    payFromCash ? 'border-bank bg-bank-soft' : 'border-line bg-surface-2/60 hover:border-line-strong'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={payFromCash}
                    onChange={(e) => {
                      setPayFromCash(e.target.checked);
                      setDupConfirmKey(null);
                    }}
                    className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-bank)]"
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-ink">{t(lang, 'paidFromCashLabel')}</span>
                    <span className="block text-[11.5px] text-muted leading-snug mt-0.5">{t(lang, 'paidFromCashHint')}</span>
                  </span>
                </label>

                {payError && (
                  <Notice tone="danger" role="alert">
                    {payError}
                  </Notice>
                )}

                <div className="flex items-center gap-2">
                  <Button type="submit" size="lg" block icon={editingPayment ? Save : Plus} disabled={savingPay}>
                    {editingPayment ? t(lang, 'update') : t(lang, 'recordPayment')}
                  </Button>
                  {editingPayment && (
                    <Button
                      variant="soft"
                      size="lg"
                      onClick={() => {
                        setEditingPayment(null);
                        setPayAmountStr('');
                        setPayNote('');
                      }}
                    >
                      {t(lang, 'cancel')}
                    </Button>
                  )}
                </div>
              </form>

              {/* Payment history */}
              <section className="ph-card overflow-hidden">
                <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-semibold text-ink">{t(lang, 'paymentHistory')}</h4>
                  <Badge>
                    <span dir="ltr" className="font-num">
                      {monthLabel}
                    </span>
                  </Badge>
                </div>
                {activeSummary.payments.length === 0 ? (
                  <p className="mx-4 mb-4 text-xs text-muted rounded-2xl bg-surface-2 px-3.5 py-4 text-center">{t(lang, 'noPaymentsMonth')}</p>
                ) : (
                  <ul className="divide-y divide-line-soft border-t border-line-soft">
                    {activeSummary.payments.map((p) => (
                      <li key={p.id} className={`flex items-center gap-3 ps-4 pe-1.5 py-2.5 ${editingPayment?.id === p.id ? 'bg-brand-soft' : ''}`}>
                        <DateTile isoDate={p.date} tone={p.paidFromCash ? 'bank' : 'brand'} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <DateText isoDate={p.date} className="text-[13px] font-semibold text-ink" />
                            {p.paidFromCash && <Badge tone="bank">{t(lang, 'fromCashBadge')}</Badge>}
                          </div>
                          {p.note && <div className="text-[11.5px] text-muted truncate">{p.note}</div>}
                        </div>
                        <MoneyText amount={p.amount} className="text-[14px] font-semibold text-ink shrink-0" />
                        <div className="flex items-center shrink-0">
                          <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEditPayment(p)} />
                          <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeletePayTarget(p)} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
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
        <form onSubmit={handleSaveEmployeeSubmit} className="space-y-4">
          <div>
            <FieldLabel htmlFor="emp-name">{t(lang, 'employeeName')}</FieldLabel>
            <input id="emp-name" type="text" value={empName} onChange={(e) => setEmpName(e.target.value)} className={fieldClass('text-sm')} />
          </div>

          <div>
            <FieldLabel htmlFor="emp-salary">{t(lang, 'monthlySalary')}</FieldLabel>
            <AmountField id="emp-salary" value={empSalaryStr} onChange={(e) => setEmpSalaryStr(e.target.value)} currency={currency} />
          </div>

          {editingEmp && salaryChanged && (
            <div className="rounded-2xl bg-bank-soft p-3.5 space-y-2">
              <FieldLabel htmlFor="emp-salary-from" className="!mb-0">
                <span className="text-bank-ink">{t(lang, 'salaryEffectiveFrom')}</span>
              </FieldLabel>
              <input
                id="emp-salary-from"
                type="month"
                dir="ltr"
                value={salaryEffectiveMonth}
                onChange={(e) => setSalaryEffectiveMonth(e.target.value)}
                className={fieldClass('font-num text-sm bg-surface')}
              />
              <p className="text-[11.5px] text-bank-ink leading-relaxed">{t(lang, 'salaryEffectiveHint')}</p>
            </div>
          )}

          {editingEmp && (
            <div>
              <div className="text-[12.5px] font-medium text-ink-2 mb-1.5">{t(lang, 'salaryHistoryTitle')}</div>
              <ul className="rounded-2xl border border-line divide-y divide-line-soft overflow-hidden">
                {normalizeSalaryHistory(editingEmp).map((entry, idx) => (
                  <li key={entry.effectiveFrom} className="ps-3.5 pe-1.5 py-1.5 min-h-[46px] flex items-center justify-between gap-2 text-[13px]">
                    <span className="font-medium text-ink-2">
                      {entry.effectiveFrom === SALARY_SINCE_BEGINNING ? (
                        t(lang, 'salarySinceBeginning')
                      ) : (
                        <span dir="ltr" className="font-num">
                          {t(lang, 'salaryFromLabel')} {entry.effectiveFrom.slice(5, 7)}/{entry.effectiveFrom.slice(0, 4)}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1">
                      <MoneyText amount={entry.amount} currency={currency} className="font-semibold" currencyClassName="text-[10px] text-faint ms-0.5" />
                      {idx > 0 && (
                        <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => void handleRemoveSalaryEntry(entry.effectiveFrom)} />
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <FieldLabel htmlFor="emp-role">{t(lang, 'employeeRole')}</FieldLabel>
            <input id="emp-role" type="text" value={empRole} onChange={(e) => setEmpRole(e.target.value)} className={fieldClass('text-sm')} />
          </div>

          {empError && (
            <Notice tone="danger" role="alert">
              {empError}
            </Notice>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="soft" size="lg" onClick={() => setEmpModalOpen(false)}>
              {t(lang, 'cancel')}
            </Button>
            <Button type="submit" size="lg" disabled={savingEmp}>
              {t(lang, 'save')}
            </Button>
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
