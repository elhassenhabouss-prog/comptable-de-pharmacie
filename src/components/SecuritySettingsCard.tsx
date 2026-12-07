import React, { useEffect, useState } from 'react';
import { KeyRound, Loader2, Lock, ShieldAlert } from 'lucide-react';
import { SECURITY_SETTINGS_KEY, readSettingValue, writeSettingValue } from '../db/indexedDb';
import { t } from '../i18n/translations';
import { AppSettings, Lang } from '../types/accounting';
import { PIN_MAX_LENGTH, PIN_MIN_LENGTH, createPinRecord, isPinRecord, isValidPinFormat, verifyPin } from '../utils/pinLock';
import { Badge, Button, Dot, FieldLabel, FintechCard, Notice, SectionHeader, fieldClass } from './FintechPrimitives';

interface Props {
  lang: Lang;
  settings: AppSettings;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onPinStateChange?: (enabled: boolean) => void;
}

const AUTO_LOCK_OPTIONS = [0, 1, 5, 15, 30, 60];

const inputCls = 'ph-field h-12 px-3.5 text-[15px] bg-surface font-num tracking-widest';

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
    <FintechCard className="overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-line-soft">
        <SectionHeader
          icon={Lock}
          title={t(lang, 'securityTitle')}
          action={
            pinEnabled === null ? null : (
              <Badge tone={pinEnabled ? 'brand' : 'neutral'}>
                <Dot className={pinEnabled ? 'bg-brand' : 'bg-faint'} />
                {t(lang, 'pinStatus')}: {pinEnabled ? t(lang, 'pinOn') : t(lang, 'pinOff')}
              </Badge>
            )
          }
        />
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        <Notice tone="warn" icon={ShieldAlert}>
          {t(lang, 'pinNotEncryptionNote')}
        </Notice>

        {recoveryCode && (
          <div className="rounded-xl border border-line bg-navy-soft p-4 space-y-3">
            <p className="text-[13px] font-semibold text-ink">{t(lang, 'pinRecoveryTitle')}</p>
            <p dir="ltr" className="font-num text-[20px] font-semibold tracking-[0.2em] text-center text-ink select-all rounded-lg bg-surface border border-line py-3">
              {recoveryCode}
            </p>
            <p className="text-[12px] text-muted leading-relaxed">{t(lang, 'pinRecoveryHint')}</p>
            <button
              type="button"
              onClick={() => setRecoveryCode(null)}
              className="h-10 px-4 rounded-lg bg-brand hover:bg-brand-hover text-white dark:text-on-navy text-[13px] font-semibold"
            >
              {t(lang, 'pinRecoverySaved')}
            </button>
          </div>
        )}

        {mode === 'idle' && pinEnabled !== null && (
          <Button variant={pinEnabled ? 'secondary' : 'night'} icon={KeyRound} onClick={() => setMode(pinEnabled ? 'disable' : 'enable')}>
            {pinEnabled ? t(lang, 'pinDisableBtn') : t(lang, 'pinEnableBtn')}
          </Button>
        )}

        {mode === 'enable' && (
          <form onSubmit={(e) => void handleEnable(e)} className="rounded-xl bg-surface-2 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
            <div className="sm:col-span-2 grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={reset} className="bg-surface">
                {t(lang, 'cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {t(lang, 'pinEnableBtn')}
              </Button>
            </div>
          </form>
        )}

        {mode === 'disable' && (
          <form onSubmit={(e) => void handleDisable(e)} className="rounded-xl bg-surface-2 p-3.5 space-y-2.5">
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
            <div className="grid grid-cols-2 gap-2">
              <Button variant="soft" onClick={reset} className="bg-surface">
                {t(lang, 'cancel')}
              </Button>
              <Button type="submit" variant="danger" disabled={busy}>
                {t(lang, 'pinDisableBtn')}
              </Button>
            </div>
          </form>
        )}

        {error && (
          <Notice tone="danger" role="alert">
            {error}
          </Notice>
        )}
      </div>

      <div className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-line-soft bg-surface-2/50">
        <div>
          <FieldLabel htmlFor="sec-autolock">{t(lang, 'autoLockLabel')}</FieldLabel>
          <select
            id="sec-autolock"
            value={settings.autoLockMinutes ?? 0}
            disabled={!pinEnabled}
            onChange={(e) => void saveAutoLock(Number(e.target.value))}
            className={fieldClass('text-sm bg-surface disabled:opacity-50')}
          >
            {AUTO_LOCK_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m === 0 ? t(lang, 'autoLockOff') : `${m} ${t(lang, 'minutesUnit')}`}
              </option>
            ))}
          </select>
        </div>
        <div>
          <FieldLabel htmlFor="sec-reminder">{t(lang, 'backupReminderSetting')}</FieldLabel>
          <div className="flex gap-2">
            <input
              id="sec-reminder"
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={reminderDays}
              onChange={(e) => setReminderDays(e.target.value.replace(/\D/g, '').slice(0, 3))}
              className={fieldClass('flex-1 min-w-0 text-sm font-num bg-surface')}
            />
            <Button variant="night" onClick={() => void saveReminder()} className="!h-12">
              {t(lang, 'save')}
            </Button>
          </div>
        </div>
      </div>
    </FintechCard>
  );
};
