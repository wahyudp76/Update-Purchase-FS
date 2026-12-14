/************************************************************************
 *  Code.gs — Backend Google Apps Script untuk "Monitor Order PR & PO"
 *  Menerima aksi ADD / EDIT / DELETE dari dashboard (GitHub Pages)
 *  lalu menuliskannya ke Google Spreadsheet yang sama.
 *
 *  v3.4 — tanpa PIN. Akses tulis mengikuti izin deployment web app.
 *  Lihat README untuk langkah pembaruan dan format sheet.
 ************************************************************************/

var VERSION = '3.4';
var SHEET_ID_FALLBACK = '1VW8t_bphHBQ7HxFpiv3S5plFgpkoBIO5xc4yaBi6gI0'; /* spreadsheet baru "Data Reservasi PR dan PO" */
var SHEET_NAME_FALLBACK = 'Response';

/* urutan kolom referensi (14 kolom — spreadsheet baru tanpa "Timestamp").
 * Hanya untuk info/echo — penulisan v3 memakai NAMA HEADER aktual di sheet. */
var HEADERS = [
  'Tanggal Input Reservasi',
  'Divisi',
  'Jenis Order',
  'Nomor Reservasi',
  'Nomor PR',
  'Nomor PO',
  'Delivery Date',
  'Approval 1',
  'Approval 2',
  'Keterangan',
  'Keperluan Order',
  'Status Kedatangan',
  'Tipe Order',
  'NO CAPEX'
];

/* ---------- akses GET (cek koneksi + versi yang sedang live) ---------- */
function doGet(e) {
  return json({
    ok: true,
    service: 'Monitor Order PR/PO backend',
    version: VERSION,
    headers: HEADERS,
    ts: nowStamp()
  });
}

/* ---------- entry point POST dari dashboard ---------- */
function doPost(e) {
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      return json(handlePost(e));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function handlePost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) {
    throw new Error('Body harus JSON valid');
  }
  /* ref = identitas baris sebelum diedit (PR > Reservasi > Tanggal+Divisi)
     utk verifikasi bahwa rowId masih menunjuk baris yang sama */
  var ref = body.ref || null;

  if ((body.sheetId && body.sheetId !== SHEET_ID_FALLBACK) ||
      (body.sheetName && body.sheetName !== SHEET_NAME_FALLBACK)) throw new Error('Tujuan tidak diizinkan');
  var sheetId = SHEET_ID_FALLBACK;
  var sheetName = SHEET_NAME_FALLBACK;
  var action = body.action;
  // Migrasi massal hanya dari editor Apps Script, bukan endpoint web.
  if (['add','edit','delete'].indexOf(action) < 0) throw new Error('Aksi tidak diizinkan');
  var rowId = Number(body.rowId); // nomor baris sheet (1-based)
  var values = body.values || {};

  if (action === 'edit' || action === 'delete') {
    if (!Number.isInteger(rowId) || rowId < 2 || !ref || !ref.Divisi || !ref['Jenis Order'])
      throw new Error('Referensi order tidak lengkap. Klik Sync dan pilih ulang order.');
  }
  if (action === 'edit' || action === 'add') {
    Object.keys(values).forEach(function(k){
      if (HEADERS.indexOf(k) < 0 || typeof values[k] !== 'string' || /^\s*=/.test(values[k]))
        throw new Error('Kolom atau nilai tidak diizinkan: ' + k);
    });
    if (!values.Divisi || !values['Jenis Order'] || !values['Tanggal Input Reservasi']) throw new Error('Order tidak lengkap');
  }
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet "' + sheetName + '" tidak ditemukan');

  if (action === 'add') return addRow(sheet, values);
  if (action === 'edit') return editRow(sheet, rowId, values, ref);
  return deleteRow(sheet, rowId, values, ref);
}

/* ---------- header dinamis: baca by NAMA, bukan posisi ---------- */
function headerRow(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) {
    return String(x).trim();
  });
}

function colIndex(sheet, headerName) {
  var h = headerRow(sheet);
  var want = String(headerName).trim().toLowerCase();
  for (var i = 0; i < h.length; i++) {
    if (h[i].toLowerCase() === want) return i;
  }
  return -1;
}

/* Pastikan kolom "Nomor Reservasi" ada — sisipkan SEBELUM "Nomor PR".
 * Mengembalikan daftar header aktual (setelah penyesuaian). */
function ensureColumns(sheet) {
  var h = headerRow(sheet);
  if (h.indexOf('Nomor Reservasi') < 0) {
    var prPos = h.indexOf('Nomor PR');                 // 0-based
    var at = (prPos >= 0 ? prPos : h.length) + 1;      // 1-based, sebelum kolom PR
    sheet.insertColumnBefore(at);
    sheet.getRange(1, at).setValue('Nomor Reservasi');
    h = headerRow(sheet);
  }
  return h;
}

function pick(values, headerName) {
  var v = values[headerName];
  return (v == null) ? null : String(v);
}

// Parse sebagai tanggal (bukan teks) dalam zona waktu file spreadsheet.
function deliveryValue(values, timeZone) {
  var value = values['Delivery Date'];
  if (value == null || value === '') return value;
  if (!String(values['Nomor PO'] || '').trim()) throw new Error('Delivery Date memerlukan Nomor PO');
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) throw new Error('Gunakan Delivery Date dd/mm/yyyy');
  var date = Utilities.parseDate(value, timeZone, 'dd/MM/yyyy');
  if (Utilities.formatDate(date, timeZone, 'dd/MM/yyyy') !== value) throw new Error('Delivery Date tidak valid');
  return date;
}

/* Tulis satu baris PENUH by nama header aktual.
 * preserve=true (edit): kolom yang tidak dikirim dipertahankan nilainya. */
function setRowValues(sheet, row, values, preserve) {
  var target = deliveryValue(values, sheet.getParent().getSpreadsheetTimeZone());
  var h = ensureColumns(sheet);
  var deliveryIndex = h.findIndex(function(name){ return name.toLowerCase() === 'delivery date'; });
  if (target && deliveryIndex === -1) {
    deliveryIndex = h.length;
    if (deliveryIndex >= sheet.getMaxColumns()) sheet.insertColumnAfter(deliveryIndex);
    sheet.getRange(1, deliveryIndex + 1).setValue('Delivery Date');
    h.push('Delivery Date');
  }
  var width = Math.max(h.length, 1);
  var old = (preserve && row > 1) ? sheet.getRange(row, 1, 1, width).getValues()[0] : null;
  var formulas = old ? sheet.getRange(row, 1, 1, width).getFormulas()[0] : [];
  var out = [];
  for (var i = 0; i < width; i++) {
    var name = h[i];
    if (!name) {                       /* kolom tanpa header: jangan disentuh */
      out.push(formulas[i] || (old ? old[i] : ''));
      continue;
    }
    var v = i === deliveryIndex ? target : pick(values, name);
    if (v == null) {
      if (old) v = formulas[i] || old[i];
      else if (name === 'Timestamp') v = nowStamp();
      else v = '';
    }
    out.push(v);
  }
  if (target) sheet.getRange(row, deliveryIndex + 1).setNumberFormat('dd/MM/yyyy');
  sheet.getRange(row, 1, 1, width).setValues([out]);
}

function nowStamp() {
  var d = new Date();
  function p(n) { return String(n).padStart(2, '0'); }
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() +
         ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/* Tolak konflik, jangan tebak baris dari nomor PR yang mungkin berulang. */
function locateRow(sheet, rowId, values, ref) {
  if (rowId > sheet.getLastRow()) throw new Error('Baris tidak ditemukan — klik Sync');
  var headers = headerRow(sheet);
  var row = sheet.getRange(rowId, 1, 1, headers.length).getDisplayValues()[0];
  ['Nomor PR','Nomor Reservasi','NO CAPEX','Tanggal Input Reservasi','Divisi','Jenis Order'].forEach(function(name){
    var i = headers.indexOf(name);
    var actual = i < 0 ? '' : String(row[i]).trim();
    if (actual !== String(ref[name] || '').trim()) throw new Error('Order berubah — klik Sync dan pilih ulang');
  });
  return rowId;
}

/* ---------- AKSI ---------- */
function addRow(sheet, values) {
  var row = sheet.getLastRow() + 1;
  setRowValues(sheet, row, values, false);
  return { ok: true, action: 'add', row: row, version: VERSION };
}

function editRow(sheet, rowId, values, ref) {
  var row = locateRow(sheet, rowId, values, ref);
  setRowValues(sheet, row, values, true); /* preserve kolom yang tak dikirim */
  return { ok: true, action: 'edit', row: row, version: VERSION };
}

function deleteRow(sheet, rowId, values, ref) {
  var row = locateRow(sheet, rowId, values, ref);
  sheet.deleteRow(row);
  return { ok: true, action: 'delete', row: row, version: VERSION };
}

/* ---------- MIGRASI (sekali, setelah deploy v3) ----------
 * 1. Sisipkan kolom "Nomor Reservasi" sebelum "Nomor PR" (bila belum ada).
 *    Data lama: Nomor PR 13xxx TETAP sebagai Nomor PR; Reservasi dibiarkan
 *    kosong (diisi mundur bila nomor reservasinya ditemukan).
 * 2. Ubah Tipe Order "OHC" menjadi "MO" (gabungan tipe). */
function migrateSheet(sheet) {
  var before = headerRow(sheet);
  var inserted = before.indexOf('Nomor Reservasi') < 0;
  var h = ensureColumns(sheet); /* sisip kolom bila perlu */

  var ti = h.indexOf('Tipe Order');
  var ohcToMo = 0;
  var last = sheet.getLastRow();
  if (ti >= 0 && last > 1) {
    var vals = sheet.getRange(2, ti + 1, last - 1, 1).getValues();
    var dirty = false;
    for (var r = 0; r < vals.length; r++) {
      if (String(vals[r][0]).trim().toUpperCase() === 'OHC') {
        vals[r][0] = 'MO';
        ohcToMo++;
        dirty = true;
      }
    }
    if (dirty) sheet.getRange(2, ti + 1, last - 1, 1).setValues(vals);
  }

  return {
    ok: true,
    action: 'migrate',
    version: VERSION,
    insertedColumn: inserted,
    columnInserted: inserted ? 'Nomor Reservasi (sebelum Nomor PR)' : null,
    ohcToMo: ohcToMo,
    rowsTotal: Math.max(last - 1, 0),
    headers: headerRow(sheet)
  };
}
