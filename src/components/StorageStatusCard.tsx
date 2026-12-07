import React from 'react';
import { HardDrive, ShieldAlert, ShieldCheck } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { StorageStatus, formatBytes } from '../utils/storageStatus';
import { FintechCard } from './FintechPrimitives';

interface Props {
  lang: Lang;
  status: StorageStatus | null;
  onRetryPersist?: () => void;
}

export const StorageStatusCard: React.FC<Props> = ({ lang, status, onRetryPersist }) => {
  const persistence = status?.persistence ?? 'unknown';
  const granted = persistence === 'granted';
  const message =
    persistence === 'granted'
      ? t(lang, 'storagePersistGranted')
      : persistence === 'denied'
        ? t(lang, 'storagePersistDenied')
        : persistence === 'unsupported'
          ? t(lang, 'storagePersistUnsupported')
          : t(lang, 'storagePersistUnknown');

  return (
    <FintechCard className="p-4 space-y-2.5">
      <div className="flex items-center gap-2">
        <HardDrive className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
        <h3 className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white">{t(lang, 'storageTitle')}</h3>
      </div>
      <div
        className={`flex items-start gap-2 text-xs leading-relaxed ${
          granted ? 'text-[#065F46] dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'
        }`}
      >
        {granted ? <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" /> : <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />}
        <span>{message}</span>
      </div>
      {status && (status.usageBytes !== null || status.availableBytes !== null) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5C6863] dark:text-[#94A29C]">
          <span>
            {t(lang, 'storageUsage')}: <span dir="ltr" className="font-num font-semibold">{formatBytes(status.usageBytes)}</span>
          </span>
          <span>
            {t(lang, 'storageAvailable')}: <span dir="ltr" className="font-num font-semibold">{formatBytes(status.availableBytes)}</span>
          </span>
        </div>
      )}
      {status?.lowSpace && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-2.5 py-1.5 text-[11px] font-bold text-red-700 dark:text-red-300">
          {t(lang, 'storageLowSpace')}
        </div>
      )}
      <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">{t(lang, 'storageNotABackup')}</p>
      {!granted && persistence !== 'unsupported' && onRetryPersist && (
        <button
          type="button"
          onClick={onRetryPersist}
          className="min-h-[36px] px-3 rounded-lg border border-[#DCE2DE] dark:border-[#26312E] text-[11px] font-semibold hover:border-[#059669]"
        >
          {t(lang, 'storageRetry')}
        </button>
      )}
    </FintechCard>
  );
};
