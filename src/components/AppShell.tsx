import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CreditCard,
  Download,
  FileText,
  Globe,
  HardDriveDownload,
  House,
  LayoutGrid,
  Moon,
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
import { ModalShell } from './FintechPrimitives';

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
  /** null = unknown yet; false shows a discreet warning icon linking to backups. */
  storageProtected?: boolean | null;
  children: React.ReactNode;
}

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/** Brand mark: a pharmacy cross whose lower arm becomes rising ledger bars. */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 36, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={`shrink-0 ${className}`}>
    <rect width="48" height="48" rx="14" fill="#16181B" />
    <rect x="19" y="9" width="10" height="30" rx="3" fill="#F3F0E9" />
    <rect x="9" y="19" width="30" height="10" rx="3" fill="#F3F0E9" />
    <rect x="19" y="29" width="10" height="10" rx="3" fill="#3CC48E" />
    <rect x="31" y="31" width="4" height="8" rx="1.5" fill="#F2BE5F" />
    <rect x="36" y="27" width="4" height="12" rx="1.5" fill="#F2BE5F" opacity="0.85" />
  </svg>
);

/** Kept for components that import the old name. */
export const PharmacyBrandLogo: React.FC<{ size?: number }> = ({ size = 32 }) => <BrandMark size={size} />;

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

  const primary: Array<{ id: ActiveScreen; short: string; full: string; icon: IconType }> = [
    { id: 'daily', short: t(lang, 'navDaily'), full: t(lang, 'dailyTitle'), icon: House },
    { id: 'daysLog', short: t(lang, 'navDaysLogShort'), full: t(lang, 'daysLogTitle'), icon: CalendarDays },
    { id: 'banking', short: t(lang, 'navBankingShort'), full: t(lang, 'bankingTitle'), icon: CreditCard },
    { id: 'analytics', short: t(lang, 'navAnalytics'), full: t(lang, 'analyticsTitle'), icon: BarChart3 },
  ];

  const secondary: Array<{ id: ActiveScreen; label: string; icon: IconType }> = [
    { id: 'employees', label: t(lang, 'navEmployees'), icon: Users },
    { id: 'partners', label: t(lang, 'navPartners'), icon: BookOpen },
    { id: 'reports', label: t(lang, 'navReports'), icon: FileText },
    { id: 'pharmacySettings', label: t(lang, 'navPharmacySettings'), icon: Settings2 },
    { id: 'backup', label: t(lang, 'navBackup'), icon: HardDriveDownload },
  ];

  const screenTitle: Record<ActiveScreen, string> = {
    daily: t(lang, 'dailyTitle'),
    daysLog: t(lang, 'daysLogTitle'),
    banking: t(lang, 'bankingTitle'),
    analytics: t(lang, 'analyticsTitle'),
    employees: t(lang, 'employeesTitle'),
    partners: t(lang, 'partnersTitle'),
    reports: t(lang, 'reportsTitle'),
    pharmacySettings: t(lang, 'pharmacySettingsTitle'),
    backup: t(lang, 'backupTitle'),
  };

  const groupOps = lang === 'ar' ? 'العمليات اليومية' : 'Opérations';
  const groupMgmt = lang === 'ar' ? 'الإدارة والتقارير' : 'Gestion & rapports';
  const moreLabel = lang === 'ar' ? 'المزيد' : 'Plus';
  const allSections = lang === 'ar' ? 'كل الأقسام' : 'Toutes les sections';
  const inSecondary = secondary.some((s) => s.id === activeScreen);

  const go = (screen: ActiveScreen) => {
    onNavigate(screen);
    setSheetOpen(false);
  };

  const themeLabel = theme === 'dark' ? t(lang, 'toggleThemeLight') : t(lang, 'toggleThemeDark');

  const installButton = (variant: 'rail' | 'bar' | 'sheet') => {
    if (isInstalled) return null;
    if (isInstallable) {
      const cls =
        variant === 'bar'
          ? 'h-9 px-3 rounded-xl text-xs bg-night text-white'
          : 'w-full h-11 px-3.5 rounded-[14px] text-[13px] bg-night text-white';
      return (
        <button
          type="button"
          onClick={() => void install()}
          className={`inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap active:scale-[0.98] transition-transform ${cls}`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{t(lang, 'installApp')}</span>
        </button>
      );
    }
    if (isIOS && variant !== 'bar') {
      return (
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-[14px] border border-line-strong text-[13px] font-semibold text-ink hover:bg-surface-2 transition-colors"
        >
          <Download className="w-4 h-4 shrink-0 text-brand" />
          <span>{t(lang, 'installIOS')}</span>
        </button>
      );
    }
    return null;
  };

  const railItem = (id: ActiveScreen, label: string, Icon: IconType) => {
    const active = activeScreen === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => go(id)}
        aria-current={active ? 'page' : undefined}
        className={`group w-full h-11 flex items-center gap-3 px-3 rounded-[14px] text-[13.5px] font-medium transition-colors ${
          active ? 'bg-night text-white shadow-[0_8px_20px_-12px_rgba(22,24,27,0.6)]' : 'text-ink-2 hover:bg-surface-3/70'
        }`}
      >
        <Icon
          strokeWidth={active ? 2.1 : 1.8}
          className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-emerald-400' : 'text-muted group-hover:text-ink'}`}
        />
        <span className="truncate">{label}</span>
      </button>
    );
  };

  const statusIcons = (
    <>
      {storageProtected === false && (
        <button
          type="button"
          onClick={() => onNavigate('backup')}
          className="w-10 h-10 flex items-center justify-center rounded-xl text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10"
          aria-label={t(lang, 'storageTitle')}
          title={t(lang, 'storageTitle')}
        >
          <ShieldAlert className="w-[18px] h-[18px]" />
        </button>
      )}
      {!isOnline && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-500/10 px-2.5 h-8 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          <WifiOff className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{lang === 'ar' ? 'دون إنترنت' : 'Hors ligne'}</span>
        </span>
      )}
    </>
  );

  return (
    <div className="min-h-screen flex bg-canvas text-ink overflow-x-hidden">
      {/* ===== Desktop rail ===== */}
      <aside className="hidden lg:flex w-[268px] shrink-0 sticky top-0 h-screen flex-col border-e border-line bg-surface-2/60 dark:bg-surface/40">
        <div className="px-5 pt-6 pb-5 flex items-center gap-3">
          <BrandMark size={42} />
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-ink leading-tight truncate">محاسب الصيدلية</div>
            <div className="text-[11px] text-muted mt-0.5 truncate" dir="ltr">
              Comptable de Pharmacie
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3.5 pb-4 space-y-6">
          <div>
            <div className="ph-eyebrow px-3 pb-2">{groupOps}</div>
            <div className="space-y-1">{primary.map((p) => railItem(p.id, p.full, p.icon))}</div>
          </div>
          <div>
            <div className="ph-eyebrow px-3 pb-2">{groupMgmt}</div>
            <div className="space-y-1">{secondary.map((s) => railItem(s.id, s.label, s.icon))}</div>
          </div>
        </nav>

        <div className="p-3.5 border-t border-line space-y-1">
          <button
            type="button"
            onClick={onToggleLang}
            className="w-full h-10 flex items-center gap-3 px-3 rounded-xl text-[13px] font-medium text-ink-2 hover:bg-surface-3/70 transition-colors"
          >
            <Globe className="w-[17px] h-[17px] text-muted shrink-0" />
            <span className="truncate">{t(lang, 'toggleLanguage')}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full h-10 flex items-center gap-3 px-3 rounded-xl text-[13px] font-medium text-ink-2 hover:bg-surface-3/70 transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="w-[17px] h-[17px] text-accent shrink-0" />
            ) : (
              <Moon className="w-[17px] h-[17px] text-muted shrink-0" />
            )}
            <span className="truncate">{themeLabel}</span>
          </button>
          <div className="pt-1.5 empty:hidden">{installButton('rail')}</div>
        </div>
      </aside>

      {/* ===== Main column ===== */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-canvas/80 backdrop-blur-xl border-b border-line/60 lg:border-transparent">
          <div className="h-[60px] lg:h-[72px] max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="lg:hidden">
                <BrandMark size={34} />
              </span>
              <div className="min-w-0">
                <div className="lg:hidden text-[10.5px] font-medium text-muted leading-none mb-1 truncate">محاسب الصيدلية</div>
                <h1 className="text-[17px] lg:text-[24px] font-semibold tracking-tight text-ink truncate leading-none">
                  {screenTitle[activeScreen]}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {statusIcons}
              <div className="lg:hidden">{installButton('bar')}</div>
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 pt-3">
            <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 px-3.5 py-2 text-[12px] font-medium text-amber-900 dark:text-amber-200 flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'offlineBanner')}</span>
            </div>
          </div>
        )}

        {notices && (
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-10 pt-3 space-y-2 empty:hidden">{notices}</div>
        )}

        {toast && (
          <div className="fixed z-[60] inset-x-0 top-3 sm:top-5 px-4 flex justify-center pointer-events-none">
            <div
              role={toast.type === 'error' ? 'alert' : 'status'}
              aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
              className="pointer-events-auto w-full max-w-md rounded-2xl bg-night text-white shadow-[var(--shadow-float)] ps-4 pe-1.5 py-1.5 flex items-center justify-between gap-3 ph-sheet-enter"
            >
              <span className="flex items-center gap-2.5 text-[13px] font-medium py-1.5">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${toast.type === 'success' ? 'bg-emerald-400' : 'bg-[#FF8A7E]'}`}
                />
                {toast.message}
              </span>
              <button
                type="button"
                onClick={onDismissToast}
                className="w-9 h-9 flex items-center justify-center rounded-xl hover:bg-white/10 shrink-0"
                aria-label={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 lg:pt-2 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 ph-enter">
          {children}
        </main>
      </div>

      {/* ===== Mobile tab bar ===== */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Navigation principale'}
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(0.6rem+env(safe-area-inset-bottom))] pointer-events-none"
      >
        <div className="pointer-events-auto mx-auto max-w-md h-[66px] rounded-[22px] bg-surface/92 dark:bg-surface-2/92 backdrop-blur-xl border border-line shadow-[var(--shadow-float)] grid grid-cols-5 items-center px-1.5">
          {primary.map((tab) => {
            const Icon = tab.icon;
            const active = activeScreen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => go(tab.id)}
                aria-current={active ? 'page' : undefined}
                className="h-full flex flex-col items-center justify-center gap-1"
              >
                <span
                  className={`h-8 w-12 rounded-full flex items-center justify-center transition-colors ${
                    active ? 'bg-night text-emerald-400' : 'text-muted'
                  }`}
                >
                  <Icon strokeWidth={active ? 2.2 : 1.8} className="w-[19px] h-[19px]" />
                </span>
                <span className={`text-[10.5px] leading-none whitespace-nowrap ${active ? 'text-ink font-semibold' : 'text-muted font-medium'}`}>
                  {tab.short}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-label={t(lang, 'menu')}
            aria-expanded={sheetOpen}
            className="h-full flex flex-col items-center justify-center gap-1"
          >
            <span
              className={`h-8 w-12 rounded-full flex items-center justify-center transition-colors ${
                inSecondary ? 'bg-night text-emerald-400' : 'text-muted'
              }`}
            >
              <LayoutGrid strokeWidth={inSecondary ? 2.2 : 1.8} className="w-[19px] h-[19px]" />
            </span>
            <span className={`text-[10.5px] leading-none ${inSecondary ? 'text-ink font-semibold' : 'text-muted font-medium'}`}>
              {moreLabel}
            </span>
          </button>
        </div>
      </nav>

      {/* ===== Mobile "all sections" sheet ===== */}
      <ModalShell open={sheetOpen} title={allSections} onClose={() => setSheetOpen(false)} closeLabel={t(lang, 'close')}>
        <div className="space-y-5">
          <div>
            <div className="ph-eyebrow mb-2">{groupMgmt}</div>
            <div className="grid grid-cols-3 gap-2">
              {secondary.map((s) => {
                const Icon = s.icon;
                const active = activeScreen === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => go(s.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`min-h-[92px] rounded-2xl p-3 flex flex-col items-start justify-between gap-2 text-start border transition-colors ${
                      active ? 'bg-night text-white border-transparent' : 'bg-surface-2 border-line-soft text-ink hover:bg-surface-3'
                    }`}
                  >
                    <Icon strokeWidth={1.9} className={`w-5 h-5 ${active ? 'text-emerald-400' : 'text-ink-2'}`} />
                    <span className="text-[12.5px] font-semibold leading-snug">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="ph-eyebrow mb-2">{groupOps}</div>
            <div className="grid grid-cols-2 gap-2">
              {primary.map((p) => {
                const Icon = p.icon;
                const active = activeScreen === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => go(p.id)}
                    className={`h-12 rounded-2xl px-3 flex items-center gap-2.5 text-[13px] font-medium border transition-colors ${
                      active ? 'bg-night text-white border-transparent' : 'bg-surface border-line text-ink hover:bg-surface-2'
                    }`}
                  >
                    <Icon strokeWidth={1.9} className={`w-[18px] h-[18px] ${active ? 'text-emerald-400' : 'text-muted'}`} />
                    <span className="truncate">{p.full}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onToggleLang}
              className="h-12 rounded-2xl px-3 flex items-center justify-center gap-2 bg-surface-2 text-[13px] font-semibold text-ink"
            >
              <Globe className="w-[18px] h-[18px] text-muted" />
              <span className="truncate">{t(lang, 'toggleLanguage')}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="h-12 rounded-2xl px-3 flex items-center justify-center gap-2 bg-surface-2 text-[13px] font-semibold text-ink"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px] text-accent" /> : <Moon className="w-[18px] h-[18px] text-muted" />}
              <span className="truncate">{themeLabel}</span>
            </button>
          </div>
          <div className="empty:hidden">{installButton('sheet')}</div>
        </div>
      </ModalShell>

      <ModalShell
        open={showIOSGuide}
        title={t(lang, 'installIOS')}
        onClose={() => setShowIOSGuide(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-sm"
      >
        <p className="text-sm text-muted leading-relaxed whitespace-pre-line">
          {lang === 'ar'
            ? '1. اضغط على زر المشاركة (Share) في شريط المتصفح Safari.\n2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
            : "1. Appuyez sur le bouton Partager dans Safari.\n2. Sélectionnez « Sur l'écran d'accueil »."}
        </p>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="mt-4 w-full h-12 rounded-2xl bg-night text-white text-sm font-semibold active:scale-[0.98] transition-transform"
        >
          {t(lang, 'close')}
        </button>
      </ModalShell>
    </div>
  );
};
