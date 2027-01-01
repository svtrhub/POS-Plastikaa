/**
 * PLASTIKAA POS — Google Apps Script Web App
 *
 * Pasang di Sheet: plastikaa-daftar_pesanan
 * Extensions -> Apps Script -> paste seluruh file ini
 * Update deployment: Deploy -> Manage deployments -> Edit (ikon pensil) -> Version: New version -> Deploy
 * (URL /exec tetap sama.)
 *
 * Catatan stok:
 * Kolom D (Jumlah Stok) di plastikaa-daftar_produk sepenuhnya dikelola manual (stok awal + restock manual).
 * Aplikasi POS menghitung sisa stok otomatis berdasarkan referensi SKU:
 *   Sisa Stok = Jumlah Stok (Sheet) - Total Terjual (semua pesanan di plastikaa-daftar_pesanan)
 */

const PRODUK_SHEET_ID = '1eUy2VNXD9MWZ11B-hUIH-dLLt91j7e-jQFVFsEKR8C4';
const PESANAN_SHEET_ID = '1g0oDYwxfY05KShL2G1SWUjhES2qYa7IUUOx_doDFi0g';
const MAIN_FOLDER_ID = '1foMG0VsshpLGJqyj7HMR-HfHtWWJfgW5';
const PROOF_FOLDER_NAME = 'Bukti QRIS';
const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB cap

function safeCell_(val) {
  const str = String(val == null ? '' : val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) || 'getProducts';
    if (action === 'getOrders') {
      const orders = readOrders_();
      return jsonResponse_({
        status: 'ok',
        count: orders.length,
        orders: orders,
      });
    }
    const products = readProducts_();
    return jsonResponse_({
      status: 'ok',
      count: products.length,
      products: products,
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

    if (receiptNo && cache.get('RCP_' + receiptNo)) {
      return jsonResponse_({ status: 'ok', duplicate: true, receipt_no: receiptNo });
    }

    const ss = SpreadsheetApp.openById(PESANAN_SHEET_ID);
    const sheet = ss.getSheets()[0];
    ensureOrderHeaders_(sheet);

    // Deduplicate against Column D (Nomor Struk)
    if (receiptNo && hasReceiptNo_(sheet, receiptNo)) {
      cache.put('RCP_' + receiptNo, '1', 21600);
      return jsonResponse_({ status: 'ok', duplicate: true, receipt_no: receiptNo });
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
        return item.qty + 'x ' + sku + item.name;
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
      ]);

      if (receiptNo) {
        cache.put('RCP_' + receiptNo, '1', 21600);
      }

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
    ]);

    if (receiptNo) {
      cache.put('RCP_' + receiptNo, '1', 21600);
    }

    return jsonResponse_({
      status: 'ok',
      order_id: orderId,
      receipt_no: receiptNo,
      ref_order: refOrder,
      photo_url: photoUrl,
    });
  } catch (err) {
    return jsonResponse_({
      status: 'error',
      message: String(err && err.message ? err.message : err),
    });
  } finally {
    lock.releaseLock();
  }
}

function readProducts_() {
  const ss = SpreadsheetApp.openById(PRODUK_SHEET_ID);
  const sheet = ss.getSheets()[0];
  const values = sheet.getDataRange().getValues();
  const products = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const name = String(row[0] || '').trim().replace(/\s+/g, ' ');
    const trackRaw = row[2];
    const trackInventory =
      trackRaw === true || String(trackRaw || 'TRUE').trim().toUpperCase() !== 'FALSE';
    const stock = Math.max(0, Math.round(Number(row[3] || 0)));
    const price = Math.round(Number(row[4] || 0));
    const sku = String(row[6] || '').trim();
    const desc = String(row[7] || '').trim();
    if (!name || price <= 0) continue;

    const catMatch = desc.match(/Kategori:\s*([^|]+)/i);
    const unitMatch = desc.match(/Satuan:\s*([^|]+)/i);

    products.push({
      id: 'row-' + (i + 1),
      sku: sku,
      name: name,
      price: price,
      stock: isNaN(stock) ? 0 : stock,
      trackInventory: trackInventory,
      category: catMatch ? catMatch[1].trim() : 'Lainnya',
      unit: unitMatch ? unitMatch[1].trim() : 'Pack',
    });
  }
  return products;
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
    unit_price: 0,
  };
}

function readOrders_() {
  const ss = SpreadsheetApp.openById(PESANAN_SHEET_ID);
  const sheet = ss.getSheets()[0];
  const values = sheet.getDataRange().getValues();
  const orders = [];
  let current = null;

  for (let i = 1; i < values.length; i++) {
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

      const items = [];
      if (detailCell) {
        const subLines = detailCell.split(/\r?\n/);
        for (let j = 0; j < subLines.length; j++) {
          const parsed = parseOrderDetailLine_(subLines[j]);
          if (parsed) items.push(parsed);
        }
      }

      current = {
        order_id: 'sheet-' + (i + 1) + '-' + receiptNo,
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

  orders.sort(function (a, b) {
    return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
  });
  return orders;
}

function ensureOrderHeaders_(sheet) {
  const headers = sheet.getRange(1, 1, 1, 10).getValues()[0];
  if (!headers[0]) {
    sheet.getRange(1, 1, 1, 10).setValues([[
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
    ]]);
    return;
  }
  if (!headers[8]) sheet.getRange(1, 9).setValue('Diskon');
  if (!headers[9]) sheet.getRange(1, 10).setValue('Bukti QRIS');
}

function hasReceiptNo_(sheet, receiptNo) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const colD = sheet.getRange(2, 4, lastRow - 1, 1).getValues();
  for (let i = 0; i < colD.length; i++) {
    if (String(colD[i][0] || '').trim().replace(/^'/, '') === receiptNo) return true;
  }
  return false;
}

function findRefOrderByReceipt_(sheet, receiptNo) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2 || !receiptNo) return '';
  const cols = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  for (let i = 0; i < cols.length; i++) {
    if (String(cols[i][3] || '').trim().replace(/^'/, '') === receiptNo) {
      return String(cols[i][0] || '').trim();
    }
  }
  return '';
}

function getNextRefOrder_(sheet) {
  const lastRow = sheet.getLastRow();
  let maxSeq = 0;
  if (lastRow >= 2) {
    const colA = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < colA.length; i++) {
      const val = String(colA[i][0] || '');
      const m = val.match(/^Plastikaa\s*-\s*(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxSeq) maxSeq = n;
      }
    }
  }
  const next = String(maxSeq + 1).padStart(6, '0');
  return 'Plastikaa - ' + next;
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
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd_HHmmss');
  const fileName = stamp + '_' + safeReceipt + ext;
  const blob = Utilities.newBlob(bytes, safeMime, fileName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return file.getUrl();
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
