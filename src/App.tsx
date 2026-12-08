import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from './components/AppShell';
import { BackupReminderBanner } from './components/BackupReminderBanner';
import { NextDayAdjustmentDialog } from './components/NextDayAdjustmentDialog';
import {
  DEFAULT_SETTINGS,
  DataPart,
  FullDataset,
  deleteBankAppEntry,
  deleteCustomBankApp,
  deleteDailyRecord,
  deleteEmployeeAndPayments,
  deleteEmployeePayment,
  deletePartnerAndTransactions,
  deletePartnerTransaction,
  loadDatasetParts,
  loadFullDataset,
  restoreBackupAtomic,
  rollbackLastImportAtomic,
  saveAppSettings,
  saveBankApp,
  saveBankAppEntry,
  saveBankAppsOrder,
  saveDailyRecord,
  saveDailyRecordsAtomic,
  SECURITY_SETTINGS_KEY,
  readSettingValue,
  saveEmployee,
  saveEmployeePayment,
  savePartner,
  savePartnerTransaction,
  subscribeExternalChanges,
} from './db/indexedDb';
import { errorMessage, t } from './i18n/translations';
import { DailyAccountingScreen } from './screens/DailyAccountingScreen';
import {
  ActiveScreen,
  AppSettings,
  BackupDataPayload,
  BackupImportReport,
  BackupRejectedRecord,
  BackupSourceFormat,
  BankAppEntry,
  BankAppMeta,
  DEFAULT_BANK_APPS,
  DailyRecord,
  Employee,
  EmployeePayment,
  Lang,
  Partner,
  PartnerTransaction,
} from './types/accounting';
import { getTodayISO } from './utils/accounting';
import {
  computeBackupReminder,
  isReminderSnoozedToday,
  snoozeReminderForToday,
} from './utils/backupReminder';
import {
  NextDayAdjustmentProposal,
  applyNextDayAdjustment,
  proposeNextDayAdjustment,
} from './utils/cashContinuity';
import { StorageStatus, readStorageStatus, requestPersistentStorage } from './utils/storageStatus';
import { hasUnsavedChanges } from './utils/unsavedGuard';
import { isPinRecord } from './utils/pinLock';
import { LockScreen } from './components/LockScreen';
import { UpdateBanner } from './components/UpdateBanner';
import { LinkSources } from './utils/linkedExpenses';

// Heavy screens (charts, PDF/Excel, backup tooling) are loaded on demand.
const DaysLogScreen = lazy(() => import('./screens/DaysLogScreen').then((m) => ({ default: m.DaysLogScreen })));
const BankingAppsScreen = lazy(() => import('./screens/BankingAppsScreen').then((m) => ({ default: m.BankingAppsScreen })));
const AnalyticsScreen = lazy(() => import('./screens/AnalyticsScreen').then((m) => ({ default: m.AnalyticsScreen })));
const EmployeesScreen = lazy(() => import('./screens/EmployeesScreen').then((m) => ({ default: m.EmployeesScreen })));
const PartnersScreen = lazy(() => import('./screens/PartnersScreen').then((m) => ({ default: m.PartnersScreen })));
const ReportsScreen = lazy(() => import('./screens/ReportsScreen').then((m) => ({ default: m.ReportsScreen })));
const PharmacySettingsScreen = lazy(() =>
  import('./screens/PharmacySettingsScreen').then((m) => ({ default: m.PharmacySettingsScreen }))
);
const BackupScreen = lazy(() => import('./screens/BackupScreen').then((m) => ({ default: m.BackupScreen })));

const EMPTY_DATASET: FullDataset = {
  dailyRecords: [],
  bankAppEntries: [],
  bankApps: DEFAULT_BANK_APPS,
  employees: [],
  employeePayments: [],
  partners: [],
  partnerTransactions: [],
  settings: DEFAULT_SETTINGS,
};

function guessInitialLang(): Lang {
  try {
    return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'ar';
  } catch {
    return 'ar';
  }
}

const LoadingSkeleton: React.FC = () => (
  <div className="space-y-4 py-6" aria-busy="true">
    <div className="h-36 rounded-2xl bg-surface-3 dark:bg-surface-2 animate-pulse" />
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="h-24 rounded-2xl bg-surface-3 dark:bg-surface-2 animate-pulse" />
      <div className="h-24 rounded-2xl bg-surface-3 dark:bg-surface-2 animate-pulse" />
      <div className="h-24 rounded-2xl bg-surface-3 dark:bg-surface-2 animate-pulse" />
    </div>
    <div className="h-56 rounded-2xl bg-surface-3 dark:bg-surface-2 animate-pulse" />
  </div>
);

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('daily');
  // Each section opens at its top (navigation keeps no stale scroll offset).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [activeScreen]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dataset, setDataset] = useState<FullDataset>(EMPTY_DATASET);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [nextDayProposal, setNextDayProposal] = useState<NextDayAdjustmentProposal | null>(null);
  const [applyingNextDay, setApplyingNextDay] = useState(false);
  const [reminderSnoozed, setReminderSnoozed] = useState(() => isReminderSnoozedToday(getTodayISO()));
  const [pinEnabled, setPinEnabled] = useState<boolean | null>(null);
  const [locked, setLocked] = useState(false);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const language = dataset.settings.language;

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.type === 'error' ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Reloads only the stores that changed. */
  const refresh = useCallback(async (parts: DataPart[]) => {
    const partial = await loadDatasetParts(parts);
    setDataset((prev) => ({ ...prev, ...partial }));
  }, []);

  const refreshStorageStatus = useCallback(async () => {
    try {
      setStorageStatus(await readStorageStatus());
    } catch {
      // estimate API unavailable: indicator simply stays unknown
    }
  }, []);

  // ---------------- Optional PIN lock ----------------
  useEffect(() => {
    void readSettingValue<unknown>(SECURITY_SETTINGS_KEY)
      .then((v) => {
        const enabled = isPinRecord(v);
        setPinEnabled(enabled);
        setLocked(enabled);
      })
      .catch(() => setPinEnabled(false));
  }, []);

  const autoLockMinutes = dataset.settings.autoLockMinutes ?? 0;
  useEffect(() => {
    if (!pinEnabled || autoLockMinutes <= 0 || locked) return;
    const limitMs = autoLockMinutes * 60_000;
    let lastActivity = Date.now();
    const touch = () => {
      lastActivity = Date.now();
    };
    const check = () => {
      if (Date.now() - lastActivity >= limitMs) setLocked(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, touch, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(check, 15_000);
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touch));
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [pinEnabled, autoLockMinutes, locked]);

  // Initial load + persistent storage request.
  useEffect(() => {
    let cancelled = false;
    void loadFullDataset()
      .then((data) => {
        if (!cancelled) setDataset(data);
      })
      .catch((err) => {
        if (!cancelled) {
          const lang = guessInitialLang();
          setLoadError(
            (err as Error)?.message === 'INDEXEDDB_UNAVAILABLE' ? t(lang, 'errDbUnavailable') : t(lang, 'errLoadFailed')
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    void requestPersistentStorage().finally(() => void refreshStorageStatus());
    return () => {
      cancelled = true;
    };
  }, [refreshStorageStatus]);

  // Another tab/window changed data: reload only what changed.
  useEffect(() => {
    return subscribeExternalChanges((parts) => {
      void refresh(parts).catch(() => undefined);
    });
  }, [refresh]);

  // Warn before closing the tab while financial input is unsaved.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Sync HTML dir, lang, and .dark class
  useEffect(() => {
    const { theme } = dataset.settings;
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [dataset.settings, language]);

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    await saveAppSettings(partial);
    await refresh(['settings']);
  };

  const safeUpdateSettings = (partial: Partial<AppSettings>) => {
    void handleUpdateSettings(partial).catch((err) => {
      showToast('error', errorMessage(language, err, 'errSettingsSave'));
    });
  };

  const handleToggleLang = () => {
    safeUpdateSettings({ language: language === 'ar' ? 'fr' : 'ar' });
  };

  const handleToggleTheme = () => {
    safeUpdateSettings({ theme: dataset.settings.theme === 'dark' ? 'light' : 'dark' });
  };

  const handleSaveDaily = async (record: DailyRecord) => {
    const before = dataset.dailyRecords.find((r) => r.id === record.id) ?? null;
    const saved = await saveDailyRecord(record);
    const parts = await loadDatasetParts(['dailyRecords']);
    setDataset((prev) => ({ ...prev, ...parts }));

    // Ask (never auto-apply) when the following day no longer opens with this closing balance.
    const closingChanged = !before || before.currentBalance !== saved.currentBalance || before.date !== saved.date;
    if (closingChanged && parts.dailyRecords) {
      const proposal = proposeNextDayAdjustment(parts.dailyRecords, saved);
      if (proposal) setNextDayProposal(proposal);
    }
  };

  const handleApplyNextDay = async () => {
    if (!nextDayProposal || applyingNextDay) return;
    try {
      setApplyingNextDay(true);
      await saveDailyRecordsAtomic([applyNextDayAdjustment(nextDayProposal)]);
      await refresh(['dailyRecords']);
      setNextDayProposal(null);
      showToast('success', t(language, 'nextDayApplied'));
    } catch (err) {
      showToast('error', errorMessage(language, err));
    } finally {
      setApplyingNextDay(false);
    }
  };

  const handleKeepNextDay = () => {
    setNextDayProposal(null);
    showToast('success', t(language, 'nextDayKept'));
  };

  const handleDeleteDaily = async (id: string) => {
    await deleteDailyRecord(id);
    await refresh(['dailyRecords']);
  };

  const handleSaveBank = async (entry: BankAppEntry) => {
    await saveBankAppEntry(entry);
    await refresh(['bankAppEntries']);
  };

  const handleDeleteBank = async (id: string) => {
    await deleteBankAppEntry(id);
    await refresh(['bankAppEntries']);
  };

  const handleSaveBankApp = async (app: BankAppMeta) => {
    await saveBankApp(app);
    await refresh(['bankApps']);
  };

  const handleReorderBankApps = async (apps: BankAppMeta[]) => {
    await saveBankAppsOrder(apps);
    await refresh(['bankApps']);
  };

  const handleDeleteCustomBankApp = async (appId: string) => {
    await deleteCustomBankApp(appId);
    await refresh(['bankApps']);
  };

  // Salary / partner operations may add, update or remove a linked cash expense
  // in the daily records (same transaction), so daily records are refreshed too.
  const handleSaveEmployee = async (emp: Employee) => {
    const r = await saveEmployee(emp);
    await refresh(['employees', 'dailyRecords']);
    return r;
  };

  const handleDeleteEmployee = async (id: string) => {
    const r = await deleteEmployeeAndPayments(id);
    await refresh(['employees', 'employeePayments', 'dailyRecords']);
    return r;
  };

  const handleSavePayment = async (payment: EmployeePayment) => {
    const r = await saveEmployeePayment(payment);
    await refresh(['employeePayments', 'dailyRecords']);
    return r;
  };

  const handleDeletePayment = async (id: string) => {
    const r = await deleteEmployeePayment(id);
    await refresh(['employeePayments', 'dailyRecords']);
    return r;
  };

  const handleSavePartner = async (partner: Partner) => {
    const r = await savePartner(partner);
    await refresh(['partners', 'dailyRecords']);
    return r;
  };

  const handleDeletePartner = async (id: string) => {
    const r = await deletePartnerAndTransactions(id);
    await refresh(['partners', 'partnerTransactions', 'dailyRecords']);
    return r;
  };

  const handleSavePartnerTx = async (tx: PartnerTransaction) => {
    const r = await savePartnerTransaction(tx);
    await refresh(['partnerTransactions', 'dailyRecords']);
    return r;
  };

  const handleDeletePartnerTx = async (id: string) => {
    const r = await deletePartnerTransaction(id);
    await refresh(['partnerTransactions', 'dailyRecords']);
    return r;
  };

  const refreshAll = useCallback(async () => {
    setDataset(await loadFullDataset());
  }, []);

  const handleRestoreBackup = async (
    payload: BackupDataPayload,
    mode: 'merge' | 'replace',
    options?: {
      sourceFormat?: BackupSourceFormat;
      rejectedRecords?: BackupRejectedRecord[];
      checksumStatus?: 'valid' | 'mismatch' | 'absent';
      conflictCount?: number;
    }
  ): Promise<BackupImportReport> => {
    const report = await restoreBackupAtomic(payload, mode, options);
    await refreshAll();
    return report;
  };

  const handleRollbackLastImport = async (allowDiscardNewerChanges: boolean): Promise<void> => {
    await rollbackLastImportAtomic({ allowDiscardNewerChanges });
    await refreshAll();
  };

  const handleRetryPersist = async () => {
    await requestPersistentStorage();
    await refreshStorageStatus();
  };

  const { theme, currency, pharmacyName } = dataset.settings;

  const linkSources: LinkSources = useMemo(
    () => ({
      employeePayments: dataset.employeePayments,
      partnerTransactions: dataset.partnerTransactions,
      employees: dataset.employees,
      partners: dataset.partners,
    }),
    [dataset.employeePayments, dataset.partnerTransactions, dataset.employees, dataset.partners]
  );

  const backupReminder = useMemo(
    () =>
      computeBackupReminder(
        dataset.settings,
        dataset.dailyRecords.length + dataset.bankAppEntries.length > 0
      ),
    [dataset.settings, dataset.dailyRecords.length, dataset.bankAppEntries.length]
  );

  const notices = (
    <>
      <UpdateBanner lang={language} />
      {!loading && !reminderSnoozed && backupReminder.kind !== 'none' && activeScreen !== 'backup' && (
        <BackupReminderBanner
          lang={language}
          reminder={backupReminder}
          lowSpace={!!storageStatus?.lowSpace}
          onBackupNow={() => setActiveScreen('backup')}
          onLater={() => {
            snoozeReminderForToday(getTodayISO());
            setReminderSnoozed(true);
          }}
        />
      )}
      {!loading && storageStatus?.lowSpace && (reminderSnoozed || backupReminder.kind === 'none') && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
          {t(language, 'storageLowSpace')}
        </div>
      )}
    </>
  );

  // While the PIN state is unknown or the app is locked, the UI is hidden and
  // inert (screens stay mounted so unsaved drafts are not lost).
  const hideContent = locked || pinEnabled === null;

  return (
    <>
    <div inert={hideContent} aria-hidden={hideContent} style={hideContent ? { visibility: 'hidden' } : undefined}>
    <AppShell
      activeScreen={activeScreen}
      onNavigate={setActiveScreen}
      lang={language}
      onToggleLang={handleToggleLang}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      toast={toast}
      onDismissToast={() => setToast(null)}
      notices={notices}
      storageProtected={storageStatus ? storageStatus.persistence === 'granted' && !storageStatus.lowSpace : null}
    >
      {loading ? (
        <LoadingSkeleton />
      ) : loadError ? (
        <div role="alert" className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-5 text-sm font-semibold text-red-700 dark:text-red-300">
          {loadError}
        </div>
      ) : (
        <Suspense fallback={<LoadingSkeleton />}>
          {activeScreen === 'daily' && (
            <DailyAccountingScreen
              lang={language}
              currency={currency}
              pharmacyName={pharmacyName}
              dailyRecords={dataset.dailyRecords}
              bankEntries={dataset.bankAppEntries}
              bankApps={dataset.bankApps}
              linkSources={linkSources}
              onSaveDailyRecord={handleSaveDaily}
              onNotify={showToast}
              onGoToBanking={() => setActiveScreen('banking')}
              onGoToReports={() => setActiveScreen('reports')}
              onGoToAnalytics={() => setActiveScreen('analytics')}
              onGoToDaysLog={() => setActiveScreen('daysLog')}
            />
          )}

          {activeScreen === 'daysLog' && (
            <DaysLogScreen
              lang={language}
              currency={currency}
              dailyRecords={dataset.dailyRecords}
              bankEntries={dataset.bankAppEntries}
              bankApps={dataset.bankApps}
              linkSources={linkSources}
              onSaveDailyRecord={handleSaveDaily}
              onDeleteDailyRecord={handleDeleteDaily}
              onNotify={showToast}
              onGoToReports={() => setActiveScreen('reports')}
            />
          )}

          {activeScreen === 'banking' && (
            <BankingAppsScreen
              lang={language}
              currency={currency}
              dailyRecords={dataset.dailyRecords}
              bankEntries={dataset.bankAppEntries}
              bankApps={dataset.bankApps}
              onSaveBankEntry={handleSaveBank}
              onDeleteBankEntry={handleDeleteBank}
              onSaveBankApp={handleSaveBankApp}
              onReorderBankApps={handleReorderBankApps}
              onDeleteCustomBankApp={handleDeleteCustomBankApp}
              onNotify={showToast}
            />
          )}

          {activeScreen === 'analytics' && (
            <AnalyticsScreen
              lang={language}
              currency={currency}
              dailyRecords={dataset.dailyRecords}
              bankEntries={dataset.bankAppEntries}
              bankApps={dataset.bankApps}
            />
          )}

          {activeScreen === 'employees' && (
            <EmployeesScreen
              lang={language}
              settings={dataset.settings}
              employees={dataset.employees}
              employeePayments={dataset.employeePayments}
              dailyRecords={dataset.dailyRecords}
              onSaveEmployee={handleSaveEmployee}
              onDeleteEmployee={handleDeleteEmployee}
              onSavePayment={handleSavePayment}
              onDeletePayment={handleDeletePayment}
              onNotify={showToast}
            />
          )}

          {activeScreen === 'partners' && (
            <PartnersScreen
              lang={language}
              settings={dataset.settings}
              partners={dataset.partners}
              partnerTransactions={dataset.partnerTransactions}
              dailyRecords={dataset.dailyRecords}
              onSavePartner={handleSavePartner}
              onDeletePartner={handleDeletePartner}
              onSaveTransaction={handleSavePartnerTx}
              onDeleteTransaction={handleDeletePartnerTx}
              onNotify={showToast}
            />
          )}

          {activeScreen === 'reports' && (
            <ReportsScreen
              lang={language}
              settings={dataset.settings}
              dailyRecords={dataset.dailyRecords}
              bankEntries={dataset.bankAppEntries}
              bankApps={dataset.bankApps}
              employees={dataset.employees}
              employeePayments={dataset.employeePayments}
              partners={dataset.partners}
              partnerTransactions={dataset.partnerTransactions}
              onNotify={showToast}
            />
          )}

          {activeScreen === 'pharmacySettings' && (
            <PharmacySettingsScreen
              lang={language}
              settings={dataset.settings}
              onSaveSettings={handleUpdateSettings}
              onNotify={showToast}
              onPinStateChange={(enabled) => setPinEnabled(enabled)}
            />
          )}

          {activeScreen === 'backup' && (
            <BackupScreen
              lang={language}
              dataset={dataset}
              storageStatus={storageStatus}
              onRetryPersist={() => void handleRetryPersist()}
              onSaveSettings={handleUpdateSettings}
              onRestoreBackup={handleRestoreBackup}
              onRollbackLastImport={handleRollbackLastImport}
              onNotify={showToast}
            />
          )}
        </Suspense>
      )}

      <NextDayAdjustmentDialog
        lang={language}
        currency={currency}
        proposal={nextDayProposal}
        busy={applyingNextDay}
        onApply={() => void handleApplyNextDay()}
        onKeep={handleKeepNextDay}
      />
    </AppShell>
    </div>
    {locked && <LockScreen lang={language} onUnlock={() => setLocked(false)} />}
    </>
  );
}
