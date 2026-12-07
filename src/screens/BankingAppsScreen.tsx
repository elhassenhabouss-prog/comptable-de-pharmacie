import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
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
import { DateText, EmptyState, FintechCard, ModalShell, MoneyText } from '../components/FintechPrimitives';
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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-6">
          <FintechCard className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#5C6863] dark:text-[#94A29C]">
                  {t(lang, 'selectApp')}
                </span>
                <button
                  type="button"
                  onClick={openManageModal}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#ECFDF5] dark:bg-emerald-500/15 text-[#047857] dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 transition-colors"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'manageBankApps')}</span>
                </button>
              </div>
              <input
                type="date"
                dir="ltr"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-[40px] px-2.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-xs sm:text-sm font-num text-[#131B18] dark:text-[#F1F5F3]"
              />
            </div>

            {visibleApps.length === 0 ? (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200">
                {t(lang, 'noVisibleBankApps')}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {visibleApps.map((app) => {
                  const selected = effectiveAppId === app.id;
                  const recorded = dateEntries.some((e) => e.appId === app.id);
                  return (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => setSelectedAppId(app.id)}
                      className={`min-h-[50px] px-3 py-2 rounded-xl border text-start transition-colors flex flex-col justify-center ${
                        selected
                          ? 'bg-[#ECFDF5] dark:bg-emerald-500/15 border-[#059669] text-[#131B18] dark:text-white'
                          : 'bg-[#F3F5F3] dark:bg-[#0F1513] border-[#E3E7E4] dark:border-[#26312E] text-[#131B18] dark:text-[#E5EBE8] hover:border-[#059669]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: app.color || '#059669' }}
                          />
                          <span className="text-xs font-bold truncate">
                            {lang === 'ar' ? app.nameAr : app.nameFr}
                          </span>
                        </div>
                        {recorded && (
                          <span className="text-[11px] font-bold text-[#059669] dark:text-emerald-400">✓</span>
                        )}
                      </div>
                      <span className="text-[10px] font-num text-[#5C6863] dark:text-[#94A29C] truncate mt-0.5">
                        {app.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {duplicateEntry && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>{t(lang, 'errDuplicateBank')}</span>
                <button
                  type="button"
                  onClick={() => handleStartEdit(duplicateEntry)}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-amber-600 text-white whitespace-nowrap hover:bg-amber-700"
                >
                  {t(lang, 'edit')}
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#131B18] dark:text-white flex items-center gap-1.5">
                  <span style={{ color: activeAppMeta.color }}>
                    {renderAppIcon(activeAppMeta.icon, 'w-3.5 h-3.5')}
                  </span>
                  <span>
                    {lang === 'ar'
                      ? activeAppMeta.shortName && activeAppMeta.shortName !== activeAppMeta.nameAr
                        ? `${activeAppMeta.nameAr} (${activeAppMeta.shortName})`
                        : activeAppMeta.nameAr
                      : activeAppMeta.nameFr}
                  </span>
                </span>
                <DateText isoDate={date} className="text-[#5C6863] dark:text-[#94A29C]" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] mb-1">
                    {t(lang, 'amount')} ({currency})
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="45000"
                    className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#131B18] dark:text-[#E5EBE8] mb-1">
                    {t(lang, 'notes')}
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">{formError}</p>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving || (!editingEntry && visibleApps.length === 0)}
                  className="flex-1 h-[44px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-1.5 active:scale-[0.985] transition-all"
                >
                  {editingEntry ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  <span>{editingEntry ? t(lang, 'updateBankEntry') : t(lang, 'saveBankEntry')}</span>
                </button>
                {editingEntry && (
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="h-[44px] px-3.5 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-[#131B18] dark:text-[#E5EBE8] text-xs font-semibold flex items-center gap-1"
                  >
                    <X className="w-4 h-4" />
                    <span>{t(lang, 'cancel')}</span>
                  </button>
                )}
              </div>
            </div>
          </FintechCard>
        </form>

        {/* Summary + Breakdown */}
        <div className="lg:col-span-6 space-y-4">
          <FintechCard className="p-4 space-y-2.5">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#EDF0ED] dark:border-[#222D2A]">
              <div className="flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#059669] dark:text-emerald-400" />
                <span className="text-xs font-bold text-[#131B18] dark:text-white">
                  {t(lang, 'bankPlusCashSummary')}
                </span>
              </div>
              <DateText isoDate={date} className="text-xs text-[#5C6863] dark:text-[#94A29C]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="flex sm:block items-center justify-between gap-2">
                <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                  {t(lang, 'cashSalesResult')}
                </div>
                <MoneyText amount={cashSales} currency={currency} className="text-sm font-bold sm:mt-0.5" />
              </div>
              <div className="flex sm:block items-center justify-between gap-2">
                <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">
                  {t(lang, 'bankAppsTotalLabel')}
                </div>
                <MoneyText
                  amount={bankAppsTotal}
                  currency={currency}
                  className="text-sm font-bold text-[#0D9488] dark:text-teal-300 sm:mt-0.5"
                />
              </div>
              <div className="flex sm:block items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-[#059669] dark:text-emerald-400 leading-snug">
                  {t(lang, 'totalDailySales')}
                </div>
                <MoneyText
                  amount={totalDailySales}
                  currency={currency}
                  className="text-sm sm:text-base font-bold text-[#059669] dark:text-emerald-400 sm:mt-0.5"
                />
              </div>
            </div>
          </FintechCard>

          <FintechCard className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
                {t(lang, 'bankDayBreakdown')}
              </h3>
              <DateText isoDate={date} className="text-xs text-[#5C6863] dark:text-[#94A29C]" />
            </div>
            {dateEntries.length === 0 ? (
              <p className="text-xs text-[#5C6863] dark:text-[#94A29C] py-3 text-center">
                {t(lang, 'noBankEntriesForDate')}
              </p>
            ) : (
              <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A]">
                {dateEntries.map((entry) => (
                  <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-[#131B18] dark:text-white truncate">
                        {getAppLabel(entry.appId)}
                      </div>
                      {entry.note && (
                        <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] truncate">
                          {entry.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <MoneyText
                        amount={entry.amount}
                        currency={currency}
                        className="text-xs sm:text-sm font-bold text-[#059669] dark:text-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => handleStartEdit(entry)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669] hover:bg-[#ECFDF5] dark:hover:bg-emerald-500/15"
                        aria-label={t(lang, 'edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(entry)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FintechCard>
        </div>
      </div>

      {/* Recent Banking History */}
      {recentEntries.length === 0 ? (
        <EmptyState icon={CreditCard} title={t(lang, 'noData')} />
      ) : (
        <FintechCard className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#131B18] dark:text-white">
              {t(lang, 'allRecentBankEntries')}
            </h3>
            <span className="text-xs font-num font-bold text-[#5C6863] dark:text-[#94A29C]">
              {bankEntries.length}
            </span>
          </div>
          <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A]">
            {recentEntries.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <DateText isoDate={entry.date} className="text-[#5C6863] dark:text-[#94A29C]" />
                  <span className="font-bold text-[#131B18] dark:text-white truncate">
                    {getAppLabel(entry.appId)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <MoneyText
                    amount={entry.amount}
                    currency={currency}
                    className="font-bold text-[#059669] dark:text-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleStartEdit(entry)}
                    className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669]"
                    aria-label={t(lang, 'edit')}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(entry)}
                    className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600"
                    aria-label={t(lang, 'delete')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </FintechCard>
      )}

      {/* Manage Banking Apps Modal */}
      <ModalShell
        open={manageOpen}
        title={t(lang, 'manageBankAppsTitle')}
        onClose={() => setManageOpen(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <form
            onSubmit={handleSaveAppMetaSubmit}
            className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] border border-[#E3E7E4] dark:border-[#26312E] p-3.5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[#131B18] dark:text-white">
                {editingAppMeta ? t(lang, 'editBankApp') : t(lang, 'addCustomBankApp')}
              </h4>
              {editingAppMeta && (
                <button
                  type="button"
                  onClick={resetAppForm}
                  className="text-[11px] font-semibold text-[#5C6863] hover:text-[#059669]"
                >
                  {t(lang, 'cancel')}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold mb-1">{t(lang, 'bankAppNameAr')}</label>
                <input
                  type="text"
                  value={appNameAr}
                  onChange={(e) => setAppNameAr(e.target.value)}
                  placeholder="مثال: كليك / محفظة"
                  className="w-full h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs sm:text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">{t(lang, 'bankAppNameFr')}</label>
                <input
                  type="text"
                  value={appNameFr}
                  onChange={(e) => setAppNameFr(e.target.value)}
                  placeholder="Ex: Click Pay"
                  className="w-full h-[42px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#131917] text-xs sm:text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold mb-1">{t(lang, 'bankAppColor')}</label>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setAppColor(c)}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        appColor === c ? 'border-[#131B18] dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">{t(lang, 'bankAppIcon')}</label>
                <div className="flex flex-wrap gap-1.5">
                  {ICON_OPTIONS.map(({ key, Icon }) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAppIcon(key)}
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center transition-colors ${
                        appIcon === key
                          ? 'bg-[#059669] text-white border-[#059669]'
                          : 'bg-white dark:bg-[#131917] text-[#5C6863] border-[#DCE2DE] dark:border-[#26312E]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {appFormError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400">{appFormError}</p>
            )}

            <button
              type="submit"
              disabled={savingAppMeta}
              className="w-full h-[44px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5"
            >
              {editingAppMeta ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{editingAppMeta ? t(lang, 'update') : t(lang, 'addCustomBankApp')}</span>
            </button>
          </form>

          <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
            {resolvedApps.map((app, index) => {
              const txCount = txCountByApp.get(app.id) || 0;
              const isDefault = Boolean(app.isDefault || DEFAULT_BANK_APPS.some((d) => d.id === app.id));
              const canDelete = !isDefault && txCount === 0;
              return (
                <div
                  key={app.id}
                  className={`p-3 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#131917] ${
                    app.hidden ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: app.color || '#059669' }}
                    >
                      {renderAppIcon(app.icon, 'w-4 h-4')}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
                        <span className="font-bold text-[#131B18] dark:text-white truncate">
                          {lang === 'ar' ? app.nameAr : app.nameFr}
                        </span>
                        <span className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                          · {isDefault ? t(lang, 'defaultAppBadge') : t(lang, 'customAppBadge')}
                        </span>
                        {app.hidden && (
                          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            · {t(lang, 'archivedBadge')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] flex items-center gap-2">
                        <span className="truncate">{app.shortName}</span>
                        <span className="font-num">
                          · {txCount} {t(lang, 'txCountBadge')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => void handleMoveApp(index, -1)}
                      className="h-[34px] w-[34px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669] disabled:opacity-30"
                      aria-label={t(lang, 'moveUp')}
                      title={t(lang, 'moveUp')}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={index === resolvedApps.length - 1}
                      onClick={() => void handleMoveApp(index, 1)}
                      className="h-[34px] w-[34px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669] disabled:opacity-30"
                      aria-label={t(lang, 'moveDown')}
                      title={t(lang, 'moveDown')}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartEditAppMeta(app)}
                      className="h-[34px] w-[34px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669]"
                      aria-label={t(lang, 'edit')}
                      title={t(lang, 'edit')}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleHidden(app)}
                      className="h-[34px] w-[34px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-amber-600"
                      aria-label={app.hidden ? t(lang, 'restoreApp') : t(lang, 'hideApp')}
                      title={app.hidden ? t(lang, 'restoreApp') : t(lang, 'hideApp')}
                    >
                      {app.hidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={!canDelete}
                      onClick={() => setDeleteAppTarget(app)}
                      className="h-[34px] w-[34px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600 disabled:opacity-30"
                      aria-label={t(lang, 'delete')}
                      title={
                        isDefault
                          ? t(lang, 'cannotDeleteDefaultApp')
                          : txCount > 0
                            ? t(lang, 'cannotDeleteWithEntries')
                            : t(lang, 'delete')
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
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
