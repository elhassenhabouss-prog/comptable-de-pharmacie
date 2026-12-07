import React from 'react';
import { HardDriveDownload } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { BackupReminder } from '../utils/backupReminder';
import { Button } from './FintechPrimitives';

interface Props {
  lang: Lang;
  reminder: BackupReminder;
  lowSpace: boolean;
  onBackupNow: () => void;
  onLater: () => void;
}

export const BackupReminderBanner: React.FC<Props> = ({ lang, reminder, lowSpace, onBackupNow, onLater }) => {
  if (reminder.kind === 'none') return null;
  const text =
    reminder.kind === 'never'
      ? t(lang, 'backupReminderNever')
      : `${t(lang, 'backupReminderOld')}: ${reminder.daysSince} ${t(lang, 'backupReminderDaysUnit')}`;
  return (
    <div role="status" className="ph-card !rounded-2xl ps-3 pe-2 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="w-9 h-9 rounded-xl bg-accent-soft text-[#8A5A12] dark:text-accent flex items-center justify-center shrink-0">
        <HardDriveDownload className="w-[18px] h-[18px]" />
      </span>
      <span className="flex-1 min-w-[180px] text-[12.5px] font-medium text-ink-2 leading-snug">
        {text}
        {lowSpace ? <span className="text-danger"> · {t(lang, 'storageLowSpace')}</span> : null}
      </span>
      <span className="flex items-center gap-1 ms-auto">
        <Button variant="ghost" size="sm" onClick={onLater}>
          {t(lang, 'backupReminderLater')}
        </Button>
        <Button variant="night" size="sm" onClick={onBackupNow}>
          {t(lang, 'backupReminderAction')}
        </Button>
      </span>
    </div>
  );
};
