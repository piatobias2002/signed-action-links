/**
 * apps-script-firestore · read and write Cloud Firestore from Google Apps Script with a service account.
 * Set PROJECT_ID and SA_JSON (the whole service-account .json file) in Project Settings > Script properties.
 * Used in production by the automations of Tobias Tutorial Center (bookings, payments, lead follow-up).
 */
var DEFAULT_PROJECT = 'your-firebase-project-id';
var P = PropertiesService.getScriptProperties();
function prop_(k, d) { var v = P.getProperty(k); return v == null || v === '' ? d : v; }

/* ============================== Firestore REST (service account) ============================== */
function fsBase_() { return prop_('FIRESTORE_BASE', 'https://firestore.googleapis.com/v1') + '/projects/' + prop_('PROJECT_ID', DEFAULT_PROJECT) + '/databases/(default)/documents'; }
function token_() {
  var t = prop_('TEST_TOKEN', ''); if (t) return t;
  var c = CacheService.getScriptCache(), cached = c.get('sa_token'); if (cached) return cached;
  var sa = serviceAccount_(), email = sa.email, key = sa.key;
  var now = Math.floor(Date.now() / 1000);
  var enc = function (o) { return Utilities.base64EncodeWebSafe(JSON.stringify(o)).replace(/=+$/, ''); };
  var unsigned = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iss: email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  var jwt = unsigned + '.' + Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(unsigned, key)).replace(/=+$/, '');
  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Service account sign-in failed: ' + r.getContentText().slice(0, 200));
  var tok = JSON.parse(r.getContentText()).access_token; c.put('sa_token', tok, 3000); return tok;
}
// Reads the service account from Script properties. Accepts either SA_JSON (the whole downloaded .json file pasted
// as one value) or SA_CLIENT_EMAIL + SA_PRIVATE_KEY, and repairs the usual copy-paste damage to the key
// (surrounding quotes, a trailing comma, literal \n, spaces or line breaks in the wrong place).
function serviceAccount_() {
  var email = prop_('SA_CLIENT_EMAIL', ''), key = prop_('SA_PRIVATE_KEY', ''), json = prop_('SA_JSON', '');
  if (json) {
    try { var j = JSON.parse(json); email = j.client_email || email; key = j.private_key || key; }
    catch (e) { throw new Error('SA_JSON is not valid JSON. Open the downloaded .json file, select everything (Ctrl+A), copy, and paste it as the value.'); }
  }
  if (!email || !key) throw new Error('Add the Firebase service account to Script properties: SA_JSON (the whole .json file), or SA_CLIENT_EMAIL and SA_PRIVATE_KEY.');
  return { email: String(email).trim().replace(/^"|"$/g, '').replace(/,$/, ''), key: pemKey_(key) };
}
function pemKey_(raw) {
  var s = String(raw).trim().replace(/^"private_key"\s*:\s*/, '').replace(/,$/, '').replace(/^"|"$/g, '').replace(/\\n/g, '\n');
  var m = s.match(/-----BEGIN ([A-Z ]*)PRIVATE KEY-----([\s\S]*?)-----END [A-Z ]*PRIVATE KEY-----/);
  if (!m) throw new Error('The private key is incomplete. It must start with -----BEGIN PRIVATE KEY----- and end with -----END PRIVATE KEY-----.');
  var type = (m[1] || '').trim(), body = m[2].replace(/[^A-Za-z0-9+\/=]/g, '');
  if (type === 'RSA') throw new Error('This key is in the old "RSA PRIVATE KEY" format. Use the private_key from the Firebase .json file, which is "BEGIN PRIVATE KEY".');
  return '-----BEGIN PRIVATE KEY-----\n' + body.match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----\n';
}
function fsFetch_(method, url, body) {
  var r = UrlFetchApp.fetch(url, { method: method, contentType: 'application/json', headers: { Authorization: 'Bearer ' + token_() }, payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw new Error('Firestore ' + method + ' ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function fsQuery_(collection, filters, limit) {
  var f = filters.map(function (x) { return { fieldFilter: { field: { fieldPath: x[0] }, op: x[1], value: toFs_(x[2]) } }; });
  var q = { structuredQuery: { from: [{ collectionId: collection }], where: f.length === 1 ? f[0] : { compositeFilter: { op: 'AND', filters: f } }, limit: limit || 50 } };
  var res = fsFetch_('post', fsBase_() + ':runQuery', q);
  return (res || []).filter(function (r) { return r.document; }).map(function (r) { return { name: r.document.name, id: r.document.name.split('/').pop(), data: fromFields_(r.document.fields || {}) }; });
}
function fsPatch_(name, data) {
  var mask = Object.keys(data).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
  var base = fsBase_().replace(/\/projects\/.*$/, '');
  return fsFetch_('patch', base + '/' + name + '?' + mask + '&currentDocument.exists=true', { fields: toFields_(data) });
}
function fsUpsert_(path, data) { // create or merge (no "must exist" check)
  var mask = Object.keys(data).map(function (k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
  return fsFetch_('patch', fsBase_() + '/' + path + '?' + mask, { fields: toFields_(data) });
}
function fsGet_(path) { // null when the document does not exist
  var r = UrlFetchApp.fetch(fsBase_() + '/' + path, { method: 'get', headers: { Authorization: 'Bearer ' + token_() }, muteHttpExceptions: true });
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() >= 300) throw new Error('Firestore get ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  var d = JSON.parse(r.getContentText()); return { name: d.name, id: d.name.split('/').pop(), data: fromFields_(d.fields || {}) };
}
function fsDelete_(name) { var base = fsBase_().replace(/\/projects\/.*$/, ''); return fsFetch_('delete', base + '/' + name); }
function fsCreate_(collection, id, data) { return fsFetch_('post', fsBase_() + '/' + collection + '?documentId=' + id, { fields: toFields_(data) }); }
function toFs_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs_) } };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'object') return { mapValue: { fields: toFields_(v) } };
  return { stringValue: String(v) };
}
function toFields_(o) { var f = {}; Object.keys(o).forEach(function (k) { f[k] = toFs_(o[k]); }); return f; }
function fromFs_(v) {
  if ('stringValue' in v) return v.stringValue; if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return new Date(v.timestampValue); if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFs_);
  if ('mapValue' in v) return fromFields_(v.mapValue.fields || {});
  return null;
}
function fromFields_(f) { var o = {}; Object.keys(f).forEach(function (k) { o[k] = fromFs_(f[k]); }); return o; }

