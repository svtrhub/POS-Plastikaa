import React from 'react';
import { Banknote, QrCode } from 'lucide-react';
import { PaymentMethod } from '../types';

interface PaymentToggleProps {
  value: PaymentMethod;
  onChange: (method: PaymentMethod) => void;
  className?: string;
}

export const PaymentToggle: React.FC<PaymentToggleProps> = ({
  value,
  onChange,
  className = '',
}) => {
  const isQRIS = value === 'QRIS';
  return (
    <div className={`grid grid-cols-2 bg-[#ECECE7] p-1 rounded-[10px] h-11 ${className}`}>
      <button
        type="button"
        onClick={() => onChange('Tunai')}
        className={`tactile h-9 rounded-[7px] text-[13.5px] font-medium flex items-center justify-center gap-1.5 ${
          !isQRIS
            ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
            : 'text-[#525E5C]'
        }`}
      >
        <Banknote strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
        <span>Tunai</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('QRIS')}
        className={`tactile h-9 rounded-[7px] text-[13.5px] font-medium flex items-center justify-center gap-1.5 ${
          isQRIS
            ? 'bg-white text-[#141A19] shadow-[0_1px_2px_rgba(17,24,23,0.08)]'
            : 'text-[#525E5C]'
        }`}
      >
        <QrCode strokeWidth={1.6} className="w-4 h-4" aria-hidden="true" />
        <span>QRIS</span>
      </button>
    </div>
  );
};
