import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2, Lock, ShieldAlert } from 'lucide-react';
import { SECURITY_SETTINGS_KEY, readSettingValue, writeSettingValue } from '../db/indexedDb';
import { t } from '../i18n/translations';
import { AppSettings, Lang } from '../types/accounting';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH, createPinRecord, isPinRecord, isValidPinFormat, verifyPin } from '../utils/pinLock';
import { FintechCard } from './FintechPrimitives';

interface Props {
  lang: Lang;
  settings: AppSettings;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onPinStateChange?: (enabled: boolean) => void;
}

const AUTO_LOCK_OPTIONS = [0, 1, 5, 15, 30, 60];

const inputCls =
  'w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num tracking-widest';

export const SecuritySettingsCard: React.FC<Props> = ({ lang, settings, onSaveSettings, onNotify, onPinStateChange }) => {
  const [pinEnabled, setPinEnabled] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'idle' | 'enable' | 'disable'>('idle');
  const [pin1, setPin1] = useState('');
  const [pin2, setPin2] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [reminderDays, setReminderDays] = useState(String(settings.backupReminderDays ?? 7));

  useEffect(() => {
    void readSettingValue<unknown>(SECURITY_SETTINGS_KEY)
      .then((v) => setPinEnabled(isPinRecord(v)))
      .catch(() => setPinEnabled(false));
  }, []);

  useEffect(() => {
    setReminderDays(String(settings.backupReminderDays ?? 7));
  }, [settings.backupReminderDays]);

  const reset = () => {
    setMode('idle');
    setPin1('');
    setPin2('');
    setCurrentPin('');
    setError(null);
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!isValidPinFormat(pin1)) {
      setError(t(lang, 'pinFormatError'));
      return;
    }
    if (pin1 !== pin2) {
      setError(t(lang, 'pinMismatch'));
      return;
    }
    try {
      setBusy(true);
      const { record, recoveryCode: code } = await createPinRecord(pin1);
      await writeSettingValue(SECURITY_SETTINGS_KEY, record);
      setPinEnabled(true);
      setRecoveryCode(code);
      onPinStateChange?.(true);
      reset();
      onNotify('success', t(lang, 'pinEnabled'));
    } catch {
      setError(t(lang, 'errCryptoUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    try {
      setBusy(true);
      const record = await readSettingValue<unknown>(SECURITY_SETTINGS_KEY);
      if (!isPinRecord(record) || !(await verifyPin(record, currentPin))) {
        setError(t(lang, 'pinWrong'));
        return;
      }
      await writeSettingValue(SECURITY_SETTINGS_KEY, null);
      setPinEnabled(false);
      onPinStateChange?.(false);
      reset();
      onNotify('success', t(lang, 'pinDisabled'));
    } catch {
      setError(t(lang, 'saveError'));
    } finally {
      setBusy(false);
    }
  };

  const saveAutoLock = async (minutes: number) => {
    try {
      await onSaveSettings({ autoLockMinutes: minutes });
    } catch {
      onNotify('error', t(lang, 'errSettingsSave'));
    }
  };

  const saveReminder = async () => {
    const n = Number(reminderDays);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      onNotify('error', t(lang, 'errInvalidInt'));
      return;
    }
    try {
      await onSaveSettings({ backupReminderDays: n });
      onNotify('success', t(lang, 'saveSuccess'));
    } catch {
      onNotify('error', t(lang, 'errSettingsSave'));
    }
  };

  return (
    <FintechCard className="p-4 sm:p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Lock className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
        <h3 className="text-sm font-bold text-[#131B18] dark:text-white">{t(lang, 'securityTitle')}</h3>
      </div>

      <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200 flex items-start gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{t(lang, 'pinNotEncryptionNote')}</span>
      </div>

      {recoveryCode && (
        <div className="rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 border border-emerald-300 dark:border-emerald-700 p-3 space-y-2">
          <p className="text-xs font-bold text-[#065F46] dark:text-emerald-200">{t(lang, 'pinRecoveryTitle')}</p>
          <p dir="ltr" className="font-num text-lg font-bold tracking-widest text-center text-[#131B18] dark:text-white select-all">
            {recoveryCode}
          </p>
          <p className="text-[11px] text-[#065F46] dark:text-emerald-300 leading-relaxed">{t(lang, 'pinRecoveryHint')}</p>
          <button
            type="button"
            onClick={() => setRecoveryCode(null)}
            className="min-h-[36px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold"
          >
            {t(lang, 'pinRecoverySaved')}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#131B18] dark:text-[#E5EBE8]">
          {t(lang, 'pinStatus')}:{' '}
          {pinEnabled === null ? '…' : pinEnabled ? t(lang, 'pinOn') : t(lang, 'pinOff')}
        </span>
        {mode === 'idle' && pinEnabled !== null && (
          <button
            type="button"
            onClick={() => setMode(pinEnabled ? 'disable' : 'enable')}
            className="min-h-[40px] px-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] hover:border-[#059669] font-bold flex items-center gap-1.5"
          >
            <KeyRound className="w-4 h-4 text-[#059669]" />
            {pinEnabled ? t(lang, 'pinDisableBtn') : t(lang, 'pinEnableBtn')}
          </button>
        )}
      </div>

      {mode === 'enable' && (
        <form onSubmit={(e) => void handleEnable(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={PIN_MAX_LENGTH}
            value={pin1}
            onChange={(e) => setPin1(e.target.value.replace(/\D/g, ''))}
            placeholder={`${t(lang, 'pinNew')} (${PIN_MIN_LENGTH}-${PIN_MAX_LENGTH})`}
            aria-label={t(lang, 'pinNew')}
            className={inputCls}
            dir="ltr"
          />
          <input
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            maxLength={PIN_MAX_LENGTH}
            value={pin2}
            onChange={(e) => setPin2(e.target.value.replace(/\D/g, ''))}
            placeholder={t(lang, 'pinConfirm')}
            aria-label={t(lang, 'pinConfirm')}
            className={inputCls}
            dir="ltr"
          />
          <div className="sm:col-span-2 flex gap-2 justify-end">
            <button type="button" onClick={reset} className="min-h-[40px] px-3.5 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-xs font-semibold">
              {t(lang, 'cancel')}
            </button>
            <button type="submit" disabled={busy} className="min-h-[40px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />}
              {t(lang, 'pinEnableBtn')}
            </button>
          </div>
        </form>
      )}

      {mode === 'disable' && (
        <form onSubmit={(e) => void handleDisable(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={PIN_MAX_LENGTH}
            value={currentPin}
            onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
            placeholder={t(lang, 'pinCurrent')}
            aria-label={t(lang, 'pinCurrent')}
            className={inputCls}
            dir="ltr"
          />
          <button type="button" onClick={reset} className="min-h-[44px] px-3.5 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-xs font-semibold">
            {t(lang, 'cancel')}
          </button>
          <button type="submit" disabled={busy} className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-bold">
            {t(lang, 'pinDisableBtn')}
          </button>
        </form>
      )}

      {error && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[#EDF0ED] dark:border-[#222D2A]">
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="block">{t(lang, 'autoLockLabel')}</span>
          <select
            value={settings.autoLockMinutes ?? 0}
            disabled={!pinEnabled}
            onChange={(e) => void saveAutoLock(Number(e.target.value))}
            className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] disabled:opacity-50"
          >
            {AUTO_LOCK_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? t(lang, 'autoLockOff') : `${m} ${t(lang, 'minutesUnit')}`}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5 text-xs font-semibold">
          <span className="block">{t(lang, 'backupReminderSetting')}</span>
          <span className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={reminderDays}
              onChange={(e) => setReminderDays(e.target.value.replace(/\D/g, '').slice(0, 3))}
              className="flex-1 h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] font-num"
            />
            <button type="button" onClick={() => void saveReminder()} className="min-h-[44px] px-3.5 rounded-xl bg-[#18221E] dark:bg-[#23312C] text-white text-xs font-bold">
              {t(lang, 'save')}
            </button>
          </span>
        </label>
      </div>
    </FintechCard>
  );
};
