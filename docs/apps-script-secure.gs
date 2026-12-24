/**
 * ORTUKILL POS — Google Apps Script (Versi Aman)
 *
 * Cara pasang di Google Sheets toko:
 * 1. Buka Spreadsheet -> Extensions -> Apps Script -> tempel kode ini.
 * 2. Buka Project Settings -> Script Properties -> tambah:
 *      GAS_SHARED_SECRET = <string acak panjang, sama dengan .env di PC toko>
 * 3. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 * 4. Salin Web App URL ke variabel GAS_WEB_APP_URL di file .env PC toko.
 *    JANGAN pernah menulis URL atau secret ke repo/kode browser!
 *
 * Struktur sheet TIDAK diubah:
 * - Penjualan ditulis ke sheet "LOG_PENJUALAN" menggunakan Harga Biasa (1 baris per barang).
 * - Ongkir ditulis ke sheet "LAIN-LAIN".
 * - Stok dihitung dari log penjualan, tidak dipotong manual.
 */

function getExpectedSecret_() {
  return PropertiesService.getScriptProperties().getProperty('GAS_SHARED_SECRET') || '';
}

function isAuthorized_(secret) {
  var expected = getExpectedSecret_();
  if (!expected || !secret) return false;
  if (secret.length !== expected.length) return false;
  var diff = 0;
  for (var i = 0; i < expected.length; i++) {
    diff |= secret.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var secret = (e && e.parameter && e.parameter.secret) || '';
  if (!isAuthorized_(secret)) {
    return jsonOut_({ ok: false, error: 'Unauthorized: secret tidak valid' });
  }

  var action = (e && e.parameter && e.parameter.action) || 'ping';
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === 'ping') {
    return jsonOut_({ ok: true, sheet: ss.getName(), ts: new Date().toISOString() });
  }

  if (action === 'read_logs') {
    var logSheet = ss.getSheetByName('LOG_PENJUALAN');
    var rows = logSheet ? logSheet.getDataRange().getValues() : [];
    return jsonOut_({ ok: true, rows: rows.slice(0, 500) });
  }

  return jsonOut_({ ok: false, error: 'Action tidak dikenali' });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut_({ ok: false, error: 'Payload JSON tidak valid' });
  }

  if (!isAuthorized_(String(body.secret || ''))) {
    return jsonOut_({ ok: false, error: 'Unauthorized: secret tidak valid' });
  }

  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (body.action === 'append_order') {
    var order = body.order || {};
    var items = order.items || [];
    var logSheet = ss.getSheetByName('LOG_PENJUALAN');
    var otherSheet = ss.getSheetByName('LAIN-LAIN');

    if (!logSheet) {
      return jsonOut_({ ok: false, error: 'Sheet LOG_PENJUALAN tidak ditemukan' });
    }

    // Cek duplikasi berdasarkan ID Order (kolom A / index 0)
    var lastRow = logSheet.getLastRow();
    if (lastRow > 1 && order.id) {
      var existingIds = logSheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (var r = 0; r < existingIds.length; r++) {
        if (String(existingIds[r][0]) === String(order.id)) {
          return jsonOut_({ ok: true, duplicate: true, message: 'Order sudah tercatat sebelumnya' });
        }
      }
    }

    // 1 baris per barang dengan Harga Biasa
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      logSheet.appendRow([
        order.id,
        order.createdAt,
        order.customerName,
        order.customerPhone,
        item.sku,
        item.name,
        item.variant,
        item.qty,
        item.unitPrice, // Harga Biasa
        item.qty * item.unitPrice,
        order.paymentMethod,
        order.courierName || ''
      ]);
    }

    // Ongkir masuk ke sheet LAIN-LAIN
    if (Number(order.shippingFee) > 0 && otherSheet) {
      otherSheet.appendRow([
        order.id,
        order.createdAt,
        'ONGKIR',
        order.customerName,
        order.distanceKm || 0,
        Number(order.shippingFee),
        order.paymentMethod
      ]);
    }

    return jsonOut_({ ok: true, recordedItems: items.length });
  }

  return jsonOut_({ ok: false, error: 'Action tidak dikenali' });
}
