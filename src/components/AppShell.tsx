import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CreditCard,
  Download,
  FileSpreadsheet,
  Globe,
  HardDriveDownload,
  Home,
  Menu,
  Moon,
  Settings,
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

const PharmacyBrandLogo: React.FC<{ size?: number }> = ({ size = 32 }) => {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `phBg-${uid}`;
  const glowId = `phGlow-${uid}`;
  const ivoryId = `phIvory-${uid}`;
  const mintId = `phMint-${uid}`;
  const goldId = `phGold-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      className="shrink-0"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="0.06" y1="0.04" x2="0.94" y2="0.96">
          <stop offset="0%" stopColor="#0E4D4B" />
          <stop offset="50%" stopColor="#072D30" />
          <stop offset="100%" stopColor="#03161A" />
        </linearGradient>
        <radialGradient id={glowId} cx="0.28" cy="0.2" r="0.72">
          <stop offset="0%" stopColor="#2DD4BF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#2DD4BF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ivoryId} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E2F7F0" />
        </linearGradient>
        <linearGradient id={mintId} x1="0.1" y1="0.9" x2="0.9" y2="0.1">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="55%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#5EEAD4" />
        </linearGradient>
        <linearGradient id={goldId} x1="0" y1="1" x2="0.2" y2="0">
          <stop offset="0%" stopColor="#D97706" />
          <stop offset="52%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${bgId})`} />
      <rect width="512" height="512" rx="116" fill={`url(#${glowId})`} />
      <path
        d="M204 108 A26 26 0 0 1 230 82 L282 82 A26 26 0 0 1 308 108 L308 176 A14 14 0 0 1 294 190 L218 190 A14 14 0 0 1 204 176 Z"
        fill={`url(#${ivoryId})`}
      />
      <path
        d="M108 204 L176 204 A14 14 0 0 1 190 218 L190 294 A14 14 0 0 1 176 308 L108 308 A26 26 0 0 1 82 282 L82 230 A26 26 0 0 1 108 204 Z"
        fill={`url(#${ivoryId})`}
      />
      <path
        d="M218 322 L294 322 A14 14 0 0 1 308 336 L308 404 A26 26 0 0 1 282 430 L230 430 A26 26 0 0 1 204 404 L204 336 A14 14 0 0 1 218 322 Z"
        fill={`url(#${mintId})`}
      />
      <path
        d="M336 204 L404 204 A26 26 0 0 1 430 230 L430 282 A26 26 0 0 1 404 308 L336 308 A14 14 0 0 1 322 294 L322 218 A14 14 0 0 1 336 204 Z"
        fill={`url(#${mintId})`}
      />
      <rect x="208" y="266" width="24" height="40" rx="8" fill={`url(#${goldId})`} />
      <rect x="244" y="238" width="24" height="68" rx="8" fill={`url(#${goldId})`} />
      <rect x="280" y="206" width="24" height="100" rx="8" fill={`url(#${goldId})`} />
    </svg>
  );
};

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const bottomTabs: Array<{
    id: ActiveScreen;
    shortLabel: string;
    fullLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'daily', shortLabel: t(lang, 'navDaily'), fullLabel: t(lang, 'dailyTitle'), icon: Home },
    { id: 'daysLog', shortLabel: t(lang, 'navDaysLogShort'), fullLabel: t(lang, 'daysLogTitle'), icon: CalendarDays },
    { id: 'banking', shortLabel: t(lang, 'navBankingShort'), fullLabel: t(lang, 'bankingTitle'), icon: CreditCard },
    { id: 'analytics', shortLabel: t(lang, 'navAnalytics'), fullLabel: t(lang, 'analyticsTitle'), icon: BarChart3 },
  ];

  const drawerItems: Array<{
    id: ActiveScreen;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'employees', label: t(lang, 'navEmployees'), icon: Users },
    { id: 'partners', label: t(lang, 'navPartners'), icon: BookOpen },
    { id: 'reports', label: t(lang, 'navReports'), icon: FileSpreadsheet },
    { id: 'pharmacySettings', label: t(lang, 'navPharmacySettings'), icon: Settings },
    { id: 'backup', label: t(lang, 'navBackup'), icon: HardDriveDownload },
  ];

  const screenTitleMap: Record<ActiveScreen, string> = {
    daily: t(lang, 'appName'),
    daysLog: t(lang, 'daysLogTitle'),
    banking: t(lang, 'bankingTitle'),
    analytics: t(lang, 'analyticsTitle'),
    employees: t(lang, 'employeesTitle'),
    partners: t(lang, 'partnersTitle'),
    reports: t(lang, 'reportsTitle'),
    pharmacySettings: t(lang, 'pharmacySettingsTitle'),
    backup: t(lang, 'backupTitle'),
  };

  const handleSelectScreen = (screen: ActiveScreen) => {
    onNavigate(screen);
    setDrawerOpen(false);
  };

  const renderInstallButton = (compact = false) => {
    if (isInstalled) return null;
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className={`flex items-center justify-center gap-2 rounded-xl font-semibold transition-all active:scale-[0.985] whitespace-nowrap shrink-0 ${
            compact
              ? 'min-h-[36px] px-2.5 py-1 text-xs bg-[#059669] text-white hover:bg-[#047857]'
              : 'w-full min-h-[44px] px-3.5 py-2 text-xs bg-[#059669] text-white hover:bg-[#047857]'
          }`}
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{t(lang, 'installApp')}</span>
        </button>
      );
    }
    if (isIOS && !compact) {
      return (
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-[#E3E7E4] dark:border-[#26312E] px-3.5 py-2 text-xs font-semibold text-[#131B18] dark:text-[#F1F5F3] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] active:scale-[0.985] transition-all"
        >
          <Download className="w-4 h-4 shrink-0 text-[#059669] dark:text-emerald-400" />
          <span>{t(lang, 'installIOS')}</span>
        </button>
      );
    }
    return null;
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#131917] text-[#131B18] dark:text-[#F1F5F3] border-e border-[#E3E7E4] dark:border-[#26312E]">
      {/* Clean Warm Brand Header */}
      <div className="px-4 py-4 border-b border-[#EDF0ED] dark:border-[#222D2A] flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <PharmacyBrandLogo size={34} />
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#131B18] dark:text-[#F1F5F3] truncate">
              محاسب الصيدلية
            </div>
            <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] truncate">
              Comptable de Pharmacie
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#5C6863] dark:text-[#94A29C] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] shrink-0"
          aria-label={t(lang, 'close')}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Lists */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {/* Desktop Primary Links */}
        <div className="hidden lg:block space-y-1">
          {bottomTabs.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectScreen(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-[#ECFDF5] text-[#047857] dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-[#131B18] dark:text-[#D5DDD9] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#059669] dark:text-emerald-400' : 'text-[#5C6863] dark:text-[#94A29C]'
                  }`}
                />
                <span className="truncate">{item.fullLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Management & Reports Sections */}
        <div className="space-y-1 lg:pt-3 lg:border-t lg:border-[#EDF0ED] dark:lg:border-[#222D2A]">
          {drawerItems.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectScreen(item.id)}
                className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors ${
                  active
                    ? 'bg-[#ECFDF5] text-[#047857] dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-[#131B18] dark:text-[#D5DDD9] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220]'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#059669] dark:text-emerald-400' : 'text-[#5C6863] dark:text-[#94A29C]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Bottom Controls: Language, Theme, Install */}
      <div className="p-3 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-1.5">
        <button
          type="button"
          onClick={onToggleLang}
          className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] transition-colors"
        >
          <Globe className="w-4 h-4 shrink-0 text-[#059669] dark:text-emerald-400" />
          <span className="truncate">{t(lang, 'toggleLanguage')}</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 shrink-0 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 shrink-0 text-[#0D9488]" />
          )}
          <span className="truncate">
            {theme === 'dark' ? t(lang, 'toggleThemeLight') : t(lang, 'toggleThemeDark')}
          </span>
        </button>

        {renderInstallButton(false)}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#0B0F0E] text-[#131B18] dark:text-[#F1F5F3] overflow-x-hidden">
      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Slide-Out Sidebar Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="relative z-10 w-[276px] max-w-[82vw] h-full shadow-2xl">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Frosted Header (<= 48px) */}
        <header className="sticky top-0 z-30 h-[48px] bg-white/90 dark:bg-[#131917]/90 backdrop-blur-md border-b border-[#E3E7E4] dark:border-[#26312E] px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="min-w-[44px] flex items-center justify-start lg:hidden">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[44px] min-w-[44px] -ms-1 flex items-center justify-center rounded-xl text-[#131B18] dark:text-[#F1F5F3] hover:bg-[#F3F5F3] dark:hover:bg-[#1A2220] transition-colors shrink-0"
              aria-label={t(lang, 'menu')}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center lg:justify-start gap-2 min-w-0">
            {activeScreen === 'daily' && <PharmacyBrandLogo size={24} />}
            <h1 className="text-sm sm:text-base font-bold text-[#131B18] dark:text-[#F1F5F3] truncate leading-none">
              {screenTitleMap[activeScreen]}
            </h1>
          </div>

          <div className="min-w-[44px] flex items-center justify-end gap-2 shrink-0">
            {storageProtected === false && (
              <button
                type="button"
                onClick={() => onNavigate('backup')}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                aria-label={t(lang, 'storageTitle')}
                title={t(lang, 'storageTitle')}
              >
                <ShieldAlert className="w-4 h-4" />
              </button>
            )}
            {!isOnline && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                <WifiOff className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'ar' ? 'دون إنترنت' : 'Hors ligne'}</span>
              </span>
            )}
            <div className="lg:hidden">{renderInstallButton(true)}</div>
          </div>
        </header>

        {/* Offline Notice */}
        {!isOnline && (
          <div className="bg-amber-50 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-800/70 px-3.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>{t(lang, 'offlineBanner')}</span>
          </div>
        )}

        {notices && (
          <div className="px-3.5 sm:px-6 pt-3 max-w-6xl w-full mx-auto space-y-2 empty:hidden">{notices}</div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="px-3.5 sm:px-6 pt-3 max-w-6xl w-full mx-auto">
            <div
              role={toast.type === 'error' ? 'alert' : 'status'}
              aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
              className={`rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 border fintech-view-enter ${
                toast.type === 'success'
                  ? 'bg-[#ECFDF5] dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-700/50 text-[#065F46] dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/45 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={onDismissToast}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                aria-label={t(lang, 'close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Content Area with Safe Area Bottom Clearance */}
        <main className="flex-1 px-3 sm:px-6 py-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-8 max-w-6xl w-full mx-auto fintech-view-enter">
          {children}
        </main>
      </div>

      {/* Fixed Compact Mobile Bottom Navigation Bar (56px) */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Navigation principale'}
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#131917]/95 backdrop-blur-md border-t border-[#E3E7E4] dark:border-[#26312E] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="h-[56px] grid grid-cols-4 items-center">
          {bottomTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeScreen === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectScreen(tab.id)}
                className={`relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1 transition-colors ${
                  active
                    ? 'text-[#059669] dark:text-emerald-400 font-bold'
                    : 'text-[#5C6863] dark:text-[#94A29C] hover:text-[#131B18] dark:hover:text-[#F1F5F3] font-medium'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 inset-x-5 h-[2.5px] rounded-b-full bg-[#059669] dark:bg-emerald-400"
                  />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="text-[11px] leading-tight whitespace-nowrap">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* iOS Install Modal */}
      <ModalShell
        open={showIOSGuide}
        title={t(lang, 'installIOS')}
        onClose={() => setShowIOSGuide(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-sm"
      >
        <p className="text-sm text-[#5C6863] dark:text-[#94A29C] leading-relaxed whitespace-pre-line">
          {lang === 'ar'
            ? '1. اضغط على زر المشاركة (Share) في شريط المتصفح Safari.\n2. اختر "إضافة إلى الشاشة الرئيسية" (Add to Home Screen).'
            : "1. Appuyez sur le bouton Partager dans Safari.\n2. Sélectionnez « Sur l'écran d'accueil »."}
        </p>
        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="mt-4 w-full min-h-[44px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-semibold active:scale-[0.985] transition-all"
        >
          {t(lang, 'close')}
        </button>
      </ModalShell>
    </div>
  );
};
