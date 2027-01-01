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
  const stockColor =
    product.stock <= 0 ? '#B42318' : product.stock <= 5 ? '#A86424' : '#889390';
  const stockLabel = product.stock <= 0 ? 'Habis' : `Stok ${product.stock}`;

  return (
    <button
      type="button"
      onClick={() => onAdd(product)}
      className={`card-tactile product-card-perf relative text-left bg-white rounded-xl overflow-hidden flex flex-col justify-between min-h-[108px] p-3 border focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0A3D4A]/30 ${
        inCart
          ? 'border-[#0A3D4A]/35 bg-[#FDFEFE]'
          : 'border-[rgba(17,24,23,0.08)] hover:border-[rgba(17,24,23,0.16)]'
      }`}
    >
      {/* Subtle 2px left-edge cue only when item is in cart */}
      {inCart && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-[2px] rounded-r"
          style={{ backgroundColor: cat.color }}
        />
      )}

      {/* Top row: Category dot + short label + quiet mono SKU (+ qty badge) */}
      <div className="w-full flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: cat.color }}
          />
          <span className="text-[11px] font-medium text-[#525E5C] truncate">
            {cat.label}
          </span>
          {product.sku && (
            <span className="font-mono text-[11px] text-[#889390] shrink-0 hidden sm:inline">
              {product.sku}
            </span>
          )}
        </div>
        {inCart && (
          <span className="num min-w-[20px] h-5 px-1.5 rounded-[6px] bg-[#141A19] text-white text-[11px] font-medium flex items-center justify-center leading-none shrink-0">
            {qty}
          </span>
        )}
      </div>

      {/* Product Name */}
      <div className="text-[13px] font-medium leading-[1.35] text-[#141A19] line-clamp-2 w-full mb-2">
        {product.name}
      </div>

      {/* Price & stock */}
      <div className="w-full flex items-baseline justify-between gap-2 mt-auto">
        <span className="num text-[14px] font-semibold tracking-[-0.01em] text-[#141A19]">
          Rp {formatNumber(product.price)}
        </span>
        {product.trackInventory && (
          <span
            className="num text-[11px] font-medium shrink-0"
            style={{ color: stockColor }}
          >
            {stockLabel}
          </span>
        )}
      </div>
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
    prev.product.stock === next.product.stock &&
    prev.product.trackInventory === next.product.trackInventory
);
