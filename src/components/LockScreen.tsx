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
      className="fixed inset-0 z-[100] flex items-center justify-center bg-night p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lock-title"
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(70% 50% at 50% 0%, rgba(60,196,142,0.22), transparent 70%), radial-gradient(60% 40% at 50% 100%, rgba(242,190,95,0.12), transparent 70%)',
        }}
      />
      <form onSubmit={(e) => void handleSubmit(e)} className="relative w-full max-w-[340px] text-center">
        <div className="mx-auto w-16 h-16 rounded-[1.4rem] bg-white/8 border border-white/10 text-[#3CC48E] flex items-center justify-center">
          <Lock className="w-7 h-7" strokeWidth={1.8} />
        </div>
        <h2 id="lock-title" className="mt-5 text-[20px] font-semibold text-white">
          {t(lang, 'lockTitle')}
        </h2>

        <div className="mt-6 rounded-[1.5rem] bg-white/[0.06] border border-white/10 p-4 space-y-3 backdrop-blur-sm">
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
              className="w-full h-14 px-3 rounded-2xl bg-black/25 border border-white/15 text-white placeholder:text-white/30 text-center font-num tracking-widest focus:outline-none focus:border-[#3CC48E]"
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
              className="w-full h-14 px-3 rounded-2xl bg-black/25 border border-white/15 text-white placeholder:text-white/30 text-center text-[22px] font-num tracking-[0.6em] focus:outline-none focus:border-[#3CC48E]"
            />
          )}
          {waitSeconds > 0 && (
            <p className="text-xs font-semibold text-accent">
              {t(lang, 'pinThrottled')} <span className="font-num">{waitSeconds}</span>s
            </p>
          )}
          {error && <p className="text-xs font-semibold text-[#FF8A7E]">{error}</p>}
          <button
            type="submit"
            disabled={busy || waitSeconds > 0}
            className="w-full h-[52px] rounded-2xl bg-[#3CC48E] hover:bg-[#52D09E] disabled:opacity-60 text-[#04231A] text-[15px] font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {t(lang, 'unlockBtn')}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setRecoveryMode((m) => !m);
            setError(null);
          }}
          className="mt-4 h-10 px-4 rounded-xl text-[12px] font-semibold text-white/70 hover:text-white hover:bg-white/5"
        >
          {recoveryMode ? t(lang, 'usePinInstead') : t(lang, 'forgotPin')}
        </button>
      </form>
    </div>
  );
};
