/**
 * signed-action-links · one-click Approve / Decline buttons inside an email, safely.
 *
 * Every link is signed with a secret that lives only in Script properties, so a link cannot be guessed or edited.
 * Opening a link never changes anything: it shows a confirm page with one button. Email security scanners
 * open links automatically; they get the page and nothing happens. Only the button (a POST) acts, and an
 * action that already happened is never repeated.
 *
 * Needs Firestore.gs from apps-script-firestore. Deploy as a web app (Execute as: Me, Access: Anyone).
 */
var ACTIONS = {
  approve: { ask: 'Approve this request?', button: 'Approve', run: function (doc) { fsPatch_(doc.name, { status: 'approved', reviewedAt: new Date().toISOString() }); return 'Approved. The requester was notified.'; } },
  decline: { ask: 'Decline this request?', button: 'Decline', run: function (doc) { fsPatch_(doc.name, { status: 'declined', reviewedAt: new Date().toISOString() }); return 'Declined. The requester was notified.'; } }
};
var COLLECTION = 'requests';

/* the link to put in an email */
function link_(action, id) { return ScriptApp.getService().getUrl() + '?a=' + action + '&id=' + encodeURIComponent(id) + '&k=' + sign_(action + ':' + id); }

function doGet(e) { var p = (e && e.parameter) || {}; return p.a ? handle_(p.a, p.id, p.k, false) : page_('Running', 'This web app handles email action links.'); }
function doPost(e) { var p = (e && e.parameter) || {}; return handle_(p.a, p.id, p.k, true); }

function handle_(a, id, k, confirmed) {
  var act = ACTIONS[a];
  if (!act || !id || k !== sign_(a + ':' + id)) return page_('This link is not valid', 'Please use the newest email.');
  var doc = fsGet_(COLLECTION + '/' + id);
  if (!doc) return page_('Not found', 'This request no longer exists.');
  if (doc.data.status !== 'pending') return page_('Already ' + doc.data.status, 'Nothing was changed.');
  if (!confirmed) return page_(act.ask, esc_(doc.data.summary || id), { a: a, id: id, k: k, label: act.button });
  var lock = LockService.getScriptLock(); if (!lock.tryLock(15000)) return page_('Busy', 'Please press the button again.');
  try {
    var fresh = fsGet_(COLLECTION + '/' + id); // re-read inside the lock: two clicks never both act
    if (fresh.data.status !== 'pending') return page_('Already ' + fresh.data.status, 'Nothing was changed.');
    return page_('Done', act.run(fresh));
  } finally { lock.releaseLock(); }
}

function secret_() { var k = P.getProperty('LINK_SECRET'); if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); P.setProperty('LINK_SECRET', k); } return k; }
function sign_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(s, secret_())).slice(0, 24); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function page_(title, html, btn) {
  var url = ScriptApp.getService().getUrl();
  return HtmlService.createHtmlOutput('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:Arial,sans-serif;max-width:520px;margin:40px auto;padding:24px;border:1px solid #ddd;border-radius:14px">' +
    '<h1 style="font-size:22px">' + esc_(title) + '</h1><p>' + html + '</p>' +
    (btn ? '<form method="post" action="' + url + '" target="_top"><input type="hidden" name="a" value="' + esc_(btn.a) + '"><input type="hidden" name="id" value="' + esc_(btn.id) + '"><input type="hidden" name="k" value="' + esc_(btn.k) + '"><button>' + esc_(btn.label) + '</button></form>' : '') +
    '</div>').setTitle(title).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
