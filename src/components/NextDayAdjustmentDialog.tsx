import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { NextDayAdjustmentProposal } from '../utils/cashContinuity';
import { DateText, MoneyText } from './FintechPrimitives';

interface Props {
  lang: Lang;
  currency: string;
  proposal: NextDayAdjustmentProposal | null;
  busy: boolean;
  onApply: () => void;
  onKeep: () => void;
}

/**
 * Shown after an older day is edited and the following recorded day no longer
 * opens with the new closing balance. Nothing is changed unless the user
 * explicitly approves.
 */
export const NextDayAdjustmentDialog: React.FC<Props> = ({ lang, currency, proposal, busy, onApply, onKeep }) => {
  if (!proposal) return null;
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="next-day-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131917] border border-[#E3E7E4] dark:border-[#26312E] p-5 shadow-2xl fintech-view-enter space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="next-day-title" className="text-base font-bold text-[#131B18] dark:text-[#F1F5F3]">
              {t(lang, 'nextDayPromptTitle')}
            </h3>
            <p className="mt-1.5 text-sm text-[#5C6863] dark:text-[#94A29C] leading-relaxed">
              {t(lang, 'nextDayPromptBody')}
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#E3E7E4] dark:border-[#26312E] divide-y divide-[#EDF0ED] dark:divide-[#222D2A] text-xs">
          <Row label={t(lang, 'nextDayPromptDay')}>
            <DateText isoDate={proposal.nextRecord.date} className="font-bold" />
          </Row>
          <Row label={t(lang, 'nextDayOldOpening')}>
            <MoneyText amount={proposal.oldOpening} currency={currency} className="font-semibold" />
          </Row>
          <Row label={t(lang, 'nextDayNewOpening')}>
            <MoneyText amount={proposal.newOpening} currency={currency} className="font-bold text-[#059669] dark:text-emerald-400" />
          </Row>
          <Row label={t(lang, 'nextDayOldCash')}>
            <MoneyText amount={proposal.oldCashSales} currency={currency} className="font-semibold" />
          </Row>
          <Row label={t(lang, 'nextDayNewCash')}>
            <MoneyText amount={proposal.newCashSales} currency={currency} className="font-bold text-[#059669] dark:text-emerald-400" />
          </Row>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onKeep}
            className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-[#131B18] dark:text-[#F1F5F3] bg-[#F3F5F3] dark:bg-[#1A2220] hover:bg-[#E7ECE9] dark:hover:bg-[#232D2A] disabled:opacity-60"
          >
            {t(lang, 'nextDayKeep')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onApply}
            className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-60 flex items-center gap-2"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {t(lang, 'nextDayApply')}
          </button>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="px-3 py-2 flex items-center justify-between gap-2">
    <span className="text-[#5C6863] dark:text-[#94A29C]">{label}</span>
    {children}
  </div>
);
