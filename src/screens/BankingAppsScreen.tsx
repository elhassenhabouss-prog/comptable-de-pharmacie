import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  ChevronLeft,
  ChevronRight,
  Check,
  Coins,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Landmark,
  Plus,
  QrCode,
  Save,
  Settings2,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  AmountField,
  Badge,
  Button,
  DateText,
  Dot,
  EmptyState,
  FieldLabel,
  IconButton,
  ModalShell,
  MoneyText,
  Notice,

  fieldClass,
} from '../components/FintechPrimitives';
import { t } from '../i18n/translations';
import {
  BankAppEntry,
  BankAppIconKey,
  BankAppId,
  BankAppMeta,
  DEFAULT_BANK_APPS,
  DailyRecord,
  Lang,
} from '../types/accounting';
import {
  calculateBankAppsTotal,
  calculateTotalDailySales,
  generateId,
  getTodayISO,
  isValidISODate,
  parseSafeInteger,
  resolveBankAppList,
  sanitizeText,
} from '../utils/accounting';
import { getBankAppLabel } from '../utils/bankApps';
import { errorMessage } from '../i18n/translations';
import { setUnsaved } from '../utils/unsavedGuard';

interface BankingAppsScreenProps {
  lang: Lang;
  currency: string;
  dailyRecords: DailyRecord[];
  bankEntries: BankAppEntry[];
  bankApps: BankAppMeta[];
  onSaveBankEntry: (entry: BankAppEntry) => Promise<void>;
  onDeleteBankEntry: (id: string) => Promise<void>;
  onSaveBankApp: (app: BankAppMeta) => Promise<void>;
  onReorderBankApps: (apps: BankAppMeta[]) => Promise<void>;
  onDeleteCustomBankApp: (appId: string) => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

const COLOR_PRESETS = [
  '#059669',
  '#0D9488',
  '#0284C7',
  '#1F2937',
  '#D97706',
  '#6366F1',
  '#EC4899',
  '#7C3AED',
];

const ICON_OPTIONS: Array<{ key: BankAppIconKey; Icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'smartphone', Icon: Smartphone },
  { key: 'wallet', Icon: Wallet },
  { key: 'credit-card', Icon: CreditCard },
  { key: 'building', Icon: Building2 },
  { key: 'landmark', Icon: Landmark },
  { key: 'qr-code', Icon: QrCode },
  { key: 'coins', Icon: Coins },
  { key: 'globe', Icon: Globe },
];

function renderAppIcon(iconKey: BankAppIconKey | undefined, className = 'w-4 h-4') {
  const found = ICON_OPTIONS.find((item) => item.key === iconKey);
  const IconComp = found ? found.Icon : CreditCard;
  return <IconComp className={className} />;
}

export const BankingAppsScreen: React.FC<BankingAppsScreenProps> = ({
  lang,
  currency,
  dailyRecords,
  bankEntries,
  bankApps,
  onSaveBankEntry,
  onDeleteBankEntry,
  onSaveBankApp,
  onReorderBankApps,
  onDeleteCustomBankApp,
  onNotify,
}) => {
  const resolvedApps = useMemo(
    () => resolveBankAppList(bankApps, bankEntries),
    [bankApps, bankEntries]
  );

  const visibleApps = useMemo(
    () => resolvedApps.filter((a) => !a.hidden),
    [resolvedApps]
  );

  const [date, setDate] = useState<string>(getTodayISO());
  const [selectedAppId, setSelectedAppId] = useState<BankAppId>(
    () => visibleApps[0]?.id || resolvedApps[0]?.id || 'bankily'
  );
  const [amountStr, setAmountStr] = useState<string>('');
  const [note, setNote] = useState<string>('');
  const [editingEntry, setEditingEntry] = useState<BankAppEntry | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BankAppEntry | null>(null);

  const [manageOpen, setManageOpen] = useState(false);
  const [editingAppMeta, setEditingAppMeta] = useState<BankAppMeta | null>(null);
  const [appNameAr, setAppNameAr] = useState('');
  const [appNameFr, setAppNameFr] = useState('');
  const [appColor, setAppColor] = useState(COLOR_PRESETS[0]);
  const [appIcon, setAppIcon] = useState<BankAppIconKey>('smartphone');
  const [appFormError, setAppFormError] = useState<string | null>(null);
  const [savingAppMeta, setSavingAppMeta] = useState(false);
  const [deleteAppTarget, setDeleteAppTarget] = useState<BankAppMeta | null>(null);

  // A typed but unsaved bank amount counts as unsaved financial input.
  useEffect(() => {
    setUnsaved('bank-entry-form', amountStr.trim() !== '' || !!editingEntry);
    return () => setUnsaved('bank-entry-form', false);
  }, [amountStr, editingEntry]);

  const effectiveAppId = useMemo(() => {
    if (editingEntry) return editingEntry.appId;
    if (visibleApps.some((a) => a.id === selectedAppId)) return selectedAppId;
    return visibleApps[0]?.id || selectedAppId;
  }, [editingEntry, visibleApps, selectedAppId]);

  const txCountByApp = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of bankEntries) {
      counts.set(e.appId, (counts.get(e.appId) || 0) + 1);
    }
    return counts;
  }, [bankEntries]);

  const dateEntries = useMemo(
    () => bankEntries.filter((e) => e.date === date),
    [bankEntries, date]
  );

  const duplicateEntry = useMemo(
    () =>
      bankEntries.find(
        (e) =>
          e.date === date &&
          e.appId === effectiveAppId &&
          (!editingEntry || e.id !== editingEntry.id)
      ) || null,
    [bankEntries, date, effectiveAppId, editingEntry]
  );

  const bankAppsTotal = useMemo(() => calculateBankAppsTotal(dateEntries), [dateEntries]);

  const dailyCashRecord = useMemo(
    () => dailyRecords.find((r) => r.date === date) || null,
    [dailyRecords, date]
  );
  const cashSales = dailyCashRecord?.cashSalesResult ?? 0;
  const totalDailySales = calculateTotalDailySales(cashSales, bankAppsTotal);

  const activeAppMeta = useMemo(
    () =>
      resolvedApps.find((a) => a.id === effectiveAppId) ||
      visibleApps[0] ||
      resolvedApps[0] ||
      DEFAULT_BANK_APPS[0],
    [resolvedApps, visibleApps, effectiveAppId]
  );

  const getAppLabel = (id: BankAppId) => {
    const app = resolvedApps.find((a) => a.id === id);
    if (!app) return id;
    return getBankAppLabel(app, lang, ` (${t(lang, 'archivedBadge')})`);
  };

  const handleStartEdit = (entry: BankAppEntry) => {
    setEditingEntry(entry);
    setDate(entry.date);
    setSelectedAppId(entry.appId);
    setAmountStr(String(entry.amount));
    setNote(entry.note || '');
    setFormError(null);
  };

  const handleCancelEdit = () => {
    setEditingEntry(null);
    setAmountStr('');
    setNote('');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);

    if (!editingEntry && visibleApps.length === 0) {
      setFormError(t(lang, 'noVisibleBankApps'));
      return;
    }

    if (!isValidISODate(date)) {
      setFormError(t(lang, 'errInvalidDate'));
      return;
    }

    const parsed = parseSafeInteger(amountStr, { allowZero: true });
    if (!parsed.ok) {
      setFormError(t(lang, 'errInvalidInt'));
      return;
    }

    if (duplicateEntry) {
      setFormError(t(lang, 'errDuplicateBank'));
      return;
    }

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const now = new Date().toISOString();
    const entry: BankAppEntry = {
      id: editingEntry ? editingEntry.id : generateId(),
      date,
      appId: effectiveAppId,
      amount: parsed.value,
      note: sanitizeText(note, 200),
      createdAt: editingEntry ? editingEntry.createdAt : now,
      updatedAt: now,
    };

    try {
      setSaving(true);
      await onSaveBankEntry(entry);
      setEditingEntry(null);
      setAmountStr('');
      setNote('');
      onNotify('success', t(lang, 'saveSuccess'));
    } catch (err) {
      const msg = errorMessage(lang, err);
      setFormError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await onDeleteBankEntry(deleteTarget.id);
      if (editingEntry?.id === deleteTarget.id) handleCancelEdit();
      setDeleteTarget(null);
      onNotify('success', t(lang, 'deleteSuccess'));
    } catch {
      onNotify('error', t(lang, 'saveError'));
    }
  };

  const resetAppForm = () => {
    setEditingAppMeta(null);
    setAppNameAr('');
    setAppNameFr('');
    setAppColor(COLOR_PRESETS[0]);
    setAppIcon('smartphone');
    setAppFormError(null);
  };

  const openManageModal = () => {
    resetAppForm();
    setManageOpen(true);
  };

  const handleStartEditAppMeta = (app: BankAppMeta) => {
    setEditingAppMeta(app);
    setAppNameAr(app.nameAr);
    setAppNameFr(app.nameFr);
    setAppColor(app.color || COLOR_PRESETS[0]);
    setAppIcon(app.icon || 'credit-card');
    setAppFormError(null);
  };

  const handleSaveAppMetaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAppMeta) return;
    setAppFormError(null);

    const cleanAr = sanitizeText(appNameAr, 60);
    if (!cleanAr) {
      setAppFormError(t(lang, 'errEmptyField'));
      return;
    }
    const cleanFr = sanitizeText(appNameFr, 60) || cleanAr;
    const now = new Date().toISOString();

    const meta: BankAppMeta = editingAppMeta
      ? {
          ...editingAppMeta,
          nameAr: cleanAr,
          nameFr: cleanFr,
          shortName: cleanFr,
          color: appColor,
          icon: appIcon,
          updatedAt: now,
        }
      : {
          id: `custom-${generateId()}`,
          nameAr: cleanAr,
          nameFr: cleanFr,
          shortName: cleanFr,
          color: appColor,
          icon: appIcon,
          sortOrder: resolvedApps.length,
          hidden: false,
          isDefault: false,
          createdAt: now,
          updatedAt: now,
        };

    try {
      setSavingAppMeta(true);
      await onSaveBankApp(meta);
      if (!editingAppMeta) {
        setSelectedAppId(meta.id);
      }
      resetAppForm();
      onNotify('success', t(lang, 'saveSuccess'));
    } catch {
      setAppFormError(t(lang, 'saveError'));
    } finally {
      setSavingAppMeta(false);
    }
  };

  const handleToggleHidden = async (app: BankAppMeta) => {
    try {
      await onSaveBankApp({
        ...app,
        hidden: !app.hidden,
        updatedAt: new Date().toISOString(),
      });
      onNotify('success', t(lang, 'saveSuccess'));
    } catch {
      onNotify('error', t(lang, 'saveError'));
    }
  };

  const handleMoveApp = async (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= resolvedApps.length) return;
    const copy = resolvedApps.slice();
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIndex, 0, moved);
    try {
      await onReorderBankApps(copy);
    } catch {
      onNotify('error', t(lang, 'saveError'));
    }
  };

  const handleConfirmDeleteApp = async () => {
    if (!deleteAppTarget) return;
    try {
      await onDeleteCustomBankApp(deleteAppTarget.id);
      if (editingAppMeta?.id === deleteAppTarget.id) resetAppForm();
      setDeleteAppTarget(null);
      onNotify('success', t(lang, 'deleteSuccess'));
    } catch (err) {
      const msg = (err as Error)?.message;
      if (msg === 'BANK_APP_HAS_ENTRIES') {
        onNotify('error', t(lang, 'cannotDeleteWithEntries'));
      } else if (msg === 'CANNOT_DELETE_DEFAULT_BANK_APP') {
        onNotify('error', t(lang, 'cannotDeleteDefaultApp'));
      } else {
        onNotify('error', t(lang, 'saveError'));
      }
      setDeleteAppTarget(null);
    }
  };

  const recentEntries = useMemo(() => bankEntries.slice(0, 20), [bankEntries]);

  const ar = lang === 'ar';
  const PrevIcon = ar ? ChevronRight : ChevronLeft;
  const NextIcon = ar ? ChevronLeft : ChevronRight;
  const shiftDate = (iso: string, days: number) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
    dt.setUTCDate(dt.getUTCDate() + days);
    return dt.toISOString().slice(0, 10);
  };
  const weekday = (iso: string) => {
    if (!isValidISODate(iso)) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(ar ? 'ar' : 'fr-FR', { weekday: 'long', timeZone: 'UTC' });
  };

  const appChip = (meta: BankAppMeta | undefined, size: 'sm' | 'md' = 'md') => (
    <span
      className={`${size === 'sm' ? 'w-7 h-7' : 'w-9 h-9'} rounded-md flex items-center justify-center text-white shrink-0 dark:ring-1 dark:ring-inset dark:ring-white/15`}
      style={{ backgroundColor: meta?.color || '#3E5BD6' }}
      aria-hidden="true"
    >
      {renderAppIcon(meta?.icon, size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4')}
    </span>
  );

  /** Open an account row: edit its entry for the day, or start a new one. */
  const openAccount = (app: BankAppMeta) => {
    const recorded = dateEntries.find((e) => e.appId === app.id);
    if (recorded) {
      handleStartEdit(recorded);
      return;
    }
    if (editingEntry) handleCancelEdit();
    setSelectedAppId(app.id);
    setFormError(null);
    window.setTimeout(() => document.getElementById('bank-amount')?.focus(), 50);
  };

  const entryPanel = (
    <form onSubmit={handleSubmit} className="px-4 pb-4 pt-1 space-y-3">
      {duplicateEntry && (
        <Notice
          tone="warn"
          action={
            <Button size="sm" variant="secondary" onClick={() => handleStartEdit(duplicateEntry)}>
              {t(lang, 'edit')}
            </Button>
          }
        >
          {t(lang, 'errDuplicateBank')}
        </Notice>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr] gap-3">
        <div>
          <FieldLabel htmlFor="bank-amount">{t(lang, 'amount')}</FieldLabel>
          <AmountField id="bank-amount" big value={amountStr} onChange={(e) => setAmountStr(e.target.value)} placeholder="0" currency={currency} enterKeyHint="done" />
        </div>
        <div>
          <FieldLabel htmlFor="bank-note">{t(lang, 'notes')}</FieldLabel>
          <input id="bank-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass('h-12')} />
        </div>
      </div>
      {formError && (
        <Notice tone="danger" role="alert">
          {formError}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="bank"
          icon={editingEntry ? Save : Plus}
          disabled={saving || (!editingEntry && visibleApps.length === 0)}
          className="flex-1 min-w-[160px]"
        >
          {editingEntry ? t(lang, 'updateBankEntry') : t(lang, 'saveBankEntry')}
        </Button>
        {editingEntry && (
          <>
            <Button variant="secondary" icon={X} onClick={handleCancelEdit}>
              {t(lang, 'cancel')}
            </Button>
            <IconButton icon={Trash2} tone="danger" label={t(lang, 'delete')} onClick={() => setDeleteTarget(editingEntry)} className="border border-line-strong" />
          </>
        )}
      </div>
    </form>
  );

  const ledgerRow = (entry: BankAppEntry) => {
    const meta = resolvedApps.find((a) => a.id === entry.appId);
    const isEditing = editingEntry?.id === entry.id;
    return (
      <li key={entry.id} className={`flex items-center gap-3 ps-4 pe-1.5 py-2 ${isEditing ? 'bg-bank-soft' : ''}`}>
        <span className="w-1.5 h-8 rounded-[2px] shrink-0" style={{ backgroundColor: meta?.color || 'var(--c-bank)' }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[14px] text-ink leading-snug break-words min-w-0">{getAppLabel(entry.appId)}</span>
            <MoneyText amount={entry.amount} className="text-[14px] font-semibold text-ink shrink-0" />
          </div>
          <div className="text-[12px] text-muted flex flex-wrap items-center gap-x-1.5">
            <DateText isoDate={entry.date} />
            {entry.note && <span aria-hidden="true">·</span>}
            {entry.note && <span className="break-words min-w-0">{entry.note}</span>}
          </div>
        </div>
        <IconButton size="sm" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEdit(entry)} />
        <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteTarget(entry)} />
      </li>
    );
  };

  return (
    <div className="space-y-4 ph-enter">
      {/* Date bar */}
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <IconButton icon={PrevIcon} label={ar ? 'اليوم السابق' : 'Jour précédent'} size="sm" onClick={() => setDate(shiftDate(date, -1))} className="-ms-2.5" />
          <div>
            <div className="text-[13px] text-muted leading-none capitalize">{weekday(date)}</div>
            <DateText isoDate={date} className="text-[20px] font-semibold text-ink leading-tight" />
          </div>
          <IconButton icon={NextIcon} label={ar ? 'اليوم التالي' : 'Jour suivant'} size="sm" onClick={() => setDate(shiftDate(date, 1))} />
          <input
            type="date"
            dir="ltr"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            aria-label={t(lang, 'date')}
            className={fieldClass('h-9 w-[148px] text-[13px] px-2 ms-1')}
          />
        </div>
        <Button variant="secondary" size="sm" icon={Settings2} onClick={openManageModal}>
          {t(lang, 'manageBankApps')}
        </Button>
      </section>

      <Notice tone="info" icon={Landmark}>
        {ar
          ? 'التطبيقات البنكية مستقلة تمامًا عن الصندوق: لا تدخل في معادلة المبيعات النقدية، وتُضاف فقط إلى مجموع اليوم والتحليل.'
          : "Les applications bancaires sont indépendantes de la caisse : elles n'entrent pas dans le calcul des ventes espèces, seulement dans le total du jour et l'analyse."}
      </Notice>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Accounts list with inline entry */}
        <section className="lg:col-span-7 ph-card overflow-hidden" aria-label={t(lang, 'selectApp')}>
          <div className="px-4 pt-3.5 pb-3 flex items-center justify-between gap-3 border-b border-line">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-[2px] bg-bank" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-ink">{t(lang, 'bankingTitle')}</h2>
            </div>
            <span className="text-[12px] text-muted">
              <span className="font-num">{dateEntries.length}</span> / <span className="font-num">{visibleApps.length}</span> {ar ? 'مسجلة' : 'saisies'}
            </span>
          </div>

          {visibleApps.length === 0 ? (
            <div className="p-4">
              <Notice tone="warn">{t(lang, 'noVisibleBankApps')}</Notice>
            </div>
          ) : (
            <ul className="divide-y divide-line-soft">
              {visibleApps.map((app) => {
                const open = effectiveAppId === app.id;
                const recorded = dateEntries.find((e) => e.appId === app.id);
                return (
                  <li key={app.id} className={open ? 'bg-bank-soft/60' : ''}>
                    <button
                      type="button"
                      onClick={() => openAccount(app)}
                      aria-expanded={open}
                      className="w-full flex items-center gap-3 px-4 py-3 text-start hover:bg-surface-2/60 transition-colors"
                    >
                      {appChip(app)}
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-medium text-ink leading-snug break-words">{ar ? app.nameAr : app.nameFr}</span>
                        <span className="block text-[12px] text-muted">
                          {recorded ? (open && editingEntry ? t(lang, 'edit') : ar ? 'مسجل' : 'Saisi') : ar ? 'لم يُسجل بعد' : 'Non saisi'}
                        </span>
                      </span>
                      {recorded ? (
                        <span className="flex items-center gap-1.5">
                          <Check className="w-4 h-4 text-bank" strokeWidth={2.6} aria-hidden="true" />
                          <MoneyText amount={recorded.amount} className="text-[16px] font-semibold text-ink" />
                        </span>
                      ) : (
                        <span className="font-num text-[15px] text-faint">—</span>
                      )}
                    </button>
                    {open && entryPanel}
                  </li>
                );
              })}
            </ul>
          )}

          <div className="px-4 py-3.5 border-t-[3px] border-double border-line-strong bg-surface-2/60 flex items-center justify-between gap-3">
            <span className="text-[14px] font-semibold text-ink">{t(lang, 'bankAppsTotalLabel')}</span>
            <MoneyText
              amount={bankAppsTotal}
              currency={currency}
              className="text-[22px] font-semibold text-bank leading-none"
              currencyClassName="text-[12px] font-medium text-muted font-sans"
            />
          </div>
        </section>

        {/* Side: day context (read-only) + ledger of recent entries */}
        <div className="lg:col-span-5 space-y-4">
          <section className="ph-card p-4" aria-label={t(lang, 'totalDailySales')}>
            <div className="text-[13px] font-semibold text-ink mb-1">{t(lang, 'totalDailySales')}</div>
            <div className="divide-y divide-line-soft">
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-2 text-[14px] text-ink-2">
                  <Dot className="bg-brand" />
                  {t(lang, 'cashSalesResult')}
                </span>
                {dailyCashRecord ? (
                  <MoneyText amount={cashSales} className="text-[14px] text-ink" />
                ) : (
                  <span className="text-[12px] text-muted">{ar ? 'الصندوق غير مسجل' : 'Caisse non saisie'}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="flex items-center gap-2 text-[14px] text-ink-2">
                  <Dot className="bg-bank" />
                  {t(lang, 'bankAppsTotalLabel')}
                </span>
                <MoneyText amount={bankAppsTotal} className="text-[14px] text-bank" />
              </div>
              <div className="flex items-center justify-between gap-3 pt-2.5">
                <span className="text-[14px] font-semibold text-ink">=</span>
                <MoneyText amount={totalDailySales} currency={currency} className="text-[20px] font-semibold text-ink" currencyClassName="text-[11px] font-medium text-muted font-sans" />
              </div>
            </div>
          </section>

          {recentEntries.length === 0 ? (
            <EmptyState icon={CreditCard} title={t(lang, 'noData')} />
          ) : (
            <section className="ph-card overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-line">
                <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'allRecentBankEntries')}</h3>
                <span className="text-[12px] text-muted font-num">{bankEntries.length}</span>
              </div>
              <ul className="divide-y divide-line-soft">{recentEntries.map((e) => ledgerRow(e))}</ul>
            </section>
          )}
        </div>
      </div>

      {/* Manage Banking Apps sheet */}
      <ModalShell
        open={manageOpen}
        title={t(lang, 'manageBankAppsTitle')}
        onClose={() => setManageOpen(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <form onSubmit={handleSaveAppMetaSubmit} className="rounded-lg border border-line bg-surface-2 p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-[14px] font-semibold text-ink">
                {editingAppMeta ? t(lang, 'editBankApp') : t(lang, 'addCustomBankApp')}
              </h4>
              {editingAppMeta && (
                <Button variant="ghost" size="sm" onClick={resetAppForm}>
                  {t(lang, 'cancel')}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="app-name-ar">{t(lang, 'bankAppNameAr')}</FieldLabel>
                <input
                  id="app-name-ar"
                  type="text"
                  value={appNameAr}
                  onChange={(e) => setAppNameAr(e.target.value)}
                  placeholder="مثال: كليك / محفظة"
                  className={fieldClass()}
                />
              </div>
              <div>
                <FieldLabel htmlFor="app-name-fr">{t(lang, 'bankAppNameFr')}</FieldLabel>
                <input
                  id="app-name-fr"
                  type="text"
                  value={appNameFr}
                  onChange={(e) => setAppNameFr(e.target.value)}
                  placeholder="Ex: Click Pay"
                  className={fieldClass()}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <FieldLabel>{t(lang, 'bankAppColor')}</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAppColor(c)}
                      className={`w-8 h-8 rounded-md ring-offset-2 ring-offset-surface-2 ${appColor === c ? 'ring-2 ring-ink' : ''}`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                      aria-pressed={appColor === c}
                    />
                  ))}
                </div>
              </div>

              <div>
                <FieldLabel>{t(lang, 'bankAppIcon')}</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {ICON_OPTIONS.map(({ key, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAppIcon(key)}
                      aria-pressed={appIcon === key}
                      aria-label={key}
                      className={`w-9 h-9 rounded-md flex items-center justify-center transition-colors ${
                        appIcon === key ? 'bg-bank text-white dark:text-[#0E1638]' : 'bg-surface text-muted hover:text-ink border border-line'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {appFormError && (
              <Notice tone="danger" role="alert">
                {appFormError}
              </Notice>
            )}

            <Button type="submit" block disabled={savingAppMeta} icon={editingAppMeta ? Save : Plus}>
              {editingAppMeta ? t(lang, 'update') : t(lang, 'addCustomBankApp')}
            </Button>
          </form>

          <ul className="rounded-lg border border-line divide-y divide-line-soft overflow-hidden">
            {resolvedApps.map((app, index) => {
              const txCount = txCountByApp.get(app.id) || 0;
              const isDefault = Boolean(app.isDefault || DEFAULT_BANK_APPS.some((d) => d.id === app.id));
              const canDelete = !isDefault && txCount === 0;
              return (
                <li key={app.id} className={`p-3 flex flex-wrap items-center justify-between gap-2 bg-surface ${app.hidden ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2.5 min-w-[210px] flex-1">
                    {appChip(app)}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[14px] font-medium text-ink break-words">{lang === 'ar' ? app.nameAr : app.nameFr}</span>
                        <Badge tone={isDefault ? 'neutral' : 'bank'}>
                          {isDefault ? t(lang, 'defaultAppBadge') : t(lang, 'customAppBadge')}
                        </Badge>
                        {app.hidden && <Badge tone="warn">{t(lang, 'archivedBadge')}</Badge>}
                      </div>
                      <div className="text-[12px] text-muted mt-0.5 whitespace-nowrap">
                        <span className="font-num">{txCount}</span> {t(lang, 'txCountBadge')}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center shrink-0 ms-auto">
                    <IconButton size="sm" icon={ArrowUp} label={t(lang, 'moveUp')} disabled={index === 0} onClick={() => void handleMoveApp(index, -1)} className="disabled:opacity-30" />
                    <IconButton
                      size="sm"
                      icon={ArrowDown}
                      label={t(lang, 'moveDown')}
                      disabled={index === resolvedApps.length - 1}
                      onClick={() => void handleMoveApp(index, 1)}
                      className="disabled:opacity-30"
                    />
                    <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEditAppMeta(app)} />
                    <IconButton
                      size="sm"
                      icon={app.hidden ? Eye : EyeOff}
                      label={app.hidden ? t(lang, 'restoreApp') : t(lang, 'hideApp')}
                      onClick={() => void handleToggleHidden(app)}
                    />
                    <IconButton
                      size="sm"
                      tone="danger"
                      icon={Trash2}
                      label={isDefault ? t(lang, 'cannotDeleteDefaultApp') : txCount > 0 ? t(lang, 'cannotDeleteWithEntries') : t(lang, 'delete')}
                      disabled={!canDelete}
                      onClick={() => setDeleteAppTarget(app)}
                      className="disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </ModalShell>

      <ConfirmDialog
        open={!!deleteTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmDialog
        open={!!deleteAppTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => void handleConfirmDeleteApp()}
        onCancel={() => setDeleteAppTarget(null)}
      />
    </div>
  );
};
