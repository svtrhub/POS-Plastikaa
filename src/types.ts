export type PaymentMethod = 'Tunai' | 'QRIS';

export interface Product {
  id: string;
  sku: string;
  name: string;
  price: number;
  stock: number;
  trackInventory: boolean;
  category: string;
  unit: string;
  serverSold?: number;
  lastOpnameDate?: string;
}

export interface IndexedProduct extends Product {
  _search: string;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unit_price: number;
}

export interface QueuedOrder {
  action: 'submitOrder' | 'submitRefund';
  order_id: string;
  receipt_no: string;
  ref_order?: string;
  original_ref_order?: string;
  original_receipt_no?: string;
  timestamp: string;
  payment_method: PaymentMethod;
  discount_total: number;
  gross_total: number;
  net_total: number;
  items: OrderItem[];
  photo_base64: string;
  photo_mime: string;
  last_error?: string;
  attempts?: number;
  is_permanent_error?: boolean;
}

export interface SalesHistoryItem {
  order_id: string;
  receipt_no: string;
  ref_order?: string;
  timestamp: string;
  payment_method: PaymentMethod;
  status?: string;
  discount_total: number;
  gross_total: number;
  net_total: number;
  items_count: number;
  items: OrderItem[];
  photo_url?: string;
  photo_base64?: string;
  is_local_pending?: boolean;
  last_error?: string;
  is_permanent_error?: boolean;
  source?: 'sheet' | 'local';
}
