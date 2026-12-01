/* ===================== AP Compliance (jcgg-dashboard compliance.html) =====================
   ap_load / ap_save : the AP's personal details live ONLY in an encrypted file (AES-GCM, password known to the owner alone;
                       this script never sees the password) - Drive › Joshi's Corner - Client Uploads › AP Compliance › AP_vault.jcvault.
                       The non-secret settings (answers, intervals, what was sent) are kept next to it as AP_settings.json.
   ap_mail           : sends the pack to the broker's compliance desk. Called only from the app after the owner has seen the
                       full filled-in documents and pressed "Approve & send". All three need the admin passcode.
   apRemind_()       : from the 5-minute poster - once a day (09:30 IST) e-mails the OWNER (never the broker) when a document
                       is due, with a link to review it. Nothing is sent to the broker without approval in the app. */
var AP_VAULT = 'AP_vault.jcvault', AP_CFG = 'AP_settings.json';
function apFolder_() { return pfFolder_(pfRoot_(), 'AP Compliance'); }
function apFile_(name) { var it = apFolder_().getFilesByName(name); return it.hasNext() ? it.next() : null; }
function apPut_(name, txt) { var f = apFile_(name); if (f) f.setContent(txt); else apFolder_().createFile(name, txt, MimeType.PLAIN_TEXT); }
function apRoute_(a, b) {
  if (a === 'ap_load') { var v = apFile_(AP_VAULT), c = apFile_(AP_CFG); return JSON.stringify({ ok: true, vault: v ? v.getBlob().getDataAsString() : '', cfg: c ? c.getBlob().getDataAsString() : '' }); }
  if (a === 'ap_save') {
    if (b.vault != null) { var s = String(b.vault); if (!/^JCV1\.[A-Za-z0-9+\/=]+$/.test(s) || s.length > 400000) return JSON.stringify({ error: 'not an encrypted vault' }); apPut_(AP_VAULT, s); }
    if (b.cfg != null) { var t = typeof b.cfg === 'string' ? b.cfg : JSON.stringify(b.cfg); if (t.length > 200000) return JSON.stringify({ error: 'settings too large' }); JSON.parse(t); apPut_(AP_CFG, t); }
    return JSON.stringify({ ok: true, t: Date.now() });
  }
  if (a === 'ap_mail') return apMail_(b);
  if (a === 'ap_ev_put') {   // an encrypted evidence / submission file (encrypted in the browser; this script never sees the content)
    var d = String(b.data || ''); if (!/^JCF1\./.test(d)) return JSON.stringify({ error: 'not an encrypted file' });
    var nm = String(b.name || 'file').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 150); if (!/\.jcenc$/.test(nm)) nm += '.jcenc';
    var f = apPath_(String(b.folder || 'Evidence')).createFile(nm, d, MimeType.PLAIN_TEXT); return JSON.stringify({ ok: true, id: f.getId(), size: d.length });
  }
  if (a === 'ap_ev_get' || a === 'ap_ev_del') {
    var g = DriveApp.getFileById(String(b.id || '')); if (!/\.jcenc$/.test(g.getName())) return JSON.stringify({ error: 'not an AP compliance file' });
    if (a === 'ap_ev_del') { g.setTrashed(true); return JSON.stringify({ ok: true }); }
    return JSON.stringify({ ok: true, data: g.getBlob().getDataAsString() });
  }
  if (a === 'ap_reg') {   // dated submission register (no personal data): Drive › AP Compliance › Submission_register.csv
    var row = (b.row || []).map(function (x) { return '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
    var rf = apFile_('Submission_register.csv'), head = '"Date","Time","Sent to","Documents","Periods","Files","Size (KB)","Drive folder"';
    if (rf) rf.setContent(rf.getBlob().getDataAsString().replace(/\s*$/, '') + '\n' + row); else apFolder_().createFile('Submission_register.csv', head + '\n' + row, MimeType.CSV);
    return JSON.stringify({ ok: true });
  }
  if (a === 'ap_pdf') return JSON.stringify({ ok: true, files: apFiles_(b.files).map(function (x) { return { name: x.getName(), mime: x.getContentType(), b64: Utilities.base64Encode(x.getBytes()) }; }) });
  if (a === 'ap_from') { var u = Session.getEffectiveUser().getEmail(), al = []; try { al = GmailApp.getAliases(); } catch (e) { } return JSON.stringify({ ok: true, me: u, aliases: al }); }
  return JSON.stringify({ error: 'unknown action' });
}
function apMail_(b) {
  var em = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/, to = String(b.to || '').split(/[,;\s]+/).filter(String), cc = String(b.cc || '').split(/[,;\s]+/).filter(String);
  if (!to.length || to.some(function (x) { return !em.test(x); }) || cc.some(function (x) { return !em.test(x); })) return JSON.stringify({ error: 'check the broker e-mail address' });
  if (!b.approved) return JSON.stringify({ error: 'not approved' });
  var gen = [], files = apFiles_(b.files, gen), ret = function (o) { if (b.ret) o.pdfs = gen.map(function (x) { return { name: x.getName(), b64: Utilities.base64Encode(x.getBytes()) }; }); return JSON.stringify(o); };
  var me = Session.getEffectiveUser().getEmail(), subj = String(b.subject || 'AP compliance').slice(0, 200), nm = String(b.from || '').slice(0, 80);
  var snd = String(b.sender || '').trim().toLowerCase();
  if (snd && snd !== me.toLowerCase()) {   // send AS a verified Gmail "Send mail as" address of this account (e.g. the AP's own Gmail)
    var al = GmailApp.getAliases().map(function (x) { return String(x).toLowerCase(); });
    if (al.indexOf(snd) < 0) return JSON.stringify({ error: snd + ' is not set up yet as a "Send mail as" address in ' + me + ' (Gmail › Settings › Accounts › Send mail as)' });
    GmailApp.sendEmail(to.join(','), subj, 'Please view this mail in HTML.', { from: snd, name: nm || undefined, replyTo: snd, cc: cc.join(','), bcc: me + ',' + snd, htmlBody: String(b.html || ''), attachments: files });
    return ret({ ok: true, t: Date.now(), from: snd });
  }
  MailApp.sendEmail({ to: to.join(','), cc: cc.join(','), bcc: me, subject: subj, htmlBody: String(b.html || ''), attachments: files, name: nm || undefined, replyTo: me });
  return ret({ ok: true, t: Date.now(), from: me, left: MailApp.getRemainingDailyQuota() });
}
/* due list: the app saves cfg.due = [{k, doc, period, due:'yyyy-MM-dd'}] for every document not yet sent */
function apRemind_() {
  var ist = new Date(Date.now() + 19800000), min = ist.getUTCHours() * 60 + ist.getUTCMinutes(); if (min < 570 || min > 600) return;
  var p = PropertiesService.getScriptProperties(), today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'); if (p.getProperty('AP_REM') === today) return;
  p.setProperty('AP_REM', today);
  var f = apFile_(AP_CFG); if (!f) return; var cfg = {}; try { cfg = JSON.parse(f.getBlob().getDataAsString()); } catch (e) { return; }
  var due = (cfg.due || []).filter(function (d) { return d.due && d.due <= today; }); if (!due.length) return;
  var rows = due.map(function (d) { return '<tr><td style="padding:4px 10px;border:1px solid #ccd">' + d.doc + '</td><td style="padding:4px 10px;border:1px solid #ccd">' + d.period + '</td><td style="padding:4px 10px;border:1px solid #ccd">' + d.due.split('-').reverse().join('-') + '</td></tr>'; }).join('');
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'AP compliance due - ' + due.length + ' document' + (due.length > 1 ? 's' : '') + ' waiting for your approval',
    htmlBody: '<p>These AP compliance documents are due for the broker:</p><table style="border-collapse:collapse;font:13px Arial">' + '<tr><th style="padding:4px 10px;border:1px solid #ccd;background:#eef2f8">Document</th><th style="padding:4px 10px;border:1px solid #ccd;background:#eef2f8">Period</th><th style="padding:4px 10px;border:1px solid #ccd;background:#eef2f8">Due</th></tr>' + rows + '</table>' +
      '<p>Open <a href="https://ssjs1mu.github.io/jcgg-dashboard/compliance.html#s13">AP Compliance › Broker Filings</a>, unlock with your vault password, check the filled documents and press <b>Approve &amp; send</b>.</p><p style="color:#777">Nothing has been sent to the broker.</p>' });
}
/* Run ONCE from the editor (Run ▸ apAuthorize) to grant the mail permissions used by ap_mail / ap_from / apRemind_. Sends nothing. */
function apAuthorize() { var me = Session.getEffectiveUser().getEmail(), al = GmailApp.getAliases(), q = MailApp.getRemainingDailyQuota(); Logger.log('Account: ' + me + ' | Send-mail-as: ' + (al.join(', ') || 'none') + ' | mails left today: ' + q); return me; }
/* files from the app: {name, mime, b64, pdf:'doc'|'sheet', land, keep}. pdf → converted by Google (Docs / Sheets) and exported as an A4 PDF
   with the page set-up of the broker's format (rows never split, headings repeated, sheets fitted to the page). keep → the Word / Excel file too. */
function apFiles_(list, gen) {
  var out = [];
  (list || []).slice(0, 40).forEach(function (f) {
    var nm = String(f.name || 'file').replace(/[\\\/:*?"<>|]/g, '_'), mt = String(f.mime || 'application/octet-stream');
    var blob = f.b64 ? Utilities.newBlob(Utilities.base64Decode(String(f.b64)), mt, nm) : Utilities.newBlob(String(f.data || ''), mt, nm);
    if (f.pdf) { var pb = apPdf_(blob, f.pdf, !!f.land, nm.replace(/\.(docx|xlsx)$/i, '') + '.pdf'); out.push(pb); if (gen) gen.push(pb); if (f.keep) out.push(blob); }
    else out.push(blob);
  });
  return out;
}
function apPdf_(blob, kind, land, name) {
  var tok = ScriptApp.getOAuthToken(), bd = 'apb' + Date.now();
  var meta = { name: 'tmp_' + name, mimeType: kind === 'doc' ? 'application/vnd.google-apps.document' : 'application/vnd.google-apps.spreadsheet', parents: [apFolder_().getId()] };
  var body = Utilities.newBlob('--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: ' + blob.getContentType() + '\r\n\r\n').getBytes()
    .concat(blob.getBytes()).concat(Utilities.newBlob('\r\n--' + bd + '--').getBytes());
  var r = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'post', contentType: 'multipart/related; boundary=' + bd, payload: body, headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true });
  var id = (JSON.parse(r.getContentText() || '{}') || {}).id; if (!id) throw new Error('PDF conversion failed for ' + name + ': ' + r.getContentText().slice(0, 160));
  try {
    var url = kind === 'doc' ? 'https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=application/pdf'
      : 'https://docs.google.com/spreadsheets/d/' + id + '/export?format=pdf&size=A4&portrait=' + (land ? 'false' : 'true') + '&scale=4&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED&horizontal_alignment=CENTER&vertical_alignment=TOP&top_margin=0.5&bottom_margin=0.5&left_margin=0.4&right_margin=0.4';
    var p = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + tok }, muteHttpExceptions: true });
    if (p.getResponseCode() !== 200) throw new Error('PDF export failed for ' + name + ' (' + p.getResponseCode() + ')');
    return p.getBlob().setName(name).setContentType('application/pdf');
  } finally { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { } }
}
/* nested folder under AP Compliance, e.g. 'Evidence/bank/2026-04_to_2026-09' or 'Submissions/2026-12-01' */
function apPath_(path) { var f = apFolder_(); String(path).split('/').filter(String).slice(0, 4).forEach(function (n) { f = pfFolder_(f, n.replace(/[\\:*?"<>|]/g, '_').slice(0, 60)); }); return f; }
