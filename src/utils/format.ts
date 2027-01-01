export function formatRupiah(value: number): string {
  return `Rp ${Math.round(Number(value) || 0).toLocaleString('id-ID')}`;
}

export function formatNumber(value: number): string {
  return Math.round(Number(value) || 0).toLocaleString('id-ID');
}

export function formatTimestampNow(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function formatDisplayDateTime(timestamp: string): string {
  const m = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return timestamp;
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
}

function getDeviceTag(): string {
  const key = 'PLASTIKAA_DEV_ID';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[A-Z0-9]{2}$/.test(existing)) return existing;
    const tag =
      chars[Math.floor(Math.random() * chars.length)] +
      chars[Math.floor(Math.random() * chars.length)];
    localStorage.setItem(key, tag);
    return tag;
  } catch {
    return (
      chars[Math.floor(Math.random() * chars.length)] +
      chars[Math.floor(Math.random() * chars.length)]
    );
  }
}

export function generateOrderId(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `ORD-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${rand}`;
}

export function generateReceiptNo(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const key = `PLASTIKAA_SEQ_${stamp}`;
  let seq = 1;
  try {
    seq = Number(localStorage.getItem(key) || '0') + 1;
    localStorage.setItem(key, String(seq));
  } catch {
    seq = Math.floor(Date.now() % 10000);
  }
  return `PLT-${stamp}-${String(seq).padStart(4, '0')}-${getDeviceTag()}`;
}

export function generateRefundReceiptNo(date = new Date()): string {
  return generateReceiptNo(date).replace(/^PLT-/, 'RTR-');
}
