import React from 'react';
import { getCategoryMeta } from '../constants';
import { Product } from '../types';
import { formatNumber } from '../utils/format';

interface ProductCardProps {
  product: Product;
  qty: number;
  onAdd: (product: Product) => void;
}

function renderProductName(name: string) {
  const parts = name.split(/(\([^)]+\))/g);
  return parts.map((part, i) =>
    part.startsWith('(') && part.endsWith(')') ? (
      <span key={i} className="font-normal text-[#525E5C]">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

const ProductCardBase: React.FC<ProductCardProps> = ({ product, qty, onAdd }) => {
  const cat = getCategoryMeta(product.category);
  const inCart = qty > 0;
  const isOutOfStock = product.trackInventory && product.stock <= 0;

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      className={`card-tactile product-card-perf relative text-left rounded-xl overflow-hidden flex flex-col justify-between min-h-[112px] p-4 pb-4 border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/30 ${
        inCart
          ? 'border-[#0A3D4A] bg-[#EEF5F5] shadow-[0_1px_4px_rgba(10,61,74,0.10)]'
          : 'border-[rgba(17,24,23,0.09)] hover:border-[rgba(17,24,23,0.2)] bg-white'
      }`}
    >
      {/* Qty badge (kept above STOK HABIS overlay) */}
      {inCart && (
        <span className="num absolute top-2.5 right-2.5 z-20 min-w-[24px] h-6 px-1.5 rounded-md bg-[#0A3D4A] text-white text-[12px] font-semibold flex items-center justify-center leading-none shadow-sm">
          {qty}
        </span>
      )}

      {/* Product Name (Odoo-style: no category eyebrow label, variants in lighter weight) */}
      <div
        className={`text-[15px] font-semibold leading-[1.3] tracking-[-0.01em] text-[#141A19] line-clamp-3 w-full mb-3 ${
          inCart ? 'pr-7' : ''
        }`}
      >
        {renderProductName(product.name)}
      </div>

      {/* Single-accent Price */}
      <div className="w-full mt-auto pt-1">
        <span
          className={`num tracking-[-0.015em] ${
            inCart
              ? 'text-[16px] font-bold text-[#0A3D4A]'
              : 'text-[15px] font-semibold text-[#141A19]'
          }`}
        >
          Rp {formatNumber(product.price)}
        </span>
      </div>

      {/* Odoo-style bottom category color strip */}
      <span
        aria-hidden="true"
        className="absolute left-0 right-0 bottom-0 h-[3px]"
        style={{ backgroundColor: cat.color }}
      />

      {/* Out-of-stock overlay (pointer-events-none so cashier can override if physical stock exists) */}
      {isOutOfStock && (
        <div
          aria-label="Stok habis"
          className="absolute inset-0 z-10 bg-white/75 backdrop-blur-[1px] flex items-center justify-center p-3 pointer-events-none"
        >
          <span className="px-3 py-1.5 rounded-lg bg-[#B42318] text-white text-[12px] font-bold tracking-[0.06em] shadow-sm">
            STOK HABIS
          </span>
        </div>
      )}
    </button>
  );
};

export const ProductCard = React.memo(
  ProductCardBase,
  (prev, next) =>
    prev.qty === next.qty &&
    prev.product.id === next.product.id &&
    prev.product.price === next.product.price &&
    prev.product.name === next.product.name &&
    prev.product.category === next.product.category &&
    (prev.product.trackInventory && prev.product.stock <= 0) ===
      (next.product.trackInventory && next.product.stock <= 0)
);
