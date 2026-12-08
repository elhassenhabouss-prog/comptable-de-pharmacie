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
    <div role="status" className="rounded-md border-s-[3px] border-s-accent bg-accent-soft ps-3 pe-1.5 py-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <HardDriveDownload className="w-[18px] h-[18px] shrink-0 text-[#8A4F22] dark:text-accent" />
      <span className="flex-1 min-w-[170px] py-1 text-[13px] text-ink-2 leading-snug">
        {text}
        {lowSpace ? <span className="text-danger"> · {t(lang, 'storageLowSpace')}</span> : null}
      </span>
      <span className="flex items-center ms-auto">
        <Button variant="ghost" size="sm" onClick={onLater} className="!text-muted">
          {t(lang, 'backupReminderLater')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onBackupNow} className="!text-ink font-semibold">
          {t(lang, 'backupReminderAction')}
        </Button>
      </span>
    </div>
  );
};
