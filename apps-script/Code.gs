/**
 * PLASTIKAA POS — Google Apps Script Web App
 *
 * Pasang di Sheet: plastikaa-daftar_pesanan
 * Extensions -> Apps Script -> paste seluruh file ini -> Deploy -> New deployment -> Web App
 * Execute as: Me | Who has access: Anyone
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

    if (action !== 'submitOrder') {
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
    const discountTotal = Math.max(0, Number(payload.discount_total || 0));
    const grossTotal = items.reduce(function (sum, item) {
      return sum + Number(item.qty || 1) * Number(item.unit_price || 0);
    }, 0);
    const netTotal = Math.max(0, grossTotal - discountTotal);

    const timestamp =
      payload.timestamp ||
      Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

    let photoUrl = '';
    if (paymentMethod === 'QRIS' && payload.photo_base64) {
      photoUrl = saveProofPhoto_(
        String(payload.photo_base64),
        String(payload.photo_mime || 'image/jpeg'),
        receiptNo
      );
    }

    const refOrder = getNextRefOrder_(sheet);
    const detailLines = items
      .map(function (item) {
        const sku = item.sku ? '[' + item.sku + '] ' : '';
        return item.qty + 'x ' + sku + item.name;
      })
      .join('\n');

    sheet.appendRow([
      refOrder,                    // A: Nomor Ref. Order
      safeCell_(timestamp),        // B: Tanggal
      'Plastikaa',                 // C: POS
      safeCell_(receiptNo),        // D: Nomor Struk
      safeCell_(detailLines),      // E: Detail Produk (1 sel multi-baris per pesanan)
      netTotal,                    // F: Total
      safeCell_(paymentMethod),    // G: Pembayaran
      'Lunas',                     // H: Status
      discountTotal,               // I: Diskon
      photoUrl,                    // J: Bukti QRIS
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
      category: catMatch ? catMatch[1].trim() : 'Lainnya',
      unit: unitMatch ? unitMatch[1].trim() : 'Pack',
    });
  }
  return products;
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
    if (String(colD[i][0] || '').trim() === receiptNo) return true;
  }
  return false;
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
