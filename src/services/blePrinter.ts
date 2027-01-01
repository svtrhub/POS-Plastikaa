import { STORE_INFO } from '../constants';
import { OrderItem, PaymentMethod } from '../types';
import { formatDisplayDateTime, formatNumber } from '../utils/format';

export const SERVICE_UUID = '49535343-fe7d-4ae5-8fa9-9fafd205e455';
export const WRITE_CHAR_UUID = '49535343-8841-43f4-a8d4-ecbe34729bb3';
export const RECEIPT_WIDTH = 32;

const CHUNK_SIZE = 20;
const CHUNK_DELAY_MS = 15;
const DRAWER_KICK_SETTLE_MS = 250;
const ESC = 0x1b;
// Pin 2 (0x00), t1=50 (100ms ON), t2=250 (500ms OFF) — exact pulse proven on XP-58IIZ via LightBlue
export const CASH_DRAWER_KICK = new Uint8Array([ESC, 0x70, 0x00, 0x32, 0xfa]);

export type PrinterStatus = 'disconnected' | 'connecting' | 'connected';

export interface PrintableOrder {
  receipt_no: string;
  timestamp: string;
  payment_method: PaymentMethod;
  discount_total: number;
  gross_total: number;
  net_total: number;
  items: OrderItem[];
}

export interface ReceiptLine {
  text: string;
  align?: 'left' | 'center';
  bold?: boolean;
}

type PrinterListener = (state: { status: PrinterStatus; deviceName: string; lastError: string }) => void;

type MinimalBTCharacteristic = {
  properties: { writeWithoutResponse?: boolean; write?: boolean };
  writeValueWithoutResponse?: (data: Uint8Array) => Promise<void>;
  writeValue: (data: Uint8Array) => Promise<void>;
};

type MinimalBTDevice = {
  name?: string;
  addEventListener: (event: string, cb: () => void) => void;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (uuid: string) => Promise<MinimalBTCharacteristic>;
      }>;
    }>;
  };
};

let status: PrinterStatus = 'disconnected';
let deviceName = '';
let lastError = '';
let writeChar: MinimalBTCharacteristic | null = null;
let currentDevice: MinimalBTDevice | null = null;
let isPrinting = false;
const listeners = new Set<PrinterListener>();

function emit() {
  const snapshot = { status, deviceName, lastError };
  listeners.forEach((cb) => cb(snapshot));
}

export function subscribePrinter(cb: PrinterListener): () => void {
  listeners.add(cb);
  cb({ status, deviceName, lastError });
  return () => listeners.delete(cb);
}

export function isWebBluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function isPrinterConnected(): boolean {
  return status === 'connected' && Boolean(writeChar);
}

function wrapText(text: string, width = RECEIPT_WIDTH): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    if (!line) {
      if (word.length <= width) {
        line = word;
      } else {
        for (let i = 0; i < word.length; i += width) {
          lines.push(word.slice(i, i + width));
        }
      }
    } else if (line.length + 1 + word.length <= width) {
      line += ` ${word}`;
    } else {
      lines.push(line);
      if (word.length <= width) {
        line = word;
      } else {
        for (let i = 0; i < word.length; i += width) {
          lines.push(word.slice(i, i + width));
        }
        line = '';
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

function padPair(left: string, right: string, width = RECEIPT_WIDTH): string {
  const maxLeft = Math.max(1, width - right.length - 1);
  const safeLeft = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, width - safeLeft.length - right.length);
  return `${safeLeft}${' '.repeat(spaces)}${right}`;
}

const SEP = '-'.repeat(RECEIPT_WIDTH);

export function formatReceiptLines(order: PrintableOrder): ReceiptLine[] {
  const isRefund = order.net_total < 0;
  const lines: ReceiptLine[] = [
    { text: STORE_INFO.name, align: 'center', bold: true },
    { text: STORE_INFO.address, align: 'center' },
    ...(isRefund ? [{ text: 'PENGEMBALIAN DANA', align: 'center' as const, bold: true }] : []),
    { text: SEP },
    { text: `Struk : ${order.receipt_no}`.slice(0, RECEIPT_WIDTH) },
    { text: `Tgl   : ${formatDisplayDateTime(order.timestamp)}`.slice(0, RECEIPT_WIDTH) },
    { text: `Bayar : ${order.payment_method}`.slice(0, RECEIPT_WIDTH) },
    { text: SEP },
  ];

  for (const item of order.items) {
    const qtyLabel = `${item.qty}x ${item.name}`;
    for (const part of wrapText(qtyLabel, RECEIPT_WIDTH)) {
      lines.push({ text: part });
    }
    if (item.unit_price > 0) {
      const lineTotal = item.qty * item.unit_price;
      lines.push({
        text: padPair(`   @${formatNumber(item.unit_price)}`, formatNumber(lineTotal)),
      });
    }
  }

  lines.push({ text: SEP });
  const hasPerItemPrice = order.items.some((i) => i.unit_price > 0);
  if (!isRefund && hasPerItemPrice && order.gross_total > 0) {
    lines.push({ text: padPair('Subtotal', formatNumber(order.gross_total)) });
  }
  if (!isRefund && order.discount_total > 0) {
    lines.push({ text: padPair('Diskon', `-${formatNumber(order.discount_total)}`) });
  }
  lines.push({
    text: padPair(isRefund ? 'RETUR' : 'TOTAL', formatNumber(order.net_total)),
    bold: true,
  });
  lines.push({ text: SEP });
  lines.push({ text: STORE_INFO.footerLine1, align: 'center' });
  lines.push({ text: STORE_INFO.footerLine2, align: 'center' });
  return lines;
}

export function formatReceipt58mm(order: PrintableOrder): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [new Uint8Array([ESC, 0x40])]; // ESC @ init

  let lastAlign: 'left' | 'center' = 'left';
  let lastBold = false;

  for (const line of formatReceiptLines(order)) {
    const align = line.align || 'left';
    const bold = Boolean(line.bold);
    if (align !== lastAlign) {
      chunks.push(new Uint8Array([ESC, 0x61, align === 'center' ? 1 : 0]));
      lastAlign = align;
    }
    if (bold !== lastBold) {
      chunks.push(new Uint8Array([ESC, 0x45, bold ? 1 : 0]));
      lastBold = bold;
    }
    chunks.push(enc.encode(`${line.text}\n`));
  }

  if (lastBold) chunks.push(new Uint8Array([ESC, 0x45, 0]));
  if (lastAlign !== 'left') chunks.push(new Uint8Array([ESC, 0x61, 0]));
  chunks.push(enc.encode('\n\n\n\n'));

  const totalLen = chunks.reduce((sum, arr) => sum + arr.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const arr of chunks) {
    merged.set(arr, offset);
    offset += arr.length;
  }
  return merged;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function connectPrinter(fallbackAll = false): Promise<boolean> {
  if (!isWebBluetoothAvailable()) {
    lastError = 'Buka di aplikasi Bluefy (HTTPS) untuk koneksi printer BLE.';
    status = 'disconnected';
    emit();
    return false;
  }

  status = 'connecting';
  lastError = '';
  emit();

  try {
    const navBT = (navigator as unknown as {
      bluetooth: { requestDevice: (opts: unknown) => Promise<MinimalBTDevice> };
    }).bluetooth;

    const options = fallbackAll
      ? { acceptAllDevices: true, optionalServices: [SERVICE_UUID] }
      : { filters: [{ namePrefix: 'RPP02N' }], optionalServices: [SERVICE_UUID] };

    const device = await navBT.requestDevice(options);
    if (!device.gatt) throw new Error('GATT server tidak tersedia.');

    device.addEventListener('gattserverdisconnected', () => {
      writeChar = null;
      status = 'disconnected';
      emit();
    });

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const char = await service.getCharacteristic(WRITE_CHAR_UUID);

    currentDevice = device;
    writeChar = char;
    deviceName = device.name || 'RPP02N';
    status = 'connected';
    lastError = '';
    emit();
    return true;
  } catch (err) {
    status = 'disconnected';
    writeChar = null;
    lastError = err instanceof Error ? err.message : String(err);
    emit();
    return false;
  }
}

export async function disconnectPrinter(): Promise<void> {
  try {
    const gatt = currentDevice?.gatt as { disconnect?: () => void } | undefined;
    gatt?.disconnect?.();
  } catch {
    // ignore
  }
  writeChar = null;
  status = 'disconnected';
  emit();
}

async function reconnectCurrentDevice(): Promise<MinimalBTCharacteristic> {
  if (!currentDevice?.gatt) {
    throw new Error('Printer belum terhubung.');
  }
  const server = await currentDevice.gatt.connect();
  const service = await server.getPrimaryService(SERVICE_UUID);
  const char = await service.getCharacteristic(WRITE_CHAR_UUID);
  writeChar = char;
  status = 'connected';
  lastError = '';
  emit();
  return char;
}

async function withPrinterChar<T>(
  fn: (char: MinimalBTCharacteristic) => Promise<T>
): Promise<T> {
  if (isPrinting) {
    throw new Error('Sedang mencetak struk sebelumnya…');
  }
  if (!writeChar && !currentDevice?.gatt) {
    throw new Error('Printer belum terhubung.');
  }

  isPrinting = true;
  try {
    let char = writeChar;
    if (currentDevice?.gatt && currentDevice.gatt.connected === false) {
      try {
        char = await reconnectCurrentDevice();
      } catch (err) {
        writeChar = null;
        status = 'disconnected';
        lastError = err instanceof Error ? err.message : 'Koneksi printer terputus.';
        emit();
        throw new Error('Printer terputus. Ketuk RPP02N untuk sambung ulang.');
      }
    }
    if (!char) {
      throw new Error('Printer belum terhubung.');
    }
    return await fn(char);
  } finally {
    isPrinting = false;
  }
}

async function writeSinglePacket(
  char: MinimalBTCharacteristic,
  bytes: Uint8Array,
  preferWithResponse = false
): Promise<void> {
  const canWithResp = Boolean(char.properties.write) && typeof char.writeValue === 'function';
  const canNoResp =
    typeof char.writeValueWithoutResponse === 'function' &&
    Boolean(char.properties.writeWithoutResponse);

  if (preferWithResponse && canWithResp) {
    await char.writeValue(bytes);
  } else if (canNoResp && char.writeValueWithoutResponse) {
    await char.writeValueWithoutResponse(bytes);
  } else {
    await char.writeValue(bytes);
  }
}

async function writeChunked(char: MinimalBTCharacteristic, payload: Uint8Array): Promise<void> {
  const canNoResp =
    typeof char.writeValueWithoutResponse === 'function' &&
    Boolean(char.properties.writeWithoutResponse);

  for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
    const chunk = payload.slice(i, i + CHUNK_SIZE);
    if (canNoResp && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(chunk);
    } else {
      await char.writeValue(chunk);
    }
    await sleep(CHUNK_DELAY_MS);
  }
}

export async function sendRawBytes(payload: Uint8Array): Promise<number> {
  return withPrinterChar(async (char) => {
    const t0 = performance.now();
    await writeChunked(char, payload);
    return Math.round(performance.now() - t0);
  });
}

export async function printOrderReceipt(
  order: PrintableOrder,
  options?: { openDrawer?: boolean }
): Promise<number> {
  const receiptBytes = formatReceipt58mm(order);
  return withPrinterChar(async (char) => {
    const t0 = performance.now();
    if (options?.openDrawer) {
      await writeSinglePacket(char, CASH_DRAWER_KICK, true);
      await sleep(DRAWER_KICK_SETTLE_MS);
    }
    await writeChunked(char, receiptBytes);
    return Math.round(performance.now() - t0);
  });
}

export async function openCashDrawer(): Promise<number> {
  return withPrinterChar(async (char) => {
    const t0 = performance.now();
    await writeSinglePacket(char, CASH_DRAWER_KICK, true);
    return Math.round(performance.now() - t0);
  });
}

export async function printTestReceipt(): Promise<number> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return printOrderReceipt({
    receipt_no: 'TES-58MM',
    timestamp: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:00`,
    payment_method: 'Tunai',
    discount_total: 0,
    gross_total: 25000,
    net_total: 25000,
    items: [
      { productId: 'test-1', sku: 'KPL-001', name: 'Plastik PE OZO 13x36 cm', qty: 1, unit_price: 11000 },
      { productId: 'test-2', sku: 'AMT-002', name: 'Sendok Makan Rossa', qty: 1, unit_price: 14000 },
    ],
  });
}
