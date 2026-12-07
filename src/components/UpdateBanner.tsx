import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { applyPendingUpdate, dismissUpdate, getUpdateState, subscribeUpdate } from '../utils/pwaUpdate';
import { hasUnsavedChanges, subscribeUnsaved } from '../utils/unsavedGuard';
import { Button } from './FintechPrimitives';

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
    <div role="status" className="rounded-2xl bg-night text-white ps-3 pe-2 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="w-9 h-9 rounded-xl bg-white/10 text-[#3CC48E] flex items-center justify-center shrink-0">
        <RefreshCw className="w-[18px] h-[18px]" />
      </span>
      <span className="flex-1 min-w-[180px] text-[12.5px] font-medium leading-snug">
        {t(lang, 'updateAvailable')}
        {(blockedMsg || unsaved) && <span className="block text-[11px] font-normal text-accent mt-0.5">{t(lang, 'updateBlockedUnsaved')}</span>}
      </span>
      <span className="flex items-center gap-1 ms-auto">
        <button type="button" onClick={dismissUpdate} className="h-9 px-3 rounded-xl text-xs font-semibold text-white/75 hover:bg-white/10">
          {t(lang, 'backupReminderLater')}
        </button>
        <Button size="sm" disabled={busy || unsaved} onClick={() => void handleUpdate()} className="dark:!text-on-brand">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {t(lang, 'updateNow')}
        </Button>
      </span>
    </div>
  );
};
