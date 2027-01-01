import { useCallback, useMemo, useState } from 'react';
import { OrderItem, PaymentMethod, Product } from '../types';
import { playTone } from '../utils/sound';
import type { NumpadMode } from '../components/OrderPanel';

export function useCart(productById: Map<string, Product>) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [numpadMode, setNumpadMode] = useState<NumpadMode>('qty');
  const [qtyFreshEdit, setQtyFreshEdit] = useState(true);
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [photoBase64, setPhotoBase64] = useState('');
  const [photoMime, setPhotoMime] = useState('image/jpeg');

  const orderItems: OrderItem[] = useMemo(() => {
    const list: OrderItem[] = [];
    for (const [productId, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const p = productById.get(productId);
      if (!p) continue;
      list.push({ productId, sku: p.sku, name: p.name, qty, unit_price: p.price });
    }
    return list;
  }, [cart, productById]);

  const grossTotal = useMemo(
    () => orderItems.reduce((sum, i) => sum + i.qty * i.unit_price, 0),
    [orderItems]
  );
  const clampedDiscount = Math.min(Math.max(0, discount), grossTotal);
  const netTotal = Math.max(0, grossTotal - clampedDiscount);
  const totalQty = useMemo(() => orderItems.reduce((sum, i) => sum + i.qty, 0), [orderItems]);

  const handleAddProduct = useCallback((product: Product) => {
    playTone('tap');
    setCart((prev) => ({
      ...prev,
      [product.id]: (prev[product.id] || 0) + 1,
    }));
    setSelectedProductId(product.id);
    setNumpadMode('qty');
    setQtyFreshEdit(true);
  }, []);

  const handleSelectLine = useCallback((productId: string) => {
    setSelectedProductId(productId);
    setQtyFreshEdit(true);
  }, []);

  const handleRemoveLine = useCallback((productId: string) => {
    setCart((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setSelectedProductId((curr) => (curr === productId ? null : curr));
    setQtyFreshEdit(true);
  }, []);

  const handleClearCart = useCallback(() => {
    setCart({});
    setSelectedProductId(null);
    setDiscount(0);
    setPhotoBase64('');
    setQtyFreshEdit(true);
    setNumpadMode('qty');
  }, []);

  const handlePaymentChange = useCallback((method: PaymentMethod) => {
    setPaymentMethod(method);
    if (method === 'Tunai') {
      setPhotoBase64('');
    }
  }, []);

  const handleModeChange = useCallback((mode: NumpadMode) => {
    setNumpadMode(mode);
    setQtyFreshEdit(true);
  }, []);

  const handleNumpadDigit = useCallback(
    (digit: string) => {
      playTone('tap');
      if (numpadMode === 'diskon') {
        setDiscount((prev) => {
          const nextStr = prev === 0 && digit === '000' ? '0' : `${prev}${digit}`;
          return Math.min(99999999, parseInt(nextStr, 10) || 0);
        });
        return;
      }

      if (!selectedProductId) return;
      setCart((prev) => {
        const currentQty = prev[selectedProductId] || 0;
        const nextStr = qtyFreshEdit ? digit : `${currentQty}${digit}`;
        const nextQty = Math.min(9999, parseInt(nextStr, 10) || 0);
        return { ...prev, [selectedProductId]: nextQty };
      });
      setQtyFreshEdit(false);
    },
    [numpadMode, selectedProductId, qtyFreshEdit]
  );

  const handleNumpadBackspace = useCallback(() => {
    playTone('tap');
    if (numpadMode === 'diskon') {
      setDiscount((prev) => Math.floor(prev / 10));
      return;
    }
    if (!selectedProductId) return;
    setCart((prev) => {
      const currentQty = prev[selectedProductId] || 0;
      const nextQty = Math.floor(currentQty / 10);
      if (nextQty <= 0) {
        const next = { ...prev };
        delete next[selectedProductId];
        return next;
      }
      return { ...prev, [selectedProductId]: nextQty };
    });
    setQtyFreshEdit(false);
  }, [numpadMode, selectedProductId]);

  const handleNumpadClear = useCallback(() => {
    playTone('tap');
    if (numpadMode === 'diskon') {
      setDiscount(0);
      return;
    }
    if (!selectedProductId) return;
    setCart((prev) => {
      const next = { ...prev };
      delete next[selectedProductId];
      return next;
    });
    setQtyFreshEdit(true);
  }, [numpadMode, selectedProductId]);

  const pruneMissingProducts = useCallback((validIds: Set<string>) => {
    setCart((prev) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [id, qty] of Object.entries(prev)) {
        if (validIds.has(id)) {
          next[id] = qty;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setSelectedProductId((curr) => (curr && !validIds.has(curr) ? null : curr));
  }, []);

  const setPhoto = useCallback((b64: string, mime: string) => {
    setPhotoBase64(b64);
    setPhotoMime(mime);
  }, []);

  return {
    cart,
    selectedProductId,
    numpadMode,
    discount: clampedDiscount,
    paymentMethod,
    photoBase64,
    photoMime,
    orderItems,
    grossTotal,
    netTotal,
    totalQty,
    handleAddProduct,
    handleSelectLine,
    handleRemoveLine,
    handleClearCart,
    handlePaymentChange,
    handleModeChange,
    handleNumpadDigit,
    handleNumpadBackspace,
    handleNumpadClear,
    pruneMissingProducts,
    setPhoto,
  };
}
