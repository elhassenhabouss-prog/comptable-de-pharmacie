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

  const entryRow = (entry: BankAppEntry, showDate: boolean) => {
    const meta = resolvedApps.find((a) => a.id === entry.appId);
    const isEditing = editingEntry?.id === entry.id;
    return (
      <li key={entry.id} className={`flex items-center gap-3 ps-3.5 pe-1.5 py-2.5 ${isEditing ? 'bg-bank-soft' : ''}`}>
        <span
          className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
          style={{ backgroundColor: meta?.color || '#3D4FB5' }}
        >
          {renderAppIcon(meta?.icon, 'w-4 h-4')}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-ink truncate">{getAppLabel(entry.appId)}</div>
          <div className="text-[11px] text-muted truncate flex items-center gap-1.5">
            {showDate && <DateText isoDate={entry.date} />}
            {showDate && entry.note && <span aria-hidden="true">·</span>}
            {entry.note && <span className="truncate">{entry.note}</span>}
          </div>
        </div>
        <MoneyText amount={entry.amount} className="text-[14px] font-semibold text-ink shrink-0" />
        <div className="flex items-center shrink-0">
          <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEdit(entry)} />
          <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteTarget(entry)} />
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-4 ph-enter">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* ---------------- Left column: statement + entry form ---------------- */}
        <div className="lg:col-span-7 space-y-4">
          {/* Night statement for the chosen date */}
          <section className="ph-night p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] text-white/55">{t(lang, 'bankPlusCashSummary')}</div>
                <div className="text-[13px] font-medium text-white/85 mt-0.5">{t(lang, 'totalDailySales')}</div>
              </div>
              <input
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label={t(lang, 'date')}
                className="h-10 px-3 rounded-xl bg-white/10 border border-white/15 text-white text-[13px] font-num [color-scheme:dark] focus:outline-none focus:border-white/40"
              />
            </div>

            <MoneyText
              amount={totalDailySales}
              currency={currency}
              className="block mt-4 text-[34px] sm:text-[40px] font-semibold tracking-tight text-white leading-none"
              currencyClassName="text-[13px] text-accent ms-1.5 font-medium"
            />

            {/* composition bar */}
            <div className="mt-5 h-2 rounded-full bg-white/10 overflow-hidden flex" dir="ltr" aria-hidden="true">
              <span className="h-full bg-[#3CC48E]" style={{ width: `${cashShare}%` }} />
              <span className="h-full bg-[#8C9BFF]" style={{ width: `${bankShare}%` }} />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-px rounded-2xl overflow-hidden bg-white/10">
              <div className="bg-night px-3.5 py-3">
                <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                  <Dot className="bg-[#3CC48E]" />
                  {t(lang, 'cashSalesResult')}
                </div>
                <MoneyText amount={cashSales} className="block mt-1 text-[16px] font-semibold text-white" />
              </div>
              <div className="bg-night px-3.5 py-3">
                <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                  <Dot className="bg-[#8C9BFF]" />
                  {t(lang, 'bankAppsTotalLabel')}
                </div>
                <MoneyText amount={bankAppsTotal} className="block mt-1 text-[16px] font-semibold text-white" />
              </div>
            </div>
          </section>

          {/* Entry form */}
          <form onSubmit={handleSubmit} className="ph-card p-4 sm:p-5 space-y-4">
            <SectionHeader
              title={t(lang, 'selectApp')}
              action={
                <Button variant="soft" size="sm" icon={Settings2} onClick={openManageModal}>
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
                      className={`relative min-h-[64px] p-2.5 rounded-2xl border text-start transition-all flex items-center gap-2.5 ${
                        selected
                          ? 'bg-surface border-bank ring-2 ring-bank/25 shadow-[0_6px_18px_-12px_rgba(61,79,181,0.6)]'
                          : 'bg-surface-2 border-transparent hover:border-line-strong'
                      }`}
                    >
                      <span
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: app.color || '#3D4FB5' }}
                      >
                        {renderAppIcon(app.icon, 'w-4 h-4')}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-ink truncate">
                          {lang === 'ar' ? app.nameAr : app.nameFr}
                        </span>
                        {recorded ? (
                          <MoneyText amount={recorded.amount} className="block text-[11px] font-medium text-bank mt-0.5" />
                        ) : (
                          <span className="block text-[10.5px] font-num text-faint truncate mt-0.5">{app.shortName}</span>
                        )}
                      </span>
                      {recorded && (
                        <span className="absolute top-1.5 end-1.5 w-4 h-4 rounded-full bg-bank text-white dark:text-[#10163A] flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" strokeWidth={3} />
                        </span>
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

            <div className="rounded-2xl bg-surface-2 p-3.5 sm:p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: activeAppMeta.color || '#3D4FB5' }}
                  >
                    {renderAppIcon(activeAppMeta.icon, 'w-3.5 h-3.5')}
                  </span>
                  <span className="text-[13px] font-semibold text-ink truncate">
                    {lang === 'ar'
                      ? activeAppMeta.shortName && activeAppMeta.shortName !== activeAppMeta.nameAr
                        ? `${activeAppMeta.nameAr} (${activeAppMeta.shortName})`
                        : activeAppMeta.nameAr
                      : activeAppMeta.nameFr}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {editingEntry && <Badge tone="bank">{t(lang, 'edit')}</Badge>}
                  <DateText isoDate={date} className="text-[12px] text-muted" />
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
                  wrapperClassName="bg-surface"
                />
              </div>
              <div>
                <FieldLabel htmlFor="bank-note">{t(lang, 'notes')}</FieldLabel>
                <input
                  id="bank-note"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className={fieldClass('text-sm bg-surface')}
                />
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
                <Button variant="soft" size="lg" icon={X} onClick={handleCancelEdit}>
                  {t(lang, 'cancel')}
                </Button>
              )}
            </div>
          </form>
        </div>

        {/* ---------------- Right column: ledgers ---------------- */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-24">
          <section className="ph-card overflow-hidden">
            <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'bankDayBreakdown')}</h3>
              <DateText isoDate={date} className="text-[12px] text-muted" />
            </div>
            {dateEntries.length === 0 ? (
              <p className="mx-4 mb-4 text-xs text-muted rounded-2xl bg-surface-2 px-3.5 py-4 text-center">
                {t(lang, 'noBankEntriesForDate')}
              </p>
            ) : (
              <>
                <ul className="divide-y divide-line-soft border-t border-line-soft">{dateEntries.map((e) => entryRow(e, false))}</ul>
                <div className="flex items-center justify-between px-4 py-3 bg-bank-soft">
                  <span className="text-[12.5px] font-semibold text-bank-ink">{t(lang, 'bankAppsTotalLabel')}</span>
                  <MoneyText amount={bankAppsTotal} currency={currency} className="text-[15px] font-semibold text-bank-ink" currencyClassName="text-[10px] ms-0.5 opacity-70" />
                </div>
              </>
            )}
          </section>

          {recentEntries.length === 0 ? (
            <EmptyState icon={CreditCard} title={t(lang, 'noData')} />
          ) : (
            <section className="ph-card overflow-hidden">
              <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-ink">{t(lang, 'allRecentBankEntries')}</h3>
                <Badge>
                  <span className="font-num">{bankEntries.length}</span>
                </Badge>
              </div>
              <ul className="divide-y divide-line-soft border-t border-line-soft">{recentEntries.map((e) => entryRow(e, true))}</ul>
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
          <form onSubmit={handleSaveAppMetaSubmit} className="rounded-2xl bg-surface-2 p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-[13px] font-semibold text-ink">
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
                  className={fieldClass('text-sm bg-surface')}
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
                  className={fieldClass('text-sm bg-surface')}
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
                      className={`w-8 h-8 rounded-full transition-transform ring-offset-2 ring-offset-surface-2 ${
                        appColor === c ? 'ring-2 ring-ink scale-105' : ''
                      }`}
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
                      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                        appIcon === key ? 'bg-night text-white' : 'bg-surface text-muted hover:text-ink border border-line'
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

          <ul className="rounded-2xl border border-line divide-y divide-line-soft overflow-hidden">
            {resolvedApps.map((app, index) => {
              const txCount = txCountByApp.get(app.id) || 0;
              const isDefault = Boolean(app.isDefault || DEFAULT_BANK_APPS.some((d) => d.id === app.id));
              const canDelete = !isDefault && txCount === 0;
              return (
                <li key={app.id} className={`p-3 flex flex-wrap items-center justify-between gap-2 bg-surface ${app.hidden ? 'opacity-60' : ''}`}>
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: app.color || '#3D4FB5' }}
                    >
                      {renderAppIcon(app.icon, 'w-4 h-4')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-ink truncate">{lang === 'ar' ? app.nameAr : app.nameFr}</span>
                        <Badge tone={isDefault ? 'neutral' : 'bank'}>
                          {isDefault ? t(lang, 'defaultAppBadge') : t(lang, 'customAppBadge')}
                        </Badge>
                        {app.hidden && <Badge tone="warn">{t(lang, 'archivedBadge')}</Badge>}
                      </div>
                      <div className="text-[11px] text-muted flex items-center gap-1.5 mt-0.5">
                        <span className="truncate">{app.shortName}</span>
                        <span className="font-num">
                          · {txCount} {t(lang, 'txCountBadge')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center shrink-0">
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
