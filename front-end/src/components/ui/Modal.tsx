import { useEffect, useCallback, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import './Modal.css';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  closeOnOverlay?: boolean;
  showCloseButton?: boolean;
}

const Modal = ({
  isOpen,
  onClose,
  title,
  children,
  size = 'md',
  closeOnOverlay = true,
  showCloseButton = true,
}: ModalProps) => {
  const handleEscape = useCallback((e: globalThis.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  }, [onClose]);

  useEffect(() => {
    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, handleEscape]);

  const titleId = useId();

  if (!isOpen) return null;

  return createPortal(
    <div className="ui-modal-root">
      <div className="ui-modal-scrim" onClick={closeOnOverlay ? onClose : undefined} aria-hidden="true" />
      <div
        className={`ui-modal ui-modal--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
      >
        {(title || showCloseButton) && (
          <div className="ui-modal__head">
            {title && <h2 className="ui-modal__title" id={titleId}>{title}</h2>}
            {showCloseButton && (
              <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close">
                <Icon name="x" size={18} />
              </button>
            )}
          </div>
        )}
        <div className="ui-modal__body">{children}</div>
      </div>
    </div>,
    document.body
  );
};

export default Modal;
