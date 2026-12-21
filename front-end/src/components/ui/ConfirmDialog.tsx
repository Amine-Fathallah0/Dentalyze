import type { ReactNode } from 'react';
import Modal from './Modal';

interface ConfirmDialogProps {
  title: string;
  /** What happens if they go ahead, and what stays the same. */
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before an action that is hard to take back. Focus starts on the way out. */
const ConfirmDialog = ({
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => (
  <Modal isOpen onClose={busy ? () => undefined : onCancel} title={title} size="sm">
    <div className="ui-confirm__copy">{children}</div>
    <div className="ui-confirm__actions">
      <button className="btn btn--ghost" onClick={onCancel} disabled={busy} autoFocus>{cancelLabel}</button>
      <button
        className={`btn ${tone === 'danger' ? 'btn--danger' : 'btn--primary'}`}
        onClick={onConfirm}
        disabled={busy}
        aria-busy={busy}
      >
        {confirmLabel}
      </button>
    </div>
  </Modal>
);

export default ConfirmDialog;
