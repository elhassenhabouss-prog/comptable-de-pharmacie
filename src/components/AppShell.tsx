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

/**
 * Brand mark: the pharmacy cross whose horizontal arm is drawn as an equals
 * sign — the balanced ledger (الميزان). Navy tile, white cross, emerald "=".
 */
export const BrandMark: React.FC<{ size?: number; className?: string }> = ({ size = 36, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={`shrink-0 ${className}`}>
    <rect width="48" height="48" rx="12" fill="#0B253A" />
    <rect x="19.5" y="9" width="9" height="30" rx="2.5" fill="#FFFFFF" />
    <rect x="9" y="17.5" width="30" height="5.5" rx="2" fill="#0D9673" />
    <rect x="9" y="25" width="30" height="5.5" rx="2" fill="#0D9673" />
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
          ? 'h-8 px-2.5 rounded-lg text-[12px] bg-navy text-on-navy'
          : 'w-full h-10 px-3 rounded-lg text-[13px] bg-navy text-on-navy';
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
          className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong text-[13px] font-semibold text-ink hover:bg-surface-2 transition-colors"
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
        className={`group w-full h-10 flex items-center gap-3 px-3 rounded-lg text-[14px] transition-colors ${
          active ? 'bg-navy-soft text-ink font-semibold' : 'text-ink-2 font-medium hover:bg-surface-2'
        }`}
      >
        <Icon
          strokeWidth={active ? 2.1 : 1.8}
          className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-brand' : 'text-muted group-hover:text-ink'}`}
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
          className="w-9 h-9 flex items-center justify-center rounded-lg text-exp hover:bg-exp-soft"
          aria-label={t(lang, 'storageTitle')}
          title={t(lang, 'storageTitle')}
        >
          <ShieldAlert className="w-[18px] h-[18px]" />
        </button>
      )}
      {!isOnline && (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-exp-soft px-2 h-7 text-[12px] font-medium text-exp">
          <WifiOff className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{lang === 'ar' ? 'دون إنترنت' : 'Hors ligne'}</span>
        </span>
      )}
    </>
  );

  return (
    <div className="min-h-screen flex bg-canvas text-ink overflow-x-hidden">
      {/* ===== Desktop rail ===== */}
      <aside className="hidden lg:flex w-[248px] shrink-0 sticky top-0 h-screen flex-col border-e border-line bg-surface">
        <div className="px-4 h-16 flex items-center gap-2.5 border-b border-line-soft">
          <BrandMark size={32} />
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-ink leading-tight truncate">{t(lang, 'appName')}</div>
            <div className="text-[11px] text-muted truncate" dir="ltr">
              Comptable de Pharmacie
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div>
            <div className="ph-eyebrow px-3 pb-1.5">{groupOps}</div>
            <div className="space-y-0.5">{primary.map((p) => railItem(p.id, p.full, p.icon))}</div>
          </div>
          <div>
            <div className="ph-eyebrow px-3 pb-1.5">{groupMgmt}</div>
            <div className="space-y-0.5">{secondary.map((s) => railItem(s.id, s.label, s.icon))}</div>
          </div>
        </nav>

        <div className="p-3 border-t border-line-soft space-y-0.5">
          <button
            type="button"
            onClick={onToggleLang}
            className="w-full h-10 flex items-center gap-3 px-3 rounded-lg text-[13px] font-medium text-ink-2 hover:bg-surface-2 transition-colors"
          >
            <Globe className="w-[17px] h-[17px] text-muted shrink-0" />
            <span className="truncate">{t(lang, 'toggleLanguage')}</span>
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className="w-full h-10 flex items-center gap-3 px-3 rounded-lg text-[13px] font-medium text-ink-2 hover:bg-surface-2 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-[17px] h-[17px] text-muted shrink-0" /> : <Moon className="w-[17px] h-[17px] text-muted shrink-0" />}
            <span className="truncate">{themeLabel}</span>
          </button>
          <div className="pt-2 empty:hidden">{installButton('rail')}</div>
        </div>
      </aside>

      {/* ===== Main column ===== */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-surface/95 dark:bg-surface/90 backdrop-blur-md border-b border-line">
          <div className="h-14 lg:h-16 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="lg:hidden">
                <BrandMark size={30} />
              </span>
              <div className="min-w-0">
                <div className="lg:hidden text-[11px] text-muted leading-tight truncate">{t(lang, 'appName')}</div>
                <h1 className="text-[16px] lg:text-[18px] font-semibold text-ink truncate leading-tight">{screenTitle[activeScreen]}</h1>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {statusIcons}
              <div className="lg:hidden">{installButton('bar')}</div>
            </div>
          </div>
        </header>

        {!isOnline && (
          <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3">
            <div className="rounded-xl bg-exp-soft px-3 py-2 text-[13px] text-exp flex items-center gap-2">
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
              className="pointer-events-auto w-full max-w-md rounded-xl bg-[#0B253A] text-white shadow-[var(--shadow-float)] ps-3.5 pe-1 py-1 flex items-center justify-between gap-3 ph-sheet-enter"
            >
              <span className="flex items-center gap-2.5 text-[14px] py-1.5">
                <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${toast.type === 'success' ? 'bg-[#2BC59B]' : 'bg-[#F67D7D]'}`} />
                {toast.message}
              </span>
              <button
                type="button"
                onClick={onDismissToast}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-white/10 shrink-0"
                aria-label={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 lg:pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-12 ph-enter">
          {children}
        </main>
      </div>

      {/* ===== Mobile tab bar: docked, compact, safe-area aware ===== */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Navigation principale'}
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-surface/97 dark:bg-surface/95 backdrop-blur-md border-t border-line pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto max-w-lg h-14 grid grid-cols-5">
          {primary.map((tab) => {
            const Icon = tab.icon;
            const active = activeScreen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => go(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative h-full min-w-0 flex flex-col items-center justify-center gap-1 ${active ? 'text-ink' : 'text-muted'}`}
              >
                {active && <span aria-hidden="true" className="absolute top-0 inset-x-4 h-[2px] rounded-b bg-brand" />}
                <Icon strokeWidth={active ? 2.2 : 1.8} className={`w-5 h-5 ${active ? 'text-brand' : ''}`} />
                <span className={`max-w-full px-1 truncate text-[11px] leading-none ${active ? 'font-semibold' : 'font-medium'}`}>{tab.short}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            aria-label={t(lang, 'menu')}
            aria-expanded={sheetOpen}
            className={`relative h-full min-w-0 flex flex-col items-center justify-center gap-1 ${inSecondary ? 'text-ink' : 'text-muted'}`}
          >
            {inSecondary && <span aria-hidden="true" className="absolute top-0 inset-x-4 h-[2px] rounded-b bg-brand" />}
            <LayoutGrid strokeWidth={inSecondary ? 2.2 : 1.8} className={`w-5 h-5 ${inSecondary ? 'text-brand' : ''}`} />
            <span className={`max-w-full px-1 truncate text-[11px] leading-none ${inSecondary ? 'font-semibold' : 'font-medium'}`}>{moreLabel}</span>
          </button>
        </div>
      </nav>

      {/* ===== Mobile "all sections" sheet ===== */}
      <ModalShell open={sheetOpen} title={allSections} onClose={() => setSheetOpen(false)} closeLabel={t(lang, 'close')}>
        <div className="space-y-5">
          <div>
            <div className="ph-eyebrow mb-2">{groupMgmt}</div>
            <div className="rounded-xl border border-line divide-y divide-line-soft overflow-hidden">
              {secondary.map((s) => {
                const Icon = s.icon;
                const active = activeScreen === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => go(s.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full h-12 px-3.5 flex items-center gap-3 text-start text-[14px] transition-colors ${
                      active ? 'bg-navy-soft font-semibold text-ink' : 'font-medium text-ink hover:bg-surface-2'
                    }`}
                  >
                    <Icon strokeWidth={1.9} className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-brand' : 'text-muted'}`} />
                    <span className="truncate">{s.label}</span>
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
                    className={`min-h-11 rounded-xl px-3 py-2 flex items-center gap-2.5 text-[13px] border transition-colors text-start ${
                      active ? 'bg-navy-soft border-transparent font-semibold text-ink' : 'bg-surface border-line font-medium text-ink hover:bg-surface-2'
                    }`}
                  >
                    <Icon strokeWidth={1.9} className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-brand' : 'text-muted'}`} />
                    <span className="leading-snug">{p.full}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onToggleLang}
              className="h-11 rounded-xl px-3 flex items-center justify-center gap-2 bg-surface-2 text-[13px] font-medium text-ink"
            >
              <Globe className="w-[18px] h-[18px] text-muted" />
              <span className="truncate">{t(lang, 'toggleLanguage')}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="h-11 rounded-xl px-3 flex items-center justify-center gap-2 bg-surface-2 text-[13px] font-medium text-ink"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px] text-muted" /> : <Moon className="w-[18px] h-[18px] text-muted" />}
              <span className="truncate">{themeLabel}</span>
            </button>
          </div>
          <div className="empty:hidden">{installButton('sheet')}</div>
        </div>
      </ModalShell>

      <ModalShell open={showIOSGuide} title={t(lang, 'installIOS')} onClose={() => setShowIOSGuide(false)} closeLabel={t(lang, 'close')} maxWidthClass="max-w-sm">
        <p className="text-[14px] text-muted leading-relaxed whitespace-pre-line">
          {lang === 'ar'
            ? '1. اضغط على زر المشاركة (Share) في شريط المتصفح Safari.\n2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
            : "1. Appuyez sur le bouton Partager dans Safari.\n2. Sélectionnez « Sur l'écran d'accueil »."}
        </p>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="mt-4 w-full h-11 rounded-[10px] bg-navy text-on-navy text-[14px] font-semibold active:scale-[0.98] transition-transform"
        >
          {t(lang, 'close')}
        </button>
      </ModalShell>
    </div>
  );
};
