import React from 'react';
import { X } from 'lucide-react';
import { formatDateDisplay, formatMoney } from '../utils/accounting';

/* ==========================================================================
   UI kit — "Qistas" design system (v4). Presentation only: no accounting logic.
   ========================================================================== */

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

// Callers may pass "block" to put a figure on its own line; honour it without display conflicts.
const isBlock = (c: string) => /(^|s)block(s|$)/.test(c);
const stripBlock = (c: string) => c.replace(/(^|s)block(?=s|$)/g, ' ').trim();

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

/** Monetary figure: ledger mono, strict LTR, never truncated. */
export const MoneyText: React.FC<MoneyTextProps> = ({
  amount,
  currency,
  className = '',
  currencyClassName = 'text-[0.6em] font-medium opacity-60 tracking-normal font-sans',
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
    <span dir="ltr" className={cx(isBlock(className) ? 'flex w-fit' : 'inline-flex', 'items-baseline gap-1 font-num whitespace-nowrap shrink-0', stripBlock(className))}>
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
  <span dir="ltr" className={cx(isBlock(className) ? 'block' : 'inline-block', 'font-num whitespace-nowrap', stripBlock(className))}>
    {formatDateDisplay(isoDate)}
  </span>
);

/** Ledger date stub: day number over month/year, framed by a hairline. */
export const DateTile: React.FC<{ isoDate: string; tone?: 'default' | 'brand' | 'bank'; className?: string }> = ({
  isoDate,
  tone = 'default',
  className = '',
}) => {
  const [y, m, d] = (isoDate || '').split('-');
  const tones = {
    default: 'border-line text-ink',
    brand: 'border-brand/40 text-brand-ink',
    bank: 'border-bank/40 text-bank-ink',
  } as const;
  return (
    <span
      dir="ltr"
      className={cx(
        'inline-flex flex-col items-center justify-center w-11 h-12 rounded-md border bg-surface shrink-0 font-num leading-none',
        tones[tone],
        className
      )}
    >
      <span className="text-[16px] font-semibold">{d || '—'}</span>
      <span className="text-[10px] font-medium text-muted mt-1">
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

/** Section heading: plain title, optional muted glyph, trailing action. */
export const SectionHeader: React.FC<{
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: IconType;
  action?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, icon: Icon, action, className = '' }) => (
  <div className={cx('flex items-start justify-between gap-3', className)}>
    <div className="flex items-start gap-2 min-w-0">
      {Icon ? <Icon className="w-[18px] h-[18px] mt-0.5 text-muted shrink-0" strokeWidth={1.8} /> : null}
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold text-ink leading-snug">{title}</h2>
        {subtitle ? <p className="text-[13px] text-muted mt-0.5 leading-relaxed">{subtitle}</p> : null}
      </div>
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </div>
);

/** Page heading used at the top of every screen. */
export const PageIntro: React.FC<{
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ eyebrow, title, description, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
    <div className="min-w-0">
      {eyebrow ? <div className="ph-eyebrow mb-1">{eyebrow}</div> : null}
      <h1 className="text-[22px] sm:text-[24px] font-semibold text-ink leading-tight">{title}</h1>
      {description ? <p className="text-[14px] text-muted mt-1.5 max-w-2xl leading-relaxed">{description}</p> : null}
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
  secondary: 'bg-surface text-ink border border-line-strong hover:border-ink/40 hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2',
  danger: 'bg-danger text-white dark:text-[#2A0B07] hover:opacity-90',
  night: 'bg-navy text-on-navy hover:bg-navy-hover',
  bank: 'bg-bank text-white dark:text-[#0E1638] hover:opacity-90',
  soft: 'bg-surface-2 text-ink hover:bg-surface-3',
};
const BTN_SIZE: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-[13px] gap-1.5 rounded-md',
  md: 'h-11 px-4 text-[14px] gap-2 rounded-lg',
  lg: 'h-12 px-5 text-[15px] gap-2 rounded-lg',
};

export const btnClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra = '') =>
  cx(
    'inline-flex items-center justify-center font-semibold whitespace-nowrap select-none transition-[background-color,border-color,opacity,transform] duration-150 active:translate-y-px disabled:opacity-50 disabled:active:translate-y-0',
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
    {Icon ? <Icon className={size === 'sm' ? 'w-4 h-4 shrink-0' : 'w-[18px] h-[18px] shrink-0'} strokeWidth={2} /> : null}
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
        'inline-flex items-center justify-center rounded-md transition-colors shrink-0',
        size === 'sm' ? 'w-10 h-10' : 'w-11 h-11',
        tones[tone],
        className
      )}
      {...rest}
    >
      <Icon className="w-[18px] h-[18px]" strokeWidth={1.8} />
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
    {hint ? <span className="text-[12px] text-muted">{hint}</span> : null}
  </div>
);

/** Numeric amount input: mono figures, currency tag. Value handling stays with the caller. */
export const AmountField = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { currency?: string; big?: boolean; wrapperClassName?: string }
>(({ currency, big, wrapperClassName = '', className = '', ...rest }, ref) => (
  <div dir="ltr" className={cx('ph-field flex items-center gap-2 ps-1.5 pe-3', big ? 'h-12' : 'h-11', wrapperClassName)}>
    {currency ? (
      <span className="h-[calc(100%-0.75rem)] px-1.5 rounded-[5px] bg-surface-2 text-[11px] font-semibold text-muted shrink-0 inline-flex items-center">
        {currency}
      </span>
    ) : null}
    <input
      ref={ref}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      dir="ltr"
      className={cx(
        'flex-1 min-w-0 bg-transparent outline-none font-num text-ink placeholder:text-faint text-end',
        big ? 'text-[19px] font-semibold' : 'text-[16px]',
        className
      )}
      {...rest}
    />
  </div>
));
AmountField.displayName = 'AmountField';

// --------------------------------------------------------------------------
// Tabs / badges
// --------------------------------------------------------------------------

/** Underlined tab strip (wraps on narrow screens, never scrolls sideways). */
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
    <div role="tablist" className={cx('flex flex-wrap gap-x-1 border-b border-line max-w-full', className)}>
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            onClick={() => onChange(o.value)}
            aria-pressed={active}
            aria-selected={active}
            className={cx(
              'relative -mb-px inline-flex items-center justify-center gap-1.5 whitespace-nowrap border-b-2 transition-colors',
              size === 'sm' ? 'h-10 px-2.5 text-[13px]' : 'h-11 px-3 text-[14px]',
              active ? 'border-brand text-ink font-semibold' : 'border-transparent text-muted hover:text-ink'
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
    neutral: 'border-line-strong text-ink-2',
    brand: 'border-brand/35 text-brand-ink bg-brand-soft',
    bank: 'border-bank/35 text-bank-ink bg-bank-soft',
    exp: 'border-exp/35 text-exp bg-exp-soft',
    warn: 'border-accent/40 text-[#8A4F22] dark:text-accent bg-accent-soft',
    danger: 'border-danger/35 text-danger bg-danger-soft',
    accent: 'border-accent/40 text-[#8A4F22] dark:text-accent bg-accent-soft',
  } as const;
  return (
    <span
      title={title}
      className={cx('inline-flex items-center gap-1 rounded border px-1.5 h-[22px] text-[12px] font-medium whitespace-nowrap', tones[tone], className)}
    >
      {children}
    </span>
  );
};

/** Square role marker (cash / bank / expense). */
export const Dot: React.FC<{ className?: string; color?: string }> = ({ className = '', color }) => (
  <span
    aria-hidden="true"
    className={cx('inline-block w-2 h-2 rounded-[2px] shrink-0', className)}
    style={color ? { backgroundColor: color } : undefined}
  />
);

// --------------------------------------------------------------------------
// Figures
// --------------------------------------------------------------------------

/** Figure block: ruled top edge in the money role colour, mono value. */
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
    ink: { value: 'text-ink', rule: 'border-t-ink' },
    brand: { value: 'text-brand', rule: 'border-t-brand' },
    bank: { value: 'text-bank', rule: 'border-t-bank' },
    exp: { value: 'text-exp', rule: 'border-t-exp' },
    danger: { value: 'text-danger', rule: 'border-t-danger' },
  } as const;
  return (
    <div className={cx('ph-card border-t-2 p-4', tones[tone].rule, className)}>
      <div className="flex items-center gap-1.5 text-[13px] text-muted leading-snug">
        {Icon ? <Icon className="w-4 h-4 shrink-0" strokeWidth={1.9} /> : null}
        <span>{label}</span>
      </div>
      <MoneyText
        amount={amount}
        currency={currency}
        className={cx('mt-2 font-semibold', emphasis ? 'text-[24px]' : 'text-[19px]', tones[tone].value)}
      />
      {hint ? <div className="text-[12px] text-muted mt-1 leading-snug">{hint}</div> : null}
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
  <div className={cx('flex items-end justify-between gap-2 py-2.5', className)}>
    <div className="min-w-0">
      <div className={cx('text-[14px] leading-snug', strong ? 'font-semibold text-ink' : 'text-ink-2')}>{label}</div>
      {sub ? <div className="text-[12px] text-muted mt-0.5 leading-snug">{sub}</div> : null}
    </div>
    <span className="ph-leader hidden sm:block" aria-hidden="true" />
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
    info: 'bg-surface-2 border-s-line-strong text-ink-2',
    warn: 'bg-accent-soft border-s-accent text-[#6B3D18] dark:text-[#F2C9A6]',
    danger: 'bg-danger-soft border-s-danger text-danger',
    success: 'bg-brand-soft border-s-brand text-brand-ink',
  } as const;
  return (
    <div
      role={role}
      className={cx(
        'rounded-md border-s-[3px] px-3 py-2.5 text-[14px] leading-relaxed flex flex-wrap items-start gap-x-2.5 gap-y-2',
        tones[tone],
        className
      )}
    >
      {Icon ? <Icon className="w-4 h-4 mt-1 shrink-0" strokeWidth={2} /> : null}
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
  <div className={cx('py-12 px-5 text-center flex flex-col items-center justify-center gap-2', !bare && 'ph-card border-dashed')}>
    <Icon className="w-8 h-8 text-faint" strokeWidth={1.4} />
    <p className="text-[15px] font-semibold text-ink mt-2">{title}</p>
    {subtitle ? <p className="text-[14px] text-muted max-w-xs leading-relaxed">{subtitle}</p> : null}
    {action ? <div className="pt-3">{action}</div> : null}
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

/** Bottom sheet on phones, side-anchored dialog on larger screens. */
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0F2426]/50 p-0 sm:p-6"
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
          'max-h-[92dvh] overflow-y-auto overscroll-contain bg-surface sm:border sm:border-line shadow-[var(--shadow-float)]',
          'rounded-t-2xl sm:rounded-xl pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-5 ph-sheet-enter'
        )}
      >
        <div className="sticky top-0 z-10 bg-surface border-b border-line px-4 sm:px-5 pt-2 sm:pt-3 pb-2.5">
          <div className="sm:hidden flex justify-center pb-2">
            <span className="ph-sheet-handle" />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[17px] font-semibold text-ink leading-snug">{title}</h3>
              {subtitle ? <p className="text-[13px] text-muted mt-0.5">{subtitle}</p> : null}
            </div>
            <IconButton icon={X} label={closeLabel} onClick={onClose} className="-me-2" />
          </div>
        </div>
        <div className="px-4 sm:px-5 pt-4">{children}</div>
      </div>
    </div>
  );
};
