/**
 * スーパーキング — Googleの仕組み（Apps Script）
 * このファイルの中身をすべて、Apps Script の「コード.gs」に貼り付けてください。
 * 設定（スクリプト プロパティ）:
 *   GEMINI_API_KEY … Google AI Studio で取得したAPIキー（必須）
 *   GEMINI_MODEL   … 使うモデル名（任意。空なら最新のFlashを自動で使う）
 */

var COLS = ['stores', 'items', 'prices', 'photos'];
var PHOTO_FOLDER_NAME = 'スーパーキング写真';

function doGet() {
  return out_({ ok: true, app: 'super-king' });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad_request' }); }
  try {
    return out_({ ok: true, result: handle_(req) });
  } catch (err) {
    return out_({ ok: false, error: String((err && err.message) || err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(req) {
  var a = req.action;
  if (a === 'load') { seedIfEmpty_(); return { stores: readAll_('stores'), items: readAll_('items'), prices: readAll_('prices') }; }
  if (a === 'ai') return callGemini_(String(req.prompt || ''), req.images || []);
  var c = String(req.c || ''), id = String(req.id || '');
  if (COLS.indexOf(c) < 0 || !/^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(id)) throw new Error('bad_request');
  if (a === 'get') return c === 'photos' ? getPhoto_(id) : (readAll_(c)[id] || null);
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    if (a === 'set') { if (c === 'photos') savePhoto_(id, req.d || {}); else setDoc_(c, id, req.d || {}); return true; }
    if (a === 'del') { if (c === 'photos') delPhoto_(id); else delDoc_(c, id); return true; }
  } finally { lock.releaseLock(); }
  throw new Error('bad_request');
}

/* ---------- スプレッドシート（1シート = 1種類のデータ） ---------- */
function sheet_(name) {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange('A:A').setNumberFormat('@');
    sh.appendRow(['id', 'json', 'updatedAt']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function readAll_(name) {
  var v = sheet_(name).getDataRange().getValues(), o = {};
  for (var i = 1; i < v.length; i++) {
    if (v[i][0] === '' || v[i][0] === null) continue;
    try { o[String(v[i][0])] = JSON.parse(v[i][1]); } catch (e) {}
  }
  return o;
}
function findRow_(sh, id) {
  var n = sh.getLastRow();
  if (n < 2) return 0;
  var ids = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}
function setDoc_(c, id, d) {
  var sh = sheet_(c), r = findRow_(sh, id), row = [id, JSON.stringify(d), new Date()];
  if (r) sh.getRange(r, 1, 1, 3).setValues([row]); else sh.appendRow(row);
}
function delDoc_(c, id) {
  var sh = sheet_(c), r = findRow_(sh, id);
  if (r) sh.deleteRow(r);
}

/* ---------- 写真（Googleドライブに保存） ---------- */
function folder_() {
  var p = PropertiesService.getScriptProperties(), fid = p.getProperty('PHOTO_FOLDER_ID');
  if (fid) { try { return DriveApp.getFolderById(fid); } catch (e) {} }
  var f = DriveApp.createFolder(PHOTO_FOLDER_NAME);
  p.setProperty('PHOTO_FOLDER_ID', f.getId());
  return f;
}
function savePhoto_(id, d) {
  var m = String(d.data || '').match(/^data:([^;]+);base64,(.+)$/);
  if (!m) throw new Error('bad_photo');
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], id + '.jpg');
  var file = folder_().createFile(blob);
  setDoc_('photos', id, { fileId: file.getId(), date: d.date || '' });
}
function getPhoto_(id) {
  var meta = readAll_('photos')[id];
  if (!meta) return null;
  try {
    var b = DriveApp.getFileById(meta.fileId).getBlob();
    return { data: 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()), date: meta.date };
  } catch (e) { return null; }
}
function delPhoto_(id) {
  var meta = readAll_('photos')[id];
  if (meta) { try { DriveApp.getFileById(meta.fileId).setTrashed(true); } catch (e) {} }
  delDoc_('photos', id);
}

/* ---------- 写真の読み取り・検索（Gemini） ---------- */
function callGemini_(prompt, images) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('no_api_key');
  var models = [props.getProperty('GEMINI_MODEL'), 'gemini-3.5-flash', 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    .filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  var parts = [{ text: prompt }];
  (images || []).slice(0, 6).forEach(function (im) { parts.push({ inline_data: { mime_type: im.mime || 'image/jpeg', data: im.data } }); });
  var body = JSON.stringify({ contents: [{ role: 'user', parts: parts }], generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } });
  var last = 'ai_error';
  for (var i = 0; i < models.length; i++) {
    var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, payload: body, muteHttpExceptions: true
    });
    var code = res.getResponseCode(), txt = res.getContentText();
    Logger.log('AI ' + models[i] + ' → ' + code + (code >= 300 ? ' ' + txt.slice(0, 150) : ''));
    if (code === 404) { last = 'model_not_found'; continue; }
    if (code >= 500) { last = 'ai_busy'; continue; }   // 混雑・一時的な不調 → 次のモデルで試す
    if (code === 429) throw new Error('rate_limited');
    if (code === 400 && /API key/i.test(txt)) throw new Error('bad_api_key');
    if (code >= 300) throw new Error('ai_error');
    var j = JSON.parse(txt), c = j.candidates && j.candidates[0];
    var text = ((c && c.content && c.content.parts) || []).map(function (p) { return p.text || ''; }).join('');
    if (!text) throw new Error('empty');
    return parseJson_(text);
  }
  throw new Error(last);
}
function parseJson_(t) {
  try { return JSON.parse(t); } catch (e) {}
  var m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) { try { return JSON.parse(m[1]); } catch (e) {} }
  var a = t.search(/[\[{]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error('invalid_json');
}

/* ---------- 初期データ（移行は完了済みなので空。新しく作り直すときもこのままでOK） ---------- */
var SEED = { stores: {}, items: {}, prices: {} };
function seedIfEmpty_() {
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('SEEDED')) return;
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    if (p.getProperty('SEEDED')) return;
    ['stores', 'items', 'prices'].forEach(function (c) {
      var sh = sheet_(c);
      if (sh.getLastRow() > 1) return;
      var rows = Object.keys(SEED[c]).map(function (id) { return [id, JSON.stringify(SEED[c][id]), new Date()]; });
      if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);
    });
    sheet_('photos');
    p.setProperty('SEEDED', '1');
  } finally { lock.releaseLock(); }
}

/** 設定の確認用：エディタでこの関数を選んで「実行」すると、1段階ずつ結果が下の「実行ログ」に出ます */
function setupCheck() {
  Logger.log('1/3 データの準備を始めます…');
  seedIfEmpty_();
  Logger.log('1/3 OK（スプレッドシートに stores / items / prices のシートができています）');
  Logger.log('2/3 写真フォルダの準備を始めます…');
  folder_();
  Logger.log('2/3 OK（Googleドライブに「' + PHOTO_FOLDER_NAME + '」フォルダができています）');
  Logger.log('3/3 AIへの接続を始めます…');
  var t = Date.now();
  var r = callGemini_('「OK」とだけ書いたJSON {"ok":"OK"} を返してください。', []);
  Logger.log('3/3 AIの接続テスト: ' + JSON.stringify(r) + '（' + Math.round((Date.now() - t) / 1000) + '秒）');
}
// ===== ここが最後の行です（この行まで貼り付けてください） =====
