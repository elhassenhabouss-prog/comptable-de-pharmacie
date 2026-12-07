import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './FintechPrimitives';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#0B0C0B]/55 backdrop-blur-[3px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-[1.5rem] bg-surface border border-line p-5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)] ph-sheet-enter sm:fintech-view-enter"
      >
        <div
          className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
            danger ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand'
          }`}
        >
          <AlertTriangle className="w-6 h-6" strokeWidth={1.9} />
        </div>
        <h3 id="confirm-dialog-title" className="mt-4 text-[17px] font-semibold text-ink">
          {title}
        </h3>
        <p className="mt-1.5 text-[13.5px] text-muted leading-relaxed">{message}</p>

        <div className="mt-6 grid grid-cols-2 gap-2">
          <Button variant="soft" size="lg" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} size="lg" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
