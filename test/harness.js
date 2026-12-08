/* Runs a Google Apps Script file under Node with in-memory fakes of the services it uses
   (Firestore REST, Script properties, cache, lock, mail, HTML and text output), so the tests need no Google account. */
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
module.exports = function load(files, project) {
  const DB = {}, ROOT = 'projects/' + project + '/databases/(default)/documents';
  const props = { TEST_TOKEN: 'test-token' }, cache = {}, mails = [], fetches = [], ext = {};
  const val = (v) => { const k = Object.keys(v)[0], x = v[k]; return k === 'integerValue' ? Number(x) : k === 'timestampValue' ? new Date(x) : k === 'nullValue' ? null : x; };
  const resp = (c, b) => ({ getResponseCode: () => c, getContentText: () => (typeof b === 'string' ? b : JSON.stringify(b)) });
  const UrlFetchApp = { fetch(url, o) {
    o = o || {}; const m = (o.method || 'get').toLowerCase(); fetches.push([m, url]);
    if (!url.startsWith('https://firestore.googleapis.com/')) { for (const k in ext) if (url.includes(k)) return ext[k](url, o); return resp(404, 'not found'); }
    const body = o.payload ? JSON.parse(o.payload) : null;
    if (url.includes(':runQuery')) {
      const q = body.structuredQuery, col = q.from[0].collectionId, w = q.where, fl = !w ? [] : w.compositeFilter ? w.compositeFilter.filters : [w];
      const out = Object.keys(DB).filter((n) => n.startsWith(ROOT + '/' + col + '/') && n.split('/').length === ROOT.split('/').length + 2).filter((n) => fl.every((f) => {
        const ff = f.fieldFilter, fv = DB[n][ff.field.fieldPath]; if (!fv) return false; const a = val(fv), b = val(ff.value);
        return ff.op === 'EQUAL' ? a === b : ff.op === 'GREATER_THAN_OR_EQUAL' ? a >= b : ff.op === 'LESS_THAN' ? a < b : ff.op === 'LESS_THAN_OR_EQUAL' ? a <= b : false; })).slice(0, q.limit || 100);
      return resp(200, out.map((n) => ({ document: { name: n, fields: DB[n] } })));
    }
    const path = decodeURIComponent(url.split('?')[0].replace('https://firestore.googleapis.com/v1/', ''));
    if (m === 'get') return DB[path] ? resp(200, { name: path, fields: DB[path] }) : resp(404, '{}');
    if (m === 'delete') { delete DB[path]; return resp(200, '{}'); }
    if (m === 'post') { const id = decodeURIComponent(url.split('documentId=')[1]); const n = path + '/' + id; if (DB[n]) return resp(409, 'exists'); DB[n] = body.fields; return resp(200, { name: n, fields: body.fields }); }
    if (m === 'patch') { if (url.includes('exists=true') && !DB[path]) return resp(404, 'missing'); DB[path] = Object.assign(DB[path] || {}, body.fields); return resp(200, { name: path, fields: DB[path] }); }
    throw new Error('unhandled ' + m + ' ' + url);
  } };
  const ctx = { console, JSON, Date, Math, Number, String, Object, Array, Error, encodeURIComponent, decodeURIComponent, isNaN, parseInt, parseFloat,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props[k] == null ? null : props[k]), setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: (k) => delete cache[k] }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    MailApp: { sendEmail: (m) => mails.push(m) }, UrlFetchApp, Logger: { log: () => {} },
    Utilities: { getUuid: () => crypto.randomUUID(), base64EncodeWebSafe: (b) => Buffer.from(typeof b === 'string' ? b : Buffer.from(b)).toString('base64url'),
      base64Encode: (s) => Buffer.from(s).toString('base64'), computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', k).update(v).digest()],
      computeRsaSha256Signature: () => [0] },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }), MimeType: { JSON: 'json' } },
    HtmlService: { createHtmlOutput: (h) => ({ html: h, setTitle() { return this; }, setXFrameOptionsMode() { return this; } }), XFrameOptionsMode: { ALLOWALL: 1 } },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/DEMO/exec' }) },
  };
  vm.createContext(ctx); [].concat(files).forEach((f) => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }));
  const put = (col, id, o) => { DB[ROOT + '/' + col + '/' + id] = ctx.toFields_(o); };
  const get = (col, id) => (DB[ROOT + '/' + col + '/' + id] ? ctx.fromFields_(DB[ROOT + '/' + col + '/' + id]) : null);
  return { ctx, DB, put, get, mails, props, fetches, ext };
};
