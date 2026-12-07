import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { applyPendingUpdate, dismissUpdate, getUpdateState, subscribeUpdate } from '../utils/pwaUpdate';
import { hasUnsavedChanges, subscribeUnsaved } from '../utils/unsavedGuard';

export const UpdateBanner: React.FC<{ lang: Lang }> = ({ lang }) => {
  const [needRefresh, setNeedRefresh] = useState(getUpdateState().needRefresh);
  const [unsaved, setUnsavedState] = useState(hasUnsavedChanges());
  const [busy, setBusy] = useState(false);
  const [blockedMsg, setBlockedMsg] = useState(false);

  useEffect(() => subscribeUpdate((s) => setNeedRefresh(s.needRefresh)), []);
  useEffect(
    () =>
      subscribeUnsaved((d) => {
        setUnsavedState(d);
        if (!d) setBlockedMsg(false);
      }),
    []
  );

  if (!needRefresh) return null;

  const handleUpdate = async () => {
    setBusy(true);
    const res = await applyPendingUpdate();
    if (res !== 'applied') {
      setBusy(false);
      setBlockedMsg(res === 'blocked-unsaved');
    }
  };

  return (
    <div
      role="status"
      className="rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-700/50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#065F46] dark:text-emerald-200"
    >
      <span className="flex items-center gap-2 min-w-0">
        <RefreshCw className="w-4 h-4 shrink-0" />
        <span className="leading-snug">
          {t(lang, 'updateAvailable')}
          {(blockedMsg || unsaved) && (
            <span className="block text-[11px] font-medium text-amber-800 dark:text-amber-300">{t(lang, 'updateBlockedUnsaved')}</span>
          )}
        </span>
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        <button type="button" onClick={dismissUpdate} className="min-h-[34px] px-2.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/40">
          {t(lang, 'backupReminderLater')}
        </button>
        <button
          type="button"
          disabled={busy || unsaved}
          onClick={() => void handleUpdate()}
          className="min-h-[34px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white flex items-center gap-1.5"
        >
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {t(lang, 'updateNow')}
        </button>
      </span>
    </div>
  );
};
