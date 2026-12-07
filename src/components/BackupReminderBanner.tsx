import React from 'react';
import { HardDriveDownload } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { BackupReminder } from '../utils/backupReminder';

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
    <div
      role="status"
      className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200"
    >
      <span className="flex items-center gap-2 min-w-0">
        <HardDriveDownload className="w-4 h-4 shrink-0" />
        <span className="leading-snug">
          {text}
          {lowSpace ? ` · ${t(lang, 'storageLowSpace')}` : ''}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onLater}
          className="min-h-[34px] px-2.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40"
        >
          {t(lang, 'backupReminderLater')}
        </button>
        <button
          type="button"
          onClick={onBackupNow}
          className="min-h-[34px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] text-white"
        >
          {t(lang, 'backupReminderAction')}
        </button>
      </span>
    </div>
  );
};
