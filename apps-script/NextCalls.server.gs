/* ===================== Next-Day Calls -> Joshi's own Telegram at 20:00 and 09:00 =====================
   Add as a NEW file in the "JC_STOCK_URL" Apps Script project, e.g. NextCalls.server.gs. Run ncInstall() once from the editor.
   No change to doGet / doPost, no new deployment needed (time triggers run the saved code).

   20:00  sends the FINAL list (BTST, STBT, next-day early calls) once the 19:35 / 19:50 stage has published it.
   09:00  sends the FRESH list for today (after the 08:30 news recheck): removed / added stocks shown.
   Source: branch `nextcalls` of ssjs1mu/jcgg-dashboard (pipeline/nextcalls.py). A list that is not ready yet is retried every 10 minutes,
   up to 4 times. Each list is sent once per day (script property NC_SENT_<kind>_<date>).
   Chat: script property NC_CHAT if set, otherwise the Telegram chat of client code S1MU033 (Joshi's own record). */

var NC_URL = 'https://raw.githubusercontent.com/ssjs1mu/jcgg-dashboard/nextcalls/nextcalls.json';
var NC_OWN_CODE = 'S1MU033';

function ncInstall() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^ncSend(20|09|Retry)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('ncSend20').timeBased().atHour(20).nearMinute(0).everyDays(1).inTimezone('Asia/Kolkata').create();
  ScriptApp.newTrigger('ncSend09').timeBased().atHour(9).nearMinute(0).everyDays(1).inTimezone('Asia/Kolkata').create();
  Logger.log('Next-Day Calls Telegram triggers set: 20:00 and 09:00 IST');
}
function ncSend20() { return ncSend_('final'); }
function ncSend09() { return ncSend_('fresh'); }
function ncSendRetry() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'ncSendRetry') ScriptApp.deleteTrigger(t); });
  var k = PropertiesService.getScriptProperties().getProperty('NC_RETRY_KIND'); if (k) ncSend_(k);
}

function ncChat_() {
  var p = PropertiesService.getScriptProperties().getProperty('NC_CHAT'); if (p) return p;
  var d = cliRead_(), hit = '';
  Object.keys(d.clients).forEach(function (k) { var c = d.clients[k]; if (!hit && c.chat && cliCode_(c).toUpperCase() === NC_OWN_CODE) hit = c.chat; });
  return hit;
}

function ncSend_(kind) {
  var pp = PropertiesService.getScriptProperties(), now = new Date(), tz = 'Asia/Kolkata';
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd'), wd = +Utilities.formatDate(now, tz, 'u');
  if (wd > 5) return 'weekend';
  var key = 'NC_SENT_' + kind + '_' + today; if (pp.getProperty(key)) return 'already sent';
  var L = null; try { L = JSON.parse(UrlFetchApp.fetch(NC_URL + '?x=' + now.getTime(), { muteHttpExceptions: true }).getContentText()); } catch (e) { }
  var ready = L && (kind === 'final' ? (L.from === today && (L.stages || {}).final) : (L['for'] === today && ((L.stages || {}).fresh || (L.stages || {}).news)));
  if (!ready) {
    var n = +(pp.getProperty('NC_TRY_' + kind + '_' + today) || 0);
    if (n < 4) { pp.setProperty('NC_TRY_' + kind + '_' + today, String(n + 1)); pp.setProperty('NC_RETRY_KIND', kind); ScriptApp.newTrigger('ncSendRetry').timeBased().after(10 * 60 * 1000).create(); return 'not ready - retry in 10 min'; }
    return 'not ready - gave up';            // no list (holiday, or the pipeline did not run)
  }
  var chat = ncChat_(); if (!chat) return 'no chat for ' + NC_OWN_CODE;
  var s = tgProps_(); s.c = chat;
  tgSend_(s, ncText_(L, kind));
  pp.setProperty(key, now.toISOString());
  return 'sent';
}

function ncText_(L, kind) {
  var e = function (x) { return tgEsc_(String(x == null ? '' : x)); }, f = function (v) { return v == null ? '-' : Number(v).toFixed(2); };
  var fo = function (c) { return c.fno ? ' · ' + e(c.fno.label) : ''; };
  var d = Utilities.formatDate(new Date(L['for'] + 'T00:00:00+05:30'), 'Asia/Kolkata', 'EEE dd MMM');
  var out = [(kind === 'final' ? '📅 <b>Next-Day Calls - FINAL</b> for ' : '☀️ <b>Next-Day Calls - FRESH 09:00</b> for ') + e(d)];
  out.push('<i>F&amp;O file ' + e((L.fno || {}).eod || '-') + '. Calls the F&amp;O picture stood against were dropped.</i>');
  var sec = function (title, A, on) {
    out.push(''); out.push(title + ' (' + A.length + ')');
    if (!A.length) { out.push('  none'); return; }
    A.forEach(function (c, i) {
      out.push((i + 1) + '. <b>' + e(c.s) + '</b>' + (on ? '' : ' ' + e(c.side)) + '  ' + (on ? 'E ' : 'Trig ') + f(c.entry) + '  SL ' + f(c.stop) + '  T1 ' + f(c.t1) + '  T2 ' + f(c.t2)
        + (c.action && on ? '  <b>' + e(c.action) + '</b>' : '') + fo(c) + (c.news && c.news.bad && c.news.bad.length ? '  ⚠ ' + e(c.news.bad[0]) : ''));
    });
  };
  sec('🟢 <b>BTST</b> - sell tomorrow at T1/T2 or by 10:30', L.btst || [], true);
  sec('🔴 <b>STBT</b> - F&amp;O only, cover tomorrow by 10:30', L.stbt || [], true);
  sec('🔵 <b>Early calls</b> - valid 09:15-14:00, skip a gap of 1.5%+ beyond the trigger', L.early || [], false);
  if ((L.removed || []).length) out.push('\n✖ Removed: ' + L.removed.map(function (x) { return e(x.s) + ' (' + e(x.why) + ')'; }).join('; '));
  if ((L.added || []).length) out.push('✚ Added: ' + L.added.map(function (x) { return e(x.s) + ' (' + e(x.why) + ')'; }).join('; '));
  out.push('\nBuzzer: https://ssjs1mu.github.io/jcgg-dashboard/buzzer.html');
  var t = out.join('\n'); return t.length > 3900 ? t.slice(0, 3890) + '…' : t;
}

/* ===================== Live F&O open interest from the office PC robot =====================
   The JCGG-Sync robot (jcgg_sync/fnolive.py) reads NSE's live futures and option-chain OI every 5 minutes in market hours, classifies each
   F&O stock (futures build-up / unwinding, Call / Put OI writing / unwinding, the same rules as pipeline/fno.py) and posts it here:
     POST {action:'fno_live_set', key:<admin passcode>, at:'<ISO IST>', stocks:{SYM:{fut, opt, label, ok_buy, ok_sell, conf, ...}}}
   Read by the Buzzer pop-ups, the call tracker and the 15:00 BTST / STBT scan:   GET ?action=fno_live  -> {at, n, stocks}
   Kept in the script cache for 6 hours (no Drive writes). Hooks: doGet (fno_live) and postRoute_ (fno_live_set, passcode-checked). */
function fnoLiveSet_(b) {
  var st = b.stocks || {}, at = String(b.at || new Date().toISOString());
  var txt = JSON.stringify({ at: at, n: Object.keys(st).length, stocks: st });
  var c = CacheService.getScriptCache(), parts = [], i;
  for (i = 0; i < txt.length; i += 90000) parts.push(txt.slice(i, i + 90000));
  var o = { FNOLIVE_N: String(parts.length) }; parts.forEach(function (p, k) { o['FNOLIVE_' + k] = p; });
  c.putAll(o, 21600);
  return JSON.stringify({ ok: true, n: Object.keys(st).length, at: at });
}
function fnoLiveGet_() {
  var c = CacheService.getScriptCache(), n = +(c.get('FNOLIVE_N') || 0);
  if (!n) return JSON.stringify({ at: null, n: 0, stocks: {} });
  var k = []; for (var i = 0; i < n; i++) k.push('FNOLIVE_' + i);
  var g = c.getAll(k), txt = k.map(function (x) { return g[x] || ''; }).join('');
  try { JSON.parse(txt); return txt; } catch (e) { return JSON.stringify({ at: null, n: 0, stocks: {} }); }
}
