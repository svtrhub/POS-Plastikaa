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

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      className="tactile product-card-perf relative text-left bg-white rounded-xl border border-[#E2E8F0] overflow-hidden flex flex-col justify-between min-h-[104px] p-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#0E7C86]/30"
    >
      {/* Top row: SKU */}
      <div className="w-full flex items-center justify-between gap-1 mb-1">
        <span className="num text-[10px] font-semibold tracking-[0.02em] text-[#94A3B8] truncate">
          {product.sku || cat.label}
        </span>
        {qty > 0 && (
          <span className="num min-w-[20px] h-5 px-1.5 rounded-md bg-[#0F172A] text-white text-[11px] font-bold flex items-center justify-center leading-none shrink-0">
            {qty}
          </span>
        )}
      </div>

      {/* Product Name */}
      <div className="text-[13px] font-semibold leading-[1.28] text-[#0F172A] line-clamp-2 w-full mb-2">
        {product.name}
      </div>

      {/* Price */}
      <div className="w-full flex items-baseline justify-between gap-1 mt-auto pb-0.5">
        <span className="num text-[13px] font-bold text-[#0B3B49]">
          Rp {formatNumber(product.price)}
        </span>
        <span className="text-[10px] text-[#94A3B8] truncate max-w-[45%]">
          {product.unit.split('(')[0].trim()}
        </span>
      </div>

      {/* Odoo-style 3px category color strip at bottom */}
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
    prev.product.name === next.product.name
);
