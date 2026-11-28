/**
 * ローカル確認用サーバー（本物の Google / Gemini の代わりにまねをする）
 *   node tools/dev-server.js        → http://localhost:8765/ でページが開く
 * - apps-script/Code.gs をそのまま読み込み、スプレッドシート・ドライブ・Gemini を
 *   メモリ上のニセモノに置き換えて動かす
 * - index.html の API_URL をこのサーバーに差し替えて配信する（ファイル自体は変えない）
 * - GET /state でシートの行数や保存された写真の数を確認できる
 * - 起動時にサンプルの店・商品・値段を入れる（SAMPLE=0 で空のまま起動）
 */
const fs = require('fs'), http = require('http'), path = require('path');
const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8765);

// ---- Apps Script のニセモノ ----
const sheets = {};
function mkSheet(name) {
  const rows = [];
  return {
    name, rows,
    getRange(a, b, nr, nc) {
      if (typeof a === 'string') return { setNumberFormat() {} };
      return {
        setValues(v) { for (let i = 0; i < v.length; i++) rows[a - 1 + i] = v[i].slice(); },
        getValues() { const o = []; for (let i = 0; i < nr; i++) o.push((rows[a - 1 + i] || []).slice(b - 1, b - 1 + nc)); return o; }
      };
    },
    appendRow(r) { rows.push(r.slice()); }, deleteRow(n) { rows.splice(n - 1, 1); },
    getLastRow() { return rows.length; }, setFrozenRows() {},
    getDataRange() { return { getValues() { return rows.map(r => r.slice()); } }; }
  };
}
global.SpreadsheetApp = { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = mkSheet(n)) }) };
const props = { GEMINI_API_KEY: 'dummy' };
global.PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
const files = {}; let fid = 0;
const mkFolder = () => ({ getId: () => 'F1', createFile: b => { const id = 'file' + (++fid); files[id] = { b, trashed: false }; return { getId: () => id }; } });
global.DriveApp = {
  createFolder: mkFolder, getFolderById: mkFolder,
  getFileById: id => { const f = files[id]; if (!f) throw new Error('not found'); return { getBlob: () => f.b, setTrashed: t => { f.trashed = t; } }; }
};
global.Utilities = {
  newBlob: (bytes, mime, name) => ({ bytes, mime, name, getContentType: () => mime, getBytes: () => bytes }),
  base64Decode: s => Buffer.from(s, 'base64'), base64Encode: b => Buffer.from(b).toString('base64')
};
global.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: t => ({ t, setMimeType() { return this; } }) };
global.Logger = { log: (...a) => console.log('[Logger]', ...a) };

// Gemini のニセモノ：プロンプトの種類を見て、それらしいJSONを返す
global.UrlFetchApp = {
  fetch: (url, opt) => {
    const body = JSON.parse(opt.payload);
    const prompt = body.contents[0].parts[0].text;
    let out;
    if (prompt.includes('"results"')) out = { results: [] };                 // 登録済み写真の値引きチェック
    else if (prompt.includes('商品検索')) out = { ids: [] };                  // 検索のAI補助
    else if (prompt.includes('値札')) out = {                                 // 写真の読み取り
      store_name: null, note: '',
      items: [{ name: '牛乳 1L', maker: '明治', price: 188, price_basis: '表示', category: '乳製品・卵', match_id: null, photo: 1, temp: '広告の品' }]
    };
    else out = { ok: 'OK' };
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) };
  }
};

eval(fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8') + ';global.doPost=doPost;global.setDoc_=setDoc_;');

if (process.env.SAMPLE !== '0') {
  const today = new Date().toISOString().slice(0, 10);
  [['s1', 'Aマート', 1], ['s2', 'Bストア', 2], ['s3', 'Cスーパー', 3]].forEach(([id, name, order]) => setDoc_('stores', id, { name, order }));
  [['i1', '牛乳 1L', '明治', '乳製品・卵', [218, 198, 235]], ['i2', '卵 10個', '', '乳製品・卵', [258, 278, 248]], ['i3', 'お茶 2L', '伊藤園', '飲み物', [158, 128, 138]]]
    .forEach(([id, name, maker, category, ps]) => {
      setDoc_('items', id, { name, maker, category, createdAt: today });
      ps.forEach((p, k) => setDoc_('prices', id + '__s' + (k + 1), { itemId: id, storeId: 's' + (k + 1), price: p, date: today }));
    });
  props.SEEDED = '1';
}

// ---- HTTP ----
const page = () => fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')
  .replace(/^const API_URL=.*$/m, `const API_URL='http://localhost:${PORT}/exec';`)
  .replace(/const apiReady=\(\)=>.*$/m, 'const apiReady=()=>true;');

http.createServer((req, res) => {
  if (req.method === 'POST') {
    let b = ''; req.on('data', c => b += c);
    req.on('end', () => { const o = doPost({ postData: { contents: b } }); res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(o.t); });
    return;
  }
  if (req.url.startsWith('/state')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ sheets: Object.fromEntries(Object.entries(sheets).map(([k, v]) => [k, v.rows.length - 1])), photos: Object.keys(files).length }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(page());
}).listen(PORT, () => console.log(`スーパーキング（ローカル確認用）: http://localhost:${PORT}/`));
