import React from 'react';
import { getCategoryMeta } from '../constants';
import { Product } from '../types';
import { formatNumber } from '../utils/format';

interface ProductCardProps {
  product: Product;
  qty: number;
  onAdd: (product: Product) => void;
}

const ProductCardBase: React.FC<ProductCardProps> = ({ product, qty, onAdd }) => {
  const cat = getCategoryMeta(product.category);
  const inCart = qty > 0;

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      className={`card-tactile product-card-perf relative text-left rounded-xl overflow-hidden flex flex-col justify-between min-h-[128px] p-3.5 sm:p-4 pb-4 border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/30 ${
        inCart
          ? 'border-[#0A3D4A] bg-[#F4F9F9] shadow-[0_1px_4px_rgba(10,61,74,0.10)]'
          : 'border-[rgba(17,24,23,0.09)] hover:border-[rgba(17,24,23,0.2)] bg-white'
      }`}
    >
      {/* Top row: Category dot + label (+ qty badge when in cart) */}
      <div className="w-full flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: cat.color }}
          />
          <span className="text-[12px] font-medium text-[#525E5C] truncate">
            {cat.label}
          </span>
        </div>
        {inCart && (
          <span className="num min-w-[24px] h-6 px-1.5 rounded-md bg-[#0A3D4A] text-white text-[12px] font-semibold flex items-center justify-center leading-none shrink-0">
            {qty}
          </span>
        )}
      </div>

      {/* Product Name (hero) */}
      <div className="text-[15px] font-semibold leading-[1.3] tracking-[-0.01em] text-[#141A19] line-clamp-3 w-full mb-3">
        {product.name}
      </div>

      {/* Standalone Price */}
      <div className="w-full mt-auto pt-1">
        <span className="num text-[16px] font-bold tracking-[-0.015em] text-[#0A3D4A]">
          Rp {formatNumber(product.price)}
        </span>
      </div>

      {/* Odoo-style bottom category color strip */}
      <span
        aria-hidden="true"
        className="absolute left-0 right-0 bottom-0 h-[3px]"
        style={{ backgroundColor: cat.color }}
      />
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
    prev.product.category === next.product.category
);
