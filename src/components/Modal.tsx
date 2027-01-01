import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: 'sm' | 'md' | 'lg';
  disableClose?: boolean;
  children: React.ReactNode;
}

const WIDTH_CLASS: Record<NonNullable<ModalProps['maxWidth']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidth = 'md',
  disableClose = false,
  children,
}) => {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, disableClose, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop-in fixed inset-0 z-50 bg-[#141A19]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={() => {
        if (!disableClose) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal-panel-in w-full ${WIDTH_CLASS[maxWidth]} max-h-[90vh] bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] shadow-xl flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-14 px-5 border-b border-[rgba(17,24,23,0.08)] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-[15px] font-semibold tracking-[-0.01em] text-[#141A19]"
            >
              {title}
            </h2>
            {subtitle && (
              <div className="font-mono num text-[11px] text-[#636E6B] truncate">
                {subtitle}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={disableClose}
            onClick={onClose}
            className="tactile w-10 h-10 -mr-2 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7] shrink-0"
            aria-label="Tutup"
          >
            <X strokeWidth={1.6} className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
