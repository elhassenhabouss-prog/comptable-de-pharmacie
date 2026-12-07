import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Lock } from 'lucide-react';
import { SECURITY_SETTINGS_KEY, readSettingValue, writeSettingValue } from '../db/indexedDb';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import {
  PIN_MAX_LENGTH,
  isPinRecord,
  loadThrottle,
  registerFailure,
  resetThrottle,
  saveThrottle,
  verifyPin,
  verifyRecoveryCode,
} from '../utils/pinLock';

interface Props {
  lang: Lang;
  onUnlock: () => void;
}

export const LockScreen: React.FC<Props> = ({ lang, onUnlock }) => {
  const [pin, setPin] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recovery, setRecovery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [throttle, setThrottle] = useState(loadThrottle);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [recoveryMode]);

  useEffect(() => {
    if (throttle.lockedUntil <= now) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [throttle.lockedUntil, now]);

  const waitSeconds = Math.max(0, Math.ceil((throttle.lockedUntil - now) / 1000));

  const fail = (msgKey: 'pinWrong' | 'recoveryWrong') => {
    const next = registerFailure(throttle);
    saveThrottle(next);
    setThrottle(next);
    setNow(Date.now());
    setError(t(lang, msgKey));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || waitSeconds > 0) return;
    setError(null);
    try {
      setBusy(true);
      const record = await readSettingValue<unknown>(SECURITY_SETTINGS_KEY);
      if (!isPinRecord(record)) {
        onUnlock(); // PIN removed elsewhere
        return;
      }
      if (recoveryMode) {
        if (await verifyRecoveryCode(record, recovery)) {
          // Recovery code is single-use: remove the PIN; user can set a new one in settings.
          await writeSettingValue(SECURITY_SETTINGS_KEY, null);
          resetThrottle();
          onUnlock();
        } else {
          fail('recoveryWrong');
        }
      } else if (await verifyPin(record, pin)) {
        resetThrottle();
        onUnlock();
      } else {
        fail('pinWrong');
        setPin('');
      }
    } catch {
      setError(t(lang, 'saveError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#FAF9F6] dark:bg-[#0B0F0E] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-title"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] p-5 shadow-xl space-y-4 text-center"
      >
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#059669] dark:text-emerald-400 flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <h2 id="lock-title" className="text-base font-bold text-[#131B18] dark:text-white">
          {t(lang, 'lockTitle')}
        </h2>
        {recoveryMode ? (
          <input
            ref={inputRef}
            type="text"
            autoComplete="off"
            dir="ltr"
            value={recovery}
            onChange={(e) => setRecovery(e.target.value.toUpperCase())}
            placeholder="XXXX-XXXX-XXXX"
            aria-label={t(lang, 'recoveryCodeLabel')}
            className="w-full h-[48px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-center font-num tracking-widest"
          />
        ) : (
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            maxLength={PIN_MAX_LENGTH}
            dir="ltr"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            aria-label={t(lang, 'pinCurrent')}
            className="w-full h-[48px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-center text-lg font-num tracking-[0.5em]"
          />
        )}
        {waitSeconds > 0 && (
          <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
            {t(lang, 'pinThrottled')} <span className="font-num">{waitSeconds}</span>s
          </p>
        )}
        {error && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={busy || waitSeconds > 0}
          className="w-full min-h-[46px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2"
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {t(lang, 'unlockBtn')}
        </button>
        <button
          type="button"
          onClick={() => {
            setRecoveryMode((m) => !m);
            setError(null);
          }}
          className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 hover:underline"
        >
          {recoveryMode ? t(lang, 'usePinInstead') : t(lang, 'forgotPin')}
        </button>
      </form>
    </div>
  );
};
