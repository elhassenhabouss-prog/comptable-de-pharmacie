import { AppSettings } from '../types/accounting';

export type BackupReminder =
  | { kind: 'none' }
  | { kind: 'never' }
  | { kind: 'old'; daysSince: number };

/**
 * Decides whether to remind the user to export a backup outside the browser.
 * Only *confirmed* backups reset the reminder.
 */
export function computeBackupReminder(
  settings: Pick<AppSettings, 'lastBackupAt' | 'lastBackupStatus' | 'backupReminderDays'>,
  hasFinancialData: boolean,
  now: Date = new Date()
): BackupReminder {
  const interval = settings.backupReminderDays ?? 7;
  if (interval <= 0 || !hasFinancialData) return { kind: 'none' };
  const confirmed = settings.lastBackupAt && settings.lastBackupStatus !== 'unconfirmed';
  if (!confirmed || !settings.lastBackupAt) return { kind: 'never' };
  const last = new Date(settings.lastBackupAt).getTime();
  if (!Number.isFinite(last)) return { kind: 'never' };
  const daysSince = Math.floor((now.getTime() - last) / (24 * 60 * 60 * 1000));
  return daysSince >= interval ? { kind: 'old', daysSince } : { kind: 'none' };
}

const SNOOZE_KEY = 'pharmacy-backup-reminder-snoozed-on';

/** Per-device convenience only: hides the banner until tomorrow. */
export function isReminderSnoozedToday(today: string): boolean {
  try {
    return localStorage.getItem(SNOOZE_KEY) === today;
  } catch {
    return false;
  }
}

export function snoozeReminderForToday(today: string): void {
  try {
    localStorage.setItem(SNOOZE_KEY, today);
  } catch {
    // ignore
  }
}
