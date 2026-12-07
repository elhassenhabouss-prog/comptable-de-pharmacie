import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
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
  SectionHeader,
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

  const bankShare = totalDailySales > 0 ? Math.max(0, Math.min(100, (bankAppsTotal / totalDailySales) * 100)) : 0;
  const cashShare = totalDailySales > 0 ? Math.max(0, Math.min(100, (cashSales / totalDailySales) * 100)) : 0;

  const appChip = (meta: BankAppMeta | undefined, size: 'sm' | 'md' = 'md') => (
    <span
      className={`${size === 'sm' ? 'w-7 h-7 rounded-md' : 'w-9 h-9 rounded-lg'} flex items-center justify-center text-white shrink-0 dark:ring-1 dark:ring-inset dark:ring-white/15`}
      style={{ backgroundColor: meta?.color || '#2C64D2' }}
      aria-hidden="true"
    >
      {renderAppIcon(meta?.icon, size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4')}
    </span>
  );

  const entryRow = (entry: BankAppEntry, showDate: boolean) => {
    const meta = resolvedApps.find((a) => a.id === entry.appId);
    const isEditing = editingEntry?.id === entry.id;
    return (
      <li key={entry.id} className={`flex items-stretch ${isEditing ? 'bg-bank-soft' : ''}`}>
        <div className="flex-1 min-w-0 flex items-center gap-3 ps-4 pe-2 py-3">
          {appChip(meta)}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[14px] font-medium text-ink leading-snug break-words min-w-0">
                {getAppLabel(entry.appId)}
              </span>
              <MoneyText amount={entry.amount} className="text-[14px] font-semibold text-ink shrink-0" />
            </div>
            {(showDate || entry.note) && (
              <div className="mt-0.5 text-[12px] text-muted flex flex-wrap items-center gap-x-1.5">
                {showDate && <DateText isoDate={entry.date} />}
                {showDate && entry.note && <span aria-hidden="true">·</span>}
                {entry.note && <span className="break-words min-w-0">{entry.note}</span>}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-0.5 px-1.5 border-s border-line-soft shrink-0">
          <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEdit(entry)} />
          <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteTarget(entry)} />
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4 ph-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* ---------------- Main column: summary + entry form ---------------- */}
        <div className="lg:col-span-7 space-y-4">
          {/* Day summary — light, compact */}
          <section className="ph-card p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] text-muted">{t(lang, 'totalDailySales')}</div>
                <MoneyText
                  amount={totalDailySales}
                  currency={currency}
                  className="block mt-1 text-[26px] sm:text-[30px] font-semibold tracking-tight text-ink leading-tight"
                  currencyClassName="text-[13px] text-muted ms-1.5 font-medium"
                />
              </div>
              <input
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label={t(lang, 'date')}
                className="ph-field h-10 px-2.5 text-[14px] font-num w-[148px] shrink-0"
              />
            </div>

            <div className="mt-3 h-1.5 rounded-full bg-surface-3 overflow-hidden flex" dir="ltr" aria-hidden="true">
              <span className="h-full bg-brand" style={{ width: `${cashShare}%` }} />
              <span className="h-full bg-bank" style={{ width: `${bankShare}%` }} />
            </div>

            <div className="mt-3 grid grid-cols-2 border-t border-line pt-3">
              <div className="pe-3 min-w-0 border-e border-line">
                <div className="text-[12px] text-muted flex items-center gap-1.5">
                  <Dot className="bg-brand" />
                  {t(lang, 'cashSalesResult')}
                </div>
                <MoneyText amount={cashSales} className="block mt-1 text-[16px] font-semibold text-ink" />
              </div>
              <div className="ps-3 min-w-0">
                <div className="text-[12px] text-muted flex items-center gap-1.5">
                  <Dot className="bg-bank" />
                  {t(lang, 'bankAppsTotalLabel')}
                </div>
                <MoneyText amount={bankAppsTotal} className="block mt-1 text-[16px] font-semibold text-bank-ink dark:text-bank" />
              </div>
            </div>
          </section>

          {/* Entry form */}
          <form onSubmit={handleSubmit} className="ph-card p-4 space-y-4">
            <SectionHeader
              title={t(lang, 'selectApp')}
              action={
                <Button variant="ghost" size="sm" icon={Settings2} onClick={openManageModal}>
                  {t(lang, 'manageBankApps')}
                </Button>
              }
            />

            {visibleApps.length === 0 ? (
              <Notice tone="warn">{t(lang, 'noVisibleBankApps')}</Notice>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {visibleApps.map((app) => {
                  const selected = effectiveAppId === app.id;
                  const recorded = dateEntries.find((e) => e.appId === app.id);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedAppId(app.id)}
                      aria-pressed={selected}
                      className={`relative min-h-[56px] px-2.5 py-2 rounded-xl border text-start transition-colors flex items-center gap-2.5 ${
                        selected ? 'bg-bank-soft border-bank' : 'bg-surface border-line hover:border-line-strong'
                      }`}
                    >
                      {appChip(app, 'sm')}
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-medium text-ink leading-tight break-words">
                          {lang === 'ar' ? app.nameAr : app.nameFr}
                        </span>
                        {recorded ? (
                          <MoneyText amount={recorded.amount} className="block text-[12px] font-semibold text-bank-ink dark:text-bank mt-0.5" />
                        ) : (
                          <span className="block text-[12px] font-num text-faint mt-0.5">—</span>
                        )}
                      </span>
                      {recorded && (
                        <Check className="absolute top-1.5 end-1.5 w-3.5 h-3.5 text-bank" strokeWidth={3} aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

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

            <div className="space-y-3 border-t border-line-soft pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  {appChip(activeAppMeta, 'sm')}
                  <span className="text-[14px] font-semibold text-ink break-words min-w-0">
                    {lang === 'ar' ? activeAppMeta.nameAr : activeAppMeta.nameFr}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {editingEntry && <Badge tone="bank">{t(lang, 'edit')}</Badge>}
                  <DateText isoDate={date} className="text-[13px] text-muted" />
                </span>
              </div>

              <div>
                <FieldLabel htmlFor="bank-amount">{t(lang, 'amount')}</FieldLabel>
                <AmountField
                  id="bank-amount"
                  big
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="45000"
                  currency={currency}
                />
              </div>
              <div>
                <FieldLabel htmlFor="bank-note">{t(lang, 'notes')}</FieldLabel>
                <input id="bank-note" type="text" value={note} onChange={(e) => setNote(e.target.value)} className={fieldClass()} />
              </div>
            </div>

            {formError && (
              <Notice tone="danger" role="alert">
                {formError}
              </Notice>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                variant="bank"
                size="lg"
                block
                icon={editingEntry ? Save : Plus}
                disabled={saving || (!editingEntry && visibleApps.length === 0)}
              >
                {editingEntry ? t(lang, 'updateBankEntry') : t(lang, 'saveBankEntry')}
              </Button>
              {editingEntry && (
                <Button variant="secondary" size="lg" icon={X} onClick={handleCancelEdit}>
                  {t(lang, 'cancel')}
                </Button>
              )}
            </div>
          </form>
        </div>

        {/* ---------------- Side column: ledgers ---------------- */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-20">
          <section className="ph-card overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-line-soft">
              <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'bankDayBreakdown')}</h3>
              <DateText isoDate={date} className="text-[13px] text-muted" />
            </div>
            {dateEntries.length === 0 ? (
              <p className="px-4 py-5 text-[13px] text-muted text-center">{t(lang, 'noBankEntriesForDate')}</p>
            ) : (
              <>
                <ul className="divide-y divide-line-soft">{dateEntries.map((e) => entryRow(e, false))}</ul>
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-line bg-surface-2">
                  <span className="text-[13px] font-semibold text-ink-2">{t(lang, 'bankAppsTotalLabel')}</span>
                  <MoneyText
                    amount={bankAppsTotal}
                    currency={currency}
                    className="text-[15px] font-semibold text-ink"
                    currencyClassName="text-[11px] ms-1 text-muted"
                  />
                </div>
              </>
            )}
          </section>

          {recentEntries.length === 0 ? (
            <EmptyState icon={CreditCard} title={t(lang, 'noData')} />
          ) : (
            <section className="ph-card overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-line-soft">
                <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'allRecentBankEntries')}</h3>
                <Badge>
                  <span className="font-num">{bankEntries.length}</span>
                </Badge>
              </div>
              <ul className="divide-y divide-line-soft">{recentEntries.map((e) => entryRow(e, true))}</ul>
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
          <form onSubmit={handleSaveAppMetaSubmit} className="rounded-xl border border-line bg-surface-2 p-4 space-y-3.5">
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
                      className={`w-8 h-8 rounded-full ring-offset-2 ring-offset-surface-2 ${appColor === c ? 'ring-2 ring-ink' : ''}`}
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
                      className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                        appIcon === key ? 'bg-navy text-on-navy' : 'bg-surface text-muted hover:text-ink border border-line'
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

          <ul className="rounded-xl border border-line divide-y divide-line-soft overflow-hidden">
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
