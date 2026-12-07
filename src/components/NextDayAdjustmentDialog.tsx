import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { t } from '../i18n/translations';
import { Lang } from '../types/accounting';
import { NextDayAdjustmentProposal } from '../utils/cashContinuity';
import { Button, DateText, MoneyText } from './FintechPrimitives';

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
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#0B0C0B]/55 backdrop-blur-[3px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="next-day-title"
    >
      <div className="w-full max-w-md rounded-[1.5rem] bg-surface border border-line p-5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)] ph-sheet-enter space-y-4">
        <div className="w-12 h-12 rounded-2xl flex items-center justify-center bg-accent-soft text-[#8A5A12] dark:text-accent">
          <AlertTriangle className="w-6 h-6" strokeWidth={1.9} />
        </div>
        <div>
          <h3 id="next-day-title" className="text-[17px] font-semibold text-ink">
            {t(lang, 'nextDayPromptTitle')}
          </h3>
          <p className="mt-1.5 text-[13.5px] text-muted leading-relaxed">{t(lang, 'nextDayPromptBody')}</p>
        </div>

        <div className="rounded-2xl border border-line divide-y divide-line-soft text-[13px] overflow-hidden">
          <Row label={t(lang, 'nextDayPromptDay')}>
            <DateText isoDate={proposal.nextRecord.date} className="font-semibold text-ink" />
          </Row>
          <Row label={t(lang, 'nextDayOldOpening')}>
            <MoneyText amount={proposal.oldOpening} currency={currency} className="text-muted line-through decoration-faint" />
          </Row>
          <Row label={t(lang, 'nextDayNewOpening')} highlight>
            <MoneyText amount={proposal.newOpening} currency={currency} className="font-semibold text-brand" />
          </Row>
          <Row label={t(lang, 'nextDayOldCash')}>
            <MoneyText amount={proposal.oldCashSales} currency={currency} className="text-muted line-through decoration-faint" />
          </Row>
          <Row label={t(lang, 'nextDayNewCash')} highlight>
            <MoneyText amount={proposal.newCashSales} currency={currency} className="font-semibold text-brand" />
          </Row>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="soft" size="lg" disabled={busy} onClick={onKeep}>
            {t(lang, 'nextDayKeep')}
          </Button>
          <Button size="lg" disabled={busy} onClick={onApply}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {t(lang, 'nextDayApply')}
          </Button>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; children: React.ReactNode; highlight?: boolean }> = ({ label, children, highlight }) => (
  <div className={`px-3.5 py-2.5 flex items-center justify-between gap-2 ${highlight ? 'bg-brand-soft/60' : ''}`}>
    <span className="text-muted">{label}</span>
    {children}
  </div>
);
