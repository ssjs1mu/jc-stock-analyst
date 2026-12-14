/* ===================== Morning Sunrise: infographic + booklet to Telegram =====================
   Asked by the owner, 14 Dec 2026: "send both" - every trading morning the Telegram channel and every
   Telegram-linked client also get the 1-page infographic picture and the booklet pages (English).

   ADD-ON FILE. Paste it as a NEW file (File + > Script, name it MorningBoth) in the SAME Apps Script project
   as Code.gs. It is NOT part of the Code.gs build and changes nothing in Code.gs, so live-only code
   (cl_push etc.) is untouched. It uses what Code.gs already has: TG_SITE, tgProps_, tgTradingDay_, cliRead_.
   Run installMorningBothTrigger() once (adds its own 5-minute trigger; no New version deployment needed).
   Run morningBothStatus() any time to see what went out today. removeMorningBothTrigger() switches it off.

   Order each morning (trading days only, 08:40-10:30 IST, each chat at most once a day):
     channel: after the usual 08:45 clip + booklet link has gone (TG_DAY), then infographic photo + booklet album
     client : after that client's usual morning dashboard message has gone (TG_CL), then the same two   */
var MB_ID = 'morning-pulse';
function installMorningBothTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'morningBothRun') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('morningBothRun').timeBased().everyMinutes(5).create();
  return 'Morning infographic + booklet trigger installed';
}
function removeMorningBothTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'morningBothRun') ScriptApp.deleteTrigger(t); });
  return 'removed';
}
function mbRun_(today) {   // today's published Morning Sunrise run, or null
  var r = UrlFetchApp.fetch(TG_SITE + 'reports/' + MB_ID + '/index.json?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  var runs = (JSON.parse(r.getContentText()).runs || []).filter(function (x) { return x.date === today && x.status === 'ok' && x.files && x.files.length; });
  runs.sort(function (a, b) { return a.generated_at < b.generated_at ? 1 : -1; });
  return runs[0] || null;
}
function mbParts_(run) {   // English booklet pages (in page order, max 10) + the infographic picture
  var pg = function (n) { var m = /_(\d+)\.png$/.exec(n); return m ? +m[1] : 0; };
  var pages = run.files.filter(function (f) { return f.type === 'png' && /_Mobile_\d{4}-\d\d-\d\d_\d+\.png$/.test(f.name); })
    .sort(function (a, b) { return pg(a.name) - pg(b.name); }).slice(0, 10);
  var info = run.files.filter(function (f) { return f.type === 'png' && /_Infographic_/.test(f.name); })[0] || null;
  return { pages: pages, info: info };
}
function mbSend_(s, chat, run, parts) {   // returns true when everything that exists was delivered
  var v = '?v=' + encodeURIComponent(run.generated_at), ok = true, dt = run.date;
  if (parts.info) {
    var r1 = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendPhoto', { method: 'post', muteHttpExceptions: true,
      payload: { chat_id: chat, photo: TG_SITE + parts.info.path + v, caption: '🌅 Morning Sunrise ' + dt + ' - Infographic (1 page)' } });
    if (r1.getResponseCode() !== 200) { ok = false; Logger.log('mb info ' + r1.getContentText()); }
  }
  if (parts.pages.length) {
    var media = parts.pages.map(function (f, i) { var o = { type: 'photo', media: TG_SITE + f.path + v }; if (i === 0) o.caption = '🌅 Morning Sunrise ' + dt + ' - Booklet (' + parts.pages.length + ' pages)'; return o; });
    var r2 = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMediaGroup', { method: 'post', muteHttpExceptions: true,
      payload: { chat_id: chat, media: JSON.stringify(media) } });
    if (r2.getResponseCode() !== 200) { ok = false; Logger.log('mb booklet ' + r2.getContentText()); }
  }
  return ok;
}
function morningBothRun() {
  var pp = PropertiesService.getScriptProperties(); if (!pp.getProperty('TG_TOKEN') || !pp.getProperty('TG_CHAT')) return 0;
  var ist = new Date(Date.now() + 19800000), today = ist.toISOString().slice(0, 10), m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (!tgTradingDay_(today, ist.getUTCDay()) || m < 520 || m > 630) return 0;   // trading days, 08:40-10:30 IST only
  var lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return 0;
  try {
    var s = tgProps_(), done = {}; try { done = JSON.parse(pp.getProperty('MB_DONE') || '{}'); } catch (e) { }
    if (done.d !== today) done = { d: today, ch: '', cl: {} };
    var day = {}; try { day = JSON.parse(pp.getProperty('TG_DAY') || '{}'); } catch (e) { }
    var cl = {}; try { cl = JSON.parse(pp.getProperty('TG_CL') || '{}'); } catch (e) { }
    var chDue = !done.ch && day.d === today && day.ids && day.ids[MB_ID];
    var d = cliRead_(), due = Object.keys(d.clients).filter(function (id) { return d.clients[id].chat && cl[id] === today && !done.cl[id]; });
    if (!chDue && !due.length) return 0;
    var run = mbRun_(today); if (!run) return 0;
    var parts = mbParts_(run); if (!parts.info && !parts.pages.length) return 0;
    var n = 0;
    if (chDue) { if (mbSend_(s, s.c, run, parts)) { done.ch = new Date().toISOString(); n++; } }
    due.forEach(function (id) {
      try { if (mbSend_(s, d.clients[id].chat, run, parts)) { done.cl[id] = 1; n++; } else done.cl[id] = done.cl[id] || 0; }
      catch (e) { Logger.log('mb client ' + e); }
    });
    // a client that blocked the bot would fail every 5 minutes: try each chat at most 3 times a day
    Object.keys(done.cl).forEach(function (id) { if (done.cl[id] !== 1) { done.tries = done.tries || {}; done.tries[id] = (done.tries[id] || 0) + 1; if (done.tries[id] >= 3) done.cl[id] = -1; } });
    pp.setProperty('MB_DONE', JSON.stringify(done));
    return n;
  } finally { lock.releaseLock(); }
}
function morningBothStatus() {   // what went out today (counts only, no chat ids)
  var done = {}; try { done = JSON.parse(PropertiesService.getScriptProperties().getProperty('MB_DONE') || '{}'); } catch (e) { }
  var cl = done.cl || {}, k = Object.keys(cl);
  var out = 'Date ' + (done.d || '-') + ' | channel ' + (done.ch ? 'sent ' + done.ch : 'not yet') + ' | clients sent ' + k.filter(function (x) { return cl[x] === 1; }).length + ', failed ' + k.filter(function (x) { return cl[x] === -1; }).length;
  Logger.log(out); return out;
}
