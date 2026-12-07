import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Edit3,
  FileText,
  Info,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  DateText,
  EmptyState,
  FintechCard,
  ModalShell,
  MoneyText,
} from '../components/FintechPrimitives';
import { errorMessage, t } from '../i18n/translations';
import type { LinkSyncResult } from '../db/indexedDb';
import { manualExpensesOnly } from '../utils/linkedExpenses';
import {
  AppSettings,
  DailyRecord,
  Lang,
  Partner,
  PartnerTransaction,
  PartnerTransactionType,
} from '../types/accounting';
import {
  calculatePartnerSummary,
  formatDateDisplay,
  generateId,
  getTodayISO,
  isValidISODate,
  parseSafeInteger,
  sanitizeText,
} from '../utils/accounting';

interface PartnersScreenProps {
  lang: Lang;
  settings: AppSettings;
  partners: Partner[];
  partnerTransactions: PartnerTransaction[];
  /** Used to warn when a cash withdrawal may already have been typed manually as an expense. */
  dailyRecords: DailyRecord[];
  onSavePartner: (partner: Partner) => Promise<LinkSyncResult | void>;
  onDeletePartner: (id: string) => Promise<LinkSyncResult | void>;
  onSaveTransaction: (tx: PartnerTransaction) => Promise<LinkSyncResult | void>;
  onDeleteTransaction: (id: string) => Promise<LinkSyncResult | void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export const PartnersScreen: React.FC<PartnersScreenProps> = ({
  lang,
  settings,
  partners,
  partnerTransactions,
  dailyRecords,
  onSavePartner,
  onDeletePartner,
  onSaveTransaction,
  onDeleteTransaction,
  onNotify,
}) => {
  const currency = settings.currency;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);

  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [partnerNote, setPartnerNote] = useState('');
  const [partnerError, setPartnerError] = useState<string | null>(null);
  const [savingPartner, setSavingPartner] = useState(false);

  const [editingTx, setEditingTx] = useState<PartnerTransaction | null>(null);
  const [txType, setTxType] = useState<PartnerTransactionType>('withdrawal');
  const [txAmountStr, setTxAmountStr] = useState('');
  const [txDate, setTxDate] = useState(getTodayISO());
  const [txNote, setTxNote] = useState('');
  const [txError, setTxError] = useState<string | null>(null);
  const [savingTx, setSavingTx] = useState(false);
  const [dupConfirmKey, setDupConfirmKey] = useState<string | null>(null);
  const [txFromCash, setTxFromCash] = useState(false);

  const [deletePartnerTarget, setDeletePartnerTarget] = useState<Partner | null>(null);
  const [deleteTxTarget, setDeleteTxTarget] = useState<PartnerTransaction | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const partnerSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q ? partners.filter((p) => p.name.toLowerCase().includes(q)) : partners;
    return list.map((p) => calculatePartnerSummary(p, partnerTransactions));
  }, [partners, partnerTransactions, searchQuery]);

  const activeSummary = useMemo(() => {
    if (!selectedPartnerId) return partnerSummaries[0] || null;
    return (
      partnerSummaries.find((s) => s.partner.id === selectedPartnerId) ||
      partnerSummaries[0] ||
      null
    );
  }, [partnerSummaries, selectedPartnerId]);

  const openNewPartnerModal = () => {
    setEditingPartner(null);
    setPartnerName('');
    setPartnerNote('');
    setPartnerError(null);
    setPartnerModalOpen(true);
  };

  const openEditPartnerModal = (p: Partner) => {
    setEditingPartner(p);
    setPartnerName(p.name);
    setPartnerNote(p.note || '');
    setPartnerError(null);
    setPartnerModalOpen(true);
  };

  const handleSavePartnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPartner) return;
    setPartnerError(null);
    const cleanName = sanitizeText(partnerName, 100);
    if (!cleanName) {
      setPartnerError(t(lang, 'errEmptyField'));
      return;
    }
    const now = new Date().toISOString();
    const partner: Partner = {
      id: editingPartner ? editingPartner.id : generateId(),
      name: cleanName,
      note: sanitizeText(partnerNote, 200),
      createdAt: editingPartner ? editingPartner.createdAt : now,
      updatedAt: now,
    };
    try {
      setSavingPartner(true);
      await onSavePartner(partner);
      setPartnerModalOpen(false);
      setSelectedPartnerId(partner.id);
      onNotify('success', t(lang, 'saveSuccess'));
    } catch (err) {
      setPartnerError(errorMessage(lang, err));
    } finally {
      setSavingPartner(false);
    }
  };

  const handleStartEditTx = (tx: PartnerTransaction) => {
    setEditingTx(tx);
    setTxType(tx.type);
    setTxFromCash(!!tx.paidFromCash);
    setTxAmountStr(String(tx.amount));
    setTxDate(tx.date);
    setTxNote(tx.note || '');
    setTxError(null);
  };

  const handleSaveTxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSummary || savingTx) return;
    setTxError(null);

    if (!isValidISODate(txDate)) {
      setTxError(t(lang, 'errInvalidDate'));
      return;
    }
    const amtRes = parseSafeInteger(txAmountStr, { allowZero: false });
    if (!amtRes.ok) {
      setTxError(t(lang, 'errInvalidInt'));
      return;
    }

    // Possible double entry: same partner, type, date and amount → ask to confirm.
    const duplicate = activeSummary.transactions.find(
      (x) => x.id !== editingTx?.id && x.type === txType && x.date === txDate && Math.trunc(x.amount) === amtRes.value
    );
    const dupKey = `${txType}|${txDate}|${amtRes.value}`;
    if (duplicate && dupConfirmKey !== dupKey) {
      setDupConfirmKey(dupKey);
      setTxError(t(lang, 'warnDuplicatePartnerTx'));
      return;
    }
    const fromCash = txType === 'withdrawal' && txFromCash;
    // Possible double counting: same amount already typed MANUALLY as an expense that day.
    if (fromCash) {
      const day = dailyRecords.find((r) => r.date === txDate);
      const manualSame = day && manualExpensesOnly(day.expenses).some((x) => Math.trunc(x.amount) === amtRes.value);
      const cashKey = `cash|${txDate}|${amtRes.value}`;
      if (manualSame && dupConfirmKey !== cashKey) {
        setDupConfirmKey(cashKey);
        setTxError(t(lang, 'warnManualExpenseSameAmount'));
        return;
      }
    }
    setDupConfirmKey(null);

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const now = new Date().toISOString();
    const tx: PartnerTransaction = {
      id: editingTx ? editingTx.id : generateId(),
      partnerId: activeSummary.partner.id,
      type: txType,
      amount: amtRes.value,
      date: txDate,
      note: sanitizeText(txNote, 200),
      paidFromCash: fromCash,
      createdAt: editingTx ? editingTx.createdAt : now,
      updatedAt: now,
    };

    try {
      setSavingTx(true);
      const r = await onSaveTransaction(tx);
      setEditingTx(null);
      setTxAmountStr('');
      setTxNote('');
      setTxFromCash(false);
      if (r && fromCash && r.pendingDates.includes(tx.date)) {
        onNotify('success', t(lang, 'linkedPendingNotice'));
      } else if (r && r.changedDates.length > 0) {
        onNotify('success', `${t(lang, 'linkedUpdatedNotice')} ${r.changedDates.map((d) => formatDateDisplay(d)).join('، ')}`);
      } else {
        onNotify('success', t(lang, 'saveSuccess'));
      }
    } catch (err) {
      setTxError(errorMessage(lang, err));
    } finally {
      setSavingTx(false);
    }
  };

  const handleExportPartnerPdf = async () => {
    if (!activeSummary || exportingPdf) return;
    try {
      setExportingPdf(true);
      const { generatePartnerPdfReport, triggerBlobDownload } = await import('../utils/pdfExport');
      const { blob, filename } = await generatePartnerPdfReport({
        summary: activeSummary,
        settings,
        lang,
      });
      triggerBlobDownload(blob, filename);
      onNotify('success', t(lang, 'pdfSuccess'));
    } catch {
      onNotify('error', t(lang, 'exportError'));
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <FintechCard className="p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-[#5C6863] dark:text-[#94A29C] absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPartner')}
              className="w-full h-[44px] ps-10 pe-3.5 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-[#F3F5F3] dark:bg-[#0F1513] text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-[#059669]"
            />
          </div>

          <button
            type="button"
            onClick={openNewPartnerModal}
            className="h-[44px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 active:scale-[0.985] transition-all whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>{t(lang, 'addPartner')}</span>
          </button>
        </div>

        <div className="rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513] px-3 py-2 text-[11px] text-[#5C6863] dark:text-[#94A29C] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-[#059669] dark:text-emerald-400 shrink-0" />
          <span>{t(lang, 'netFormulaHint')}</span>
        </div>
      </FintechCard>

      {partnerSummaries.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={t(lang, 'noData')}
          subtitle={t(lang, 'partnersSubtitle')}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Partners List */}
          <div className="lg:col-span-5 space-y-2.5">
            {partnerSummaries.map((summary) => {
              const isSelected = activeSummary?.partner.id === summary.partner.id;
              return (
                <div
                  key={summary.partner.id}
                  onClick={() => {
                    setSelectedPartnerId(summary.partner.id);
                    setEditingTx(null);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedPartnerId(summary.partner.id);
                  }}
                  className={`cursor-pointer rounded-2xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'bg-[#ECFDF5] dark:bg-emerald-500/15 border-[#059669] text-[#131B18] dark:text-white'
                      : 'bg-white dark:bg-[#131917] border-[#E3E7E4] dark:border-[#26312E] hover:border-[#059669]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{summary.partner.name}</div>
                      {summary.partner.note && (
                        <div className="text-xs text-[#5C6863] dark:text-[#94A29C] truncate">
                          {summary.partner.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openEditPartnerModal(summary.partner)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669]"
                        aria-label={t(lang, 'edit')}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletePartnerTarget(summary.partner)}
                        className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600"
                        aria-label={t(lang, 'delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-[#E3E7E4]/70 dark:border-[#222D2A] grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2 text-xs">
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'totalDeposits')}
                      </div>
                      <MoneyText amount={summary.totalDeposits} className="font-bold text-emerald-600 dark:text-emerald-400 sm:mt-0.5" />
                    </div>
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'totalWithdrawals')}
                      </div>
                      <MoneyText amount={summary.totalWithdrawals} className="font-bold text-amber-600 dark:text-amber-400 sm:mt-0.5" />
                    </div>
                    <div className="flex sm:block items-center justify-between gap-2">
                      <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                        {t(lang, 'netMovements')}
                      </div>
                      <MoneyText amount={summary.netBalance} className="font-bold sm:mt-0.5" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Partner Detail */}
          {activeSummary && (
            <FintechCard className="lg:col-span-7 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EDF0ED] dark:border-[#222D2A]">
                <div>
                  <h3 className="text-base font-bold text-[#131B18] dark:text-white">
                    {activeSummary.partner.name}
                  </h3>
                  <p className="text-[11px] text-[#5C6863] dark:text-[#94A29C]">
                    {t(lang, 'partnerMovementsList')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => void handleExportPartnerPdf()}
                  className="h-[42px] px-3.5 rounded-xl bg-[#18221E] dark:bg-[#23312C] text-white text-xs font-bold flex items-center gap-1.5 hover:bg-[#23312C] dark:hover:bg-[#2D3E38] transition-colors"
                >
                  <FileText className="w-4 h-4 text-[#10B981]" />
                  <span>{exportingPdf ? t(lang, 'exportingWait') : t(lang, 'exportPartnerPdf')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">{t(lang, 'totalDeposits')}</div>
                  <MoneyText amount={activeSummary.totalDeposits} currency={currency} className="text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-300 sm:mt-0.5" />
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">{t(lang, 'totalWithdrawals')}</div>
                  <MoneyText amount={activeSummary.totalWithdrawals} currency={currency} className="text-sm sm:text-base font-bold text-amber-700 dark:text-amber-300 sm:mt-0.5" />
                </div>
                <div className="p-3 rounded-xl bg-[#ECFDF5] dark:bg-emerald-500/15 flex sm:block items-center justify-between gap-2">
                  <div className="text-[11px] text-[#047857] dark:text-emerald-300">{t(lang, 'netMovements')}</div>
                  <MoneyText
                    amount={activeSummary.netBalance}
                    currency={currency}
                    className={`text-sm sm:text-base font-bold sm:mt-0.5 ${
                      activeSummary.netBalance >= 0
                        ? 'text-[#059669] dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  />
                </div>
              </div>

              <form onSubmit={handleSaveTxSubmit} className="pt-2 border-t border-[#EDF0ED] dark:border-[#222D2A] space-y-2.5">
                <h4 className="text-xs font-bold text-[#131B18] dark:text-white">
                  {editingTx ? t(lang, 'edit') : t(lang, 'recordMovement')}
                </h4>

                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F3F5F3] dark:bg-[#0F1513]">
                  <button
                    type="button"
                    onClick={() => setTxType('withdrawal')}
                    className={`h-[42px] rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      txType === 'withdrawal'
                        ? 'bg-amber-600 text-white'
                        : 'text-[#5C6863] dark:text-[#94A29C]'
                    }`}
                  >
                    {t(lang, 'withdrawal')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxType('deposit')}
                    className={`h-[42px] rounded-lg text-xs sm:text-sm font-bold transition-colors ${
                      txType === 'deposit'
                        ? 'bg-[#059669] text-white'
                        : 'text-[#5C6863] dark:text-[#94A29C]'
                    }`}
                  >
                    {t(lang, 'deposit')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={txAmountStr}
                    onChange={(e) => setTxAmountStr(e.target.value)}
                    placeholder={t(lang, 'amount')}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                  />
                  <input
                    type="date"
                    dir="ltr"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm font-num"
                  />
                  <input
                    type="text"
                    value={txNote}
                    onChange={(e) => setTxNote(e.target.value)}
                    placeholder={t(lang, 'notes')}
                    className="h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
                  />
                </div>

                {txType === 'withdrawal' && (
                  <label className="flex items-start gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={txFromCash}
                      onChange={(e) => {
                        setTxFromCash(e.target.checked);
                        setDupConfirmKey(null);
                      }}
                      className="mt-0.5 shrink-0"
                    />
                    <span>
                      <span className="font-semibold text-[#131B18] dark:text-[#E5EBE8]">{t(lang, 'withdrawnFromCashLabel')}</span>
                      <span className="block text-[11px] text-[#5C6863] dark:text-[#94A29C] leading-snug">{t(lang, 'paidFromCashHint')}</span>
                    </span>
                  </label>
                )}

                {txError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">{txError}</p>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingTx}
                    className="h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 active:scale-[0.985] transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{editingTx ? t(lang, 'update') : t(lang, 'recordMovement')}</span>
                  </button>
                  {editingTx && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTx(null);
                        setTxAmountStr('');
                        setTxNote('');
                      }}
                      className="h-[44px] px-4 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-xs font-semibold"
                    >
                      {t(lang, 'cancel')}
                    </button>
                  )}
                </div>
              </form>

              <div className="space-y-2">
                {activeSummary.transactions.length === 0 ? (
                  <p className="text-xs text-[#5C6863] dark:text-[#94A29C] py-3 text-center border border-dashed border-[#DCE2DE] dark:border-[#26312E] rounded-xl">
                    {t(lang, 'noPartnerMovements')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#EDF0ED] dark:divide-[#222D2A] border border-[#E3E7E4] dark:border-[#26312E] rounded-xl overflow-hidden">
                    {activeSummary.transactions.map((tx) => (
                      <div key={tx.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className={`font-bold ${
                                tx.type === 'deposit'
                                  ? 'text-[#059669] dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {tx.type === 'deposit' ? t(lang, 'deposit') : t(lang, 'withdrawal')}
                            </span>
                            <span aria-hidden="true" className="text-[#94A29C]">·</span>
                            <DateText isoDate={tx.date} className="text-[#5C6863] dark:text-[#94A29C]" />
                            {tx.paidFromCash && (
                              <span className="rounded-md bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 px-1.5 text-[10px] font-bold text-[#0F766E] dark:text-teal-300">
                                {t(lang, 'fromCashBadge')}
                              </span>
                            )}
                          </div>
                          {tx.note && (
                            <div className="text-[11px] text-[#5C6863] dark:text-[#94A29C] truncate mt-0.5">
                              {tx.note}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <MoneyText
                            amount={tx.amount}
                            currency={currency}
                            sign={tx.type === 'deposit' ? '+' : '-'}
                            className={`text-xs sm:text-sm font-bold ${
                              tx.type === 'deposit'
                                ? 'text-[#059669] dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => handleStartEditTx(tx)}
                            className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-[#059669]"
                            aria-label={t(lang, 'edit')}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTxTarget(tx)}
                            className="h-[36px] w-[36px] flex items-center justify-center rounded-lg text-[#5C6863] hover:text-red-600"
                            aria-label={t(lang, 'delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </FintechCard>
          )}
        </div>
      )}

      <ModalShell
        open={partnerModalOpen}
        title={editingPartner ? t(lang, 'editPartner') : t(lang, 'addPartner')}
        onClose={() => setPartnerModalOpen(false)}
        closeLabel={t(lang, 'close')}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSavePartnerSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold mb-1">{t(lang, 'partnerName')}</label>
            <input
              type="text"
              value={partnerName}
              onChange={(e) => setPartnerName(e.target.value)}
              className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">{t(lang, 'notes')}</label>
            <input
              type="text"
              value={partnerNote}
              onChange={(e) => setPartnerNote(e.target.value)}
              className="w-full h-[44px] px-3 rounded-xl border border-[#DCE2DE] dark:border-[#26312E] bg-white dark:bg-[#0F1513] text-sm"
            />
          </div>

          {partnerError && <p className="text-xs font-semibold text-red-600">{partnerError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPartnerModalOpen(false)}
              className="min-h-[44px] px-4 rounded-xl bg-[#F3F5F3] dark:bg-[#1A2220] text-sm font-semibold"
            >
              {t(lang, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={savingPartner}
              className="min-h-[44px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-sm font-bold"
            >
              {t(lang, 'save')}
            </button>
          </div>
        </form>
      </ModalShell>

      <ConfirmDialog
        open={!!deletePartnerTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => {
          if (!deletePartnerTarget) return;
          void onDeletePartner(deletePartnerTarget.id)
            .then(() => {
              setDeletePartnerTarget(null);
              onNotify('success', t(lang, 'deleteSuccess'));
            })
            .catch((err) => onNotify('error', errorMessage(lang, err)));
        }}
        onCancel={() => setDeletePartnerTarget(null)}
      />

      <ConfirmDialog
        open={!!deleteTxTarget}
        title={t(lang, 'confirmDeleteTitle')}
        message={t(lang, 'confirmDeleteMessage')}
        confirmLabel={t(lang, 'delete')}
        cancelLabel={t(lang, 'cancel')}
        onConfirm={() => {
          if (!deleteTxTarget) return;
          void onDeleteTransaction(deleteTxTarget.id)
            .then((r) => {
              setDeleteTxTarget(null);
              onNotify(
                'success',
                r && r.changedDates.length > 0
                  ? `${t(lang, 'deleteSuccess')} — ${t(lang, 'linkedUpdatedNotice')} ${r.changedDates.map((d) => formatDateDisplay(d)).join('، ')}`
                  : t(lang, 'deleteSuccess')
              );
            })
            .catch((err) => onNotify('error', errorMessage(lang, err)));
        }}
        onCancel={() => setDeleteTxTarget(null)}
      />
    </div>
  );
};
