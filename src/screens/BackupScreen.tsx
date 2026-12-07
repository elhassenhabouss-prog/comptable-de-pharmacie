import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileWarning,
  Image as ImageIcon,
  Loader2,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FintechCard } from '../components/FintechPrimitives';
import { StorageStatusCard } from '../components/StorageStatusCard';
import {
  FullDataset,
  createBackupPayload,
  discardRollbackSnapshot,
  getRollbackStatus,
  validateAndPreviewBackup,
} from '../db/indexedDb';
import { TranslationKey, t } from '../i18n/translations';
import {
  AppSettings,
  BackupDataPayload,
  BackupImportReport,
  BackupPreviewSummary,
  BackupRejectedRecord,
  BackupSectionKey,
  BackupSourceFormat,
  Lang,
  RollbackStatus,
} from '../types/accounting';
import {
  formatBackupTimestampForFilename,
  formatDateDisplay,
  formatMoney,
} from '../utils/accounting';
import {
  EncryptedBackupFile,
  MIN_BACKUP_PASSWORD_LENGTH,
  decryptBackupFile,
  detectEncryptedBackup,
  encryptBackupJson,
} from '../utils/backupCrypto';
import { FileSaveResult, jsonBlob, saveFileWithConfirmation, supportsConfirmedSave } from '../utils/fileSave';
import { isValidLogoDataUrl } from '../utils/logoImage';
import { StorageStatus } from '../utils/storageStatus';

const MAX_IMPORT_FILE_BYTES = 100 * 1024 * 1024;

function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface BackupScreenProps {
  lang: Lang;
  dataset: FullDataset;
  storageStatus?: StorageStatus | null;
  onRetryPersist?: () => void;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onRestoreBackup: (
    payload: BackupDataPayload,
    mode: 'merge' | 'replace',
    options?: {
      sourceFormat?: BackupSourceFormat;
      rejectedRecords?: BackupRejectedRecord[];
      checksumStatus?: 'valid' | 'mismatch' | 'absent';
      conflictCount?: number;
    }
  ) => Promise<BackupImportReport>;
  onRollbackLastImport: (allowDiscardNewerChanges: boolean) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const JSON_ACCEPT = { description: 'JSON backup', mime: 'application/json', extensions: ['.json'] };

function saveJson(data: unknown, filename: string): Promise<FileSaveResult> {
  return saveFileWithConfirmation(jsonBlob(data), filename, JSON_ACCEPT);
}

const SECTION_LABEL_KEYS: Record<BackupSectionKey, TranslationKey> = {
  dailyRecords: 'sectionDailyRecords',
  bankAppEntries: 'sectionBankAppEntries',
  bankApps: 'sectionBankApps',
  employees: 'sectionEmployees',
  employeePayments: 'sectionEmployeePayments',
  partners: 'sectionPartners',
  partnerTransactions: 'sectionPartnerTransactions',
};

const EMPTY_COUNTS: Record<BackupSectionKey, number> = {
  dailyRecords: 0,
  bankAppEntries: 0,
  bankApps: 0,
  employees: 0,
  employeePayments: 0,
  partners: 0,
  partnerTransactions: 0,
};

const DISPLAY_SECTION_ORDER: BackupSectionKey[] = [
  'dailyRecords',
  'bankAppEntries',
  'bankApps',
  'employees',
  'employeePayments',
  'partners',
  'partnerTransactions',
];

export const BackupScreen: React.FC<BackupScreenProps> = ({
  lang,
  dataset,
  storageStatus = null,
  onRetryPersist,
  onSaveSettings,
  onRestoreBackup,
  onRollbackLastImport,
  onNotify,
}) => {
  const [preview, setPreview] = useState<BackupPreviewSummary | null>(null);
  const [restoreMode, setRestoreMode] = useState<'inspect' | 'merge' | 'replace'>('merge');
  const [inspectReport, setInspectReport] = useState<BackupPreviewSummary | null>(null);
  const [partialConsent, setPartialConsent] = useState(false);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [importReport, setImportReport] = useState<BackupImportReport | null>(null);
  const [rollbackStatus, setRollbackStatus] = useState<RollbackStatus | null>(null);
  const [rollbackConsent, setRollbackConsent] = useState(false);
  const [confirmRollbackOpen, setConfirmRollbackOpen] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Export options
  const [exporting, setExporting] = useState(false);
  const [encryptExport, setEncryptExport] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [exportPassword2, setExportPassword2] = useState('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [pendingConfirmAt, setPendingConfirmAt] = useState<string | null>(null);

  // Encrypted import
  const [encryptedFile, setEncryptedFile] = useState<EncryptedBackupFile | null>(null);
  const [importPassword, setImportPassword] = useState('');
  const [decrypting, setDecrypting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const refreshRollbackSnapshot = useCallback(async () => {
    try {
      setRollbackStatus(await getRollbackStatus());
    } catch {
      setRollbackStatus(null);
    }
    setRollbackConsent(false);
  }, []);

  useEffect(() => {
    void refreshRollbackSnapshot();
  }, [refreshRollbackSnapshot]);

  const handleExportBackup = async () => {
    if (exporting) return;
    setExportError(null);
    if (encryptExport) {
      if (exportPassword.length < MIN_BACKUP_PASSWORD_LENGTH) {
        setExportError(t(lang, 'errPasswordShort'));
        return;
      }
      if (exportPassword !== exportPassword2) {
        setExportError(t(lang, 'errPasswordMismatch'));
        return;
      }
    }
    try {
      setExporting(true);
      const payload = createBackupPayload(dataset);
      const stamp = formatBackupTimestampForFilename();
      let fileContent: unknown = payload;
      let filename = `pharmacy-accountant-backup-${stamp}.json`;
      if (encryptExport) {
        fileContent = await encryptBackupJson(JSON.stringify(payload), exportPassword, { exportedAt: payload.exportedAt });
        filename = `pharmacy-accountant-backup-${stamp}.encrypted.json`;
      }
      const result = await saveJson(fileContent, filename);
      const attemptAt = new Date().toISOString();
      if (result === 'cancelled') {
        onNotify('error', t(lang, 'backupSaveCancelled'));
        return;
      }
      if (result === 'confirmed') {
        await onSaveSettings({ lastBackupAt: attemptAt, lastBackupStatus: 'confirmed', lastBackupAttemptAt: attemptAt });
        setPendingConfirmAt(null);
        onNotify('success', t(lang, 'backupSavedConfirmed'));
      } else {
        // A download was started but the browser cannot tell us whether it completed.
        await onSaveSettings({ lastBackupAttemptAt: attemptAt });
        setPendingConfirmAt(attemptAt);
      }
      setExportPassword('');
      setExportPassword2('');
    } catch (err) {
      const code = (err as Error)?.message;
      setExportError(code === 'CRYPTO_UNAVAILABLE' ? t(lang, 'errCryptoUnavailable') : t(lang, 'exportError'));
      onNotify('error', t(lang, 'exportError'));
    } finally {
      setExporting(false);
    }
  };

  const handleUserConfirmsFile = async () => {
    if (!pendingConfirmAt) return;
    try {
      await onSaveSettings({ lastBackupAt: pendingConfirmAt, lastBackupStatus: 'confirmed' });
      setPendingConfirmAt(null);
      onNotify('success', t(lang, 'backupSavedConfirmed'));
    } catch {
      onNotify('error', t(lang, 'errSettingsSave'));
    }
  };

  const resetPreviewState = () => {
    setPartialConsent(false);
    setImportReport(null);
    setInspectReport(null);
    setImportError(null);
  };

  const runPreview = (text: string) => {
    const result = validateAndPreviewBackup(text, dataset);
    setPreview(result);
    resetPreviewState();
  };

  const handleDecrypt = async () => {
    if (!encryptedFile || decrypting) return;
    setImportError(null);
    try {
      setDecrypting(true);
      const plain = await decryptBackupFile(encryptedFile, importPassword);
      setEncryptedFile(null);
      setImportPassword('');
      runPreview(plain);
    } catch (err) {
      const code = (err as Error)?.message;
      setImportError(
        code === 'ENCRYPTED_FORMAT_UNSUPPORTED'
          ? t(lang, 'errEncryptedUnsupported')
          : code === 'CRYPTO_UNAVAILABLE'
            ? t(lang, 'errCryptoUnavailable')
            : t(lang, 'errWrongPassword')
      );
    } finally {
      setDecrypting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreview(null);
    setEncryptedFile(null);
    setImportPassword('');
    resetPreviewState();
    try {
      if (file.size > MAX_IMPORT_FILE_BYTES) {
        setImportError(t(lang, 'errFileTooLarge'));
        return;
      }
      const text = await file.text();
      const encrypted = detectEncryptedBackup(text);
      if (encrypted) {
        setEncryptedFile(encrypted);
        return;
      }
      runPreview(text);
    } catch {
      setPreview({
        valid: false,
        errorKey: 'backupInvalidJson',
        counts: { ...EMPTY_COUNTS },
        duplicates: { ...EMPTY_COUNTS },
        conflicts: [],
        totals: {
          cashSales: 0,
          expenses: 0,
          bankApps: 0,
          employeePayments: 0,
          partnerDeposits: 0,
          partnerWithdrawals: 0,
        },
        rejectedRecords: [],
      });
      setPartialConsent(false);
      setInspectReport(null);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleExecuteRestore = async () => {
    if (!preview?.valid || !preview.payload || restoring || restoreMode === 'inspect') return;
    if (preview.rejectedRecords.length > 0 && !partialConsent) return;

    try {
      setRestoring(true);
      // 1) Safety copy of the CURRENT data outside the browser (required).
      const preRestoreSnapshot = createBackupPayload(dataset);
      const stamp = formatBackupTimestampForFilename();
      const safety = await saveJson(preRestoreSnapshot, `pharmacy-pre-restore-safety-${stamp}.json`);
      if (safety === 'cancelled') {
        onNotify('error', t(lang, 'safetyBackupRequired'));
        setConfirmRestoreOpen(false);
        return;
      }

      // 2) Atomic restore (an internal rollback snapshot is also stored).
      const report = await onRestoreBackup(preview.payload, restoreMode, {
        sourceFormat: preview.sourceFormat,
        rejectedRecords: preview.rejectedRecords,
        checksumStatus: preview.checksumStatus,
        conflictCount: preview.conflicts.length,
      });

      setConfirmRestoreOpen(false);
      setPreview(null);
      setInspectReport(null);
      setPartialConsent(false);
      setImportReport(report);
      await refreshRollbackSnapshot();
      onNotify('success', t(lang, 'restoreSuccess'));
    } catch {
      onNotify('error', t(lang, 'saveError'));
    } finally {
      setRestoring(false);
    }
  };

  const handleExecuteRollback = async () => {
    if (rollingBack || !rollbackStatus) return;
    const needsConsent = rollbackStatus.changedSinceImport;
    if (needsConsent && !rollbackConsent) return;
    try {
      setRollingBack(true);
      // Safety copy of the current state (including post-import work) before rolling back.
      const stamp = formatBackupTimestampForFilename();
      const safety = await saveJson(createBackupPayload(dataset), `pharmacy-pre-rollback-safety-${stamp}.json`);
      if (safety === 'cancelled') {
        onNotify('error', t(lang, 'safetyBackupRequired'));
        setConfirmRollbackOpen(false);
        return;
      }
      await onRollbackLastImport(needsConsent && rollbackConsent);
      setConfirmRollbackOpen(false);
      setRollbackStatus(null);
      setImportReport(null);
      onNotify('success', t(lang, 'rollbackSuccess'));
    } catch (err) {
      const code = (err as Error)?.message;
      onNotify(
        'error',
        code === 'ROLLBACK_EXPIRED'
          ? t(lang, 'rollbackExpired')
          : code === 'ROLLBACK_HAS_NEWER_CHANGES'
            ? t(lang, 'rollbackChangedWarn')
            : t(lang, 'saveError')
      );
      await refreshRollbackSnapshot();
    } finally {
      setRollingBack(false);
    }
  };

  const handleDiscardRollback = async () => {
    try {
      await discardRollbackSnapshot();
      setRollbackStatus(null);
    } catch {
      onNotify('error', t(lang, 'saveError'));
    }
  };

  const lastBackupDisplay = dataset.settings.lastBackupAt
    ? formatLocalDateTime(dataset.settings.lastBackupAt)
    : t(lang, 'neverBackedUp');
  const lastAttemptIsNewer =
    !!dataset.settings.lastBackupAttemptAt &&
    (!dataset.settings.lastBackupAt || dataset.settings.lastBackupAttemptAt > dataset.settings.lastBackupAt);

  const totalValidInPreview = preview
    ? Object.values(preview.counts).reduce((sum, n) => sum + n, 0)
    : 0;

  const hasRejectedInPreview = Boolean(preview && preview.rejectedRecords.length > 0);
  const canConfirmRestore =
    Boolean(preview?.valid && preview.payload) &&
    totalValidInPreview > 0 &&
    (!hasRejectedInPreview || partialConsent);

  const cur = dataset.settings.currency;

  const getSourceFormatLabel = (summary: {
    sourceFormat?: BackupSourceFormat;
    schemaVersion?: number;
  }) => {
    if (summary.sourceFormat === 'pharmacy-accounting-backup') {
      return t(lang, 'sourceFormatLegacy');
    }
    if (summary.schemaVersion === 2) {
      return t(lang, 'sourceFormatV2');
    }
    return t(lang, 'sourceFormatCurrent');
  };

  const renderChecksumIndicator = (status?: 'valid' | 'mismatch' | 'absent') => {
    if (status === 'valid') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#059669] dark:text-emerald-400">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{t(lang, 'checksumVerifiedBadge')}</span>
        </span>
      );
    }
    if (status === 'mismatch') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{t(lang, 'checksumMismatchBadge')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
        <span>{t(lang, 'checksumAbsentBadge')}</span>
      </span>
    );
  };

  const renderRejectedList = (rejected: BackupRejectedRecord[]) => {
    if (rejected.length === 0) return null;
    return (
      <div className="rounded-xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-800 p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
          <FileWarning className="w-4 h-4 shrink-0" />
          <span>
            {t(lang, 'previewErrorsTitle')} ({rejected.length})
          </span>
        </div>
        <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11px]">
          {rejected.map((item, idx) => (
            <div
              key={`${item.section}-${item.index}-${idx}`}
              className="rounded-lg bg-white/85 dark:bg-[#131917] border border-red-200/70 dark:border-red-900 px-2.5 py-1.5 text-red-800 dark:text-red-200"
            >
              <div className="font-bold flex items-center justify-between gap-2">
                <span>{t(lang, SECTION_LABEL_KEYS[item.section])}</span>
                <span dir="ltr" className="font-num text-[10px] opacity-85">
                  {item.identifier}
                </span>
              </div>
              <div className="mt-0.5">
                {t(lang, item.reasonKey)}
                {item.detail ? (
                  <span dir="ltr" className="font-num ms-1.5 opacity-80">
                    ({item.detail})
                  </span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
            {t(lang, 'backupWarningTitle')}
          </h3>
          <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
            {t(lang, 'backupWarningDesc')}
          </p>
          <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 pt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {t(lang, 'lastBackupLabel')}:{' '}
              <span dir="ltr" className="font-num">
                {lastBackupDisplay}
              </span>
            </span>
            {dataset.settings.lastBackupAt && (
              <span className="inline-flex items-center gap-1 rounded-md bg-white/70 dark:bg-[#131917] border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 text-[10.5px] text-[#047857] dark:text-emerald-300">
                <ShieldCheck className="w-3 h-3" />
                {t(lang, 'backupStatusConfirmed')}
              </span>
            )}
          </p>
          {lastAttemptIsNewer && (
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              {t(lang, 'lastAttemptLabel')}:{' '}
              <span dir="ltr" className="font-num">{formatLocalDateTime(dataset.settings.lastBackupAttemptAt)}</span>{' '}
              ({t(lang, 'backupStatusUnconfirmed')})
            </p>
          )}
        </div>
      </div>

      <StorageStatusCard lang={lang} status={storageStatus} onRetryPersist={onRetryPersist} />

      {rollbackStatus && (
        <FintechCard className="p-4 border-emerald-200 dark:border-emerald-700/40 bg-[#ECFDF5]/60 dark:bg-emerald-500/10 space-y-3">
          <div className="flex items-start gap-3">
            <RotateCcw className="w-5 h-5 text-[#059669] dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 space-y-1">
              <h3 className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white">
                {t(lang, 'rollbackSectionTitle')}
              </h3>
              <p className="text-xs text-[#131B18] dark:text-[#D5DDD9] leading-relaxed">
                {t(lang, 'rollbackSectionDesc')}{' '}
                <span dir="ltr" className="font-num font-semibold">
                  ({formatLocalDateTime(rollbackStatus.record.createdAt)})
                </span>
              </p>
              {rollbackStatus.record.expiresAt && !rollbackStatus.expired && (
                <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                  {t(lang, 'rollbackExpiresLabel')}:{' '}
                  <span dir="ltr" className="font-num">{formatLocalDateTime(rollbackStatus.record.expiresAt)}</span>
                </p>
              )}
            </div>
          </div>

          {rollbackStatus.expired ? (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2.5 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              {t(lang, 'rollbackExpired')}
            </div>
          ) : rollbackStatus.changedSinceImport ? (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-800 px-2.5 py-2 text-[11px] text-red-800 dark:text-red-200 space-y-2">
              <p className="font-semibold">
                {t(lang, 'rollbackChangedWarn')}{' '}
                {rollbackStatus.changesCountEstimate > 0 && (
                  <span className="font-num">(≈ {rollbackStatus.changesCountEstimate})</span>
                )}
              </p>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rollbackConsent}
                  onChange={(e) => setRollbackConsent(e.target.checked)}
                  className="mt-0.5 shrink-0"
                />
                <span className="font-bold leading-snug">{t(lang, 'rollbackChangedConsent')}</span>
              </label>
            </div>
          ) : (
            <p className="text-[11px] text-[#047857] dark:text-emerald-300">{t(lang, 'rollbackNoChanges')}</p>
          )}

          <div className="flex flex-wrap gap-2">
            {!rollbackStatus.expired && (
              <button
                type="button"
                disabled={rollingBack || (rollbackStatus.changedSinceImport && !rollbackConsent)}
                onClick={() => setConfirmRollbackOpen(true)}
                className="h-[44px] px-4 rounded-xl bg-[#18221E] hover:bg-[#23312C] dark:bg-[#23312C] dark:hover:bg-[#2D3E38] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 transition-colors"
              >
                {rollingBack ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RotateCcw className="w-4 h-4 text-[#10B981]" />
                )}
                <span>{t(lang, 'rollbackBtn')}</span>
              </button>
            )}
            {rollbackStatus.expired && (
              <button
                type="button"
                onClick={() => void handleDiscardRollback()}
                className="h-[44px] px-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs font-semibold hover:border-red-400"
              >
                {t(lang, 'rollbackDiscardBtn')}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                void saveJson(
                  rollbackStatus.record.snapshot,
                  `pharmacy-pre-import-${rollbackStatus.record.createdAt.slice(0, 10)}.json`
                )
              }
              className="h-[44px] px-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] hover:border-[#059669] flex items-center gap-2 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#059669]" />
              <span>{t(lang, 'downloadPreImportBtn')}</span>
            </button>
          </div>
        </FintechCard>
      )}

      <div className="max-w-3xl mx-auto w-full">
        <FintechCard className="p-4 sm:p-5 space-y-4">
          <div className="space-y-2.5">
            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={encryptExport}
                onChange={(e) => {
                  setEncryptExport(e.target.checked);
                  setExportError(null);
                }}
                className="mt-0.5 shrink-0"
              />
              <span className="font-semibold text-[#131B18] dark:text-[#E5EBE8] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#059669]" />
                {t(lang, 'backupEncryptOption')}
              </span>
            </label>
            {encryptExport && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder={t(lang, 'backupPassword')}
                  aria-label={t(lang, 'backupPassword')}
                  className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={exportPassword2}
                  onChange={(e) => setExportPassword2(e.target.value)}
                  placeholder={t(lang, 'backupPasswordConfirm')}
                  aria-label={t(lang, 'backupPasswordConfirm')}
                  className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
                />
                <p className="sm:col-span-2 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  {t(lang, 'backupPasswordHint')}
                </p>
              </div>
            )}
            {exportError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400">{exportError}</p>
            )}
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportBackup()}
            className="w-full h-[46px] px-4 rounded-xl bg-[#18221E] hover:bg-[#23312C] dark:bg-[#23312C] dark:hover:bg-[#2D3E38] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.985] transition-all"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-[#10B981]" />}
            <span>{t(lang, 'exportJsonBtn')}</span>
          </button>
          {!supportsConfirmedSave() && (
            <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-relaxed">{t(lang, 'backupDownloadLimitNote')}</p>
          )}

          {pendingConfirmAt && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 p-3 space-y-2 text-xs text-amber-900 dark:text-amber-200">
              <p className="font-bold">{t(lang, 'backupSaveUnconfirmedTitle')}</p>
              <p className="leading-relaxed">{t(lang, 'backupSaveUnconfirmedBody')}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleUserConfirmsFile()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold"
                >
                  {t(lang, 'backupIFoundFile')}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingConfirmAt(null)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/80 dark:bg-[#131917] border border-amber-300 dark:border-amber-800 font-semibold"
                >
                  {t(lang, 'cancel')}
                </button>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-3">
            <h3 className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white">
              {t(lang, 'importJsonTitle')}
            </h3>

            <label className="w-full h-[46px] px-4 rounded-xl border-2 border-dashed border-[#DCE2DE] dark:border-[#26312E] hover:border-[#059669] cursor-pointer flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold text-[#131B18] dark:text-[#E5EBE8] transition-colors">
              <Upload className="w-4 h-4 text-[#059669]" />
              <span>{t(lang, 'selectJsonFile')}</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </label>

            {importError && (
              <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-xs font-semibold text-red-700 dark:text-red-300">
                {importError}
              </div>
            )}

            {encryptedFile && (
              <form
                className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] border border-[#E3E7E4] dark:border-[#26312E] p-3.5 space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleDecrypt();
                }}
              >
                <p className="text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-[#059669]" />
                  {t(lang, 'encryptedFileDetected')}
                </p>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={importPassword}
                  onChange={(e) => setImportPassword(e.target.value)}
                  placeholder={t(lang, 'backupPassword')}
                  aria-label={t(lang, 'backupPassword')}
                  className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-sm"
                />
                <button
                  type="submit"
                  disabled={decrypting || !importPassword}
                  className="w-full h-[44px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2"
                >
                  {decrypting && <Loader2 className="w-4 h-4 animate-spin" />}
                  {t(lang, 'decryptBtn')}
                </button>
              </form>
            )}

            {preview && !preview.valid && (
              <div className="space-y-2.5">
                <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 text-xs font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div>
                      {t(
                        lang,
                        (preview.errorKey as TranslationKey) || 'backupInvalidJson'
                      )}
                    </div>
                    {preview.checksumStatus === 'mismatch' && (
                      <div>{renderChecksumIndicator('mismatch')}</div>
                    )}
                  </div>
                </div>
                {renderRejectedList(preview.rejectedRecords)}
              </div>
            )}

            {preview && preview.valid && (
              <div className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] border border-[#E3E7E4] dark:border-[#26312E] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#059669] dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'previewBackupTitle')}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-bold text-[#131B18] dark:text-[#E5EBE8]">
                      {getSourceFormatLabel(preview)}
                    </span>
                    <span aria-hidden="true" className="text-[#94A29C]">·</span>
                    {renderChecksumIndicator(preview.checksumStatus)}
                  </div>
                </div>

                {preview.checksumStatus === 'valid' && (
                  <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'checksumNote')}
                  </p>
                )}
                <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-relaxed">
                  {t(lang, 'checksumLimitNote')}
                </p>

                <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                  <span className="rounded-md bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300 px-2 py-1">
                    {t(lang, 'importSummaryAccepted')}: <span className="font-num">{totalValidInPreview}</span>
                  </span>
                  <span className="rounded-md bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 px-2 py-1">
                    {t(lang, 'importSummaryRejected')}: <span className="font-num">{preview.rejectedRecords.length}</span>
                  </span>
                  <span className="rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 px-2 py-1">
                    {t(lang, 'importSummaryConflicts')}: <span className="font-num">{preview.conflicts.length}</span>
                  </span>
                </div>

                {isValidLogoDataUrl(preview.payload?.data.settings?.pharmacyLogo) && (
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[#059669] dark:text-emerald-400">
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t(lang, 'backupIncludesLogoNotice')}</span>
                  </div>
                )}

                {preview.detectedKeys && preview.detectedKeys.length > 0 && (
                  <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    <span className="font-semibold">{t(lang, 'detectedKeysLabel')}: </span>
                    <span dir="ltr" className="font-num break-all">
                      {preview.detectedKeys.join(', ')}
                    </span>
                  </div>
                )}

                {preview.unrecognizedKeys && preview.unrecognizedKeys.length > 0 && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                    <span className="font-semibold">{t(lang, 'unrecognizedKeysWarn')}: </span>
                    <span dir="ltr" className="font-num">
                      {preview.unrecognizedKeys.join(', ')}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {DISPLAY_SECTION_ORDER.map((key) => (
                    <div
                      key={key}
                      className="p-2.5 rounded-lg bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E]"
                    >
                      <div className="text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, SECTION_LABEL_KEYS[key])}
                      </div>
                      <div className="font-bold font-num mt-0.5 flex items-center justify-between gap-1">
                        <span>{preview.counts[key]}</span>
                        {preview.duplicates[key] > 0 && (
                          <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                            {preview.duplicates[key]} {t(lang, 'duplicateBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] p-2.5 space-y-1.5 text-xs">
                  <div className="font-bold text-[#131B18] dark:text-white text-[11px]">
                    {t(lang, 'previewTotalsTitle')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'cashSalesResult')}:
                      </span>
                      <span dir="ltr" className="font-bold font-num text-[#059669] dark:text-emerald-400">
                        {formatMoney(preview.totals.cashSales)} {cur}
                      </span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'totalExpenses')}:
                      </span>
                      <span dir="ltr" className="font-bold font-num">
                        {formatMoney(preview.totals.expenses)} {cur}
                      </span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'bankAppsTotalLabel')}:
                      </span>
                      <span dir="ltr" className="font-bold font-num">
                        {formatMoney(preview.totals.bankApps)} {cur}
                      </span>
                    </div>
                    <div className="flex justify-between gap-1">
                      <span className="text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'sectionEmployeePayments')}:
                      </span>
                      <span dir="ltr" className="font-bold font-num">
                        {formatMoney(preview.totals.employeePayments)} {cur}
                      </span>
                    </div>
                  </div>
                </div>

                {preview.nameCollisionWarnings && preview.nameCollisionWarnings.length > 0 && (
                  <div className="rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 p-2.5 text-[11px] text-teal-900 dark:text-teal-200 space-y-1">
                    <div className="font-bold">{t(lang, 'nameCollisionWarn')}</div>
                    <ul className="list-disc ps-4">
                      {preview.nameCollisionWarnings.map((name, i) => (
                        <li key={`${name}-${i}`}>{name}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {preview.conflicts.length > 0 && (
                  <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 p-3 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {t(lang, 'conflictsTitle')} ({preview.conflicts.length})
                      </span>
                    </div>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      {t(lang, 'conflictsDesc')}
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1.5 text-[11px]">
                      {preview.conflicts.map((c, idx) => (
                        <div
                          key={`${c.section}-${c.identifier}-${idx}`}
                          className="rounded-lg bg-white/85 dark:bg-[#131917] border border-amber-200 dark:border-amber-900 px-2.5 py-1.5 space-y-0.5"
                        >
                          <div className="font-bold flex items-center justify-between gap-2 text-amber-900 dark:text-amber-200">
                            <span>{t(lang, SECTION_LABEL_KEYS[c.section])}</span>
                            <span dir="ltr" className="font-num">
                              {formatDateDisplay(c.date)}
                              {c.appId ? ` · ${c.appId}` : ''}
                            </span>
                          </div>
                          <div className="text-[#131B18] dark:text-[#D5DDD9]">
                            <span className="font-semibold">{t(lang, 'existingValueLabel')}: </span>
                            <span dir="ltr" className="font-num">{c.existingSummary}</span>
                          </div>
                          <div className="text-[#131B18] dark:text-[#D5DDD9]">
                            <span className="font-semibold">{t(lang, 'incomingValueLabel')}: </span>
                            <span dir="ltr" className="font-num">{c.incomingSummary}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {renderRejectedList(preview.rejectedRecords)}

                {hasRejectedInPreview && restoreMode !== 'inspect' && (
                  <label className="flex items-start gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={partialConsent}
                      onChange={(e) => setPartialConsent(e.target.checked)}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                      {t(lang, 'partialImportConsent')}
                    </span>
                  </label>
                )}

                {totalValidInPreview === 0 && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    {t(lang, 'noRecordsToImport')}
                  </div>
                )}

                <div className="space-y-2 pt-1 text-xs">
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'inspect'}
                      onChange={() => setRestoreMode('inspect')}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="font-semibold text-[#131B18] dark:text-[#E5EBE8] leading-snug">
                      {t(lang, 'restoreModeInspect')}
                    </span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'merge'}
                      onChange={() => setRestoreMode('merge')}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="font-semibold leading-snug">{t(lang, 'restoreModeMerge')}</span>
                  </label>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreMode === 'replace'}
                      onChange={() => setRestoreMode('replace')}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="font-semibold text-amber-700 dark:text-amber-400 leading-snug">
                      {t(lang, 'restoreModeReplace')}
                    </span>
                  </label>
                </div>

                {restoreMode === 'inspect' ? (
                  <button
                    type="button"
                    onClick={() => setInspectReport(preview)}
                    className="w-full h-[44px] rounded-xl bg-[#18221E] hover:bg-[#23312C] dark:bg-[#23312C] dark:hover:bg-[#2D3E38] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Eye className="w-4 h-4 text-[#10B981]" />
                    <span>{t(lang, 'runInspectBtn')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={restoring || !canConfirmRestore}
                    onClick={() => setConfirmRestoreOpen(true)}
                    className="w-full h-[44px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    {restoring && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t(lang, 'confirmRestoreBtn')}</span>
                  </button>
                )}

                {inspectReport && restoreMode === 'inspect' && (
                  <div className="rounded-xl bg-white dark:bg-[#131917] border border-emerald-200 dark:border-emerald-700/40 p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#059669] dark:text-emerald-400">{t(lang, 'inspectReportTitle')}</span>
                      {renderChecksumIndicator(inspectReport.checksumStatus)}
                    </div>
                    <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                      {t(lang, 'inspectNoWritesNotice')}
                    </p>
                    <div className="flex flex-wrap gap-3 text-[11px] font-num pt-1">
                      <span>
                        {t(lang, 'recordsCountLabel')}:{' '}
                        {Object.values(inspectReport.counts).reduce((a, b) => a + b, 0)}
                      </span>
                      <span>
                        {t(lang, 'duplicateBadge')}:{' '}
                        {Object.values(inspectReport.duplicates).reduce((a, b) => a + b, 0)}
                      </span>
                      <span>
                        {t(lang, 'skippedConflictsLabel')}: {inspectReport.conflicts.length}
                      </span>
                      <span>
                        {t(lang, 'rejectedCountLabel')}: {inspectReport.rejectedRecords.length}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {importReport && (
              <div className="rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-700/40 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#047857] dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'importReportTitle')}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-semibold text-[#5C6863] dark:text-[#94A29C]">
                      {getSourceFormatLabel(importReport)}
                    </span>
                    <span aria-hidden="true" className="text-[#94A29C]">·</span>
                    {renderChecksumIndicator(importReport.checksumStatus)}
                  </div>
                </div>

                {importReport.skippedConflicts > 0 && (
                  <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    {t(lang, 'skippedConflictsLabel')}:{' '}
                    <span className="font-num">{importReport.skippedConflicts}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {DISPLAY_SECTION_ORDER.map((key) => (
                    <div
                      key={key}
                      className="p-2 rounded-lg bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E]"
                    >
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, SECTION_LABEL_KEYS[key])}
                      </div>
                      <div className="font-bold font-num mt-0.5 text-[11px] flex items-center justify-between">
                        <span className="text-[#059669] dark:text-emerald-400">
                          {t(lang, 'transferredLabel')}: {importReport.imported[key]}
                        </span>
                        {importReport.skippedDuplicates[key] > 0 && (
                          <span className="text-amber-600 dark:text-amber-400">
                            {t(lang, 'skippedDuplicatesLabel')}: {importReport.skippedDuplicates[key]}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {importReport.rejected.length > 0 && (
                  <div className="pt-1">
                    <div className="text-xs font-bold text-red-700 dark:text-red-300 mb-1.5">
                      {t(lang, 'rejectedCountLabel')}: {importReport.rejected.length}
                    </div>
                    {renderRejectedList(importReport.rejected)}
                  </div>
                )}
              </div>
            )}
          </div>
        </FintechCard>
      </div>

      <ConfirmDialog
        open={confirmRestoreOpen}
        title={t(lang, 'confirmRestoreBtn')}
        message={
          restoreMode === 'replace'
            ? t(lang, 'restoreReplaceWarn')
            : t(lang, 'restoreMergeWarn')
        }
        confirmLabel={restoring ? '…' : t(lang, 'confirm')}
        cancelLabel={t(lang, 'cancel')}
        danger={restoreMode === 'replace'}
        onConfirm={() => void handleExecuteRestore()}
        onCancel={() => !restoring && setConfirmRestoreOpen(false)}
      />

      <ConfirmDialog
        open={confirmRollbackOpen}
        title={t(lang, 'rollbackBtn')}
        message={`${t(lang, 'rollbackConfirmMsg')} ${t(lang, 'rollbackSafetyNote')}`}
        confirmLabel={rollingBack ? '…' : t(lang, 'confirm')}
        cancelLabel={t(lang, 'cancel')}
        danger
        onConfirm={() => void handleExecuteRollback()}
        onCancel={() => !rollingBack && setConfirmRollbackOpen(false)}
      />
    </div>
  );
};
