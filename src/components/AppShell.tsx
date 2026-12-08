import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarRange,
  Download,
  FileText,
  HardDriveDownload,
  Landmark,
  Languages,
  Menu,
  Moon,
  Plus,
  ScrollText,
  Settings2,
  ShieldAlert,
  Sun,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { t } from '../i18n/translations';
import { ActiveScreen, Lang, Theme } from '../types/accounting';
import { ModalShell, cx } from './FintechPrimitives';

interface AppShellProps {
  activeScreen: ActiveScreen;
  onNavigate: (screen: ActiveScreen) => void;
  lang: Lang;
  onToggleLang: () => void;
  theme: Theme;
  onToggleTheme: () => void;
  toast: { type: 'success' | 'error'; message: string } | null;
  onDismissToast: () => void;
  /** Banners shown above the content (backup reminder, low space, update available…). */
  notices?: React.ReactNode;
  /** null = unknown yet; false shows a discreet warning linking to backups. */
  storageProtected?: boolean | null;
  children: React.ReactNode;
}

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/** Event the quick-entry button sends to the daily workspace (focus the first amount). */
export const QUICK_ENTRY_EVENT = 'ph:quick-entry';

/**
 * Brand mark "Qistas": a capsule laid on the diagonal and split in two halves —
 * one solid, one drawn — the pharmacy and the balanced ledger in one figure.
 */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 36, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={cx('shrink-0', className)}>
    <rect width="48" height="48" rx="11" fill="#0B5C66" />
    <g transform="rotate(-45 24 24)">
      <path d="M24 16.5H16.5a7.5 7.5 0 0 0 0 15H24Z" fill="#FFFFFF" />
      <rect x="9" y="16.5" width="30" height="15" rx="7.5" fill="none" stroke="#FFFFFF" strokeWidth="2.6" />
    </g>
  </svg>
);

/** Kept for components that import the old name. */
export const PharmacyBrandLogo: React.FC<{ size?: number }> = ({ size = 32 }) => <BrandMark size={size} />;

interface NavItem {
  id: ActiveScreen;
  label: string;
  short: string;
  icon: IconType;
}

export const AppShell: React.FC<AppShellProps> = ({
  activeScreen,
  onNavigate,
  lang,
  onToggleLang,
  theme,
  onToggleTheme,
  toast,
  onDismissToast,
  notices,
  storageProtected = null,
  children,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const ar = lang === 'ar';

  const item = (id: ActiveScreen, labelKey: string, shortKey: string, icon: IconType): NavItem => ({
    id,
    label: t(lang, labelKey as never),
    short: t(lang, shortKey as never),
    icon,
  });

  const groups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: ar ? 'العمليات' : 'Opérations',
      items: [
        item('daily', 'dailyTitle', 'navDaily', ScrollText),
        item('daysLog', 'daysLogTitle', 'navDaysLogShort', CalendarRange),
        item('banking', 'bankingTitle', 'navBankingShort', Landmark),
      ],
    },
    {
      title: ar ? 'الحسابات' : 'Comptes',
      items: [item('employees', 'navEmployees', 'navEmployees', Users), item('partners', 'navPartners', 'navPartners', BookOpen)],
    },
    {
      title: ar ? 'التحليل' : 'Analyse',
      items: [item('analytics', 'analyticsTitle', 'navAnalytics', BarChart3), item('reports', 'navReports', 'navReports', FileText)],
    },
    {
      title: ar ? 'النظام' : 'Système',
      items: [
        item('pharmacySettings', 'navPharmacySettings', 'navPharmacySettings', Settings2),
        item('backup', 'navBackup', 'navBackup', HardDriveDownload),
      ],
    },
  ];
  const all = groups.flatMap((g) => g.items);
  const current = all.find((i) => i.id === activeScreen);
  const screenTitle = activeScreen === 'daily' ? t(lang, 'dailyTitle') : current?.label ?? '';

  const tabs = [all[0], all[1]];
  const tabsAfter = [all[2]];
  const inMore = !['daily', 'daysLog', 'banking'].includes(activeScreen);
  const moreLabel = ar ? 'المزيد' : 'Plus';
  const quickLabel = t(lang, 'quickEntryAction');
  const themeLabel = theme === 'dark' ? t(lang, 'toggleThemeLight') : t(lang, 'toggleThemeDark');

  const go = (screen: ActiveScreen) => {
    onNavigate(screen);
    setSheetOpen(false);
  };

  const quickEntry = () => {
    setSheetOpen(false);
    onNavigate('daily');
    // Let the daily screen mount first, then ask it to focus the first amount.
    window.setTimeout(() => window.dispatchEvent(new Event(QUICK_ENTRY_EVENT)), 60);
  };

  const installButton = (variant: 'side' | 'bar' | 'sheet') => {
    if (isInstalled) return null;
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className={cx(
            'inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap rounded-md transition-colors',
            variant === 'bar'
              ? 'h-9 px-2.5 text-[12px] border border-line-strong text-ink'
              : 'w-full h-10 px-3 text-[13px] border border-line-strong text-ink hover:bg-surface-2'
          )}
        >
          <Download className="w-4 h-4 shrink-0 text-brand" />
          <span>{t(lang, 'installApp')}</span>
        </button>
      );
    }
    if (isIOS && variant !== 'bar') {
      return (
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-md border border-line-strong text-[13px] font-semibold text-ink hover:bg-surface-2 transition-colors"
        >
          <Download className="w-4 h-4 shrink-0 text-brand" />
          <span>{t(lang, 'installIOS')}</span>
        </button>
      );
    }
    return null;
  };

  const sideLink = (n: NavItem) => {
    const active = activeScreen === n.id;
    const Icon = n.icon;
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => go(n.id)}
        aria-current={active ? 'page' : undefined}
        className={cx(
          'relative w-full h-9 flex items-center gap-2.5 ps-3 pe-2 rounded-md text-[14px] transition-colors',
          active ? 'bg-surface text-ink font-semibold border border-line' : 'text-ink-2 hover:bg-surface-2/80 border border-transparent'
        )}
      >
        {active && <span aria-hidden="true" className="absolute inset-y-2 start-0 w-[3px] rounded-e bg-brand" />}
        <Icon strokeWidth={active ? 2 : 1.7} className={cx('w-[17px] h-[17px] shrink-0', active ? 'text-brand' : 'text-muted')} />
        <span className="truncate">{n.label}</span>
      </button>
    );
  };

  const prefsRow = (
    <div className="grid grid-cols-2 gap-1.5">
      <button
        type="button"
        onClick={onToggleLang}
        className="h-9 rounded-md border border-line bg-surface flex items-center justify-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-ink"
        title={t(lang, 'toggleLanguage')}
      >
        <Languages className="w-4 h-4 text-muted" />
        <span>{ar ? 'Français' : 'العربية'}</span>
      </button>
      <button
        type="button"
        onClick={onToggleTheme}
        className="h-9 rounded-md border border-line bg-surface flex items-center justify-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-ink"
        title={themeLabel}
        aria-label={themeLabel}
      >
        {theme === 'dark' ? <Sun className="w-4 h-4 text-muted" /> : <Moon className="w-4 h-4 text-muted" />}
        <span>{theme === 'dark' ? (ar ? 'فاتح' : 'Clair') : ar ? 'داكن' : 'Sombre'}</span>
      </button>
    </div>
  );

  const storageWarn =
    storageProtected === false ? (
      <button
        type="button"
        onClick={() => go('backup')}
        className="inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-[12px] font-medium text-exp bg-exp-soft"
        title={t(lang, 'storageTitle')}
        aria-label={t(lang, 'storageTitle')}
      >
        <ShieldAlert className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">{t(lang, 'storageTitle')}</span>
      </button>
    ) : null;

  const offlineChip = !isOnline ? (
    <span className="inline-flex items-center gap-1.5 h-8 px-2 rounded-md text-[12px] font-medium text-exp bg-exp-soft">
      <WifiOff className="w-3.5 h-3.5" />
      <span className="hidden sm:inline">{ar ? 'دون إنترنت' : 'Hors ligne'}</span>
    </span>
  ) : null;

  const bottomTab = (n: NavItem) => {
    const active = activeScreen === n.id;
    const Icon = n.icon;
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => go(n.id)}
        aria-current={active ? 'page' : undefined}
        className={cx('h-full min-w-0 flex flex-col items-center justify-center gap-1', active ? 'text-ink' : 'text-muted')}
      >
        <span className={cx('h-7 w-12 rounded-md flex items-center justify-center transition-colors', active && 'bg-brand-soft')}>
          <Icon strokeWidth={active ? 2.1 : 1.7} className={cx('w-5 h-5', active && 'text-brand')} />
        </span>
        <span className={cx('max-w-full px-1 truncate text-[11px] leading-none', active ? 'font-semibold' : 'font-medium')}>{n.short}</span>
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-canvas text-ink overflow-x-hidden">
      {/* ===== Desktop sidebar ===== */}
      <aside className="hidden lg:flex w-[244px] shrink-0 sticky top-0 h-screen flex-col border-e border-line bg-canvas">
        <div className="px-4 h-16 flex items-center gap-2.5">
          <BrandMark size={30} />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-ink leading-tight truncate">{t(lang, 'appName')}</div>
            <div className="text-[11px] text-muted truncate" dir="ltr">
              Comptable de Pharmacie
            </div>
          </div>
        </div>

        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={quickEntry}
            className="w-full h-10 rounded-md bg-brand text-on-brand hover:bg-brand-hover text-[14px] font-semibold flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" strokeWidth={2.4} />
            {quickLabel}
          </button>
        </div>

        <nav aria-label={ar ? 'الأقسام' : 'Sections'} className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="ph-eyebrow px-3 pb-1.5">{g.title}</div>
              <div className="space-y-0.5">{g.items.map(sideLink)}</div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-line space-y-2">
          {prefsRow}
          <div className="empty:hidden">{installButton('side')}</div>
        </div>
      </aside>

      {/* ===== Main column ===== */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-canvas/95 backdrop-blur-md border-b border-line lg:border-transparent">
          <div className="h-14 lg:h-16 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="lg:hidden">
                <BrandMark size={28} />
              </span>
              <div className="min-w-0">
                <div className="lg:hidden text-[11px] text-muted leading-tight truncate">{t(lang, 'appName')}</div>
                <h1 className="text-[16px] lg:text-[15px] lg:text-muted font-semibold lg:font-medium text-ink truncate leading-tight">
                  {screenTitle}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {offlineChip}
              {storageWarn}
              <div className="lg:hidden">{installButton('bar')}</div>
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3">
            <div className="rounded-md border-s-[3px] border-s-accent bg-accent-soft px-3 py-2 text-[13px] text-[#6B3D18] dark:text-[#F2C9A6] flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'offlineBanner')}</span>
            </div>
          </div>
        )}

        {notices && <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3 space-y-2 empty:hidden">{notices}</div>}

        {toast && (
          <div className="fixed z-[60] inset-x-0 top-3 sm:top-5 px-4 flex justify-center pointer-events-none">
            <div
              role={toast.type === 'error' ? 'alert' : 'status'}
              aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
              className="pointer-events-auto w-full max-w-md rounded-lg bg-[#0F2426] text-white shadow-[var(--shadow-float)] ps-3.5 pe-1 py-1 flex items-center justify-between gap-3 ph-sheet-enter dark:border dark:border-line-strong"
            >
              <span className="flex items-center gap-2.5 text-[14px] py-1.5">
                <span aria-hidden="true" className={cx('w-2 h-2 rounded-[2px] shrink-0', toast.type === 'success' ? 'bg-[#5FC0C8]' : 'bg-[#F08A7D]')} />
                {toast.message}
              </span>
              <button
                type="button"
                onClick={onDismissToast}
                className="w-9 h-9 flex items-center justify-center rounded-md hover:bg-white/10 shrink-0"
                aria-label={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 lg:pt-2 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-12 ph-enter">
          {children}
        </main>
      </div>

      {/* ===== Mobile bottom bar: 2 tabs · quick entry · 1 tab · more ===== */}
      <nav
        aria-label={ar ? 'التنقل الرئيسي' : 'Navigation principale'}
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-surface border-t border-line pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto max-w-lg h-16 grid grid-cols-5 items-center">
          {tabs.map(bottomTab)}
          <div className="h-full flex items-center justify-center">
            <button
              type="button"
              onClick={quickEntry}
              aria-label={quickLabel}
              title={quickLabel}
              className="w-12 h-12 rounded-xl bg-brand text-on-brand flex items-center justify-center active:translate-y-px transition-transform"
            >
              <Plus className="w-6 h-6" strokeWidth={2.3} />
            </button>
          </div>
          {tabsAfter.map(bottomTab)}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-label={t(lang, 'menu')}
            aria-expanded={sheetOpen}
            className={cx('h-full min-w-0 flex flex-col items-center justify-center gap-1', inMore ? 'text-ink' : 'text-muted')}
          >
            <span className={cx('h-7 w-12 rounded-md flex items-center justify-center', inMore && 'bg-brand-soft')}>
              <Menu strokeWidth={inMore ? 2.1 : 1.7} className={cx('w-5 h-5', inMore && 'text-brand')} />
            </span>
            <span className={cx('max-w-full px-1 truncate text-[11px] leading-none', inMore ? 'font-semibold' : 'font-medium')}>
              {moreLabel}
            </span>
          </button>
        </div>
      </nav>

      {/* ===== Mobile sections sheet ===== */}
      <ModalShell open={sheetOpen} title={ar ? 'كل الأقسام' : 'Toutes les sections'} onClose={() => setSheetOpen(false)} closeLabel={t(lang, 'close')}>
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="ph-eyebrow mb-1.5">{g.title}</div>
              <div className="rounded-lg border border-line divide-y divide-line-soft overflow-hidden">
                {g.items.map((n) => {
                  const Icon = n.icon;
                  const active = activeScreen === n.id;
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => go(n.id)}
                      aria-current={active ? 'page' : undefined}
                      className={cx(
                        'relative w-full h-12 px-3.5 flex items-center gap-3 text-start text-[14px] transition-colors',
                        active ? 'bg-brand-soft font-semibold text-ink' : 'font-medium text-ink hover:bg-surface-2'
                      )}
                    >
                      {active && <span aria-hidden="true" className="absolute inset-y-2.5 start-0 w-[3px] rounded-e bg-brand" />}
                      <Icon strokeWidth={1.8} className={cx('w-[18px] h-[18px] shrink-0', active ? 'text-brand' : 'text-muted')} />
                      <span className="truncate">{n.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div>
            <div className="ph-eyebrow mb-1.5">{ar ? 'التفضيلات' : 'Préférences'}</div>
            {prefsRow}
          </div>
          <div className="empty:hidden">{installButton('sheet')}</div>
        </div>
      </ModalShell>

      <ModalShell open={showIOSGuide} title={t(lang, 'installIOS')} onClose={() => setShowIOSGuide(false)} closeLabel={t(lang, 'close')} maxWidthClass="max-w-sm">
        <p className="text-[14px] text-muted leading-relaxed whitespace-pre-line">
          {ar
            ? '1. اضغط على زر المشاركة (Share) في شريط المتصفح Safari.\n2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
            : "1. Appuyez sur le bouton Partager dans Safari.\n2. Sélectionnez « Sur l'écran d'accueil »."}
        </p>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="mt-4 w-full h-11 rounded-lg bg-navy text-on-navy text-[14px] font-semibold"
        >
          {t(lang, 'close')}
        </button>
      </ModalShell>
    </div>
  );
};
