import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Edit3,
  FileText,
  Info,
  Plus,
  Save,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  AmountField,
  Badge,
  Button,
  DateText,
  EmptyState,
  FieldLabel,
  IconButton,
  ModalShell,
  MoneyText,
  Notice,
  fieldClass,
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

  const initials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join('')
      .toUpperCase() || '·';

  return (
    <div className="space-y-4 ph-enter">
      {/* Toolbar */}
      <div className="ph-card p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-[18px] h-[18px] text-faint absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t(lang, 'searchPartner')}
              className={fieldClass('ps-11 text-sm')}
            />
          </div>
          <Button icon={UserPlus} onClick={openNewPartnerModal} className="!h-12 shrink-0">
            {t(lang, 'addPartner')}
          </Button>
        </div>
        <p className="flex items-start gap-2 text-[11.5px] text-muted leading-relaxed px-0.5">
          <Info className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
          <span>{t(lang, 'netFormulaHint')}</span>
        </p>
      </div>

      {partnerSummaries.length === 0 ? (
        <EmptyState icon={BookOpen} title={t(lang, 'noData')} subtitle={t(lang, 'partnersSubtitle')} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Partners list */}
          <ul className="lg:col-span-5 ph-card overflow-hidden divide-y divide-line-soft">
            {partnerSummaries.map((summary) => {
              const isSelected = activeSummary?.partner.id === summary.partner.id;
              return (
                <li
                  key={summary.partner.id}
                  onClick={() => {
                    setSelectedPartnerId(summary.partner.id);
                    setEditingTx(null);
                  }}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedPartnerId(summary.partner.id);
                  }}
                  className={`relative cursor-pointer px-4 py-3.5 transition-colors ${isSelected ? 'bg-accent-soft' : 'hover:bg-surface-2/70'}`}
                >
                  {isSelected && <span className="absolute inset-y-3 start-0 w-1 rounded-e-full bg-accent" aria-hidden="true" />}
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center text-[14px] font-semibold shrink-0 ${
                        isSelected ? 'bg-night text-accent' : 'bg-surface-2 text-ink-2'
                      }`}
                    >
                      {initials(summary.partner.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[14px] font-semibold text-ink truncate">{summary.partner.name}</div>
                      {summary.partner.note && <div className="text-[11.5px] text-muted truncate">{summary.partner.note}</div>}
                    </div>
                    <div className="flex items-center shrink-0" onClick={(e) => e.stopPropagation()}>
                      <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => openEditPartnerModal(summary.partner)} />
                      <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeletePartnerTarget(summary.partner)} />
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-faint">{t(lang, 'totalDeposits')}</div>
                      <MoneyText amount={summary.totalDeposits} className="block text-[12.5px] font-semibold text-brand mt-0.5" />
                    </div>
                    <div>
                      <div className="text-faint">{t(lang, 'totalWithdrawals')}</div>
                      <MoneyText amount={summary.totalWithdrawals} className="block text-[12.5px] font-semibold text-exp mt-0.5" />
                    </div>
                    <div className="text-end">
                      <div className="text-faint">{t(lang, 'netMovements')}</div>
                      <MoneyText amount={summary.netBalance} className="block text-[12.5px] font-semibold text-ink mt-0.5" />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Active partner */}
          {activeSummary && (
            <div className="lg:col-span-7 space-y-4">
              <section className="ph-night p-5 sm:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-12 h-12 rounded-2xl bg-white/10 border border-white/10 text-accent flex items-center justify-center text-[15px] font-semibold shrink-0">
                      {initials(activeSummary.partner.name)}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[17px] font-semibold text-white truncate">{activeSummary.partner.name}</h3>
                      <p className="text-[11.5px] text-white/55 mt-0.5">{t(lang, 'partnerMovementsList')}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportPartnerPdf()}
                    className="h-10 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-white text-[12px] font-semibold flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-60"
                  >
                    <FileText className="w-4 h-4 text-accent" />
                    <span className="hidden sm:inline">{exportingPdf ? t(lang, 'exportingWait') : t(lang, 'exportPartnerPdf')}</span>
                    <span className="sm:hidden">{exportingPdf ? '…' : 'PDF'}</span>
                  </button>
                </div>

                <div className="mt-5 text-[12px] text-white/55">{t(lang, 'netMovements')}</div>
                <MoneyText
                  amount={activeSummary.netBalance}
                  currency={currency}
                  className={`block mt-1 text-[32px] font-semibold tracking-tight leading-none ${activeSummary.netBalance >= 0 ? 'text-white' : 'text-[#FF8A7E]'}`}
                  currencyClassName="text-[12px] text-accent ms-1.5 font-medium"
                />

                <div className="mt-5 grid grid-cols-2 gap-px rounded-2xl overflow-hidden bg-white/10">
                  <div className="bg-night px-3.5 py-3">
                    <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                      <ArrowDownLeft className="w-3.5 h-3.5 text-[#3CC48E]" />
                      {t(lang, 'totalDeposits')}
                    </div>
                    <MoneyText amount={activeSummary.totalDeposits} className="block mt-1 text-[15px] font-semibold text-white" />
                  </div>
                  <div className="bg-night px-3.5 py-3">
                    <div className="text-[11px] text-white/55 flex items-center gap-1.5">
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#F2A064]" />
                      {t(lang, 'totalWithdrawals')}
                    </div>
                    <MoneyText amount={activeSummary.totalWithdrawals} className="block mt-1 text-[15px] font-semibold text-white" />
                  </div>
                </div>
              </section>

              {/* Movement form */}
              <form onSubmit={handleSaveTxSubmit} className="ph-card p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-semibold text-ink">{editingTx ? t(lang, 'edit') : t(lang, 'recordMovement')}</h4>
                  {editingTx && <Badge tone="accent">{t(lang, 'edit')}</Badge>}
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-surface-2" role="radiogroup">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={txType === 'withdrawal'}
                    onClick={() => setTxType('withdrawal')}
                    className={`h-11 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      txType === 'withdrawal' ? 'bg-surface text-exp shadow-[0_1px_3px_rgba(23,24,26,0.12)] dark:bg-surface-3' : 'text-muted hover:text-ink'
                    }`}
                  >
                    <ArrowUpRight className="w-4 h-4" />
                    {t(lang, 'withdrawal')}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={txType === 'deposit'}
                    onClick={() => setTxType('deposit')}
                    className={`h-11 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      txType === 'deposit' ? 'bg-surface text-brand shadow-[0_1px_3px_rgba(23,24,26,0.12)] dark:bg-surface-3' : 'text-muted hover:text-ink'
                    }`}
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    {t(lang, 'deposit')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <FieldLabel htmlFor="tx-amount">{t(lang, 'amount')}</FieldLabel>
                    <AmountField id="tx-amount" big value={txAmountStr} onChange={(e) => setTxAmountStr(e.target.value)} placeholder="0" currency={currency} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="tx-date">{t(lang, 'date')}</FieldLabel>
                    <input id="tx-date" type="date" dir="ltr" value={txDate} onChange={(e) => setTxDate(e.target.value)} className={fieldClass('font-num text-sm')} />
                  </div>
                  <div>
                    <FieldLabel htmlFor="tx-note">{t(lang, 'notes')}</FieldLabel>
                    <input id="tx-note" type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} className={fieldClass('text-sm')} />
                  </div>
                </div>

                {txType === 'withdrawal' && (
                  <label
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                      txFromCash ? 'border-bank bg-bank-soft' : 'border-line bg-surface-2/60 hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={txFromCash}
                      onChange={(e) => {
                        setTxFromCash(e.target.checked);
                        setDupConfirmKey(null);
                      }}
                      className="mt-0.5 w-[18px] h-[18px] shrink-0 accent-[var(--c-bank)]"
                    />
                    <span>
                      <span className="block text-[13px] font-semibold text-ink">{t(lang, 'withdrawnFromCashLabel')}</span>
                      <span className="block text-[11.5px] text-muted leading-snug mt-0.5">{t(lang, 'paidFromCashHint')}</span>
                    </span>
                  </label>
                )}

                {txError && (
                  <Notice tone="danger" role="alert">
                    {txError}
                  </Notice>
                )}

                <div className="flex items-center gap-2">
                  <Button type="submit" size="lg" block icon={editingTx ? Save : Plus} disabled={savingTx}>
                    {editingTx ? t(lang, 'update') : t(lang, 'recordMovement')}
                  </Button>
                  {editingTx && (
                    <Button
                      variant="soft"
                      size="lg"
                      onClick={() => {
                        setEditingTx(null);
                        setTxAmountStr('');
                        setTxNote('');
                      }}
                    >
                      {t(lang, 'cancel')}
                    </Button>
                  )}
                </div>
              </form>

              {/* Movements */}
              <section className="ph-card overflow-hidden">
                <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2">
                  <h4 className="text-[14px] font-semibold text-ink">{t(lang, 'partnerMovementsList')}</h4>
                  <Badge>
                    <span className="font-num">{activeSummary.transactions.length}</span>
                  </Badge>
                </div>
                {activeSummary.transactions.length === 0 ? (
                  <p className="mx-4 mb-4 text-xs text-muted rounded-2xl bg-surface-2 px-3.5 py-4 text-center">{t(lang, 'noPartnerMovements')}</p>
                ) : (
                  <ul className="divide-y divide-line-soft border-t border-line-soft">
                    {activeSummary.transactions.map((tx) => {
                      const isDeposit = tx.type === 'deposit';
                      return (
                        <li key={tx.id} className={`flex items-center gap-3 ps-4 pe-1.5 py-2.5 ${editingTx?.id === tx.id ? 'bg-accent-soft' : ''}`}>
                          <span
                            className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                              isDeposit ? 'bg-brand-soft text-brand' : 'bg-exp-soft text-exp'
                            }`}
                          >
                            {isDeposit ? <ArrowDownLeft className="w-[18px] h-[18px]" /> : <ArrowUpRight className="w-[18px] h-[18px]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[13px] font-semibold text-ink">{isDeposit ? t(lang, 'deposit') : t(lang, 'withdrawal')}</span>
                              {tx.paidFromCash && <Badge tone="bank">{t(lang, 'fromCashBadge')}</Badge>}
                            </div>
                            <div className="text-[11.5px] text-muted flex items-center gap-1.5 min-w-0">
                              <DateText isoDate={tx.date} />
                              {tx.note && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{tx.note}</span>
                                </>
                              )}
                            </div>
                          </div>
                          <MoneyText
                            amount={tx.amount}
                            sign={isDeposit ? '+' : '-'}
                            className={`text-[14px] font-semibold shrink-0 ${isDeposit ? 'text-brand' : 'text-exp'}`}
                          />
                          <div className="flex items-center shrink-0">
                            <IconButton size="sm" tone="brand" icon={Edit3} label={t(lang, 'edit')} onClick={() => handleStartEditTx(tx)} />
                            <IconButton size="sm" tone="danger" icon={Trash2} label={t(lang, 'delete')} onClick={() => setDeleteTxTarget(tx)} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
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
        <form onSubmit={handleSavePartnerSubmit} className="space-y-4">
          <div>
            <FieldLabel htmlFor="partner-name">{t(lang, 'partnerName')}</FieldLabel>
            <input id="partner-name" type="text" value={partnerName} onChange={(e) => setPartnerName(e.target.value)} className={fieldClass('text-sm')} />
          </div>
          <div>
            <FieldLabel htmlFor="partner-note">{t(lang, 'notes')}</FieldLabel>
            <input id="partner-note" type="text" value={partnerNote} onChange={(e) => setPartnerNote(e.target.value)} className={fieldClass('text-sm')} />
          </div>

          {partnerError && (
            <Notice tone="danger" role="alert">
              {partnerError}
            </Notice>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <Button variant="soft" size="lg" onClick={() => setPartnerModalOpen(false)}>
              {t(lang, 'cancel')}
            </Button>
            <Button type="submit" size="lg" disabled={savingPartner}>
              {t(lang, 'save')}
            </Button>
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
