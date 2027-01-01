import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  computeRefundSummary,
  computeSoldBySku,
  getRefundInfo,
  getRefundTargetKey,
  isLowStock,
  isOutOfStock,
  isRefundOrder,
  matchesTokens,
  mergeOrders,
  needsStockAttention,
  skuKey,
} from './orders';
import { MIN_API_VERSION } from '../constants';
import { formatReceiptLines, toEscPosAscii } from '../services/blePrinter';
import { getSuggestedCashAmounts } from '../components/CashChangeModal';
import { SalesHistoryItem } from '../types';

function makeOrder(overrides: Partial<SalesHistoryItem>): SalesHistoryItem {
  return {
    order_id: 'ord-1',
    receipt_no: 'PLT-20270101-0001-AB',
    ref_order: 'Plastikaa - 000001',
    timestamp: '2027-01-01 10:00:00',
    payment_method: 'Tunai',
    discount_total: 0,
    gross_total: 45000,
    net_total: 45000,
    items_count: 1,
    items: [],
    ...overrides,
  };
}

describe('domain/orders basics', () => {
  it('normalizes SKU keys and matches multi-token queries', () => {
    expect(skuKey('  kpl-001 ')).toBe('KPL-001');
    expect(skuKey('')).toBe('');
    expect(matchesTokens('Plastik PE OZO 13x36 cm', 'ozo 13x36')).toBe(true);
    expect(matchesTokens('Plastik PE OZO 13x36 cm', 'ozo 20x35')).toBe(false);
    expect(matchesTokens('Anything', '   ')).toBe(true);
  });

  it('classifies stock states consistently (Q12)', () => {
    expect(isLowStock(5, true)).toBe(true);
    expect(isLowStock(0, true)).toBe(false);
    expect(isOutOfStock(0, true)).toBe(true);
    expect(isOutOfStock(1, true)).toBe(false);
    expect(needsStockAttention(0, true)).toBe(true);
    expect(needsStockAttention(5, true)).toBe(true);
    expect(needsStockAttention(6, true)).toBe(false);
    expect(needsStockAttention(0, false)).toBe(false);
  });
});

describe('refund summary & sold calculation', () => {
  it('links multiple partial refunds to original order', () => {
    const orig = makeOrder({
      order_id: 'o-1',
      ref_order: 'Plastikaa - 000001',
      receipt_no: 'PRE_SISTEM',
      net_total: 45000,
      items: [
        { productId: '', sku: 'PBW-005', name: 'Bowl 650ml', qty: 2, unit_price: 15000 },
        { productId: '', sku: 'PBW-004', name: 'Bowl 500ml', qty: 1, unit_price: 15000 },
      ],
    });
    const r1 = makeOrder({
      order_id: 'r-1',
      ref_order: 'PENGEMBALIAN DANA Plastikaa - 000001',
      receipt_no: 'RTR-1',
      net_total: -15000,
      items: [{ productId: '', sku: 'PBW-005', name: 'Bowl 650ml', qty: 1, unit_price: 15000 }],
    });
    const r2 = makeOrder({
      order_id: 'r-2',
      ref_order: 'PENGEMBALIAN DANA Plastikaa - 000001',
      receipt_no: 'RTR-2',
      net_total: -15000,
      items: [{ productId: '', sku: 'PBW-004', name: 'Bowl 500ml', qty: 1, unit_price: 15000 }],
    });

    expect(isRefundOrder(orig)).toBe(false);
    expect(isRefundOrder(r1)).toBe(true);
    expect(getRefundTargetKey(r1.ref_order)).toBe('PLASTIKAA - 000001');

    const summary = computeRefundSummary([orig, r1, r2]);
    const info = getRefundInfo(orig, summary);
    expect(info.refundedAmount).toBe(30000);
    expect(info.remainingTotal).toBe(15000);
    expect(info.isPartiallyRefunded).toBe(true);
    expect(info.isFullyRefunded).toBe(false);
    expect(info.refundedQtyByKey?.get('PBW-005')).toBe(1);
    expect(info.refundedQtyByKey?.get('PBW-004')).toBe(1);

    const sold = computeSoldBySku([orig, r1, r2]);
    expect(sold.get('PBW-005')).toBe(1);
    expect(sold.get('PBW-004')).toBe(0);
  });

  it('clamps net sold per SKU at 0 when orphan refund exists', () => {
    const r = makeOrder({
      order_id: 'r-orphan',
      ref_order: 'PENGEMBALIAN DANA Plastikaa - 999999',
      net_total: -10000,
      items: [{ productId: '', sku: 'KPL-001', name: 'Test', qty: 2, unit_price: 5000 }],
    });
    expect(computeSoldBySku([r]).get('KPL-001')).toBe(0);
  });
});

describe('mergeOrders', () => {
  it('preserves shared PRE_SISTEM rows and separate partial refunds', () => {
    const remote = [
      makeOrder({ order_id: 'sheet-2-PRE', ref_order: 'Plastikaa - 000001', receipt_no: 'PRE_SISTEM' }),
      makeOrder({ order_id: 'sheet-3-PRE', ref_order: 'Plastikaa - 000002', receipt_no: 'PRE_SISTEM' }),
      makeOrder({
        order_id: 'sheet-4-R1',
        ref_order: 'PENGEMBALIAN DANA Plastikaa - 000001',
        receipt_no: 'RTR-1',
        net_total: -10000,
      }),
      makeOrder({
        order_id: 'sheet-5-R2',
        ref_order: 'PENGEMBALIAN DANA Plastikaa - 000001',
        receipt_no: 'RTR-2',
        net_total: -5000,
      }),
    ];
    const local = [
      makeOrder({
        order_id: 'loc-fail',
        receipt_no: 'PLT-FAIL-1',
        ref_order: undefined,
        is_local_pending: true,
        last_error: 'Ukuran foto terlalu besar',
        is_permanent_error: true,
      }),
    ];
    const merged = mergeOrders(local, remote);
    expect(merged).toHaveLength(5);
    const failed = merged.find((o) => o.order_id === 'loc-fail');
    expect(failed?.last_error).toBe('Ukuran foto terlalu besar');
    expect(failed?.is_permanent_error).toBe(true);
  });
});

describe('blePrinter & CashChange helpers', () => {
  it('folds non-ASCII characters safely for ESC/POS', () => {
    expect(toEscPosAscii('Gelas 2× Café – “Besar”')).toBe('Gelas 2x Cafe - "Besar"');
  });

  it('formats 32-col refund receipt with ASCII header and negative total', () => {
    const lines = formatReceiptLines({
      receipt_no: 'RTR-20270101-0001-AB',
      timestamp: '2027-01-01 12:30:00',
      payment_method: 'Tunai',
      discount_total: 0,
      gross_total: -45000,
      net_total: -45000,
      items: [{ productId: '', sku: 'PBW-005', name: 'Café Bowl 650ml – Kraft', qty: 1, unit_price: 45000 }],
    });
    const texts = lines.map((l) => l.text);
    expect(texts.includes('PENGEMBALIAN DANA')).toBe(true);
    expect(texts.some((t) => t.startsWith('RETUR') && t.includes('-45.000'))).toBe(true);
    expect(texts.some((t) => t.includes('Cafe Bowl 650ml - Kraft'))).toBe(true);
  });

  it('suggests Indonesian Rupiah denominations cleanly', () => {
    expect(getSuggestedCashAmounts(0)).toEqual([]);
    expect(getSuggestedCashAmounts(4500)).toEqual([5000, 10000, 20000, 50000, 100000]);
    expect(getSuggestedCashAmounts(19000)).toEqual([20000, 50000, 100000]);
    expect(getSuggestedCashAmounts(100000)).toEqual([150000, 200000]);
  });
});

describe('apps-script/Code.gs parsers', () => {
  const code = fs.readFileSync(path.resolve(__dirname, '../../apps-script/Code.gs'), 'utf8');
  const ctx: Record<string, unknown> = { console };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  const parseSheetNumber = ctx.parseSheetNumber_ as (v: unknown) => number;
  const parseOrderDetailLine = ctx.parseOrderDetailLine_ as (v: string) => {
    sku: string;
    name: string;
    qty: number;
    unit_price: number;
  } | null;

  it('parses Indonesian formatted positive and negative numbers', () => {
    expect(parseSheetNumber('45.000,00')).toBe(45000);
    expect(parseSheetNumber('-45.000,00')).toBe(-45000);
    expect(parseSheetNumber(19000)).toBe(19000);
  });

  it('parses detail lines both with and without @unit_price suffix', () => {
    expect(parseOrderDetailLine('2x [KPL-001] Plastik PE OZO')).toEqual({
      productId: '',
      sku: 'KPL-001',
      name: 'Plastik PE OZO',
      qty: 2,
      unit_price: 0,
    });
    expect(parseOrderDetailLine('3x [KPL-001] Plastik PE OZO @11000')).toEqual({
      productId: '',
      sku: 'KPL-001',
      name: 'Plastik PE OZO',
      qty: 3,
      unit_price: 11000,
    });
  });

  const normalizeMutasiTimestamp = ctx.normalizeMutasiTimestamp_ as (v: unknown) => string;
  const parseMutasiType = ctx.parseMutasiType_ as (v: unknown) => string;
  const computeSkuStock = ctx.computeSkuStockFromEvents_ as (
    initial: number,
    mutasi: Array<{ ts: string; rowIndex: number; type: string; qty: number }>,
    orders: Array<{ ts: string; deltaSold: number }>
  ) => { effectiveBase: number; sold: number; lastOpnameDate: string };

  it('normalizes Mutasi Stok timestamps and transaction types', () => {
    expect(normalizeMutasiTimestamp('2027-02-01')).toBe('2027-02-01 00:00:00');
    expect(normalizeMutasiTimestamp('2027-02-01 14:30')).toBe('2027-02-01 14:30:00');
    expect(normalizeMutasiTimestamp('01/02/2027 09:15')).toBe('2027-02-01 09:15:00');

    expect(parseMutasiType('Stok Masuk')).toBe('plus');
    expect(parseMutasiType('Penyesuaian (+)')).toBe('plus');
    expect(parseMutasiType('Penyesuaian (-)')).toBe('minus');
    expect(parseMutasiType('Stok Opname')).toBe('opname');
  });

  it('computes stock with Stok Masuk, Penyesuaian (-), and Stok Opname reset (L4)', () => {
    // Without opname
    const normal = computeSkuStock(
      10,
      [
        { ts: '2027-01-05 09:00:00', rowIndex: 1, type: 'plus', qty: 20 },
        { ts: '2027-01-06 09:00:00', rowIndex: 2, type: 'minus', qty: 2 },
      ],
      [
        { ts: '2027-01-07 10:00:00', deltaSold: 5 },
      ]
    );
    expect(normal).toEqual({ effectiveBase: 28, sold: 5, lastOpnameDate: '' });

    // With opname resetting old sales + refund after opname
    const afterOpname = computeSkuStock(
      100,
      [
        { ts: '2027-01-10 08:00:00', rowIndex: 1, type: 'plus', qty: 50 },
        { ts: '2027-02-01 00:00:00', rowIndex: 2, type: 'opname', qty: 18 },
        { ts: '2027-02-02 09:00:00', rowIndex: 3, type: 'plus', qty: 10 },
      ],
      [
        { ts: '2027-01-20 12:00:00', deltaSold: 80 }, // before opname -> ignored
        { ts: '2027-02-03 10:00:00', deltaSold: 5 },
        { ts: '2027-02-04 11:00:00', deltaSold: -2 }, // refund after opname
      ]
    );
    expect(afterOpname).toEqual({ effectiveBase: 28, sold: 3, lastOpnameDate: '2027-02-01' });

    // Opname to zero
    const opnameZero = computeSkuStock(
      25,
      [{ ts: '2027-03-01 00:00:00', rowIndex: 1, type: 'opname', qty: 0 }],
      [{ ts: '2027-02-15 10:00:00', deltaSold: 10 }]
    );
    expect(opnameZero).toEqual({ effectiveBase: 0, sold: 0, lastOpnameDate: '2027-03-01' });
  });

  it('Code.gs API_VERSION memenuhi MIN_API_VERSION client (F1)', () => {
    expect(vm.runInContext('API_VERSION', ctx)).toBeGreaterThanOrEqual(MIN_API_VERSION);
  });
});
