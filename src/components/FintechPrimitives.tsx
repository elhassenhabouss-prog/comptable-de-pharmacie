import React from 'react';
import { X } from 'lucide-react';
import { formatDateDisplay, formatMoney } from '../utils/accounting';

/* ==========================================================================
   UI kit — "Meezan" design system (v3). Presentation only: no accounting logic.
   ========================================================================== */

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

// --------------------------------------------------------------------------
// Money & dates
// --------------------------------------------------------------------------

interface MoneyTextProps {
  amount: number;
  currency?: string;
  className?: string;
  currencyClassName?: string;
  sign?: '+' | '-' | 'auto' | 'none';
}

/** Monetary figure: strict LTR, tabular digits, never truncated. */
export const MoneyText: React.FC<MoneyTextProps> = ({
  amount,
  currency,
  className = '',
  currencyClassName = 'text-[0.62em] font-medium opacity-60 tracking-normal',
  sign = 'none',
}) => {
  const safe = Number.isFinite(amount) ? Math.trunc(amount) : 0;
  let prefix = '';
  let displayVal = safe;
  if (sign === '+' && safe > 0) prefix = '+';
  else if (sign === '-' && safe > 0) prefix = '−';
  else if (sign === 'auto' && safe > 0) prefix = '+';
  else if (safe < 0) {
    prefix = '−';
    displayVal = Math.abs(safe);
  }

  return (
    <span dir="ltr" className={cx('inline-flex items-baseline gap-1 font-num whitespace-nowrap shrink-0', className)}>
      <span>
        {prefix}
        {formatMoney(displayVal)}
      </span>
      {currency ? <span className={currencyClassName}>{currency}</span> : null}
    </span>
  );
};

/** Stored YYYY-MM-DD rendered as DD/MM/YYYY (LTR). */
export const DateText: React.FC<{ isoDate: string; className?: string }> = ({ isoDate, className = '' }) => (
  <span dir="ltr" className={cx('inline-block font-num whitespace-nowrap', className)}>
    {formatDateDisplay(isoDate)}
  </span>
);

/** Calendar tile: big day number + month/year — used in ledgers. */
export const DateTile: React.FC<{ isoDate: string; tone?: 'default' | 'brand' | 'bank'; className?: string }> = ({
  isoDate,
  tone = 'default',
  className = '',
}) => {
  const [y, m, d] = (isoDate || '').split('-');
  const tones = {
    default: 'bg-surface-2 text-ink',
    brand: 'bg-brand-soft text-brand-ink',
    bank: 'bg-bank-soft text-bank-ink',
  } as const;
  return (
    <span
      dir="ltr"
      className={cx(
        'inline-flex flex-col items-center justify-center w-11 h-11 rounded-xl shrink-0 font-num leading-none',
        tones[tone],
        className
      )}
    >
      <span className="text-[15px] font-semibold">{d || '—'}</span>
      <span className="text-[10px] font-medium opacity-70 mt-0.5">
        {m}/{(y || '').slice(2)}
      </span>
    </span>
  );
};

// --------------------------------------------------------------------------
// Surfaces
// --------------------------------------------------------------------------

export const FintechCard: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={cx('ph-card', className)}>{children}</div>
);

export const Card = FintechCard;

/** Section heading with optional trailing action. */
export const SectionHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: IconType;
  action?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, icon: Icon, action, className = '' }) => (
  <div className={cx('flex items-start justify-between gap-3', className)}>
    <div className="flex items-start gap-2.5 min-w-0">
      {Icon ? (
        <span className="w-8 h-8 rounded-lg bg-surface-2 text-ink-2 flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" strokeWidth={1.9} />
        </span>
      ) : null}
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold text-ink leading-snug">{title}</h2>
        {subtitle ? <p className="text-[12px] text-muted mt-0.5 leading-relaxed">{subtitle}</p> : null}
      </div>
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </div>
);

/** Page intro used at the top of every screen. */
export const PageIntro: React.FC<{
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ eyebrow, title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
    <div className="min-w-0">
      {eyebrow ? <div className="ph-eyebrow mb-1.5">{eyebrow}</div> : null}
      <h1 className="text-[20px] sm:text-[22px] font-semibold text-ink leading-tight">{title}</h1>
      {description ? <p className="text-[13px] text-muted mt-1.5 max-w-2xl leading-relaxed">{description}</p> : null}
    </div>
    {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
  </div>
);

// --------------------------------------------------------------------------
// Buttons
// --------------------------------------------------------------------------

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'night' | 'bank' | 'soft';
type ButtonSize = 'sm' | 'md' | 'lg';

const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2',
  danger: 'bg-danger text-white hover:opacity-90',
  night: 'bg-navy text-on-navy hover:bg-navy-hover',
  bank: 'bg-bank text-white dark:text-[#0B1A33] hover:opacity-90',
  soft: 'bg-surface-2 text-ink hover:bg-surface-3',
};
const BTN_SIZE: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-lg',
  md: 'h-11 px-4 text-[14px] gap-2 rounded-[10px]',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
};

export const btnClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra = '') =>
  cx(
    'inline-flex items-center justify-center font-semibold whitespace-nowrap select-none transition-[background-color,opacity,transform,box-shadow] duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100',
    BTN_VARIANT[variant],
    BTN_SIZE[size],
    extra
  );

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    icon?: IconType;
    block?: boolean;
  }
> = ({ variant = 'primary', size = 'md', icon: Icon, block, className = '', children, type = 'button', ...rest }) => (
  <button type={type} className={btnClass(variant, size, cx(block && 'w-full', className))} {...rest}>
    {Icon ? <Icon className={size === 'sm' ? 'w-3.5 h-3.5 shrink-0' : 'w-[18px] h-[18px] shrink-0'} strokeWidth={2} /> : null}
    {children}
  </button>
);

export const IconButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    icon: IconType;
    label: string;
    tone?: 'default' | 'danger' | 'brand';
    size?: 'sm' | 'md';
  }
> = ({ icon: Icon, label, tone = 'default', size = 'md', className = '', type = 'button', ...rest }) => {
  const tones = {
    default: 'text-muted hover:text-ink hover:bg-surface-2',
    danger: 'text-muted hover:text-danger hover:bg-danger-soft',
    brand: 'text-muted hover:text-brand hover:bg-brand-soft',
  } as const;
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex items-center justify-center rounded-lg transition-colors shrink-0',
        size === 'sm' ? 'w-9 h-9' : 'w-10 h-10',
        tones[tone],
        className
      )}
      {...rest}
    >
      <Icon className="w-[18px] h-[18px]" strokeWidth={1.9} />
    </button>
  );
};

// --------------------------------------------------------------------------
// Form fields
// --------------------------------------------------------------------------

export const fieldClass = (extra = '') => cx('ph-field h-11 px-3 text-[15px]', extra);

export const FieldLabel: React.FC<{ htmlFor?: string; children: React.ReactNode; hint?: React.ReactNode; className?: string }> = ({
  htmlFor,
  children,
  hint,
  className = '',
}) => (
  <div className={cx('flex items-center justify-between gap-2 mb-1.5', className)}>
    <label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-2">
      {children}
    </label>
    {hint ? <span className="text-[11px] text-muted">{hint}</span> : null}
  </div>
);

/** Large numeric amount input with a currency suffix. Value handling stays with the caller. */
export const AmountField = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { currency?: string; big?: boolean; wrapperClassName?: string }
>(({ currency, big, wrapperClassName = '', className = '', ...rest }, ref) => (
  <div className={cx('ph-field flex items-center gap-2 px-3', big ? 'h-12' : 'h-11', wrapperClassName)}>
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      dir="ltr"
      className={cx(
        'flex-1 min-w-0 bg-transparent outline-none font-num text-ink placeholder:text-faint',
        big ? 'text-[18px] font-semibold' : 'text-[15px] font-medium',
        className
      )}
      {...rest}
    />
    {currency ? <span className="text-[12px] font-medium text-muted shrink-0" dir="ltr">{currency}</span> : null}
  </div>
));
AmountField.displayName = 'AmountField';

// --------------------------------------------------------------------------
// Segmented control / chips / badges
// --------------------------------------------------------------------------

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className = '',
  size = 'md',
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: React.ReactNode; icon?: IconType }>;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div className={cx('inline-flex flex-wrap p-0.5 rounded-[10px] bg-surface-2 border border-line-soft gap-0.5 max-w-full', className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={active}
            className={cx(
              'grow inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-all',
              size === 'sm' ? 'h-8 px-3 text-[12px]' : 'h-9 px-3.5 text-[13px]',
              active ? 'bg-surface text-ink font-semibold shadow-[0_1px_2px_rgba(11,37,58,0.1)] dark:bg-surface-3' : 'text-muted hover:text-ink'
            )}
          >
            {Icon ? <Icon className="w-4 h-4" strokeWidth={2} /> : null}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export const Badge: React.FC<{
  tone?: 'neutral' | 'brand' | 'bank' | 'exp' | 'warn' | 'danger' | 'accent';
  children: React.ReactNode;
  className?: string;
  title?: string;
}> = ({ tone = 'neutral', children, className = '', title }) => {
  const tones = {
    neutral: 'bg-surface-2 text-ink-2',
    brand: 'bg-brand-soft text-brand-ink',
    bank: 'bg-bank-soft text-bank-ink',
    exp: 'bg-exp-soft text-exp',
    warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/12 dark:text-amber-300',
    danger: 'bg-danger-soft text-danger',
    accent: 'bg-accent-soft text-[#7A5714] dark:text-accent',
  } as const;
  return (
    <span
      title={title}
      className={cx('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap', tones[tone], className)}
    >
      {children}
    </span>
  );
};

/** Coloured dot used as a legend / role marker. */
export const Dot: React.FC<{ className?: string; color?: string }> = ({ className = '', color }) => (
  <span
    aria-hidden="true"
    className={cx('inline-block w-2 h-2 rounded-full shrink-0', className)}
    style={color ? { backgroundColor: color } : undefined}
  />
);

// --------------------------------------------------------------------------
// Stats
// --------------------------------------------------------------------------

export const StatTile: React.FC<{
  label: React.ReactNode;
  amount: number;
  currency?: string;
  tone?: 'ink' | 'brand' | 'bank' | 'exp' | 'danger';
  icon?: IconType;
  hint?: React.ReactNode;
  className?: string;
  emphasis?: boolean;
}> = ({ label, amount, currency, tone = 'ink', icon: Icon, hint, className = '', emphasis }) => {
  const tones = {
    ink: { value: 'text-ink', chip: 'bg-surface-2 text-ink-2' },
    brand: { value: 'text-brand', chip: 'bg-brand-soft text-brand' },
    bank: { value: 'text-bank', chip: 'bg-bank-soft text-bank' },
    exp: { value: 'text-exp', chip: 'bg-exp-soft text-exp' },
    danger: { value: 'text-danger', chip: 'bg-danger-soft text-danger' },
  } as const;
  return (
    <div className={cx('ph-card p-4', className)}>
      <div className="flex items-center gap-2">
        {Icon ? (
          <span className={cx('w-6 h-6 rounded-md flex items-center justify-center shrink-0', tones[tone].chip)}>
            <Icon className="w-3.5 h-3.5" strokeWidth={2.1} />
          </span>
        ) : null}
        <span className="text-[12px] font-medium text-muted leading-snug">{label}</span>
      </div>
      <MoneyText
        amount={amount}
        currency={currency}
        className={cx('mt-2 font-semibold', emphasis ? 'text-[22px]' : 'text-[18px]', tones[tone].value)}
      />
      {hint ? <div className="text-[11px] text-muted mt-1 leading-snug">{hint}</div> : null}
    </div>
  );
};

/** Label / value row for statements and receipts. */
export const LedgerRow: React.FC<{
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  strong?: boolean;
  className?: string;
}> = ({ label, value, sub, strong, className = '' }) => (
  <div className={cx('flex items-center justify-between gap-3 py-2.5', className)}>
    <div className="min-w-0">
      <div className={cx('text-[14px] leading-snug', strong ? 'font-semibold text-ink' : 'text-muted')}>{label}</div>
      {sub ? <div className="text-[11px] text-faint mt-0.5 leading-snug">{sub}</div> : null}
    </div>
    <div className="shrink-0">{value}</div>
  </div>
);

// --------------------------------------------------------------------------
// Notices & empty states
// --------------------------------------------------------------------------

export const Notice: React.FC<{
  tone?: 'info' | 'warn' | 'danger' | 'success';
  icon?: IconType;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  role?: string;
}> = ({ tone = 'info', icon: Icon, children, action, className = '', role }) => {
  const tones = {
    info: 'bg-surface-2 border-line text-ink-2',
    warn: 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/25 dark:text-amber-200',
    danger: 'bg-danger-soft border-danger/25 text-danger',
    success: 'bg-brand-soft border-brand/20 text-brand-ink',
  } as const;
  return (
    <div role={role} className={cx('rounded-xl border px-3 py-2.5 text-[13px] leading-relaxed flex flex-wrap items-start gap-x-2.5 gap-y-2', tones[tone], className)}>
      {Icon ? <Icon className="w-4 h-4 mt-0.5 shrink-0" strokeWidth={2} /> : null}
      <div className="flex-1 min-w-[min(100%,180px)]">{children}</div>
      {action ? <div className="shrink-0 self-center max-w-full ms-auto">{action}</div> : null}
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: IconType;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  bare?: boolean;
}> = ({ icon: Icon, title, subtitle, action, bare }) => (
  <div className={cx('py-12 px-5 text-center flex flex-col items-center justify-center gap-2.5', !bare && 'ph-card')}>
    <div className="relative w-12 h-12 rounded-xl bg-surface-2 text-muted flex items-center justify-center">
      <Icon className="w-6 h-6" strokeWidth={1.7} />
    </div>
    <p className="text-[14px] font-semibold text-ink mt-1">{title}</p>
    {subtitle ? <p className="text-[13px] text-muted max-w-xs leading-relaxed">{subtitle}</p> : null}
    {action ? <div className="pt-2">{action}</div> : null}
  </div>
);

// --------------------------------------------------------------------------
// Modal / bottom sheet
// --------------------------------------------------------------------------

interface ModalShellProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

/** Bottom sheet on phones, centred dialog on larger screens. */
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B253A]/45 backdrop-blur-[2px] p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cx(
          'w-full',
          maxWidthClass,
          'max-h-[92vh] overflow-y-auto bg-surface border border-line shadow-[var(--shadow-float)]',
          'rounded-t-[20px] sm:rounded-2xl px-4 sm:px-5 pt-3 sm:pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 ph-sheet-enter'
        )}
      >
        <div className="sm:hidden flex justify-center pb-3">
          <span className="ph-sheet-handle" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-1">
            <h3 className="text-[16px] font-semibold text-ink leading-snug">{title}</h3>
            {subtitle ? <p className="text-xs text-muted mt-1">{subtitle}</p> : null}
          </div>
          <IconButton icon={X} label={closeLabel} onClick={onClose} className="-me-2" />
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
};
