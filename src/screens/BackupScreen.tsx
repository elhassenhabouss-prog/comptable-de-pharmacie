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
import { Button, Notice, SectionHeader, fieldClass } from '../components/FintechPrimitives';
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
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{t(lang, 'checksumVerifiedBadge')}</span>
        </span>
      );
    }
    if (status === 'mismatch') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-danger">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{t(lang, 'checksumMismatchBadge')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-exp">
        <span>{t(lang, 'checksumAbsentBadge')}</span>
      </span>
    );
  };

  const renderRejectedList = (rejected: BackupRejectedRecord[]) => {
    if (rejected.length === 0) return null;
    return (
      <div className="rounded-2xl bg-danger-soft p-3.5 space-y-2">
        <div className="flex items-center gap-2 text-[12.5px] font-semibold text-danger">
          <FileWarning className="w-4 h-4 shrink-0" />
          <span>
            {t(lang, 'previewErrorsTitle')} ({rejected.length})
          </span>
        </div>
        <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11px]">
          {rejected.map((item, idx) => (
            <div
              key={`${item.section}-${item.index}-${idx}`}
              className="rounded-xl bg-surface px-3 py-2 text-ink-2"
            >
              <div className="font-semibold text-danger flex items-center justify-between gap-2">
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
    <div className="space-y-4 ph-enter">
      {/* Status statement */}
      <section className="ph-night p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span
            className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-white/10 ${
              dataset.settings.lastBackupAt ? 'bg-[#3CC48E]/15 text-[#3CC48E]' : 'bg-[#F2BE5F]/15 text-[#F2BE5F]'
            }`}
          >
            {dataset.settings.lastBackupAt ? <ShieldCheck className="w-6 h-6" strokeWidth={1.8} /> : <ShieldAlert className="w-6 h-6" strokeWidth={1.8} />}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[16px] font-semibold text-white">{t(lang, 'backupWarningTitle')}</h3>
            <p className="text-[12.5px] text-white/60 leading-relaxed mt-1">{t(lang, 'backupWarningDesc')}</p>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-px rounded-2xl overflow-hidden bg-white/10">
          <div className="bg-night px-4 py-3">
            <div className="text-[11px] text-white/55">{t(lang, 'lastBackupLabel')}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span dir="ltr" className="font-num text-[15px] font-semibold text-white">
                {lastBackupDisplay}
              </span>
              {dataset.settings.lastBackupAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#3CC48E]/15 text-[#3CC48E] px-2 py-0.5 text-[10.5px] font-semibold">
                  <ShieldCheck className="w-3 h-3" />
                  {t(lang, 'backupStatusConfirmed')}
                </span>
              )}
            </div>
          </div>
          <div className="bg-night px-4 py-3">
            <div className="text-[11px] text-white/55">{t(lang, 'lastAttemptLabel')}</div>
            {lastAttemptIsNewer ? (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span dir="ltr" className="font-num text-[15px] font-semibold text-white">
                  {formatLocalDateTime(dataset.settings.lastBackupAttemptAt)}
                </span>
                <span className="rounded-full bg-[#F2BE5F]/15 text-[#F2BE5F] px-2 py-0.5 text-[10.5px] font-semibold">{t(lang, 'backupStatusUnconfirmed')}</span>
              </div>
            ) : (
              <div className="mt-1 text-[15px] font-semibold text-white/35">—</div>
            )}
          </div>
        </div>
      </section>

      {rollbackStatus && (
        <section className="ph-card p-4 sm:p-5 space-y-3.5 border-brand/30">
          <SectionHeader
            icon={RotateCcw}
            title={t(lang, 'rollbackSectionTitle')}
            subtitle={
              <>
                {t(lang, 'rollbackSectionDesc')}{' '}
                <span dir="ltr" className="font-num font-semibold text-ink-2">
                  ({formatLocalDateTime(rollbackStatus.record.createdAt)})
                </span>
                {rollbackStatus.record.expiresAt && !rollbackStatus.expired && (
                  <span className="block mt-1">
                    {t(lang, 'rollbackExpiresLabel')}:{' '}
                    <span dir="ltr" className="font-num">
                      {formatLocalDateTime(rollbackStatus.record.expiresAt)}
                    </span>
                  </span>
                )}
              </>
            }
          />

          {rollbackStatus.expired ? (
            <Notice tone="warn">{t(lang, 'rollbackExpired')}</Notice>
          ) : rollbackStatus.changedSinceImport ? (
            <div className="rounded-2xl bg-danger-soft p-3.5 space-y-2.5 text-[12.5px] text-danger">
              <p className="font-semibold">
                {t(lang, 'rollbackChangedWarn')}{' '}
                {rollbackStatus.changesCountEstimate > 0 && <span className="font-num">(≈ {rollbackStatus.changesCountEstimate})</span>}
              </p>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rollbackConsent}
                  onChange={(e) => setRollbackConsent(e.target.checked)}
                  className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-danger)]"
                />
                <span className="font-semibold leading-snug text-ink">{t(lang, 'rollbackChangedConsent')}</span>
              </label>
            </div>
          ) : (
            <Notice tone="success">{t(lang, 'rollbackNoChanges')}</Notice>
          )}

          <div className="flex flex-wrap gap-2">
            {!rollbackStatus.expired && (
              <Button
                variant="night"
                disabled={rollingBack || (rollbackStatus.changedSinceImport && !rollbackConsent)}
                onClick={() => setConfirmRollbackOpen(true)}
              >
                {rollingBack ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4 text-accent" />}
                {t(lang, 'rollbackBtn')}
              </Button>
            )}
            {rollbackStatus.expired && (
              <Button variant="secondary" onClick={() => void handleDiscardRollback()}>
                {t(lang, 'rollbackDiscardBtn')}
              </Button>
            )}
            <Button
              variant="secondary"
              icon={Download}
              onClick={() =>
                void saveJson(rollbackStatus.record.snapshot, `pharmacy-pre-import-${rollbackStatus.record.createdAt.slice(0, 10)}.json`)
              }
            >
              {t(lang, 'downloadPreImportBtn')}
            </Button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* ---------- Export ---------- */}
        <div className="lg:col-span-5 space-y-4">
          <section className="ph-card p-4 sm:p-5 space-y-4">
            <SectionHeader icon={Download} title={t(lang, 'exportJsonBtn')} />

            <label
              className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                encryptExport ? 'border-brand bg-brand-soft' : 'border-line bg-surface-2/60 hover:border-line-strong'
              }`}
            >
              <input
                type="checkbox"
                checked={encryptExport}
                onChange={(e) => {
                  setEncryptExport(e.target.checked);
                  setExportError(null);
                }}
                className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-brand)]"
              />
              <span className="text-[13px] font-semibold text-ink flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-brand" />
                {t(lang, 'backupEncryptOption')}
              </span>
            </label>

            {encryptExport && (
              <div className="space-y-2.5">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={exportPassword}
                  onChange={(e) => setExportPassword(e.target.value)}
                  placeholder={t(lang, 'backupPassword')}
                  aria-label={t(lang, 'backupPassword')}
                  className={fieldClass('text-sm')}
                />
                <input
                  type="password"
                  autoComplete="new-password"
                  value={exportPassword2}
                  onChange={(e) => setExportPassword2(e.target.value)}
                  placeholder={t(lang, 'backupPasswordConfirm')}
                  aria-label={t(lang, 'backupPasswordConfirm')}
                  className={fieldClass('text-sm')}
                />
                <p className="text-[11.5px] text-exp leading-relaxed">{t(lang, 'backupPasswordHint')}</p>
              </div>
            )}
            {exportError && (
              <Notice tone="danger" role="alert">
                {exportError}
              </Notice>
            )}

            <Button variant="night" size="lg" block disabled={exporting} onClick={() => void handleExportBackup()}>
              {exporting ? <Loader2 className="w-[18px] h-[18px] animate-spin" /> : <Download className="w-[18px] h-[18px] text-accent" />}
              {t(lang, 'exportJsonBtn')}
            </Button>
            {!supportsConfirmedSave() && <p className="text-[11.5px] text-muted leading-relaxed">{t(lang, 'backupDownloadLimitNote')}</p>}

            {pendingConfirmAt && (
              <div className="rounded-2xl bg-accent-soft p-3.5 space-y-2.5 text-[12.5px] text-ink-2">
                <p className="font-semibold text-ink">{t(lang, 'backupSaveUnconfirmedTitle')}</p>
                <p className="leading-relaxed">{t(lang, 'backupSaveUnconfirmedBody')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void handleUserConfirmsFile()}>
                    {t(lang, 'backupIFoundFile')}
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setPendingConfirmAt(null)}>
                    {t(lang, 'cancel')}
                  </Button>
                </div>
              </div>
            )}
          </section>

          <StorageStatusCard lang={lang} status={storageStatus} onRetryPersist={onRetryPersist} />
        </div>

        {/* ---------- Import ---------- */}
        <section className="lg:col-span-7 ph-card p-4 sm:p-5 space-y-3.5">
          <SectionHeader icon={Upload} title={t(lang, 'importJsonTitle')} />

          <label className="group w-full min-h-[120px] px-4 py-6 rounded-2xl border-2 border-dashed border-line-strong hover:border-brand hover:bg-brand-soft/40 cursor-pointer flex flex-col items-center justify-center gap-2.5 text-center transition-colors">
            <span className="w-11 h-11 rounded-2xl bg-surface-2 group-hover:bg-surface text-brand flex items-center justify-center transition-colors">
              <Upload className="w-5 h-5" />
            </span>
            <span className="text-[13.5px] font-semibold text-ink">{t(lang, 'selectJsonFile')}</span>
            <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={(e) => void handleFileChange(e)} className="sr-only" />
          </label>

          {importError && (
            <Notice tone="danger" role="alert">
              {importError}
            </Notice>
          )}

          {encryptedFile && (
            <form
              className="rounded-2xl bg-surface-2 p-3.5 space-y-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                void handleDecrypt();
              }}
            >
              <p className="text-[13px] font-semibold text-ink flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-brand" />
                {t(lang, 'encryptedFileDetected')}
              </p>
              <input
                type="password"
                autoComplete="current-password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                placeholder={t(lang, 'backupPassword')}
                aria-label={t(lang, 'backupPassword')}
                className={fieldClass('text-sm bg-surface')}
              />
              <Button type="submit" block disabled={decrypting || !importPassword}>
                {decrypting && <Loader2 className="w-4 h-4 animate-spin" />}
                {t(lang, 'decryptBtn')}
              </Button>
            </form>
          )}

          {preview && !preview.valid && (
            <div className="space-y-2.5">
              <div className="rounded-2xl bg-danger-soft p-3.5 text-[12.5px] font-semibold text-danger flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div>{t(lang, (preview.errorKey as TranslationKey) || 'backupInvalidJson')}</div>
                  {preview.checksumStatus === 'mismatch' && <div>{renderChecksumIndicator('mismatch')}</div>}
                </div>
              </div>
              {renderRejectedList(preview.rejectedRecords)}
            </div>
          )}

          {preview && preview.valid && (
            <div className="rounded-2xl border border-line overflow-hidden">
              <div className="px-4 py-3 bg-surface-2/70 border-b border-line-soft flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
                  <CheckCircle2 className="w-[18px] h-[18px] shrink-0 text-brand" />
                  <span>{t(lang, 'previewBackupTitle')}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold text-ink-2">{getSourceFormatLabel(preview)}</span>
                  <span aria-hidden="true" className="text-faint">
                    ·
                  </span>
                  {renderChecksumIndicator(preview.checksumStatus)}
                </div>
              </div>

              <div className="p-4 space-y-3.5">
                <div className="space-y-1">
                  {preview.checksumStatus === 'valid' && <p className="text-[11.5px] text-muted">{t(lang, 'checksumNote')}</p>}
                  <p className="text-[11.5px] text-muted leading-relaxed">{t(lang, 'checksumLimitNote')}</p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: t(lang, 'importSummaryAccepted'), value: totalValidInPreview, cls: 'bg-brand-soft text-brand' },
                    { label: t(lang, 'importSummaryRejected'), value: preview.rejectedRecords.length, cls: 'bg-danger-soft text-danger' },
                    { label: t(lang, 'importSummaryConflicts'), value: preview.conflicts.length, cls: 'bg-exp-soft text-exp' },
                  ].map((s) => (
                    <div key={s.label} className={`rounded-xl px-3 py-2.5 ${s.cls}`}>
                      <div className="text-[10.5px] font-semibold opacity-80 leading-tight">{s.label}</div>
                      <div className="font-num text-[18px] font-semibold mt-0.5">{s.value}</div>
                    </div>
                  ))}
                </div>

                {isValidLogoDataUrl(preview.payload?.data.settings?.pharmacyLogo) && (
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-brand">
                    <ImageIcon className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'backupIncludesLogoNotice')}</span>
                  </div>
                )}

                {preview.detectedKeys && preview.detectedKeys.length > 0 && (
                  <div className="text-[11.5px] text-muted">
                    <span className="font-semibold">{t(lang, 'detectedKeysLabel')}: </span>
                    <span dir="ltr" className="font-num break-all">
                      {preview.detectedKeys.join(', ')}
                    </span>
                  </div>
                )}

                {preview.unrecognizedKeys && preview.unrecognizedKeys.length > 0 && (
                  <Notice tone="warn">
                    <span className="font-semibold">{t(lang, 'unrecognizedKeysWarn')}: </span>
                    <span dir="ltr" className="font-num">
                      {preview.unrecognizedKeys.join(', ')}
                    </span>
                  </Notice>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DISPLAY_SECTION_ORDER.map((key) => (
                    <div key={key} className="px-3 py-2.5 rounded-xl bg-surface-2">
                      <div className="text-[11px] text-muted leading-tight">{t(lang, SECTION_LABEL_KEYS[key])}</div>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span className="font-num text-[16px] font-semibold text-ink">{preview.counts[key]}</span>
                        {preview.duplicates[key] > 0 && (
                          <span className="text-[10px] font-semibold text-exp">
                            {preview.duplicates[key]} {t(lang, 'duplicateBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-line-soft">
                  <div className="px-3.5 py-2 text-[11.5px] font-semibold text-ink border-b border-line-soft">{t(lang, 'previewTotalsTitle')}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-line-soft">
                    {[
                      { label: t(lang, 'cashSalesResult'), value: preview.totals.cashSales, cls: 'text-brand' },
                      { label: t(lang, 'totalExpenses'), value: preview.totals.expenses, cls: 'text-exp' },
                      { label: t(lang, 'bankAppsTotalLabel'), value: preview.totals.bankApps, cls: 'text-bank' },
                      { label: t(lang, 'sectionEmployeePayments'), value: preview.totals.employeePayments, cls: 'text-ink' },
                    ].map((row) => (
                      <div key={row.label} className="flex justify-between items-center gap-2 px-3.5 py-2 text-[12px]">
                        <span className="text-muted">{row.label}</span>
                        <span dir="ltr" className={`font-num font-semibold ${row.cls}`}>
                          {formatMoney(row.value)} {cur}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {preview.nameCollisionWarnings && preview.nameCollisionWarnings.length > 0 && (
                  <div className="rounded-xl bg-bank-soft p-3 text-[12px] text-bank-ink space-y-1">
                    <div className="font-semibold">{t(lang, 'nameCollisionWarn')}</div>
                    <ul className="list-disc ps-4">
                      {preview.nameCollisionWarnings.map((name, i) => (
                        <li key={`${name}-${i}`}>{name}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {preview.conflicts.length > 0 && (
                  <div className="rounded-2xl bg-exp-soft p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2 text-[12.5px] font-semibold text-exp">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        {t(lang, 'conflictsTitle')} (<span className="font-num">{preview.conflicts.length}</span>)
                      </span>
                    </div>
                    <p className="text-[11.5px] text-ink-2 leading-relaxed">{t(lang, 'conflictsDesc')}</p>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11.5px]">
                      {preview.conflicts.map((c, idx) => (
                        <div key={`${c.section}-${c.identifier}-${idx}`} className="rounded-xl bg-surface px-3 py-2 space-y-0.5">
                          <div className="font-semibold flex items-center justify-between gap-2 text-ink">
                            <span>{t(lang, SECTION_LABEL_KEYS[c.section])}</span>
                            <span dir="ltr" className="font-num text-muted">
                              {formatDateDisplay(c.date)}
                              {c.appId ? ` · ${c.appId}` : ''}
                            </span>
                          </div>
                          <div className="text-ink-2">
                            <span className="font-semibold">{t(lang, 'existingValueLabel')}: </span>
                            <span dir="ltr" className="font-num">
                              {c.existingSummary}
                            </span>
                          </div>
                          <div className="text-ink-2">
                            <span className="font-semibold">{t(lang, 'incomingValueLabel')}: </span>
                            <span dir="ltr" className="font-num">
                              {c.incomingSummary}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {renderRejectedList(preview.rejectedRecords)}

                {hasRejectedInPreview && restoreMode !== 'inspect' && (
                  <label className="flex items-start gap-2.5 rounded-2xl bg-exp-soft p-3.5 text-[12.5px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={partialConsent}
                      onChange={(e) => setPartialConsent(e.target.checked)}
                      className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-exp)]"
                    />
                    <span className="font-semibold text-ink leading-snug">{t(lang, 'partialImportConsent')}</span>
                  </label>
                )}

                {totalValidInPreview === 0 && <Notice tone="warn">{t(lang, 'noRecordsToImport')}</Notice>}

                <div role="radiogroup" className="grid grid-cols-1 gap-2">
                  {(
                    [
                      { mode: 'inspect', label: t(lang, 'restoreModeInspect'), Icon: Eye, tone: 'ink' },
                      { mode: 'merge', label: t(lang, 'restoreModeMerge'), Icon: CheckCircle2, tone: 'brand' },
                      { mode: 'replace', label: t(lang, 'restoreModeReplace'), Icon: AlertTriangle, tone: 'exp' },
                    ] as const
                  ).map(({ mode, label, Icon, tone }) => {
                    const active = restoreMode === mode;
                    const activeCls =
                      tone === 'exp' ? 'border-exp bg-exp-soft' : tone === 'brand' ? 'border-brand bg-brand-soft' : 'border-ink bg-surface-2';
                    const iconCls = tone === 'exp' ? 'text-exp' : tone === 'brand' ? 'text-brand' : 'text-ink';
                    return (
                      <label
                        key={mode}
                        className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                          active ? activeCls : 'border-line hover:border-line-strong'
                        }`}
                      >
                        <input
                          type="radio"
                          name="restoreMode"
                          checked={active}
                          onChange={() => setRestoreMode(mode)}
                          className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-ink)]"
                        />
                        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconCls}`} />
                        <span className={`text-[12.5px] font-semibold leading-snug ${mode === 'replace' ? 'text-exp' : 'text-ink'}`}>{label}</span>
                      </label>
                    );
                  })}
                </div>

                {restoreMode === 'inspect' ? (
                  <Button variant="night" size="lg" block onClick={() => setInspectReport(preview)}>
                    <Eye className="w-[18px] h-[18px] text-accent" />
                    {t(lang, 'runInspectBtn')}
                  </Button>
                ) : (
                  <Button size="lg" block disabled={restoring || !canConfirmRestore} onClick={() => setConfirmRestoreOpen(true)}>
                    {restoring && <Loader2 className="w-[18px] h-[18px] animate-spin" />}
                    {t(lang, 'confirmRestoreBtn')}
                  </Button>
                )}

                {inspectReport && restoreMode === 'inspect' && (
                  <div className="rounded-2xl bg-surface-2 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[13px] font-semibold text-ink">{t(lang, 'inspectReportTitle')}</span>
                      {renderChecksumIndicator(inspectReport.checksumStatus)}
                    </div>
                    <p className="text-[11.5px] text-muted">{t(lang, 'inspectNoWritesNotice')}</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                      {[
                        { label: t(lang, 'recordsCountLabel'), value: Object.values(inspectReport.counts).reduce((a, b) => a + b, 0) },
                        { label: t(lang, 'duplicateBadge'), value: Object.values(inspectReport.duplicates).reduce((a, b) => a + b, 0) },
                        { label: t(lang, 'skippedConflictsLabel'), value: inspectReport.conflicts.length },
                        { label: t(lang, 'rejectedCountLabel'), value: inspectReport.rejectedRecords.length },
                      ].map((s) => (
                        <div key={s.label} className="rounded-xl bg-surface px-3 py-2">
                          <div className="text-[10.5px] text-muted leading-tight">{s.label}</div>
                          <div className="font-num text-[15px] font-semibold text-ink mt-0.5">{s.value}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {importReport && (
            <div className="rounded-2xl bg-brand-soft p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-brand">
                  <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
                  <span>{t(lang, 'importReportTitle')}</span>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="font-semibold text-muted">{getSourceFormatLabel(importReport)}</span>
                  <span aria-hidden="true" className="text-faint">
                    ·
                  </span>
                  {renderChecksumIndicator(importReport.checksumStatus)}
                </div>
              </div>

              {importReport.skippedConflicts > 0 && (
                <div className="text-[12px] font-semibold text-exp">
                  {t(lang, 'skippedConflictsLabel')}: <span className="font-num">{importReport.skippedConflicts}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {DISPLAY_SECTION_ORDER.map((key) => (
                  <div key={key} className="px-3 py-2.5 rounded-xl bg-surface">
                    <div className="text-[11px] text-muted leading-tight">{t(lang, SECTION_LABEL_KEYS[key])}</div>
                    <div className="mt-1 text-[11.5px] font-semibold font-num flex flex-col gap-0.5">
                      <span className="text-brand">
                        {t(lang, 'transferredLabel')}: {importReport.imported[key]}
                      </span>
                      {importReport.skippedDuplicates[key] > 0 && (
                        <span className="text-exp">
                          {t(lang, 'skippedDuplicatesLabel')}: {importReport.skippedDuplicates[key]}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {importReport.rejected.length > 0 && (
                <div className="pt-1">
                  <div className="text-[12px] font-semibold text-danger mb-1.5">
                    {t(lang, 'rejectedCountLabel')}: {importReport.rejected.length}
                  </div>
                  {renderRejectedList(importReport.rejected)}
                </div>
              )}
            </div>
          )}
        </section>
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
