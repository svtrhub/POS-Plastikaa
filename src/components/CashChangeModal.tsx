import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Delete, X } from 'lucide-react';
import { formatNumber, formatRupiah } from '../utils/format';
import { playTone } from '../utils/sound';

export interface CashChangeData {
  receiptNo: string;
  total: number;
}

const SUGGESTION_STEPS = [5000, 10000, 20000, 50000, 100000];
const MAX_CASH_INPUT = 99999999;

export function getSuggestedCashAmounts(total: number): number[] {
  if (total <= 0) return [];
  const candidates = new Set<number>();

  for (const step of SUGGESTION_STEPS) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) {
      candidates.add(rounded);
    }
  }

  if (candidates.size < 2) {
    candidates.add(Math.ceil((total + 1) / 50000) * 50000);
    candidates.add(Math.ceil((total + 1) / 100000) * 100000);
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 5);
}

interface CashChangeModalProps {
  data: CashChangeData | null;
  onClose: () => void;
}

export const CashChangeModal: React.FC<CashChangeModalProps> = ({ data, onClose }) => {
  const [received, setReceived] = useState(0);
  const [freshEdit, setFreshEdit] = useState(true);

  useEffect(() => {
    setReceived(0);
    setFreshEdit(true);
  }, [data]);

  const handleDigit = useCallback(
    (digit: string) => {
      playTone('tap');
      setReceived((prev) => {
        const nextStr = freshEdit
          ? digit === '000'
            ? '0'
            : digit
          : `${prev}${digit}`;
        return Math.min(MAX_CASH_INPUT, parseInt(nextStr, 10) || 0);
      });
      setFreshEdit(false);
    },
    [freshEdit]
  );

  const handleSelectAmount = useCallback((amount: number) => {
    playTone('tap');
    setReceived(amount);
    setFreshEdit(true);
  }, []);

  const handleBackspace = useCallback(() => {
    playTone('tap');
    setReceived((prev) => Math.floor(prev / 10));
    setFreshEdit(false);
  }, []);

  const handleClear = useCallback(() => {
    playTone('tap');
    setReceived(0);
    setFreshEdit(true);
  }, []);

  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        onClose();
      } else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, onClose, handleDigit, handleBackspace]);

  const suggestions = useMemo(
    () => (data ? getSuggestedCashAmounts(data.total) : []),
    [data]
  );

  if (!data) return null;

  const isEmpty = received === 0;
  const isEnough = !isEmpty && received >= data.total;
  const isExact = isEnough && received === data.total;
  const diff = received - data.total;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#141A19]/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cash-change-title"
        className="w-full max-w-sm bg-white rounded-2xl border border-[rgba(17,24,23,0.08)] shadow-xl overflow-hidden select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-[rgba(17,24,23,0.08)] flex items-center justify-between">
          <div className="min-w-0">
            <h2
              id="cash-change-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-[#141A19]"
            >
              Kembalian Tunai
            </h2>
            <div className="font-mono num text-[11px] text-[#889390] truncate">
              {data.receiptNo}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tactile w-8 h-8 rounded-lg flex items-center justify-center text-[#525E5C] hover:bg-[#ECECE7] shrink-0"
            aria-label="Tutup"
          >
            <X strokeWidth={1.6} className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Strip + Hero Change Box */}
        <div className="px-5 pt-4 pb-3 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-[#525E5C]">Total</span>
              <span className="num font-medium text-[#525E5C]">
                {formatRupiah(data.total)}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] font-medium text-[#141A19]">
                Uang diterima
              </span>
              <span className="num text-[18px] font-semibold tracking-[-0.01em] text-[#141A19]">
                {received > 0 ? formatRupiah(received) : 'Rp 0'}
              </span>
            </div>
          </div>

          <div
            className={`rounded-xl border px-4 py-3 flex items-baseline justify-between transition-colors ${
              isEmpty
                ? 'bg-[#F5F5F2] border-[rgba(17,24,23,0.08)] text-[#889390]'
                : isEnough
                  ? 'bg-[#EAF3EF] border-[#1B6B52]/20 text-[#1B6B52]'
                  : 'bg-[#FDF2F2] border-[#B42318]/20 text-[#B42318]'
            }`}
          >
            <span className="text-[13px] font-medium">
              {isEmpty
                ? 'Kembalian'
                : isExact
                  ? 'Uang pas'
                  : isEnough
                    ? 'Kembalian'
                    : 'Kurang'}
            </span>
            <span
              className={`num font-semibold tracking-[-0.02em] ${
                isEmpty || isEnough ? 'text-[24px]' : 'text-[22px]'
              }`}
            >
              {isEmpty ? '—' : formatRupiah(Math.abs(diff))}
            </span>
          </div>

          {/* Quick Rupiah Chips */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => handleSelectAmount(data.total)}
              className={`keycap h-8 px-2.5 rounded-lg border text-[12px] font-medium ${
                received === data.total
                  ? 'bg-[#EEF5F5] border-[#0A3D4A] text-[#0A3D4A]'
                  : 'bg-white border-[rgba(17,24,23,0.1)] text-[#141A19]'
              }`}
            >
              Uang Pas
            </button>
            {suggestions.map((amount) => {
              const active = received === amount;
              return (
                <button
                  key={amount}
                  type="button"
                  onClick={() => handleSelectAmount(amount)}
                  className={`keycap num h-8 px-2.5 rounded-lg border text-[12px] font-medium ${
                    active
                      ? 'bg-[#EEF5F5] border-[#0A3D4A] text-[#0A3D4A]'
                      : 'bg-white border-[rgba(17,24,23,0.1)] text-[#141A19]'
                  }`}
                >
                  {formatNumber(amount)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Built-in Tactile Keycap Numpad */}
        <div className="p-3 bg-[#F5F5F2] border-t border-[rgba(17,24,23,0.08)] space-y-2.5">
          <div className="grid grid-cols-4 gap-2">
            {['1', '2', '3'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleDigit(k)}
                className="keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium text-[#141A19]"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Hapus digit"
              className="keycap rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[#B42318] flex items-center justify-center row-span-2"
            >
              <Delete strokeWidth={1.6} className="w-4 h-4" />
            </button>

            {['4', '5', '6'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleDigit(k)}
                className="keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium text-[#141A19]"
              >
                {k}
              </button>
            ))}

            {['7', '8', '9'].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleDigit(k)}
                className="keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium text-[#141A19]"
              >
                {k}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="keycap rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[15px] font-medium text-[#525E5C] row-span-2"
            >
              C
            </button>

            <button
              type="button"
              onClick={() => handleDigit('000')}
              className="keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[15px] font-medium text-[#141A19]"
            >
              000
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="keycap num h-11 rounded-lg border border-[rgba(17,24,23,0.08)] bg-white text-[16px] font-medium text-[#141A19] col-span-2"
            >
              0
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="tactile w-full h-12 rounded-[10px] bg-[#0A3D4A] active:bg-[#062B35] text-white font-medium text-[15px]"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
