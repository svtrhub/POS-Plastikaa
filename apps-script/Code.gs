/**
 * PLASTIKAA POS — Google Apps Script Web App
 *
 * Pasang di Sheet: plastikaa-daftar_pesanan
 * Extensions -> Apps Script -> paste seluruh file ini
 * Update deployment: Deploy -> Manage deployments -> Edit (ikon pensil) -> Version: New version -> Deploy
 * (URL /exec tetap sama.)
 * Naikkan API_VERSION setiap kali kontrak API berubah, lalu Deploy -> New version.
 *
 * Catatan zona waktu:
 * Pastikan appsscript.json memakai "timeZone": "Asia/Makassar" (sesuai lokasi toko).
 *
 * Catatan stok:
 * Kolom D (Jumlah Stok) di plastikaa-daftar_produk sepenuhnya dikelola manual.
 * Server menghitung `sold` dan `remaining` per SKU dari seluruh plastikaa-daftar_pesanan
 * sehingga sisa stok tetap akurat di iPad meskipun daftar pesanan hanya memuat N hari terakhir.
 */

const PRODUK_SHEET_ID = '1eUy2VNXD9MWZ11B-hUIH-dLLt91j7e-jQFVFsEKR8C4';
const PRODUK_SHEET_NAME = 'Daftar Produk';
const MUTASI_SHEET_NAME = 'Mutasi Stok';
const PESANAN_SHEET_ID = '1g0oDYwxfY05KShL2G1SWUjhES2qYa7IUUOx_doDFi0g';
const PESANAN_SHEET_NAME = 'Sheet1';
const MAIN_FOLDER_ID = '1foMG0VsshpLGJqyj7HMR-HfHtWWJfgW5';
const PROOF_FOLDER_NAME = 'Bukti QRIS';
const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB cap
const DEDUPE_TAIL_ROWS = 500;
const LAST_SEQ_PROP = 'LAST_REF_SEQ';
const API_VERSION = 1; // Naikkan bersamaan dengan MIN_API_VERSION di src/constants.ts bila kontrak API berubah

function safeCell_(val) {
  const str = String(val == null ? '' : val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function getProdukSheet_() {
  const ss = SpreadsheetApp.openById(PRODUK_SHEET_ID);
  return ss.getSheetByName(PRODUK_SHEET_NAME) || ss.getSheets()[0];
}

function getPesananSheet_() {
  const ss = SpreadsheetApp.openById(PESANAN_SHEET_ID);
  return ss.getSheetByName(PESANAN_SHEET_NAME) || ss.getSheets()[0];
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'getProducts';
    if (action === 'getOrders') {
      const rawDays = e && e.parameter && e.parameter.days;
      const days = rawDays !== undefined && rawDays !== '' ? Math.max(0, Math.round(Number(rawDays))) : 30;
      const result = readOrders_(isNaN(days) ? 30 : days);
      return jsonResponse_({
        status: 'ok',
        count: result.orders.length,
        orders: result.orders,
        days: isNaN(days) ? 30 : days,
        hasMore: result.hasMore,
      });
    }
    const result = readProducts_();
    return jsonResponse_({
      status: 'ok',
      count: result.products.length,
      products: result.products,
      warnings: result.warnings,
    });
  } catch (err) {
    return jsonResponse_({
      status: 'error',
      message: String(err && err.message ? err.message : err),
    });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);

    const payload = JSON.parse(e.postData.contents);
    const action = payload.action || 'submitOrder';

    if (action !== 'submitOrder' && action !== 'submitRefund') {
      throw new Error('Action tidak dikenal: ' + action);
    }

    const orderId = String(payload.order_id || '').trim();
    const receiptNo = String(payload.receipt_no || orderId).trim();
    const cache = CacheService.getScriptCache();

    // Primary dedupe by unique order_id (safe even if iPad localStorage was cleared)
    if (orderId && cache.get('OID_' + orderId)) {
      return jsonResponse_({ status: 'ok', duplicate: true, order_id: orderId, receipt_no: receiptNo });
    }
    if (receiptNo && cache.get('RCP_' + receiptNo)) {
      return jsonResponse_({ status: 'ok', duplicate: true, order_id: orderId, receipt_no: receiptNo });
    }

    const sheet = getPesananSheet_();
    ensureOrderHeaders_(sheet);

    if (orderId && hasValueInTailCol_(sheet, 11, orderId, DEDUPE_TAIL_ROWS)) {
      cache.put('OID_' + orderId, '1', 21600);
      return jsonResponse_({ status: 'ok', duplicate: true, order_id: orderId, receipt_no: receiptNo });
    }
    if (!orderId && receiptNo && hasValueInTailCol_(sheet, 4, receiptNo, DEDUPE_TAIL_ROWS)) {
      cache.put('RCP_' + receiptNo, '1', 21600);
      return jsonResponse_({ status: 'ok', duplicate: true, order_id: orderId, receipt_no: receiptNo });
    }

    const items = Array.isArray(payload.items) ? payload.items : [];
    if (items.length === 0) {
      throw new Error('Pesanan kosong.');
    }

    const rawMethod = String(payload.payment_method || 'Tunai');
    const paymentMethod = rawMethod === 'QRIS' ? 'QRIS' : 'Tunai';
    const timestamp =
      payload.timestamp ||
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    const detailLines = items
      .map(function (item) {
        const sku = item.sku ? '[' + item.sku + '] ' : '';
        const unitPrice = Math.round(Number(item.unit_price || 0));
        const priceSuffix = unitPrice > 0 ? ' @' + unitPrice : '';
        return item.qty + 'x ' + sku + item.name + priceSuffix;
      })
      .join('\n');

    if (action === 'submitRefund') {
      const payloadNet = Math.abs(Math.round(Number(payload.net_total || 0)));
      const computedGross = Math.round(
        items.reduce(function (sum, item) {
          return sum + Number(item.qty || 1) * Number(item.unit_price || 0);
        }, 0)
      );
      const refundAmount = payloadNet > 0 ? payloadNet : computedGross;
      if (refundAmount <= 0) {
        throw new Error('Nominal retur tidak valid.');
      }

      let baseRef = String(payload.original_ref_order || '')
        .trim()
        .replace(/^PENGEMBALIAN DANA\s+/i, '');
      const origReceipt = String(payload.original_receipt_no || '').trim();
      if (!baseRef && origReceipt) {
        baseRef = findRefOrderByReceipt_(sheet, origReceipt);
      }
      if (!baseRef) {
        baseRef = origReceipt || receiptNo;
      }
      const refOrder = 'PENGEMBALIAN DANA ' + baseRef;

      sheet.appendRow([
        safeCell_(refOrder),      // A: Nomor Ref. Order
        safeCell_(timestamp),     // B: Tanggal
        'Plastikaa',              // C: POS
        safeCell_(receiptNo),     // D: Nomor Struk
        safeCell_(detailLines),   // E: Detail Produk
        -refundAmount,            // F: Total (negatif murni agar SUM Sheet otomatis mengurangi)
        safeCell_(paymentMethod), // G: Pembayaran
        'Lunas',                  // H: Status
        0,                        // I: Diskon
        '',                       // J: Bukti QRIS
        safeCell_(orderId),       // K: Order ID (dedupe unik)
      ]);

      if (orderId) cache.put('OID_' + orderId, '1', 21600);
      if (receiptNo) cache.put('RCP_' + receiptNo, '1', 21600);

      return jsonResponse_({
        status: 'ok',
        order_id: orderId,
        receipt_no: receiptNo,
        ref_order: refOrder,
      });
    }

    const discountTotal = Math.max(0, Number(payload.discount_total || 0));
    const grossTotal = items.reduce(function (sum, item) {
      return sum + Number(item.qty || 1) * Number(item.unit_price || 0);
    }, 0);
    const netTotal = Math.max(0, grossTotal - discountTotal);

    let photoUrl = '';
    if (paymentMethod === 'QRIS' && payload.photo_base64) {
      photoUrl = saveProofPhoto_(
        String(payload.photo_base64),
        String(payload.photo_mime || 'image/jpeg'),
        receiptNo
      );
    }

    const refOrder = getNextRefOrder_(sheet);

    sheet.appendRow([
      refOrder,                 // A: Nomor Ref. Order
      safeCell_(timestamp),     // B: Tanggal
      'Plastikaa',              // C: POS
      safeCell_(receiptNo),     // D: Nomor Struk
      safeCell_(detailLines),   // E: Detail Produk (1 sel multi-baris per pesanan)
      netTotal,                 // F: Total
      safeCell_(paymentMethod), // G: Pembayaran
      'Lunas',                  // H: Status
      discountTotal,            // I: Diskon
      photoUrl,                 // J: Bukti QRIS
      safeCell_(orderId),       // K: Order ID (dedupe unik)
    ]);

    if (orderId) cache.put('OID_' + orderId, '1', 21600);
    if (receiptNo) cache.put('RCP_' + receiptNo, '1', 21600);

    return jsonResponse_({
      status: 'ok',
      order_id: orderId,
      receipt_no: receiptNo,
      ref_order: refOrder,
      photo_url: photoUrl,
    });
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    const retryable = /lock|timeout|too many times|service|temporarily|try again/i.test(msg);
    return jsonResponse_({
      status: 'error',
      message: msg,
      retryable: retryable,
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {
      // ignore if lock not acquired
    }
  }
}

function findHeaderIndex_(headers, patterns, fallback) {
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] || '').trim().toLowerCase();
    if (!h) continue;
    for (let p = 0; p < patterns.length; p++) {
      if (h.indexOf(patterns[p]) !== -1) return i;
    }
  }
  return fallback;
}

function normalizeMutasiTimestamp_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  }
  const str = String(val == null ? '' : val).trim().replace(/^'/, '');
  if (!str) return '';
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str + ' 00:00:00';
  }
  // YYYY-MM-DD HH:mm
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/.test(str)) {
    return str.replace('T', ' ') + ':00';
  }
  // YYYY-MM-DD HH:mm:ss
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(str)) {
    return str.replace('T', ' ').slice(0, 19);
  }
  // DD/MM/YYYY [HH:mm[:ss]]
  const idMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (idMatch) {
    const pad = function (n) { return String(n).padStart(2, '0'); };
    return (
      idMatch[3] + '-' + pad(idMatch[2]) + '-' + pad(idMatch[1]) + ' ' +
      pad(idMatch[4] || '0') + ':' + pad(idMatch[5] || '0') + ':' + pad(idMatch[6] || '0')
    );
  }
  return str;
}

function parseMutasiType_(raw) {
  const str = String(raw == null ? '' : raw).trim();
  if (!str) return '';
  if (/opname|fisik/i.test(str)) return 'opname';
  if (/penyesuaian\s*\(-\)|kurang|keluar|rusak|hilang/i.test(str)) return 'minus';
  if (/masuk|restock|penyesuaian\s*\(\+\)|tambah/i.test(str)) return 'plus';
  return '';
}

function computeSkuStockFromEvents_(initialStock, mutasiEvents, orderEvents) {
  const mutasi = (Array.isArray(mutasiEvents) ? mutasiEvents : []).slice().sort(function (a, b) {
    const cmp = String(a.ts || '').localeCompare(String(b.ts || ''));
    if (cmp !== 0) return cmp;
    return (a.rowIndex || 0) - (b.rowIndex || 0);
  });

  let lastOpnameIdx = -1;
  for (let i = 0; i < mutasi.length; i++) {
    if (mutasi[i].type === 'opname') lastOpnameIdx = i;
  }

  let base = Math.max(0, Math.round(Number(initialStock || 0)));
  let startIdx = 0;
  let cutoffTs = '';
  let lastOpnameDate = '';

  if (lastOpnameIdx !== -1) {
    const lastOpname = mutasi[lastOpnameIdx];
    base = Math.max(0, Math.round(Number(lastOpname.qty || 0)));
    startIdx = lastOpnameIdx + 1;
    cutoffTs = String(lastOpname.ts || '');
    lastOpnameDate = cutoffTs ? cutoffTs.slice(0, 10) : '';
  }

  for (let i = startIdx; i < mutasi.length; i++) {
    const ev = mutasi[i];
    const qty = Math.max(0, Math.round(Number(ev.qty || 0)));
    if (ev.type === 'plus') base += qty;
    else if (ev.type === 'minus') base -= qty;
  }

  let netSold = 0;
  const orders = Array.isArray(orderEvents) ? orderEvents : [];
  for (let i = 0; i < orders.length; i++) {
    const ord = orders[i];
    if (cutoffTs && (!ord.ts || String(ord.ts) < cutoffTs)) continue;
    netSold += Number(ord.deltaSold || 0);
  }

  return {
    effectiveBase: Math.max(0, base),
    sold: Math.max(0, Math.round(netSold)),
    lastOpnameDate: lastOpnameDate,
  };
}

function readMutasiEventsBySku_() {
  const ss = SpreadsheetApp.openById(PRODUK_SHEET_ID);
  const sheet = ss.getSheetByName(MUTASI_SHEET_NAME);
  const bySku = {};
  if (!sheet) return bySku;

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return bySku;

  const values = sheet.getRange(1, 1, lastRow, Math.max(6, sheet.getLastColumn())).getValues();
  const headers = values[0];
  const colDate = findHeaderIndex_(headers, ['tanggal', 'date', 'tgl'], 0);
  const colSku = findHeaderIndex_(headers, ['sku', 'referensi'], 1);
  const colType = findHeaderIndex_(headers, ['jenis', 'tipe', 'type'], 3);
  const colQty = findHeaderIndex_(headers, ['jumlah', 'qty', 'kuantitas'], 4);

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const sku = String(row[colSku] == null ? '' : row[colSku]).trim().toUpperCase();
    const type = parseMutasiType_(row[colType]);
    if (!sku || !type) continue;

    const qty = Math.round(Number(row[colQty] || 0));
    if (isNaN(qty) || (type !== 'opname' && qty <= 0) || (type === 'opname' && qty < 0)) {
      continue;
    }

    const ts = normalizeMutasiTimestamp_(row[colDate]);
    if (!bySku[sku]) bySku[sku] = [];
    bySku[sku].push({ ts: ts, rowIndex: i, type: type, qty: qty });
  }
  return bySku;
}

function computeServerOrderEventsBySku_() {
  const sheet = getPesananSheet_();
  const lastRow = sheet.getLastRow();
  const bySku = {};
  if (lastRow < 2) return bySku;

  // Read cols A..F in one pass (A: ref, B: timestamp, E: detail, F: total)
  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  let currentSign = 1;
  let currentTs = '';

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const refOrder = String(row[0] == null ? '' : row[0]).trim();
    const detailCell = String(row[4] == null ? '' : row[4]).trim();
    if (refOrder) {
      const netTotal = parseSheetNumber_(row[5]);
      currentSign = netTotal < 0 || /^PENGEMBALIAN DANA/i.test(refOrder) ? -1 : 1;
      currentTs = normalizeMutasiTimestamp_(row[1]);
    }
    if (!detailCell) continue;
    const subLines = detailCell.split(/\r?\n/);
    for (let j = 0; j < subLines.length; j++) {
      const parsed = parseOrderDetailLine_(subLines[j]);
      if (!parsed || !parsed.sku) continue;
      const key = parsed.sku.trim().toUpperCase();
      if (!bySku[key]) bySku[key] = [];
      bySku[key].push({ ts: currentTs, deltaSold: currentSign * parsed.qty });
    }
  }
  return bySku;
}

function readProducts_() {
  const sheet = getProdukSheet_();
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return { products: [], warnings: [] };

  const headers = values[0];
  const colName = findHeaderIndex_(headers, ['nama'], 0);
  const colTrack = findHeaderIndex_(headers, ['lacak', 'track'], 2);
  const colStock = findHeaderIndex_(headers, ['stok', 'stock'], 3);
  const colPrice = findHeaderIndex_(headers, ['harga', 'price'], 4);
  const colSku = findHeaderIndex_(headers, ['sku', 'referensi', 'ref'], 6);
  const colDesc = findHeaderIndex_(headers, ['deskripsi', 'desc', 'keterangan'], 7);

  const skuCounts = {};
  const warnings = [];
  for (let i = 1; i < values.length; i++) {
    const rawName = String(values[i][colName] || '').trim();
    const price = Math.round(Number(values[i][colPrice] || 0));
    if (!rawName || price <= 0) continue;
    const skuKey = String(values[i][colSku] || '').trim().toUpperCase();
    if (!skuKey) {
      warnings.push('Baris ' + (i + 1) + ' (' + rawName + '): SKU kosong');
    } else {
      skuCounts[skuKey] = (skuCounts[skuKey] || 0) + 1;
    }
  }

  const dupKeys = Object.keys(skuCounts).filter(function (k) { return skuCounts[k] > 1; });
  for (let d = 0; d < dupKeys.length; d++) {
    warnings.push('SKU duplikat: ' + dupKeys[d] + ' (' + skuCounts[dupKeys[d]] + 'x)');
  }

  const mutasiBySku = readMutasiEventsBySku_();
  const orderEventsBySku = computeServerOrderEventsBySku_();
  const products = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const name = String(row[colName] || '').trim().replace(/\s+/g, ' ');
    const trackRaw = row[colTrack];
    const trackInventory =
      trackRaw === true || String(trackRaw || 'TRUE').trim().toUpperCase() !== 'FALSE';
    const initialStock = Math.max(0, Math.round(Number(row[colStock] || 0)));
    const price = Math.round(Number(row[colPrice] || 0));
    const sku = String(row[colSku] || '').trim();
    const desc = String(row[colDesc] || '').trim();
    if (!name || price <= 0) continue;

    const skuUpper = sku.toUpperCase();
    const id = skuUpper && skuCounts[skuUpper] === 1 ? skuUpper : 'row-' + (i + 1);
    const calc = computeSkuStockFromEvents_(
      isNaN(initialStock) ? 0 : initialStock,
      skuUpper ? mutasiBySku[skuUpper] : [],
      skuUpper ? orderEventsBySku[skuUpper] : []
    );
    const remaining = trackInventory
      ? Math.max(0, calc.effectiveBase - calc.sold)
      : calc.effectiveBase;

    const catMatch = desc.match(/Kategori:\s*([^|]+)/i);
    const unitMatch = desc.match(/Satuan:\s*([^|]+)/i);

    products.push({
      id: id,
      sku: sku,
      name: name,
      price: price,
      stock: calc.effectiveBase,
      sold: calc.sold,
      remaining: remaining,
      lastOpnameDate: calc.lastOpnameDate,
      trackInventory: trackInventory,
      category: catMatch ? catMatch[1].trim() : 'Lainnya',
      unit: unitMatch ? unitMatch[1].trim() : 'Pack',
    });
  }
  return { products: products, warnings: warnings.slice(0, 20) };
}

function parseSheetNumber_(val) {
  if (typeof val === 'number' && !isNaN(val)) return Math.round(val);
  const raw = String(val == null ? '' : val).trim();
  if (!raw) return 0;
  // Handle Indonesian formatting like "45.000,00" or "-45.000,00"
  const isNeg = raw.charAt(0) === '-';
  const stripped = raw.replace(/[^0-9.,]/g, '');
  let normalized = stripped;
  if (stripped.indexOf(',') !== -1 && stripped.indexOf('.') !== -1) {
    normalized = stripped.replace(/\./g, '').replace(',', '.');
  } else if (stripped.indexOf(',') !== -1) {
    const parts = stripped.split(',');
    normalized =
      parts.length === 2 && parts[1].length <= 2
        ? stripped.replace(',', '.')
        : stripped.replace(/,/g, '');
  } else if (/\.\d{3}$/.test(stripped)) {
    normalized = stripped.replace(/\./g, '');
  }
  const num = Number(normalized);
  if (isNaN(num)) return 0;
  return Math.round(isNeg ? -Math.abs(num) : num);
}

function formatSheetTimestamp_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val == null ? '' : val).trim().replace(/^'/, '');
}

function parseOrderDetailLine_(line) {
  let text = String(line || '').trim().replace(/^'/, '');
  if (!text) return null;

  let qty = 1;
  const qtyMatch = text.match(/^(\d+)\s*[x×]\s+(.+)$/i);
  if (qtyMatch) {
    qty = Math.max(1, parseInt(qtyMatch[1], 10));
    text = qtyMatch[2].trim();
  }

  let unitPrice = 0;
  const priceMatch = text.match(/\s+@(\d+)$/);
  if (priceMatch) {
    unitPrice = Math.max(0, parseInt(priceMatch[1], 10));
    text = text.slice(0, text.length - priceMatch[0].length).trim();
  }

  let sku = '';
  const skuMatch = text.match(/^\[([^\]]+)\]\s*(.+)$/);
  if (skuMatch) {
    sku = skuMatch[1].trim();
    text = skuMatch[2].trim();
  }

  return {
    productId: '',
    sku: sku,
    name: text,
    qty: qty,
    unit_price: unitPrice,
  };
}

function readOrders_(days) {
  const sheet = getPesananSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return { orders: [], hasMore: false };

  let startRow = 2;
  if (days > 0 && lastRow > 500) {
    const tailCount = Math.min(lastRow - 1, Math.max(600, days * 80));
    startRow = lastRow - tailCount + 1;
    // Walk back slightly if starting mid-legacy multi-row order
    while (startRow > 2) {
      const refVal = String(sheet.getRange(startRow, 1).getValue() || '').trim();
      if (refVal) break;
      startRow -= 1;
    }
  }

  const values = sheet.getRange(startRow, 1, lastRow - startRow + 1, 11).getValues();
  const orders = [];
  let current = null;

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const refOrder = String(row[0] == null ? '' : row[0]).trim();
    const detailCell = String(row[4] == null ? '' : row[4]).trim();

    if (refOrder) {
      if (current) orders.push(current);

      const rawReceipt = String(row[3] == null ? '' : row[3]).trim().replace(/^'/, '');
      const receiptNo =
        !rawReceipt || rawReceipt.indexOf('NEED MORE FRAMEWORKS') !== -1
          ? refOrder
          : rawReceipt;
      const timestamp = formatSheetTimestamp_(row[1]);
      const netTotal = parseSheetNumber_(row[5]);
      const rawMethod = String(row[6] || 'Tunai').trim().replace(/^'/, '');
      const paymentMethod = rawMethod === 'QRIS' ? 'QRIS' : 'Tunai';
      const statusText = String(row[7] || 'Lunas').trim() || 'Lunas';
      const discountTotal = Math.max(0, parseSheetNumber_(row[8]));
      const photoUrl = String(row[9] == null ? '' : row[9]).trim();
      const storedOrderId = String(row[10] == null ? '' : row[10]).trim().replace(/^'/, '');

      const items = [];
      if (detailCell) {
        const subLines = detailCell.split(/\r?\n/);
        for (let j = 0; j < subLines.length; j++) {
          const parsed = parseOrderDetailLine_(subLines[j]);
          if (parsed) items.push(parsed);
        }
      }

      current = {
        order_id: storedOrderId || 'sheet-' + (startRow + i) + '-' + receiptNo,
        ref_order: refOrder,
        receipt_no: receiptNo,
        timestamp: timestamp,
        payment_method: paymentMethod,
        status: statusText,
        discount_total: discountTotal,
        gross_total: netTotal + discountTotal,
        net_total: netTotal,
        items_count: items.reduce(function (s, it) { return s + it.qty; }, 0),
        items: items,
        photo_url: photoUrl,
        is_local_pending: false,
        source: 'sheet',
      };
    } else if (current && detailCell) {
      // Legacy Odoo multi-row continuation line
      const subLines = detailCell.split(/\r?\n/);
      for (let j = 0; j < subLines.length; j++) {
        const parsed = parseOrderDetailLine_(subLines[j]);
        if (parsed) {
          current.items.push(parsed);
          current.items_count += parsed.qty;
        }
      }
    }
  }

  if (current) orders.push(current);

  let filteredOrders = orders;
  let filteredOut = false;
  if (days > 0) {
    const cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const cutoffStr = Utilities.formatDate(cutoffDate, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    filteredOrders = orders.filter(function (o) {
      const datePart = String(o.timestamp || '').slice(0, 10);
      if (!datePart) return true;
      return datePart >= cutoffStr;
    });
    filteredOut = filteredOrders.length < orders.length;
  }

  filteredOrders.sort(function (a, b) {
    return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
  });
  return {
    orders: filteredOrders,
    hasMore: startRow > 2 || filteredOut,
  };
}

function ensureOrderHeaders_(sheet) {
  const headers = sheet.getRange(1, 1, 1, 11).getValues()[0];
  if (!headers[0]) {
    sheet.getRange(1, 1, 1, 11).setValues([[
      'Nomor Ref. Order',
      'Tanggal',
      'POS',
      'Nomor Struk',
      'Detail Produk',
      'Total',
      'Pembayaran',
      'Status',
      'Diskon',
      'Bukti QRIS',
      'Order ID',
    ]]);
    return;
  }
  if (!headers[8]) sheet.getRange(1, 9).setValue('Diskon');
  if (!headers[9]) sheet.getRange(1, 10).setValue('Bukti QRIS');
  if (!headers[10]) sheet.getRange(1, 11).setValue('Order ID');
}

function hasValueInTailCol_(sheet, colIndex1Based, target, tailRows) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || !target) return false;
  const startRow = Math.max(2, lastRow - tailRows + 1);
  const values = sheet.getRange(startRow, colIndex1Based, lastRow - startRow + 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim().replace(/^'/, '') === target) return true;
  }
  return false;
}

function findRefOrderByReceipt_(sheet, receiptNo) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || !receiptNo) return '';
  const startRow = Math.max(2, lastRow - DEDUPE_TAIL_ROWS + 1);
  const cols = sheet.getRange(startRow, 1, lastRow - startRow + 1, 4).getValues();
  for (let i = cols.length - 1; i >= 0; i--) {
    if (String(cols[i][3] || '').trim().replace(/^'/, '') === receiptNo) {
      return String(cols[i][0] || '').trim();
    }
  }
  return '';
}

function getNextRefOrder_(sheet) {
  const props = PropertiesService.getScriptProperties();
  let maxSeq = parseInt(props.getProperty(LAST_SEQ_PROP) || '0', 10) || 0;
  const lastRow = sheet.getLastRow();

  if (lastRow >= 2) {
    // Full scan only once when property isn't initialized yet; thereafter check recent tail
    const startRow = maxSeq === 0 ? 2 : Math.max(2, lastRow - 50 + 1);
    const colA = sheet.getRange(startRow, 1, lastRow - startRow + 1, 1).getValues();
    for (let i = 0; i < colA.length; i++) {
      const val = String(colA[i][0] || '');
      const m = val.match(/^Plastikaa\s*-\s*(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxSeq) maxSeq = n;
      }
    }
  }

  const nextSeq = maxSeq + 1;
  props.setProperty(LAST_SEQ_PROP, String(nextSeq));
  return 'Plastikaa - ' + String(nextSeq).padStart(6, '0');
}

function saveProofPhoto_(base64Data, mimeType, receiptNo) {
  const safeMime = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const ext = safeMime === 'image/png' ? '.png' : '.jpg';
  const clean = base64Data.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
  const bytes = Utilities.base64Decode(clean);
  if (bytes.length > MAX_PHOTO_BYTES) {
    throw new Error('Ukuran foto terlalu besar (maks 2 MB).');
  }

  const parent = DriveApp.getFolderById(MAIN_FOLDER_ID);
  const existing = parent.getFoldersByName(PROOF_FOLDER_NAME);
  const folder = existing.hasNext() ? existing.next() : parent.createFolder(PROOF_FOLDER_NAME);

  const safeReceipt = String(receiptNo || 'POS').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = safeReceipt + ext;
  const existingFiles = folder.getFilesByName(fileName);
  if (existingFiles.hasNext()) {
    return existingFiles.next().getUrl();
  }
  const blob = Utilities.newBlob(bytes, safeMime, fileName);
  const file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    // Abaikan bila folder induk sudah mewariskan izin anyoneWithLink (mis. writer)
  }
  return file.getUrl();
}

function jsonResponse_(obj) {
  obj.api_version = API_VERSION;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
