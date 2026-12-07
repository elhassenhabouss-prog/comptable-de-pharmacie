import React from 'react';
import { HardDrive, ShieldAlert, ShieldCheck } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { StorageStatus, formatBytes } from '../utils/storageStatus';
import { Button, FintechCard, Notice, SectionHeader } from './FintechPrimitives';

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
    <FintechCard className="p-4 sm:p-5 space-y-3.5">
      <SectionHeader icon={HardDrive} title={t(lang, 'storageTitle')} />
      <Notice tone={granted ? 'success' : 'warn'} icon={granted ? ShieldCheck : ShieldAlert}>
        {message}
      </Notice>
      {status && (status.usageBytes !== null || status.availableBytes !== null) && (
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
            <div className="text-[11px] text-muted">{t(lang, 'storageUsage')}</div>
            <div dir="ltr" className="font-num text-[14px] font-semibold text-ink mt-0.5 text-end">
              {formatBytes(status.usageBytes)}
            </div>
          </div>
          <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
            <div className="text-[11px] text-muted">{t(lang, 'storageAvailable')}</div>
            <div dir="ltr" className="font-num text-[14px] font-semibold text-ink mt-0.5 text-end">
              {formatBytes(status.availableBytes)}
            </div>
          </div>
        </div>
      )}
      {status?.lowSpace && <Notice tone="danger">{t(lang, 'storageLowSpace')}</Notice>}
      <p className="text-[11.5px] text-muted leading-relaxed">{t(lang, 'storageNotABackup')}</p>
      {!granted && persistence !== 'unsupported' && onRetryPersist && (
        <Button variant="secondary" size="sm" onClick={onRetryPersist}>
          {t(lang, 'storageRetry')}
        </Button>
      )}
    </FintechCard>
  );
};
