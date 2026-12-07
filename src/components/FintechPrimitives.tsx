import React from 'react';
import { X } from 'lucide-react';
import { formatDateDisplay, formatMoney } from '../utils/accounting';

interface MoneyTextProps {
  amount: number;
  currency?: string;
  className?: string;
  currencyClassName?: string;
  sign?: '+' | '-' | 'auto' | 'none';
}

/**
 * Renders monetary figures in strict LTR with tabular 0-9 numerals
 * and prevents RTL currency symbol overlap or truncation.
 */
export const MoneyText: React.FC<MoneyTextProps> = ({
  amount,
  currency,
  className = '',
  currencyClassName = 'text-[0.72em] font-semibold opacity-75',
  sign = 'none',
}) => {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  let prefix = '';
  let displayVal = safe;
  if (sign === '+' && safe > 0) prefix = '+';
  else if (sign === '-' && safe > 0) prefix = '-';
  else if (sign === 'auto' && safe > 0) prefix = '+';
  else if (safe < 0) {
    prefix = '-';
    displayVal = Math.abs(safe);
  }

  return (
    <span
      dir="ltr"
      className={`inline-flex items-baseline gap-1 font-num whitespace-nowrap shrink-0 transition-colors duration-150 ${className}`}
    >
      <span>
        {prefix}
        {formatMoney(displayVal)}
      </span>
      {currency ? <span className={currencyClassName}>{currency}</span> : null}
    </span>
  );
};

interface DateTextProps {
  isoDate: string;
  className?: string;
}

/**
 * Renders stored YYYY-MM-DD strictly as DD/MM/YYYY in LTR.
 */
export const DateText: React.FC<DateTextProps> = ({ isoDate, className = '' }) => {
  return (
    <span dir="ltr" className={`inline-block font-num whitespace-nowrap ${className}`}>
      {formatDateDisplay(isoDate)}
    </span>
  );
};

interface FintechCardProps {
  children: React.ReactNode;
  className?: string;
}

export const FintechCard: React.FC<FintechCardProps> = ({ children, className = '' }) => {
  return (
    <div
      className={`bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] rounded-2xl shadow-[0_1px_2px_rgba(16,24,20,0.04)] dark:shadow-none transition-colors duration-150 ${className}`}
    >
      {children}
    </div>
  );
};

interface EmptyStateProps {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon: Icon, title, subtitle, action }) => {
  return (
    <FintechCard className="py-12 px-5 text-center flex flex-col items-center justify-center gap-2.5">
      <div className="w-12 h-12 rounded-2xl bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
        <Icon className="w-5 h-5" />
      </div>
      <p className="text-sm font-bold text-[#131B18] dark:text-[#F1F5F3]">{title}</p>
      {subtitle ? (
        <p className="text-xs text-[#5C6863] dark:text-[#94A29C] max-w-xs leading-relaxed">
          {subtitle}
        </p>
      ) : null}
      {action ? <div className="pt-1">{action}</div> : null}
    </FintechCard>
  );
};

interface ModalShellProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export const ModalShell: React.FC<ModalShellProps> = ({
  open,
  title,
  subtitle,
  onClose,
  closeLabel,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl fintech-view-enter`}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-[#DCE2DE] dark:bg-[#2E3A36] mx-auto mb-3" />
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[#131B18] dark:text-[#F1F5F3] truncate">{title}</h3>
            {subtitle ? (
              <p className="text-xs text-[#5C6863] dark:text-[#94A29C] mt-0.5">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C6863] dark:text-[#94A29C] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
};
