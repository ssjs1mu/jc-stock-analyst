/**
 * Joshi's Corner — Stock Analyst data backend (Google Apps Script Web App)
 * Deploy: Extensions ▸ Apps Script ▸ paste ▸ Deploy ▸ New deployment ▸ Web app
 *         Execute as: Me · Who has access: Anyone ▸ copy the /exec URL into the terminal's "Data backend" box.
 *         After editing this file: Deploy ▸ Manage deployments ▸ Edit ▸ Version: New version ▸ Deploy.
 * Actions:
 *   ?action=ping
 *   ?action=fetch&url=<encoded Yahoo / Google News URL>   allow-listed hosts only; adds Yahoo crumb+cookie where needed
 *   ?action=nse&symbol=RELIANCE   NSE: circuit band (DPR), delivery history, board-meeting (result) dates,
 *                                 quarterly + annual filed results, promoter holding  — best effort, NSE may reject cookies
 *   ?action=earn&symbols=A,B,C     Yahoo calendarEvents (next earnings date) for up to 40 NSE symbols in parallel — fallback when NSE blocks Google
 *   ?action=dash&symbols=^NSEI,GC=F,...   Joshi's Dashboard: one call returns price, previous close, last-tick time and an intraday sparkline for up to 60 Yahoo symbols (cached 20 s)
 *   ?action=in10y   India 10-year G-Sec yield (CNBC quote feed: last + previous close)
 *   ?action=pcr     Nifty put-call ratio (open interest, nearest expiry) from the NSE option chain — best effort, NSE may reject Google
 *   ?action=wl_load / POST {action:'wl_save',data}   watchlists saved as JC_Watchlists.json in YOUR Google Drive (symbols sorted A–Z)
 *   ?action=calls_load / calls_build[&force=1] / calls_reconcile / POST {action:'calls_save'}   the call book (JC_Calls.json): Today's Calls at 8:30 AM, tracking, 'Our Recommendations'
 *   ?action=upcoming&days=7       NSE event calendar + board meetings for the next N days, the Nifty 500 list, and a per-call
 *                                 'diag' report (HTTP status / rows) so a blocked or empty NSE response is visible in the app
 */
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
var ALLOW = [/^https:\/\/query[12]\.finance\.yahoo\.com\//, /^https:\/\/news\.google\.com\/rss\//];

/* request tally (diagnostics): how many calls per action since the last reset, kept 6 h in the script cache; read with ?action=tally (add &reset=1 to clear). Costs no URL fetch. */
function actTally_(p) {
  try { var c = CacheService.getScriptCache(), t = JSON.parse(c.get('ACTT') || '{}'), k = String(p.action || '-').slice(0, 20); t[k] = (t[k] || 0) + 1; t._since = t._since || new Date().toISOString(); c.put('ACTT', JSON.stringify(t), 21600); } catch (e) { }
}
function doGet(e) {
  var p = (e && e.parameter) || {}, out;
  if (p.action !== 'tally') actTally_(p);
  try {
    if (p.action === 'tally') { var cc = CacheService.getScriptCache(), tv = cc.get('ACTT') || '{}'; if (p.reset) cc.remove('ACTT'); return ContentService.createTextOutput(tv).setMimeType(ContentService.MimeType.TEXT); }
    if (p.action === 'ping') out = JSON.stringify({ ok: true, v: 16, ts: new Date().toISOString() });
    else if (p.action === 'hit') out = vcHit_(p);
    else if (p.action === 'vstats') out = vcStats_(p);
    else if (p.action === 'usage') out = vcUsage_(p);
    else if (p.action === 'earn') out = earnDates_(p.symbols);
    else if (p.action === 'dash') out = dashQuotes_(p.symbols);
    else if (p.action === 'in10y') out = in10y_();
    else if (p.action === 'pcr') out = pcrNifty_();
    else if (p.action === 'wl_load') out = admLocked_() ? JSON.stringify({ error: 'locked', locked: true }) : wlLoad_();
    else if (p.action === 'cl_get') out = clGet_(p.k);
    else if (p.action === 'fno_live') out = fnoLiveGet_();   // live F&O OI from the office PC (NextCalls.server.gs, separate file)
    else if (p.action === 'calls_load') out = callsLoad_();
    else if (p.action === 'calls_build') out = callsBuild_(p.force === '1');
    else if (p.action === 'calls_reconcile') out = callsReconcile_();
    else if (p.action === 'fetch') out = proxyFetch_(p.url);
    else if (p.action === 'nse') out = nseBundle_(p.symbol);
    else if (p.action === 'universe') out = bfUniverse_();
    else if (p.action === 'ytlive') out = ytLive_(p.channel);
    else if (p.action === 'liveq') out = liveQ_(p.symbols, p.ttl);
    else if (p.action === 'qstat') out = qStat_(p.symbols);
    else if (p.action === 'qfund') out = qFund_(p.symbols);
    else if (p.action === 'dailyb') out = dailyBatch_(p.symbols, p.range);
    else if (p.action === 'preopen') out = preOpen_();
    else if (p.action === 'params') out = paramsGet_();
    else if (p.action === 'rules') out = rulesGet_();
    else if (p.action === 'upcoming') out = upcomingResults_(Math.min(Math.max(parseInt(p.days, 10) || 7, 1), 14));
    else out = JSON.stringify({ error: 'unknown action' });
  } catch (err) { out = JSON.stringify({ error: String(err) }); }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.TEXT);
}

function cookiesFrom_(resp) {
  var sc = resp.getAllHeaders()['Set-Cookie'];
  return [].concat(sc || []).map(function (s) { return String(s).split(';')[0]; }).join('; ');
}

function yahooAuth_(force) {
  var cache = CacheService.getScriptCache(), hit = force ? null : cache.get('yh_auth');
  if (hit) return JSON.parse(hit);
  var r1 = UrlFetchApp.fetch('https://fc.yahoo.com', { muteHttpExceptions: true, followRedirects: false, headers: { 'User-Agent': UA } });
  var cookies = cookiesFrom_(r1);
  var r2 = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Cookie': cookies } });
  var auth = { cookies: cookies, crumb: r2.getContentText() };
  cache.put('yh_auth', JSON.stringify(auth), 1500);
  return auth;
}

function proxyFetch_(url) {
  if (!url || !ALLOW.some(function (re) { return re.test(url); })) throw new Error('host not allowed');
  /* shared response cache so the same chart / news / summary is fetched from Yahoo at most once per TTL, whoever asks (saves the free daily URL-fetch quota) */
  var ttl = /interval=1d|range=(1mo|3mo|6mo|1y|2y|5y|max)/.test(url) ? 900 : /quoteSummary|fundamentals-timeseries/.test(url) ? 3600 : /news\.google/.test(url) ? 900 : /interval=(1|2|5|15)m/.test(url) ? 150 : 90;
  var ck = 'pf:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, url)).slice(0, 40), cc = CacheService.getScriptCache();
  try { var hit = cc.get(ck); if (hit) return hit; } catch (e) {}
  actTally_({ action: 'miss:' + (/interval=1d|range=(1mo|3mo|6mo|1y|2y|5y|max)/.test(url) ? 'daily' : /quoteSummary|fundamentals/.test(url) ? 'summary' : /news\.google/.test(url) ? 'news' : /interval=/.test(url) ? 'intraday' : 'other') });
  var res = proxyFetchRaw_(url);
  try { if (res && res.length < 95000 && /^[\s]*[\{<\[]/.test(res) && !/"error"\s*:\s*"?Exception/.test(res)) cc.put(ck, res, ttl); } catch (e) {}
  return res;
}
function proxyFetchRaw_(url) {
  var needsCrumb = /quoteSummary|fundamentals-timeseries/.test(url);
  for (var attempt = 0; attempt < 2; attempt++) {
    var headers = { 'User-Agent': UA, 'Accept': '*/*' }, u = url;
    if (needsCrumb) { var a = yahooAuth_(attempt > 0); headers['Cookie'] = a.cookies; u += (u.indexOf('?') > -1 ? '&' : '?') + 'crumb=' + encodeURIComponent(a.crumb); }
    var r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, headers: headers });
    var code = r.getResponseCode();
    if (code === 200) return r.getContentText();
    if (!(needsCrumb && (code === 401 || code === 403))) return r.getContentText();
  }
  throw new Error('Yahoo rejected the request');
}

/* ---------- NSE ---------- */
var NSE_UA_HEADERS = { 'User-Agent': UA, 'Accept': 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', 'Connection': 'keep-alive' };
function nseHeaders_(referer) {
  var cookies = '';
  [ 'https://www.nseindia.com/', referer ].forEach(function (u) {
    try {
      var h = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' };
      if (cookies) h['Cookie'] = cookies;
      var r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, headers: h });
      var c = cookiesFrom_(r); if (c) cookies = cookies ? cookies + '; ' + c : c;
    } catch (e) {}
  });
  var o = {}; for (var k in NSE_UA_HEADERS) o[k] = NSE_UA_HEADERS[k];
  o['Referer'] = referer; o['Cookie'] = cookies; o['X-Requested-With'] = 'XMLHttpRequest';
  return o;
}
function parseJson_(r) { try { return JSON.parse(r.getContentText()); } catch (e) { return null; } }
function rowsIn_(j) { return Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : []); }
function diagOf_(name, r) {
  var txt = ''; try { txt = r.getContentText() || ''; } catch (e) {}
  var j = null; try { j = JSON.parse(txt); } catch (e) {}
  return { name: name, status: r.getResponseCode(), bytes: txt.length, json: !!j, rows: rowsIn_(j).length, sample: j ? '' : txt.replace(/\s+/g, ' ').slice(0, 90) };
}

function nseBundle_(sym) {
  if (!sym) throw new Error('symbol required');
  var S = encodeURIComponent(sym), B = 'https://www.nseindia.com/api/';
  var h = nseHeaders_('https://www.nseindia.com/get-quotes/equity?symbol=' + S);
  var tz = 'Asia/Kolkata', now = new Date(), from = new Date(now.getTime() - 35 * 86400000);
  var f = Utilities.formatDate(from, tz, 'dd-MM-yyyy'), t = Utilities.formatDate(now, tz, 'dd-MM-yyyy');
  var rq = function (u) { return { url: B + u, headers: h, muteHttpExceptions: true }; };
  var rs = UrlFetchApp.fetchAll([
    rq('quote-equity?symbol=' + S),
    rq('quote-equity?symbol=' + S + '&section=trade_info'),
    rq('historical/securityArchives?from=' + f + '&to=' + t + '&symbol=' + S + '&dataType=priceVolumeDeliverable&series=EQ'),
    rq('corporate-board-meetings?index=equities&symbol=' + S),
    rq('corporates-financial-results?index=equities&symbol=' + S + '&period=Quarterly'),
    rq('corporates-financial-results?index=equities&symbol=' + S + '&period=Annual'),
    rq('corporate-share-holdings-master?index=equities&symbol=' + S)
  ]);
  var names = ['quote', 'trade_info', 'delivery history', 'board meetings', 'results Q', 'results A', 'shareholding'];
  return JSON.stringify({ quote: parseJson_(rs[0]), trade: parseJson_(rs[1]), hist: parseJson_(rs[2]), meetings: parseJson_(rs[3]), resQ: parseJson_(rs[4]), resA: parseJson_(rs[5]), hold: parseJson_(rs[6]),
    diag: rs.map(function (r, i) { return diagOf_(names[i], r); }) });
}

function nifty500_(diag) {
  var cache = CacheService.getScriptCache(), hit = cache.get('n500');
  if (hit) { diag.push({ name: 'Nifty 500 list (cached)', status: 200, rows: JSON.parse(hit).length }); return JSON.parse(hit); }
  var out = [];
  var urls = ['https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv', 'https://archives.nseindia.com/content/indices/ind_nifty500list.csv', 'https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv'];
  for (var u = 0; u < urls.length && !out.length; u++) {
    try {
      var r = UrlFetchApp.fetch(urls[u], { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': 'text/csv,*/*' } });
      var rows = r.getResponseCode() === 200 ? Utilities.parseCsv(r.getContentText()) : [];
      for (var i = 1; i < rows.length; i++) { var c = rows[i]; if (c.length >= 3 && c[2]) out.push({ symbol: String(c[2]).trim(), company: c[0], industry: c[1] }); }
      diag.push({ name: 'Nifty 500 list #' + (u + 1), status: r.getResponseCode(), rows: out.length });
    } catch (e) { diag.push({ name: 'Nifty 500 list #' + (u + 1), status: 0, rows: 0, sample: String(e).slice(0, 80) }); }
  }
  if (out.length) cache.put('n500', JSON.stringify(out), 21600);
  return out;
}

/* ---- Pre-Market Big Fish support: index constituents, compact daily bars in batches, NSE pre-open ---- */
function idxCsv_(file, key) {
  var cache = CacheService.getScriptCache(), hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var out = [], hosts = ['https://nsearchives.nseindia.com/content/indices/', 'https://archives.nseindia.com/content/indices/', 'https://www.niftyindices.com/IndexConstituent/'];
  for (var u = 0; u < hosts.length && !out.length; u++) {
    try {
      var r = UrlFetchApp.fetch(hosts[u] + file, { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': 'text/csv,*/*' } });
      var rows = r.getResponseCode() === 200 ? Utilities.parseCsv(r.getContentText()) : [];
      for (var i = 1; i < rows.length; i++) { var c = rows[i]; if (c.length >= 3 && c[2]) out.push({ s: String(c[2]).trim(), n: c[0], i: c[1] }); }
    } catch (e) {}
  }
  if (out.length) cache.put(key, JSON.stringify(out), 21600);
  return out;
}
function bfUniverse_() {
  var src = 'Nifty MidSmallCap 400', list = idxCsv_('ind_niftymidsmallcap400list.csv', 'msc400');
  if (!list.length) {
    var n5 = idxCsv_('ind_nifty500list.csv', 'n500b'), n1 = idxCsv_('ind_nifty100list.csv', 'n100b'), big = {};
    n1.forEach(function (x) { big[x.s] = 1; });
    if (n5.length && n1.length) { list = n5.filter(function (x) { return !big[x.s]; }); src = 'Nifty 500 minus Nifty 100 (= MidSmallCap 400)'; }
  }
  return JSON.stringify({ src: list.length ? src : '', list: list, ts: new Date().toISOString() });
}
/* live quotes for up to ~500 symbols in a handful of Yahoo v7/quote calls (crumb auth): [price, prevClose, open, dayHigh, dayLow, dayVolume, avgVol10d, marketTime, 52wHigh, 52wLow] */
function liveQ_(symbols, ttl) {
  var syms = String(symbols || '').split(',').filter(String).slice(0, 520), out = {}, codes = [];
  var lk = 'lq:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, syms.slice().sort().join(','))).slice(0, 40), lc = CacheService.getScriptCache();
  try { var lh = lc.get(lk); if (lh) return lh; } catch (e) {}
  actTally_({ action: 'miss:liveq' });
  var res = liveQRaw_(syms); try { if (res.length < 95000 && res.indexOf('"ok":true') > -1) lc.put(lk, res, String(ttl) === '60' ? 60 : 25); } catch (e) {}
  return res;
}
function liveQRaw_(syms) {
  var out = {}, codes = [];
  for (var attempt = 0; attempt < 2 && !Object.keys(out).length; attempt++) {
    var a = yahooAuth_(attempt > 0), reqs = [];
    for (var i = 0; i < syms.length; i += 100) reqs.push({ url: 'https://query1.finance.yahoo.com/v7/finance/quote?symbols=' + encodeURIComponent(syms.slice(i, i + 100).join(',')) + '&crumb=' + encodeURIComponent(a.crumb), muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': '*/*', 'Cookie': a.cookies } });
    var rs = UrlFetchApp.fetchAll(reqs); codes = [];
    rs.forEach(function (r) {
      codes.push(r.getResponseCode());
      try { (JSON.parse(r.getContentText()).quoteResponse.result || []).forEach(function (q) { if (q.regularMarketPrice != null) out[q.symbol] = [q.regularMarketPrice, q.regularMarketPreviousClose, q.regularMarketOpen, q.regularMarketDayHigh, q.regularMarketDayLow, q.regularMarketVolume, q.averageDailyVolume10Day, q.regularMarketTime, q.fiftyTwoWeekHigh, q.fiftyTwoWeekLow]; }); } catch (e) {}
    });
  }
  return JSON.stringify({ ok: Object.keys(out).length > 0, n: Object.keys(out).length, codes: codes, q: out, ts: Date.now() });
}
function dailyBatch_(symbols, range) {
  var syms = String(symbols || '').split(',').filter(String).slice(0, 40), rg = /^(5d|1mo|3mo|6mo|1y|2y)$/.test(range) ? range : '3mo', out = {};
  /* per-symbol cache shared by every tab, device and trigger: a symbol's daily bars are fetched from Yahoo at most once per 30 min (1mo/3mo/5d only - the 6mo+ series are too big for the cache).
     Before this every page load re-fetched the whole universe (hundreds of URL-fetches) and exhausted the free daily quota. */
  var cc = CacheService.getScriptCache(), small = /^(5d|1mo|3mo)$/.test(rg), miss = syms;
  if (small) {
    var got = {}; try { got = cc.getAll(syms.map(function (s) { return 'db:' + rg + ':' + s; })); } catch (e) { got = {}; }
    miss = [];
    syms.forEach(function (s) { var h = got['db:' + rg + ':' + s]; if (h) { try { out[s] = JSON.parse(h); return; } catch (e) {} } miss.push(s); });
  }
  if (miss.length) {
    var reqs = miss.map(function (s) { return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=' + rg + '&interval=1d&includePrePost=false', muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': '*/*' } }; });
    var rs = UrlFetchApp.fetchAll(reqs), put = {};
    rs.forEach(function (r, i) {
      try {
        var j = JSON.parse(r.getContentText()), res = j.chart.result[0], q = res.indicators.quote[0], t = res.timestamp, o = { t: [], o: [], h: [], l: [], c: [], v: [] };
        for (var k = 0; k < t.length; k++) { if (q.close[k] == null || q.high[k] == null || q.low[k] == null || q.open[k] == null) continue; o.t.push(t[k]); o.o.push(q.open[k]); o.h.push(q.high[k]); o.l.push(q.low[k]); o.c.push(q.close[k]); o.v.push(q.volume[k] || 0); }
        if (o.t.length) { out[miss[i]] = o; if (small) put['db:' + rg + ':' + miss[i]] = JSON.stringify(o); }
      } catch (e) {}
    });
    if (small) { try { cc.putAll(put, 1800); } catch (e) {} }
  }
  return JSON.stringify({ n: Object.keys(out).length, bars: out });
}
/* current live video id of a YouTube channel (the live_stream?channel= embed is refused for several Indian news channels, the watch-id embed is not) */
function ytLive_(channel) {
  if (!/^UC[\w-]{22}$/.test(String(channel || ''))) return JSON.stringify({ ok: false, err: 'bad channel' });
  var cache = CacheService.getScriptCache(), key = 'ytl_' + channel, hit = cache.get(key);
  if (hit) return hit;
  var r = UrlFetchApp.fetch('https://www.youtube.com/channel/' + channel + '/live', { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', 'Cookie': 'CONSENT=YES+1; SOCS=CAI' } });
  var t = r.getContentText(), live = /"isLive":true|"isLiveNow":true|BADGE_STYLE_TYPE_LIVE_NOW|"liveBroadcastDetails":\{[^}]*"isLiveNow":true/.test(t);
  var m = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/.exec(t) || /"videoId":"([\w-]{11})"/.exec(t);
  var out = JSON.stringify({ ok: !!m, vid: m ? m[1] : '', live: live, lc: /"isLiveContent":true/.test(t), ts: new Date().toISOString() });
  if (m) cache.put(key, out, live ? 240 : 60);
  return out;
}
function preOpen_() {
  try {
    var h = nseHeaders_('https://www.nseindia.com/market-data/pre-open-market-cm-and-emerge-market');
    var r = UrlFetchApp.fetch('https://www.nseindia.com/api/market-data-pre-open?key=ALL', { muteHttpExceptions: true, headers: h });
    var j = JSON.parse(r.getContentText()), rows = {};
    (j.data || []).forEach(function (d) { var m = d.metadata || d; if (m && m.symbol) rows[m.symbol] = { p: m.previousClose, i: m.iep || m.lastPrice, c: m.pChange, q: m.finalQuantity || m.totalTradedVolume || 0, b: m.totalBuyQuantity || 0, a: m.totalSellQuantity || 0 }; });
    return JSON.stringify({ ok: Object.keys(rows).length > 0, n: Object.keys(rows).length, ts: new Date().toISOString(), rows: rows });
  } catch (e) { return JSON.stringify({ ok: false, err: String(e).slice(0, 100) }); }
}

function upcomingResults_(days) {
  var tz = 'Asia/Kolkata', now = new Date(), to = new Date(now.getTime() + days * 86400000);
  var f = Utilities.formatDate(now, tz, 'dd-MM-yyyy'), t = Utilities.formatDate(to, tz, 'dd-MM-yyyy');
  var h = nseHeaders_('https://www.nseindia.com/companies-listing/corporate-filings-event-calendar'), B = 'https://www.nseindia.com/api/';
  var calls = [
    ['event-calendar (dated)', 'event-calendar?index=equities&from_date=' + f + '&to_date=' + t],
    ['event-calendar (default)', 'event-calendar?index=equities'],
    ['board-meetings (dated)', 'corporate-board-meetings?index=equities&from_date=' + f + '&to_date=' + t],
    ['board-meetings (default)', 'corporate-board-meetings?index=equities']
  ];
  var rs = UrlFetchApp.fetchAll(calls.map(function (c) { return { url: B + c[1], headers: h, muteHttpExceptions: true }; }));
  var diag = [], events = [], meetings = [];
  rs.forEach(function (r, i) { diag.push(diagOf_(calls[i][0], r)); var rows = rowsIn_(parseJson_(r)); if (i < 2) events = events.concat(rows); else meetings = meetings.concat(rows); });
  var n500 = nifty500_(diag);
  return JSON.stringify({ from: f, to: t, events: events, meetings: meetings, nifty500: n500, diag: diag });
}

/* ---------- Yahoo earnings dates (fallback calendar) ---------- */
function earnDates_(symbols) {
  var list = String(symbols || '').split(',').map(function (x) { return x.trim().toUpperCase(); }).filter(function (x) { return /^[A-Z0-9&\-]+$/.test(x); }).slice(0, 40);
  if (!list.length) throw new Error('symbols required');
  var tz = 'Asia/Kolkata', out = [], pending = list.slice();
  for (var attempt = 0; attempt < 2 && pending.length; attempt++) {
    var a = yahooAuth_(attempt > 0), bad = [];
    var rs = UrlFetchApp.fetchAll(pending.map(function (s) {
      return { url: 'https://query2.finance.yahoo.com/v10/finance/quoteSummary/' + encodeURIComponent(s) + '.NS?modules=calendarEvents,price&crumb=' + encodeURIComponent(a.crumb), headers: { 'User-Agent': UA, 'Cookie': a.cookies }, muteHttpExceptions: true };
    }));
    rs.forEach(function (r, i) {
      var code = r.getResponseCode();
      if (code === 401 || code === 403) { bad.push(pending[i]); return; }
      var j = parseJson_(r), res = j && j.quoteSummary && j.quoteSummary.result && j.quoteSummary.result[0];
      if (!res) { out.push({ s: pending[i], d: [], err: code }); return; }
      var e = (res.calendarEvents && res.calendarEvents.earnings) || {}, ds = (e.earningsDate || []).map(function (x) { return Utilities.formatDate(new Date(x.raw * 1000), tz, 'yyyy-MM-dd'); });
      out.push({ s: pending[i], d: ds, est: !!e.isEarningsDateEstimate, name: (res.price && (res.price.longName || res.price.shortName)) || '' });
    });
    pending = bad;
  }
  pending.forEach(function (s) { out.push({ s: s, d: [], err: 401 }); });
  return JSON.stringify({ rows: out });
}

/* ---------- Joshi's Dashboard: batched live quotes (Yahoo chart feed, 15-min bars) ---------- */
function dashQuotes_(symbols) {
  var list = String(symbols || '').split(',').map(function (x) { return x.trim(); }).filter(function (x) { return /^[A-Za-z0-9\^=.\-&]+$/.test(x); }).slice(0, 60);
  if (!list.length) throw new Error('symbols required');
  /* per-symbol cache (55 s, shared by every tab/device): only symbols nobody fetched in the last minute cost a URL-fetch */
  var cache = CacheService.getScriptCache(), keys = list.map(function (s) { return 'dq:' + s; }), got = {};
  try { got = cache.getAll(keys); } catch (e) { got = {}; }
  var rowsBy = {}, miss = [];
  list.forEach(function (s, i) { var h = got['dq:' + s]; if (h) { try { rowsBy[s] = JSON.parse(h); return; } catch (e) {} } miss.push(s); });
  if (miss.length) {
    var rs = UrlFetchApp.fetchAll(miss.map(function (s) {
      return { url: 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(s) + '?range=1d&interval=15m&includePrePost=false', headers: { 'User-Agent': UA, 'Accept': '*/*' }, muteHttpExceptions: true };
    }));
    var put = {};
    rs.forEach(function (r, i) {
      var s = miss[i], j = parseJson_(r), x = j && j.chart && j.chart.result && j.chart.result[0];
      if (!x) { rowsBy[s] = { s: s, err: r.getResponseCode() }; return; }
      var m = x.meta || {}, q = (x.indicators && x.indicators.quote && x.indicators.quote[0]) || {}, c = (q.close || []).filter(function (v) { return v != null; }).slice(-40).map(function (v) { return Math.round(v * 10000) / 10000; });
      var row = { s: s, p: m.regularMarketPrice, pc: m.chartPreviousClose != null ? m.chartPreviousClose : m.previousClose, t: m.regularMarketTime, sp: c };
      rowsBy[s] = row; put['dq:' + s] = JSON.stringify(row);
    });
    try { cache.putAll(put, 55); } catch (e) {}
  }
  return JSON.stringify({ rows: list.map(function (s) { return rowsBy[s]; }), ts: new Date().toISOString(), cached: list.length - miss.length });
}

/* ---------- India 10Y G-Sec yield + Nifty PCR (best effort; the app shows n/a when a source refuses) ---------- */
function in10y_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('in10y'); if (hit) return hit;
  if (cache.get('in10y_fail')) throw new Error('India 10Y feed unavailable (recent failure)');
  try {
    var r = UrlFetchApp.fetch('https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=IN10Y&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1', { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': 'application/json' } });
    var j = parseJson_(r), q = j && j.FormattedQuoteResult && j.FormattedQuoteResult.FormattedQuote && j.FormattedQuoteResult.FormattedQuote[0];
    var num = function (v) { return v == null ? NaN : parseFloat(String(v).replace(/[%,]/g, '')); };
    var p = q ? num(q.last) : NaN, pc = q ? num(q.previous_day_closing) : NaN;
    if (isNaN(p)) throw new Error('bad response ' + r.getResponseCode());
    var out = JSON.stringify({ p: p, pc: isNaN(pc) ? null : pc, d: q.last_time || '', sp: [] });
    cache.put('in10y', out, 900); return out;
  } catch (e) { cache.put('in10y_fail', '1', 1800); throw new Error('India 10Y unavailable: ' + String(e).slice(0, 80)); }
}
function pcrUpstox_() {
  var r = UrlFetchApp.fetch('https://upstox.com/option-chain/nifty/', { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'Accept': 'text/html' }, muteHttpExceptions: true });
  var h = r.getContentText();
  if (r.getResponseCode() !== 200 || h.length < 20000) throw new Error('Upstox ' + r.getResponseCode());
  var rows = h.match(/<tr[\s\S]*?<\/tr>/g) || [], ce = 0, pe = 0, n = 0;
  rows.forEach(function (x) {
    var t = [], m, re = /<td[^>]*>([\s\S]*?)<\/td>/g;
    while ((m = re.exec(x))) t.push(m[1].replace(/<[^>]+>/g, '').replace(/,/g, '').trim());
    if (t.length >= 19) { var a = parseFloat(t[6]), b = parseFloat(t[12]); if (!isNaN(a) && !isNaN(b)) { ce += a; pe += b; n++; } }
  });
  if (n < 20 || !ce) throw new Error('Upstox table not found');
  var ts = (h.match(/Updated:\s*([^<]{5,40})/) || [])[1];
  var ex = (h.match(/>\s*(\d{1,2} [A-Z][a-z]{2})\s*</) || [])[1];
  return { pcr: pe / ce, ce: ce * 1e5, pe: pe * 1e5, expiry: ex, ts: ts && ts.trim(), src: 'Upstox (weekly expiry chain)', n: n };
}
function pcrNifty_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('pcr'); if (hit) return hit;
  if (cache.get('pcr_busy')) throw new Error('PCR request in progress');
  cache.put('pcr_busy', '1', 60);
  try {
    var out;
    try { out = JSON.stringify(pcrUpstox_()); }
    catch (e1) {
      if (cache.get('pcr_fail')) throw e1;
      var h = nseHeaders_('https://www.nseindia.com/option-chain');
      var r = UrlFetchApp.fetch('https://www.nseindia.com/api/option-chain-indices?symbol=NIFTY', { headers: h, muteHttpExceptions: true });
      var j = parseJson_(r), f = j && j.filtered;
      if (!f || !f.CE || !f.PE || !f.CE.totOI) { cache.put('pcr_fail', '1', 900); throw new Error('Upstox: ' + String(e1).slice(0, 50) + '; NSE ' + r.getResponseCode()); }
      out = JSON.stringify({ pcr: f.PE.totOI / f.CE.totOI, ce: f.CE.totOI, pe: f.PE.totOI, expiry: j.records && j.records.expiryDates && j.records.expiryDates[0], ts: j.records && j.records.timestamp, u: j.records && j.records.underlyingValue, src: 'NSE' });
    }
    cache.put('pcr', out, 120); return out;
  } finally { cache.remove('pcr_busy'); }
}

/* ---------- watchlists in Google Drive (needs Drive permission — approve once when redeploying) ---------- */
var WL_FILE = 'JC_Watchlists.json';
function wlFile_() { var it = DriveApp.getFilesByName(WL_FILE); return it.hasNext() ? it.next() : null; }
function wlLoad_() { var f = wlFile_(); return f ? f.getBlob().getDataAsString() : JSON.stringify({ empty: true }); }
function wlSave_(obj) {
  if (!obj || !Array.isArray(obj.lists)) throw new Error('bad watchlist payload');
  var clean = { updated: Number(obj.updated) || Date.now(), active: String(obj.active || ''), lists: obj.lists.slice(0, 50).map(function (l) {
    var seen = {}, syms = (l.syms || []).map(function (x) { var u = String(x).toUpperCase(), bo = /\.BO$/.test(u); u = u.replace(/\.(NS|BO)$/, '').replace(/[^A-Z0-9&\-]/g, ''); return u ? (bo ? u + '.BO' : u) : ''; }).filter(function (x) { if (!x || seen[x]) return false; seen[x] = 1; return true; }).sort();
    return { id: String(l.id), name: String(l.name || 'List').slice(0, 30), syms: syms.slice(0, 300) };
  }) };
  var txt = JSON.stringify(clean), f = wlFile_();
  if (f) { bkRun_('JC_Watchlists', f.getBlob().getDataAsString()); f.setContent(txt); } else DriveApp.createFile(WL_FILE, txt, MimeType.PLAIN_TEXT);
  return JSON.stringify({ ok: true, updated: clean.updated, bytes: txt.length });
}
function doPost(e) {
  var out;
  try { out = postRoute_(JSON.parse((e && e.postData && e.postData.contents) || '{}')); }
  catch (err) { out = JSON.stringify({ error: String(err) }); }
  return ContentService.createTextOutput(out).setMimeType(ContentService.MimeType.TEXT);
}

/* ===================== calls_engine.js (JCE) — generated, do not edit here ===================== */
/* ============================================================
   Joshi's Corner — CALLS ENGINE (JCE)
   One pure-JS file, no DOM, no network. It runs in three places with identical results:
     • the terminal (index.html)  • Node (tests / back-tests)  • Google Apps Script (8:30 AM call book, post-close reconciliation)
   Bars are {t (unix seconds), o, h, l, c, v}. Daily bars must END at the previous completed session.
   Nothing here "predicts" — it only issues a call when several independent parameters agree, and it replays the same rules on
   real 5-minute candles so every call carries its own track record.
   ============================================================ */
var JCE = (function () {
  'use strict';
  var isNum = function (v) { return typeof v === 'number' && isFinite(v); };
  var last = function (a) { return a[a.length - 1]; };
  var istDate = function (t) { return new Date((t + 19800) * 1000).toISOString().slice(0, 10); };
  var istMin = function (t) { return Math.floor(((t + 19800) % 86400) / 60); };

  /* ---------- indicators ---------- */
  function ema(a, n) { var o = new Array(a.length).fill(null), k = 2 / (n + 1), s = 0, c = 0, p = null; for (var i = 0; i < a.length; i++) { var v = a[i]; if (!isNum(v)) continue; if (p === null) { s += v; c++; if (c === n) { p = s / n; o[i] = p; } } else { p = v * k + p * (1 - k); o[i] = p; } } return o; }
  function wilder(a, n) { var o = new Array(a.length).fill(null), f = -1; for (var i = 0; i < a.length; i++) if (isNum(a[i])) { f = i; break; } if (f < 0 || a.length - f < n) return o; var s = 0; for (var j = f; j < f + n; j++) s += a[j]; o[f + n - 1] = s / n; for (var q = f + n; q < a.length; q++) o[q] = (o[q - 1] * (n - 1) + a[q]) / n; return o; }
  function rsi(c, n) { n = n || 14; var g = [null], l = [null]; for (var i = 1; i < c.length; i++) { var d = c[i] - c[i - 1]; g.push(d > 0 ? d : 0); l.push(d < 0 ? -d : 0); } var ag = wilder(g, n), al = wilder(l, n); return ag.map(function (x, i) { return x == null ? null : al[i] === 0 ? 100 : 100 - 100 / (1 + x / al[i]); }); }
  function trs(b) { return b.map(function (x, i) { return i === 0 ? x.h - x.l : Math.max(x.h - x.l, Math.abs(x.h - b[i - 1].c), Math.abs(x.l - b[i - 1].c)); }); }
  function atr(b, n) { return wilder(trs(b), n || 14); }
  function adx(b, n) {
    n = n || 14; var pd = [0], md = [0], tr = trs(b);
    for (var i = 1; i < b.length; i++) { var up = b[i].h - b[i - 1].h, dn = b[i - 1].l - b[i].l; pd.push(up > dn && up > 0 ? up : 0); md.push(dn > up && dn > 0 ? dn : 0); }
    var str = wilder(tr, n), sp = wilder(pd, n), sm = wilder(md, n), pdi = [], mdi = [], dx = [];
    for (var j = 0; j < b.length; j++) { if (str[j] == null || !str[j]) { pdi.push(null); mdi.push(null); dx.push(null); continue; } var a = 100 * sp[j] / str[j], m = 100 * sm[j] / str[j]; pdi.push(a); mdi.push(m); dx.push(a + m === 0 ? 0 : 100 * Math.abs(a - m) / (a + m)); }
    return { adx: wilder(dx, n), pdi: pdi, mdi: mdi };
  }
  function macdHist(c) { var ef = ema(c, 12), es = ema(c, 26), m = c.map(function (_, i) { return ef[i] != null && es[i] != null ? ef[i] - es[i] : null; }), sg = ema(m, 9); return m.map(function (v, i) { return v != null && sg[i] != null ? v - sg[i] : null; }); }
  function sma(a, n, k) { if (k + 1 < n) return null; var s = 0; for (var i = k - n + 1; i <= k; i++) s += a[i]; return s / n; }
  function pivots(h, l, c) { var P = (h + l + c) / 3, BC = (h + l) / 2, TC = 2 * P - BC, r = h - l; return { P: P, R1: 2 * P - l, R2: P + r, R3: h + 2 * (P - l), S1: 2 * P - h, S2: P - r, S3: l - 2 * (h - P), cprTop: Math.max(BC, TC), cprBot: Math.min(BC, TC), cprPct: Math.abs(TC - BC) / P * 100, H3: c + r * 1.1 / 4, H4: c + r * 1.1 / 2, L3: c - r * 1.1 / 4, L4: c - r * 1.1 / 2 }; }
  function dedupe(arr) { var o = []; arr.forEach(function (l) { if (!o.length || Math.abs(l.v - last(o).v) / l.v > 0.002) o.push(l); }); return o; }
  var below = function (L, x, gap, k) { return dedupe(L.filter(function (l) { return isNum(l.v) && l.v < x - gap; }).sort(function (a, b) { return b.v - a.v; })).slice(0, k); };
  var above = function (L, x, gap, k) { return dedupe(L.filter(function (l) { return isNum(l.v) && l.v > x + gap; }).sort(function (a, b) { return a.v - b.v; })).slice(0, k); };

  /* ---------- tunables ---------- */
  var CFG = {
    minScore: 6.0,        // |confluence score| needed for a day-trading call (max ≈ 12)
    gradeA: 7.5, gradeAA: 9.0,
    minAdx: 15,           // below this the stock is chopping — no call (unless score ≥ gradeAA)
    minAtrPct: 0.9, maxAtrPct: 6.5,
    minTurnover: 3e7,     // avg 20-day ₹ turnover (price × volume)
    minPrice: 50,
    vixHigh: 24,          // above this India VIX demands a stronger score
    slMin: 0.40, slMax: 0.75, t1MinAtr: 0.55, t2MinGap: 0.45,
    entryBuf: 0.03,       // trigger = prev high/low ± 3 % of ATR
    chaseMax: 0.25,       // skip if the confirming candle closes > 25 % ATR beyond the trigger
    gapSkip: 0.30,        // skip if the day opens > 30 % ATR beyond the trigger
    noEntryAfter: 14 * 60 + 30, firstEntryBar: 1, squareOff: 15 * 60 + 15,
    minRR1: 1.5,          // first target must pay at least 1.5× the risk (back-test: calls with R:R<1.5 had no edge after costs)
    costPct: 0.05         // brokerage + STT + slippage, % of price (round trip) charged against every triggered trade
  };

  /* ---------- market regime (Nifty trend + India VIX), keyed by the date of the last completed session ---------- */
  function mktSeries(nifty, vix) {
    var out = {}; if (!nifty || nifty.length < 60) return out;
    var c = nifty.map(function (b) { return b.c; }), e20 = ema(c, 20), e50 = ema(c, 50), r = rsi(c, 14), mh = macdHist(c);
    var vmap = {}, vc = (vix || []).map(function (b) { return b.c; }), vidx = {};
    (vix || []).forEach(function (b, i) { var d = istDate(b.t); vmap[d] = b.c; vidx[d] = i; });
    nifty.forEach(function (b, i) {
      if (e50[i] == null || r[i] == null) return; var d = istDate(b.t);
      var s = (c[i] > e20[i] ? 1 : -1) + (e20[i] > e50[i] ? 1 : -1) + (r[i] > 54 ? 1 : r[i] < 46 ? -1 : 0) + (mh[i] != null ? (mh[i] > 0 ? 0.5 : -0.5) : 0);
      var v = vmap[d], vi = vidx[d], vAvg = isNum(vi) && vi >= 20 ? sma(vc, 20, vi) : null;
      out[d] = { reg: s, bias: s >= 2 ? 'Bullish' : s <= -2 ? 'Bearish' : 'Neutral', rsi: r[i], vix: isNum(v) ? v : null, vixHigh: isNum(v) && v > CFG.vixHigh, vixRising: isNum(v) && isNum(vAvg) && v > vAvg * 1.12, chg: i ? (c[i] / c[i - 1] - 1) * 100 : 0 };
    });
    return out;
  }

  /* ---------- everything we know about a stock as of the close of bar k ---------- */
  function ctxAt(dd, k) {
    if (!dd._ind) {
      var c = dd.map(function (b) { return b.c; }), A = adx(dd, 14);
      dd._ind = { e20: ema(c, 20), e50: ema(c, 50), e200: ema(c, 200), rsi: rsi(c, 14), atr: atr(dd, 14), adx: A.adx, pdi: A.pdi, mdi: A.mdi, mh: macdHist(c) };
    }
    var I = dd._ind, b = dd[k], p = dd[k - 1] || b, rng = Math.max(1e-9, b.h - b.l);
    var vol20 = 0, n20 = 0; for (var i = Math.max(0, k - 20); i < k; i++) { vol20 += dd[i].v; n20++; } vol20 = n20 ? vol20 / n20 : 0;
    var hi20 = -Infinity, lo20 = Infinity; for (var j = Math.max(0, k - 19); j <= k; j++) { hi20 = Math.max(hi20, dd[j].h); lo20 = Math.min(lo20, dd[j].l); }
    return { i: k, date: b.date || istDate(b.t), o: b.o, h: b.h, l: b.l, c: b.c, pc: p.c, e20: I.e20[k], e50: I.e50[k], e200: I.e200[k], rsi: I.rsi[k], atr: I.atr[k], adx: I.adx[k], pdi: I.pdi[k], mdi: I.mdi[k], mh: I.mh[k], mhPrev: I.mh[k - 1],
      pos: (b.c - b.l) / rng, green: b.c > b.o, rv: vol20 ? b.v / vol20 : null, turnover: vol20 * b.c, hi20: hi20, lo20: lo20, piv: pivots(b.h, b.l, b.c), chgPct: p.c ? (b.c / p.c - 1) * 100 : 0 };
  }

  /* ---------- confluence score for a day-trading call ---------- */
  function scoreDay(x, m) {
    var pts = [], S = 0, add = function (label, v, txt) { pts.push({ label: label, v: v, txt: txt }); S += v; };
    var stack = (x.c > x.e20 ? 1 : -1) + (x.e20 > x.e50 ? 1 : -1) + (isNum(x.e200) ? (x.e50 > x.e200 ? 1 : -1) : 0);
    add('Trend', stack, stack >= 2 ? 'price > 20 > 50' + (isNum(x.e200) ? ' > 200 DMA' : ' DMA') : stack <= -2 ? 'price < 20 < 50' + (isNum(x.e200) ? ' < 200 DMA' : ' DMA') : 'mixed moving averages');
    var dirDI = x.pdi > x.mdi ? 1 : -1, aPts = x.adx >= 25 ? 2 * dirDI : x.adx >= 18 ? dirDI : 0;
    add('ADX ' + (isNum(x.adx) ? x.adx.toFixed(0) : '–'), aPts, x.adx >= 25 ? 'strong trend, ' + (dirDI > 0 ? '+DI' : '−DI') + ' leads' : x.adx >= 18 ? 'developing trend' : 'no trend (chop)');
    var rp = x.rsi >= 55 && x.rsi <= 72 ? 1 : x.rsi <= 45 && x.rsi >= 28 ? -1 : 0;
    add('RSI ' + (isNum(x.rsi) ? x.rsi.toFixed(0) : '–'), rp, rp > 0 ? 'bullish momentum, not stretched' : rp < 0 ? 'bearish momentum, not washed-out' : x.rsi > 72 ? 'overbought — no fresh longs' : x.rsi < 28 ? 'oversold — no fresh shorts' : 'neutral');
    var mp = isNum(x.mh) ? (x.mh > 0 ? (x.mh > (x.mhPrev || 0) ? 1 : 0.5) : (x.mh < (x.mhPrev || 0) ? -1 : -0.5)) : 0;
    add('MACD', mp, mp > 0 ? 'histogram positive' + (mp === 1 ? ' & rising' : '') : mp < 0 ? 'histogram negative' + (mp === -1 ? ' & falling' : '') : 'flat');
    var cp = x.pos > 0.7 && x.green ? 1 : x.pos < 0.3 && !x.green ? -1 : 0;
    add('Prev-day close', cp, cp > 0 ? 'closed in top 30 % of its range, green candle' : cp < 0 ? 'closed in bottom 30 % of its range, red candle' : 'mid-range close');
    var vp = isNum(x.rv) && x.rv >= 1.3 ? (x.green ? 1 : -1) : 0;
    add('Volume', vp, vp ? (x.rv.toFixed(1) + '× average volume on a ' + (x.green ? 'green' : 'red') + ' day') : 'volume normal');
    var cpr = x.c > x.piv.cprTop ? 1 : x.c < x.piv.cprBot ? -1 : 0;
    add('CPR', cpr, cpr > 0 ? 'closed above CPR' : cpr < 0 ? 'closed below CPR' : 'closed inside CPR');
    var nearHi = x.c >= x.hi20 * 0.99, nearLo = x.c <= x.lo20 * 1.01, px = nearHi ? 1 : nearLo ? -1 : 0;
    add('20-day range', px, nearHi ? 'at 20-day high (breakout fuel)' : nearLo ? 'at 20-day low (breakdown risk)' : 'inside the 20-day range');
    var mv = 0, mtxt = 'index data n/a';
    if (m) { mv = m.reg >= 3 ? 1.5 : m.reg >= 2 ? 1 : m.reg <= -3 ? -1.5 : m.reg <= -2 ? -1 : 0; mtxt = 'Nifty ' + m.bias.toLowerCase() + (isNum(m.vix) ? ' · VIX ' + m.vix.toFixed(1) : ''); }
    add('Market', mv, mtxt);
    return { S: S, pts: pts, narrowCpr: x.piv.cprPct < 0.4 };
  }

  /* ---------- YOUR RULES: rows of the "Rules" tab in the master sheet "JC Logic & Formula Reference" ----------
     Only rows with Status = Live and Use = Intraday are used here. Stage "Setup" is tested on the previous session's daily candle
     (before the open): Effect "Must" = no call unless true, "Points" = adds (Long) / subtracts (Short) points to the confluence score.
     Stage "Entry" is tested on the 5-minute candle that closes beyond the trigger: it must be true too, otherwise the call waits for a
     later candle. Side "Both" mirrors a Long rule for shorts (> becomes <, High becomes Low, RSI 60 becomes 40, MACD +x becomes −x).
     5-minute indicators use today's candles only (warm up from 09:15). Every call keeps the entry rules it was built with. */
  var RULES = [], RULES_BAD = [];
  var OPND = {
    Setup: ['Close', 'Open', 'High', 'Low', 'Prev Close', 'Volume', 'DMA (SMA)', 'EMA', 'RSI', 'ATR', 'ADX', 'MACD Hist', 'Avg Volume', 'N-Day High', 'N-Day Low', 'Number'],
    Entry: ['Price (5m Close)', '5m Open', '5m High', '5m Low', 'VWAP', 'Day Open', 'Day High', 'Day Low', 'Prev Day High', 'Prev Day Low', 'Prev Day Close', '5m EMA', '5m DMA (SMA)', '5m RSI', '5m Volume', '5m Avg Volume', 'Minutes Since Open', 'Daily DMA (SMA)', 'Daily EMA', 'Number']
  };
  var DEFN = { 'DMA (SMA)': 20, 'EMA': 20, 'RSI': 14, 'ATR': 14, 'ADX': 14, 'Avg Volume': 20, 'N-Day High': 20, 'N-Day Low': 20, '5m EMA': 20, '5m DMA (SMA)': 20, '5m RSI': 14, '5m Avg Volume': 10, 'Daily DMA (SMA)': 20, 'Daily EMA': 20 };
  var PRICE = { 'Close': 1, 'Open': 1, 'High': 1, 'Low': 1, 'Prev Close': 1, 'DMA (SMA)': 1, 'EMA': 1, 'N-Day High': 1, 'N-Day Low': 1, 'Price (5m Close)': 1, '5m Open': 1, '5m High': 1, '5m Low': 1, 'VWAP': 1, 'Day Open': 1, 'Day High': 1, 'Day Low': 1, 'Prev Day High': 1, 'Prev Day Low': 1, 'Prev Day Close': 1, '5m EMA': 1, '5m DMA (SMA)': 1, 'Daily DMA (SMA)': 1, 'Daily EMA': 1 };
  var SWAP = { 'High': 'Low', 'Low': 'High', 'N-Day High': 'N-Day Low', 'N-Day Low': 'N-Day High', '5m High': '5m Low', '5m Low': '5m High', 'Day High': 'Day Low', 'Day Low': 'Day High', 'Prev Day High': 'Prev Day Low', 'Prev Day Low': 'Prev Day High' };
  var OPS = { '>': 1, '<': 1, '>=': 1, '<=': 1, 'Crosses Above': 1, 'Crosses Below': 1 }, FLIP = { '>': '<', '<': '>', '>=': '<=', '<=': '>=', 'Crosses Above': 'Crosses Below', 'Crosses Below': 'Crosses Above' };
  function g(r, k) { var v = r[k]; return v == null ? '' : String(v).trim(); }
  function normRule(r) {
    var o = { id: g(r, 'Rule ID'), use: g(r, 'Use'), stage: g(r, 'Stage'), side: g(r, 'Side') || 'Both', L: g(r, 'Left'), Ln: parseInt(g(r, 'L Period'), 10) || null, op: g(r, 'Test'), R: g(r, 'Right'), Rn: parseInt(g(r, 'R Period'), 10) || null,
      val: g(r, 'Value / ×') === '' ? null : parseFloat(g(r, 'Value / ×').replace(/[,×x\s]/g, '')), eff: g(r, 'Effect') || 'Must', pts: parseFloat(g(r, 'Points')) || 1, status: g(r, 'Status') || 'Proposed' };
    var why = !o.id ? 'no Rule ID' : !OPND[o.stage] ? 'Stage must be Setup or Entry' : !/^(Long|Short|Both)$/.test(o.side) ? 'Side must be Long, Short or Both' : OPND[o.stage].indexOf(o.L) < 0 || o.L === 'Number' ? 'Left "' + o.L + '" is not a valid ' + o.stage + ' item' : !OPS[o.op] ? 'Test must be >, <, >=, <=, Crosses Above or Crosses Below' : OPND[o.stage].indexOf(o.R) < 0 ? 'Right "' + o.R + '" is not a valid ' + o.stage + ' item' : o.R === 'Number' && !isNum(o.val) ? 'Right is Number but Value is empty' : o.stage === 'Entry' && o.eff !== 'Must' ? 'Entry rules can only be Must' : !/^(Must|Points)$/.test(o.eff) ? 'Effect must be Must or Points' : '';
    if (why) return { bad: why, id: o.id || '?' };
    if (!o.Ln) o.Ln = DEFN[o.L] || null; if (!o.Rn) o.Rn = DEFN[o.R] || null; if (o.R !== 'Number' && !isNum(o.val)) o.val = 1;
    return o;
  }
  function mirror(o) {
    var m = Object.assign({}, o), lp = PRICE[o.L], rp = PRICE[o.R], osc = { 'RSI': 100, '5m RSI': 100, 'MACD Hist': 0 };
    if ((lp && o.R !== 'Number') || (rp && !lp)) { m.op = FLIP[o.op]; m.L = SWAP[o.L] || o.L; m.R = SWAP[o.R] || o.R; }
    else if (osc[o.L] != null && o.R === 'Number') { m.op = FLIP[o.op]; m.val = osc[o.L] ? 100 - o.val : -o.val; }
    else if (osc[o.L] != null && osc[o.R] != null) m.op = FLIP[o.op];
    return m;
  }
  function versions(o, dir) { if (o.side === 'Both') return [dir > 0 ? o : mirror(o)]; return (o.side === 'Long') === (dir > 0) ? [o] : []; }
  function setRules(rows, opts) {
    var all = (rows || []).map(normRule), ok = [], bad = [], st = (opts && opts.status) || 'Live';
    all.forEach(function (o) { if (o.bad) bad.push(o); else if (o.status === st && /^Intraday/i.test(o.use || 'Intraday')) ok.push(o); });
    RULES = ok; RULES_BAD = bad; return { live: ok.length, bad: bad };
  }
  function cmp(op, a, b, a1, b1) {
    if (!isNum(a) || !isNum(b)) return false;
    if (op === '>') return a > b; if (op === '<') return a < b; if (op === '>=') return a >= b; if (op === '<=') return a <= b;
    if (!isNum(a1) || !isNum(b1)) return false; return op === 'Crosses Above' ? a > b && a1 <= b1 : a < b && a1 >= b1;
  }
  function dser(dd, key, n) {
    var ck = key + '|' + n; dd._rc = dd._rc || {}; if (dd._rc[ck]) return dd._rc[ck];
    var c = dd.map(function (b) { return b.c; }), s;
    if (key === 'DMA (SMA)' || key === 'Daily DMA (SMA)') s = c.map(function (_, i) { return sma(c, n, i); });
    else if (key === 'EMA' || key === 'Daily EMA') s = ema(c, n); else if (key === 'RSI') s = rsi(c, n); else if (key === 'ATR') s = atr(dd, n); else if (key === 'ADX') s = adx(dd, n).adx; else if (key === 'MACD Hist') s = macdHist(c);
    else if (key === 'Avg Volume') s = dd.map(function (_, i) { if (i < n) return null; var t = 0; for (var j = i - n; j < i; j++) t += dd[j].v; return t / n; });
    else if (key === 'N-Day High' || key === 'N-Day Low') s = dd.map(function (_, i) { if (i + 1 < n) return null; var x = key === 'N-Day High' ? -Infinity : Infinity; for (var j = i - n + 1; j <= i; j++) x = key === 'N-Day High' ? Math.max(x, dd[j].h) : Math.min(x, dd[j].l); return x; });
    dd._rc[ck] = s; return s;
  }
  function dval(dd, key, n, j, val) {
    if (j < 0 || !dd[j]) return null; var b = dd[j];
    if (key === 'Number') return val; if (key === 'Close') return b.c; if (key === 'Open') return b.o; if (key === 'High') return b.h; if (key === 'Low') return b.l; if (key === 'Volume') return b.v; if (key === 'Prev Close') return dd[j - 1] ? dd[j - 1].c : null;
    var s = dser(dd, key, n); return s ? s[j] : null;
  }
  function setupTrue(dd, k, o) {
    var rv = function (j) { var v = dval(dd, o.R, o.Rn, j, o.val); return o.R === 'Number' ? v : isNum(v) ? v * o.val : null; };
    return cmp(o.op, dval(dd, o.L, o.Ln, k, null), rv(k), dval(dd, o.L, o.Ln, k - 1, null), rv(k - 1));
  }
  function resolveEntry(dd, k, o) {   /* daily items become fixed numbers so the call can be settled later from 5-min candles alone */
    var r = { id: o.id, op: o.op, L: o.L, Ln: o.Ln, R: o.R, Rn: o.Rn, val: o.val }, b = dd[k];
    var fix = function (key, n) { return key === 'Prev Day High' ? b.h : key === 'Prev Day Low' ? b.l : key === 'Prev Day Close' ? b.c : key === 'Daily DMA (SMA)' || key === 'Daily EMA' ? dval(dd, key, n, k, null) : undefined; };
    var lf = fix(o.L, o.Ln), rf = fix(o.R, o.Rn); if (lf !== undefined) { r.L = 'Fixed'; r.lv = lf; } if (rf !== undefined) { r.R = 'Fixed'; r.rv = rf; }
    return r;
  }
  function mser(B, key, n, cache) {
    var ck = key + '|' + n; if (cache[ck]) return cache[ck]; var c = B.map(function (b) { return b.c; }), s;
    if (key === '5m EMA') s = ema(c, n); else if (key === '5m DMA (SMA)') s = c.map(function (_, i) { return sma(c, n, i); }); else if (key === '5m RSI') s = rsi(c, n);
    else if (key === 'VWAP') { var pv = 0, vv = 0; s = B.map(function (b) { var tp = (b.h + b.l + b.c) / 3; pv += tp * (b.v || 0); vv += b.v || 0; return vv ? pv / vv : tp; }); }
    else if (key === 'Day High' || key === 'Day Low') { var x = null; s = B.map(function (b) { x = x == null ? (key === 'Day High' ? b.h : b.l) : key === 'Day High' ? Math.max(x, b.h) : Math.min(x, b.l); return x; }); }
    else if (key === '5m Avg Volume') s = B.map(function (_, i) { if (i < n) return null; var t = 0; for (var j = i - n; j < i; j++) t += B[j].v || 0; return t / n; });
    cache[ck] = s; return s;
  }
  function mval(B, key, n, i, val, fixed, cache) {
    if (i < 0 || !B[i]) return null; var b = B[i];
    if (key === 'Fixed') return fixed; if (key === 'Number') return val; if (key === 'Price (5m Close)') return b.c; if (key === '5m Open') return b.o; if (key === '5m High') return b.h; if (key === '5m Low') return b.l;
    if (key === '5m Volume') return b.v; if (key === 'Day Open') return B[0].o; if (key === 'Minutes Since Open') return istMin(b.t) - 555;
    var s = mser(B, key, n, cache); return s ? s[i] : null;
  }
  function entryOk(er, B, i, cache) {
    for (var q = 0; q < er.length; q++) {
      var o = er[q], rv = function (j) { var v = mval(B, o.R, o.Rn, j, o.val, o.rv, cache); return o.R === 'Number' || o.R === 'Fixed' ? v : isNum(v) ? v * o.val : null; };
      if (!cmp(o.op, mval(B, o.L, o.Ln, i, null, o.lv, cache), rv(i), mval(B, o.L, o.Ln, i - 1, null, o.lv, cache), rv(i - 1))) return false;
    }
    return true;
  }
  function applyRules(dd, k, sc) {   /* Points rules move the score; returns the Must rules that failed for each direction */
    var fail = { '1': [], '-1': [] };
    RULES.forEach(function (o) {
      if (o.stage !== 'Setup') return;
      [1, -1].forEach(function (dir) {
        versions(o, dir).forEach(function (v) {
          var t = setupTrue(dd, k, v);
          if (o.eff === 'Points') { if (t) { var p = dir * o.pts; sc.S += p; sc.pts.push({ label: 'Rule ' + o.id, v: p, txt: 'your rule: ' + v.L + ' ' + v.op + ' ' + (v.R === 'Number' ? v.val : v.R) }); } }
          else if (!t) fail[String(dir)].push(o.id);
        });
      });
    });
    return fail;
  }

  /* ---------- plan for one session from the previous session's data ---------- */
  function dayPlanFor(dd, k, mkt) {
    var x = ctxAt(dd, k), m = (mkt && mkt[x.date]) || null, a = x.atr;
    var out = { date: x.date, ref: { h: x.h, l: x.l, c: x.c }, atr: a, ctx: x, mkt: m, sides: [], bias: 'No trade', score: 0, grade: '', pts: [], reasons: [] };
    if (!isNum(a) || !isNum(x.e50)) { out.reasons.push('not enough history'); return out; }
    var sc = scoreDay(x, m), rf = RULES.length ? applyRules(dd, k, sc) : null; out.pts = sc.pts; out.score = sc.S; out.narrowCpr = sc.narrowCpr;
    var abs = Math.abs(sc.S), dir = sc.S > 0 ? 1 : -1, atrPct = a / x.c * 100, why = out.reasons;
    var need = CFG.minScore; if (m && m.vixHigh) need += 1.5; if (m && m.vixRising) need += 0.5; if (m && ((dir > 0 && m.reg <= -2) || (dir < 0 && m.reg >= 2))) need += 2; if (sc.narrowCpr) need -= 0.5;
    /* today's pre-open MOOD (global cues, crude, rupee, VIX, Nifty's last move): a call that fights it is held back; one that agrees needs a little less confluence */
    var md = m && isNum(m.mood) ? m.mood : null;
    if (md != null) { if ((dir > 0 && md <= 40) || (dir < 0 && md >= 60)) out.moodBlock = true; else if ((dir > 0 && md >= 60) || (dir < 0 && md <= 40)) need -= 0.5; else if (dir < 0 && md > 50) need += (md - 50) / 10; else if (dir > 0 && md < 50) need += (50 - md) / 10; }
    out.need = need;
    if (out.moodBlock) why.push("against today's market mood (" + (m.moodLabel || '') + ' ' + md + '/100)');
    if (abs < need) why.push('confluence ' + abs.toFixed(1) + ' < ' + need.toFixed(1) + ' needed');
    if (isNum(x.adx) && x.adx < CFG.minAdx && abs < CFG.gradeAA) why.push('ADX ' + x.adx.toFixed(0) + ' — chopping');
    if (atrPct < CFG.minAtrPct) why.push('range too small (ATR ' + atrPct.toFixed(1) + '%)'); if (atrPct > CFG.maxAtrPct) why.push('too volatile (ATR ' + atrPct.toFixed(1) + '%)');
    if (x.turnover < CFG.minTurnover) why.push('thin liquidity'); if (x.c < CFG.minPrice) why.push('price below ₹' + CFG.minPrice);
    if (dir > 0 && x.rsi > 78) why.push('RSI stretched'); if (dir < 0 && x.rsi < 22) why.push('RSI washed-out');
    if (rf && rf[String(dir)].length) why.push('your rule ' + rf[String(dir)].join(', ') + ' not met');
    if (why.length) { out.bias = 'No trade'; return out; }
    var lv = [], addL = function (v, l) { if (isNum(v)) lv.push({ v: v, label: l }); }, rp = x.piv;
    ['R3', 'R2', 'R1', 'P', 'S1', 'S2', 'S3'].forEach(function (q) { addL(rp[q], 'Pivot ' + q); }); addL(rp.cprTop, 'CPR top'); addL(rp.cprBot, 'CPR bottom'); addL(rp.H3, 'Camarilla H3'); addL(rp.H4, 'Camarilla H4'); addL(rp.L3, 'Camarilla L3'); addL(rp.L4, 'Camarilla L4'); addL(x.h, 'Prev high'); addL(x.l, 'Prev low'); addL(x.hi20, '20-day high'); addL(x.lo20, '20-day low');
    var entry = dir > 0 ? x.h + CFG.entryBuf * a : x.l - CFG.entryBuf * a;
    var near = (dir > 0 ? below(lv, entry, 0.2 * a, 1) : above(lv, entry, 0.2 * a, 1))[0];
    var risk = near ? Math.abs(entry - near.v) + 0.1 * a : 0.55 * a; risk = Math.min(CFG.slMax * a, Math.max(CFG.slMin * a, risk));
    var minGap = Math.max(CFG.t1MinAtr * a, 1.0 * risk), ups = dir > 0 ? above(lv, entry, minGap, 2) : below(lv, entry, minGap, 2);
    var t1 = ups[0] ? ups[0].v : entry + dir * Math.max(0.75 * a, 1.3 * risk);
    var t2 = ups[1] ? ups[1].v : t1 + dir * Math.max(0.6 * a, 1.0 * risk); if (dir * (t2 - t1) < CFG.t2MinGap * a) t2 = t1 + dir * 0.6 * a;
    var sd = { dir: dir, side: dir > 0 ? 'BUY' : 'SELL', entry: entry, sl: entry - dir * risk, t1: t1, t2: t2, risk: risk, rr1: Math.abs(t1 - entry) / risk, rr2: Math.abs(t2 - entry) / risk, t1Why: ups[0] ? ups[0].label : 'ATR projection', t2Why: ups[1] ? ups[1].label : 'ATR projection' };
    var er = []; RULES.forEach(function (o) { if (o.stage === 'Entry') versions(o, dir).forEach(function (v) { er.push(resolveEntry(dd, k, v)); }); }); if (er.length) sd.er = er;
    if (sd.rr1 < CFG.minRR1) { why.push('first target too close for the risk (R:R ' + sd.rr1.toFixed(2) + ' < ' + CFG.minRR1 + ')'); return out; }
    out.sides = [sd]; out.bias = dir > 0 ? 'Bullish' : 'Bearish'; out.grade = abs >= CFG.gradeAA ? 'A+' : abs >= CFG.gradeA ? 'A' : 'B';
    return out;
  }

  /* ---------- one call evaluated on 5-minute candles ----------
     Entry = a 5-min candle CLOSING beyond the trigger (wicks don't count), not before 09:20, not after 14:30, not if the day gaps/chases past it.
     Stop moves to cost after T1; half booked at T1, half at T2 / stop-at-cost / 15:15 square-off. Stop & target in one bar → stop first. */
  function evalDay(sd, bars, atrv, final) {
    var d = sd.dir, fill = null, fi = -1, cfg = CFG, i, b; var er = sd.er && sd.er.length ? sd.er : null, ec = {};
    for (i = 0; i < bars.length; i++) {
      b = bars[i]; var mn = istMin(b.t);
      if (i === 0) { var gapBy = d > 0 ? b.o - sd.entry : sd.entry - b.o; if (gapBy > cfg.gapSkip * atrv) return { state: 'SKIP', fill: null, R: 0, fi: 0 }; }
      if (i < cfg.firstEntryBar) continue;
      if (mn >= cfg.noEntryAfter) break;
      var beyond = d > 0 ? b.c >= sd.entry : b.c <= sd.entry;
      if (beyond && er && !entryOk(er, bars, i, ec)) continue;
      if (beyond) { var over = d > 0 ? b.c - sd.entry : sd.entry - b.c; if (over > cfg.chaseMax * atrv) return { state: 'SKIP', fill: null, R: 0, fi: i }; fill = b.c; fi = i; break; }
    }
    var lastB = last(bars);
    if (fi < 0) return { state: final || (lastB && istMin(lastB.t) >= cfg.noEntryAfter) ? 'NT' : 'WAIT', fill: null, R: 0, fi: -1, cmp: lastB ? lastB.c : null };
    var risk = Math.abs(fill - sd.sl) || atrv * 0.3, pr = function (px) { return d * (px - fill) / risk; }, costR = (cfg.costPct / 100 * fill) / risk;
    var t1hit = false, outcome = null, stop = sd.sl, exitPx = null, exitI = -1;
    for (i = fi + 1; i < bars.length; i++) {
      b = bars[i]; var slH = d > 0 ? b.l <= stop : b.h >= stop, t1H = d > 0 ? b.h >= sd.t1 : b.l <= sd.t1, t2H = d > 0 ? b.h >= sd.t2 : b.l <= sd.t2;
      if (!t1hit) { if (slH) { outcome = 'SL'; exitPx = stop; exitI = i; break; } if (t1H) { t1hit = true; stop = fill; if (t2H) { outcome = 'T2'; exitPx = sd.t2; exitI = i; break; } } }
      else { if (slH) { outcome = 'T1'; exitPx = stop; exitI = i; break; } if (t2H) { outcome = 'T2'; exitPx = sd.t2; exitI = i; break; } }
      if (istMin(b.t) >= cfg.squareOff) { outcome = 'EOD'; exitPx = b.c; exitI = i; break; }
    }
    var R, state;
    if (outcome === 'SL') { R = -1; state = 'SL'; }
    else if (outcome === 'T2') { R = (pr(sd.t1) + pr(sd.t2)) / 2; state = 'T2'; }
    else if (outcome === 'T1') { R = pr(sd.t1) / 2; state = 'T1'; }
    else if (outcome === 'EOD') { R = t1hit ? (pr(sd.t1) + pr(exitPx)) / 2 : pr(exitPx); state = t1hit ? 'T1' : R >= 0 ? 'EOD+' : 'EOD−'; }
    else { R = t1hit ? (pr(sd.t1) + pr(lastB.c)) / 2 : pr(lastB.c); state = final ? (t1hit ? 'T1' : R >= 0 ? 'EOD+' : 'EOD−') : 'LIVE'; if (final) exitPx = lastB.c; }
    var live = !final && !outcome; if (!live) R -= costR;
    return { state: state, fill: fill, fi: fi, R: R, t1hit: t1hit, live: live, pnlPct: d * (lastB.c - fill) / fill * 100, cmp: lastB.c, exitPx: exitPx, retPct: (R * risk / fill) * 100, riskPct: risk / fill * 100, exitT: exitI >= 0 ? bars[exitI].t : null };
  }

  /* ---------- replay: the same rules on past sessions ---------- */
  function sessionsOf(m5) { var s = {}; m5.forEach(function (x) { var d = istDate(x.t); (s[d] = s[d] || []).push(x); }); return s; }
  function replay(dd, m5, mkt, opts) {
    opts = opts || {}; var sess = sessionsOf(m5), dates = Object.keys(sess).sort(), res = [];
    var idxBefore = function (d) { var k = -1; for (var i = 0; i < dd.length; i++) { if (dd[i].date < d) k = i; else break; } return k; };
    dates.forEach(function (d) {
      if (sess[d].length < 25 || (opts.upTo && d >= opts.upTo)) return; var k = idxBefore(d); if (k < 60) return;
      var plan = dayPlanFor(dd, k, mkt), r = { date: d, plan: plan, sd: plan.sides[0] || null, ev: null };
      if (r.sd) r.ev = evalDay(r.sd, sess[d], plan.atr, true); res.push(r);
    });
    return res;
  }
  function summarize(rs) {
    var a = { sessions: rs.length, calls: 0, trig: 0, tgt: 0, sl: 0, eodP: 0, eodN: 0, nt: 0, skip: 0, netR: 0, netPct: 0, wins: 0, grossW: 0, grossL: 0 };
    rs.forEach(function (r) { if (!r.sd) return; a.calls++; var s = r.ev.state; if (s === 'NT') { a.nt++; return; } if (s === 'SKIP') { a.skip++; return; } a.trig++; a.netR += r.ev.R; a.netPct += r.ev.retPct; if (r.ev.R > 0) { a.wins++; a.grossW += r.ev.R; } else a.grossL += -r.ev.R; if (s === 'T1' || s === 'T2') a.tgt++; else if (s === 'SL') a.sl++; else if (s === 'EOD+') a.eodP++; else a.eodN++; });
    a.hit = a.trig ? a.tgt / a.trig : null; a.slRate = a.trig ? a.sl / a.trig : null; a.win = a.trig ? a.wins / a.trig : null; a.avgR = a.trig ? a.netR / a.trig : null; a.pf = a.grossL ? a.grossW / a.grossL : null; return a;
  }

  /* ---------- investment (positional) call — long-only, delivery ---------- */
  function investFor(dd, k, nifty, mkt) {
    var x = ctxAt(dd, k); if (k < 210 || !isNum(x.e200) || !isNum(x.atr)) return null;
    var I = dd._ind, e200Prev = I.e200[k - 20], why = [], pts = 0;
    if (!(x.c > x.e50 && x.e50 > x.e200 && isNum(e200Prev) && x.e200 > e200Prev)) return null;
    if (x.turnover < 1e8 || x.c < 100) return null;
    var ret63 = k >= 63 ? x.c / dd[k - 63].c - 1 : null, nret = null;
    if (nifty && nifty.length > 70) { var ni = -1; for (var q = nifty.length - 1; q >= 0; q--) { if (istDate(nifty[q].t) <= x.date) { ni = q; break; } } if (ni >= 63) nret = nifty[ni].c / nifty[ni - 63].c - 1; }
    var rs = isNum(ret63) && isNum(nret) ? ret63 - nret : null;
    pts += 2; why.push('Stage-2 uptrend: price > 50 DMA > rising 200 DMA');
    if (x.adx >= 18 && x.pdi > x.mdi) { pts += 1; why.push('ADX ' + x.adx.toFixed(0) + ' with +DI leading'); }
    if (isNum(rs) && rs > 0.02) { pts += 1; why.push('Outperforming Nifty by ' + (rs * 100).toFixed(0) + ' pts over 3 months'); } else if (isNum(rs) && rs < -0.03) return null;
    var hi55 = -Infinity; for (var j = Math.max(0, k - 54); j <= k; j++) hi55 = Math.max(hi55, dd[j].h);
    var dd20 = (x.hi20 - x.c) / x.hi20, setup = null, entry, mode;
    if (x.c <= x.e20 * 1.025 && x.c >= x.e50 * 0.985 && x.rsi >= 38 && x.rsi <= 58 && dd20 >= 0.03 && dd20 <= 0.14) { setup = 'Pullback to the 20/50 DMA support inside an uptrend (RSI ' + x.rsi.toFixed(0) + ')'; entry = x.c; mode = 'limit'; pts += 2; }
    else if (x.c >= hi55 * 0.99 && isNum(x.rv) && x.rv >= 1.2 && x.c <= x.e20 * 1.08) { setup = 'Breakout at the 55-day high on ' + x.rv.toFixed(1) + '× volume'; entry = hi55 * 1.003; mode = 'stop'; pts += 2; }
    if (!setup) return null; why.push(setup);
    if (isNum(x.rv) && x.rv >= 1.0 && x.green) pts += 0.5;
    var m = mkt && mkt[x.date]; if (m) { if (m.reg >= 1) { pts += 1; why.push('Nifty regime ' + m.bias.toLowerCase()); } else if (m.reg <= -2) { pts -= 1.5; why.push('Nifty regime weak (−)'); } }
    if (pts < 5.5) return null;
    var low10 = Math.min.apply(null, dd.slice(k - 9, k + 1).map(function (b) { return b.l; })), sl = Math.min(low10 - 0.1 * x.atr, x.e50 - 0.5 * x.atr), rp = (entry - sl) / entry * 100;
    if (rp > 9) { sl = entry * 0.91; rp = 9; } if (rp < 3.5) { sl = entry * 0.965; rp = 3.5; }
    var risk = entry - sl, t1 = entry + 2 * risk, t2 = entry + 3.5 * risk, sessions = Math.max(10, Math.ceil((t2 - entry) / (0.3 * x.atr)));
    var label = sessions <= 15 ? '2–3 weeks' : sessions <= 30 ? '1–1.5 months' : sessions <= 60 ? '2–3 months' : '3–6 months';
    return { type: 'INV', side: 'BUY', mode: mode, entry: entry, entryLo: entry * 0.99, entryHi: entry * 1.005, sl: sl, t1: t1, t2: t2, risk: risk, riskPct: rp, rr1: 2, rr2: 3.5, score: pts, grade: pts >= 7 ? 'A+' : pts >= 6 ? 'A' : 'B', tenureSessions: sessions, tenure: label, why: why, atr: x.atr, refDate: x.date, refClose: x.c };
  }
  /* daily bars after the issue date → state of a positional call. 'limit' = buy when price trades down to entry, 'stop' = buy when it trades up through it.
     Not filled within 5 sessions → NT. Stop-loss on any session low; half off at T1 (stop → cost), rest at T2; unresolved at the tenure date → EXPIRED at that close. */
  function evalInvest(call, daily, expiryIso) {
    var bars = daily.filter(function (b) { return istDate(b.t) > call.refDate; }), out = { state: 'WAIT', fill: null, exitPx: null, exitDate: null, R: 0, retPct: 0, daysHeld: 0, cmp: null };
    var fill = null, entryIdx = -1, t1hit = false, stop = call.sl, i, b, day, risk, pr, held;
    for (i = 0; i < bars.length; i++) {
      b = bars[i]; day = istDate(b.t); out.cmp = b.c;
      if (fill === null) {
        var trig = call.mode === 'stop' ? b.h >= call.entry : b.l <= call.entry;
        if (!trig) { if (i + 1 >= 5) { out.state = 'NT'; out.exitDate = day; } continue; }
        fill = call.mode === 'stop' ? Math.max(call.entry, b.o) : Math.min(call.entry, b.o); entryIdx = i; out.fill = fill; out.state = 'OPEN';
        risk = Math.max(fill - call.sl, fill * 0.02); pr = (function (f, r) { return function (px) { return (px - f) / r; }; })(fill, risk);
        if (b.l <= stop && b.c < fill) { out.state = 'SL'; out.exitPx = stop; out.exitDate = day; out.R = -1; out.retPct = (stop - fill) / fill * 100; out.daysHeld = 1; return out; }
        continue;
      }
      if (out.state === 'NT') return out;
      held = i - entryIdx + 1;
      var slH = b.l <= stop, t1H = b.h >= call.t1, t2H = b.h >= call.t2;
      var fin = function (state, px, R) { out.state = state; out.exitPx = px; out.exitDate = day; out.R = R; out.retPct = R * risk / fill * 100; out.daysHeld = held; return out; };
      if (!t1hit) { if (slH) { var sx = Math.min(stop, b.o); return fin('SL', sx, Math.max(-1.3, pr(sx))); } if (t1H) { t1hit = true; stop = fill; if (t2H) return fin('T2', call.t2, (pr(call.t1) + pr(call.t2)) / 2); } }
      else { if (slH) return fin('T1', stop, pr(call.t1) / 2); if (t2H) return fin('T2', call.t2, (pr(call.t1) + pr(call.t2)) / 2); }
      var Rm = t1hit ? (pr(call.t1) + pr(b.c)) / 2 : pr(b.c);
      if (expiryIso && day >= expiryIso) return fin('EXPIRED', b.c, Rm);
      out.state = t1hit ? 'T1·OPEN' : 'OPEN'; out.daysHeld = held; out.R = Rm; out.retPct = Rm * risk / fill * 100;
    }
    if (fill === null && out.state !== 'NT') out.state = bars.length >= 5 ? 'NT' : 'WAIT';
    if (fill !== null && out.state === 'OPEN' && out.cmp != null) { out.R = (t1hit ? (pr(call.t1) + pr(out.cmp)) / 2 : pr(out.cmp)); out.retPct = out.R * risk / fill * 100; }
    return out;
  }

  /* ---------- one compact row per stock for client dashboards (every scanned stock, trade or not) ---------- */
  function boardRow(plan) {
    var x = plan.ctx, S = plan.score || 0, abs = Math.abs(S), dir = S >= 0 ? 1 : -1, sd = plan.sides[0] || null, r2 = function (v) { return isNum(v) ? Math.round(v * 100) / 100 : null; };
    var conv = Math.max(0, Math.min(100, Math.round(abs / CFG.gradeAA * 100))); if (!sd) conv = Math.min(conv, 49);
    var why = plan.pts.filter(function (p) { return Math.sign(p.v) === dir; }).sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); }).slice(0, 5).map(function (p) { return p.label + ': ' + p.txt; });
    var pv = x.piv || {}, row = { c: r2(x.c), pc: r2(x.pc), S: Math.round(S * 10) / 10, need: Math.round((plan.need || CFG.minScore) * 10) / 10, b: sd ? sd.side : 'WAIT', lean: dir > 0 ? 'BUY' : 'SELL', g: plan.grade || '', conv: conv,
      atr: r2(x.atr), rsi: r2(x.rsi), adx: r2(x.adx), e20: r2(x.e20), e50: r2(x.e50), e200: r2(x.e200), ph: r2(x.h), pl: r2(x.l), hi20: r2(x.hi20), lo20: r2(x.lo20), rv: r2(x.rv),
      pv: { R2: r2(pv.R2), R1: r2(pv.R1), P: r2(pv.P), S1: r2(pv.S1), S2: r2(pv.S2) }, why: why };
    if (sd) row.p = { e: r2(sd.entry), sl: r2(sd.sl), t1: r2(sd.t1), t2: r2(sd.t2), rr: r2(sd.rr1), t1w: sd.t1Why, t2w: sd.t2Why }; else row.no = plan.reasons[0] || 'no edge';
    return row;
  }

  /* ---------- the call book for one morning ---------- */
  function buildBook(inputs) {
    // inputs: { dateIso, stocks: [{sym, ex, daily:[...]}], nifty:[...], vix:[...], maxDay, maxInv }
    var mkt = mktSeries(inputs.nifty, inputs.vix), today = inputs.dateIso, day = [], inv = [], skipped = [], board = {}, held = [];
    if (inputs.mood && isNum(inputs.mood.score)) { var mk0 = Object.keys(mkt).filter(function (d) { return d < today; }).sort(); if (mk0.length) { mkt[mk0[mk0.length - 1]].mood = inputs.mood.score; mkt[mk0[mk0.length - 1]].moodLabel = inputs.mood.label; } }
    inputs.stocks.forEach(function (s) {
      var dd = (s.daily || []).filter(function (b) { return istDate(b.t) < today; }).map(function (b) { return Object.assign({ date: istDate(b.t) }, b); });
      if (dd.length < 80) { skipped.push({ sym: s.sym, why: 'only ' + dd.length + ' sessions of history' }); return; }
      var k = dd.length - 1, plan = dayPlanFor(dd, k, mkt);
      if (isNum(plan.atr)) { try { board[s.sym] = boardRow(plan); } catch (e) { } }
      if (plan.sides.length) {
        var sd = plan.sides[0], m = plan.mkt;
        day.push({ type: 'DAY', sym: s.sym, ex: s.ex || 'NS', date: today, side: sd.side, entry: sd.entry, sl: sd.sl, t1: sd.t1, t2: sd.t2, rr1: sd.rr1, rr2: sd.rr2, t1Why: sd.t1Why, t2Why: sd.t2Why, risk: sd.risk, atr: plan.atr, score: Math.abs(plan.score), grade: plan.grade,
          why: plan.pts.filter(function (p) { return Math.sign(p.v) === sd.dir; }).sort(function (a, b) { return Math.abs(b.v) - Math.abs(a.v); }).slice(0, 6).map(function (p) { return p.label + ': ' + p.txt; }), cmp0: plan.ref.c, regime: m ? m.bias : null, er: sd.er || undefined });
      } else { skipped.push({ sym: s.sym, why: plan.reasons.join('; ') || 'no edge' }); if (plan.moodBlock && held.length < 40) held.push({ sym: s.sym, side: plan.score > 0 ? 'BUY' : 'SELL', score: Math.round(Math.abs(plan.score) * 10) / 10 }); }
      var iv = investFor(dd, k, inputs.nifty, mkt);
      if (iv) inv.push(Object.assign(iv, { sym: s.sym, ex: s.ex || 'NS', date: today }));
    });
    day.sort(function (a, b) { return b.score - a.score; }); inv.sort(function (a, b) { return b.score - a.score; });
    var keys = Object.keys(mkt).filter(function (d) { return d < today; }).sort(), m0 = keys.length ? mkt[keys[keys.length - 1]] : null;
    return { held: held, board: board, day: day.slice(0, inputs.maxDay || 12), inv: inv.slice(0, inputs.maxInv || 5), skipped: skipped, ctx: m0 ? { regime: m0.bias, reg: m0.reg, vix: m0.vix, vixHigh: m0.vixHigh, niftyRsi: m0.rsi, niftyChg: m0.chg, mood: inputs.mood ? inputs.mood.score : null, moodLabel: inputs.mood ? inputs.mood.label : null } : null };
  }

  return { setRules: setRules, rules: function () { return { live: RULES, bad: RULES_BAD }; }, normRule: normRule, OPND: OPND, CFG: CFG, isNum: isNum, istDate: istDate, istMin: istMin, ema: ema, rsi: rsi, atr: atr, adx: adx, macdHist: macdHist, pivots: pivots, ctxAt: ctxAt, scoreDay: scoreDay, mktSeries: mktSeries, dayPlanFor: dayPlanFor, evalDay: evalDay, sessionsOf: sessionsOf, replay: replay, summarize: summarize, investFor: investFor, evalInvest: evalInvest, buildBook: buildBook };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = JCE;

/* =====================================================================
   CALL BOOK (server side) — uses JCE from calls_engine.js (appended below by pipeline/build_gs.py)
   • callsBuild_      08:10–08:25 IST trigger: scans watchlists + Nifty 50, writes today's day-trading & investment calls to Drive (JC_Calls.json)
   • callsReconcile_  16:00–16:15 IST trigger: settles every day call on the real 5-minute candles and updates open investment calls on daily bars
   • callsLoad_ / callsSave_  the terminal reads the book and writes its live tracking back (record-level merge, final results are never overwritten)
   Run installCallsTriggers() ONCE from the editor (Run ▸ authorise) to create the two daily triggers.
   ===================================================================== */
var CALLS_FILE = 'JC_Calls.json';
var NIFTY50_ = 'RELIANCE TCS HDFCBANK ICICIBANK INFY BHARTIARTL ITC SBIN LT HINDUNILVR KOTAKBANK AXISBANK BAJFINANCE MARUTI SUNPHARMA HCLTECH ASIANPAINT NTPC ULTRACEMCO TITAN ONGC POWERGRID M&M BAJAJFINSV WIPRO ADANIENT ADANIPORTS COALINDIA JSWSTEEL TATASTEEL NESTLEIND TECHM GRASIM HINDALCO CIPLA DRREDDY EICHERMOT BPCL APOLLOHOSP BRITANNIA TATACONSUM SBILIFE HDFCLIFE INDUSINDBK HEROMOTOCO TRENT BAJAJ-AUTO SHRIRAMFIN ADANIPOWER JIOFIN ETERNAL'.split(' ');
var FINAL_ = { 'SL': 1, 'T1': 1, 'T2': 1, 'NT': 1, 'SKIP': 1, 'EOD+': 1, 'EOD−': 1, 'EXPIRED': 1 };

function istToday_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'); }
function istDow_() { return Number(Utilities.formatDate(new Date(), 'Asia/Kolkata', 'u')); } // 1=Mon … 7=Sun
function callsFile_() { var it = DriveApp.getFilesByName(CALLS_FILE); return it.hasNext() ? it.next() : null; }
function callsRead_() { var f = callsFile_(); if (!f) return { v: 1, updated: 0, days: {}, calls: [] }; try { var o = JSON.parse(f.getBlob().getDataAsString()); o.days = o.days || {}; o.calls = o.calls || []; return o; } catch (e) { return { v: 1, updated: 0, days: {}, calls: [] }; } }
function callsWrite_(o) { o.updated = Date.now(); var txt = JSON.stringify(o), f = callsFile_(); if (f) f.setContent(txt); else DriveApp.createFile(CALLS_FILE, txt, MimeType.PLAIN_TEXT); }
function callsLoad_() { return JSON.stringify(callsRead_()); }
function withLock_(fn) { var lock = LockService.getScriptLock(); lock.waitLock(25000); try { return fn(); } finally { lock.releaseLock(); } }
function mergeRec_(ex, rec) {
  if (FINAL_[ex.status] && !FINAL_[rec.status]) return ex;   // a settled call is never reopened
  for (var k in rec) ex[k] = rec[k]; return ex;
}
function callsSave_(data) {
  return withLock_(function () {
    var cur = callsRead_(), byId = {}; cur.calls.forEach(function (c, i) { byId[c.id] = i; });
    ((data && data.calls) || []).slice(0, 400).forEach(function (r) { if (!r || !r.id) return; if (byId[r.id] == null) { cur.calls.push(r); byId[r.id] = cur.calls.length - 1; } else cur.calls[byId[r.id]] = mergeRec_(cur.calls[byId[r.id]], r); });
    var d = (data && data.days) || {}; for (var k in d) if (!cur.days[k]) cur.days[k] = d[k];
    if (cur.calls.length > 4000) cur.calls = cur.calls.slice(-4000);
    callsWrite_(cur); return JSON.stringify({ ok: true, updated: cur.updated, n: cur.calls.length });
  });
}

/* ---- Yahoo chart → bars (batched, no crumb needed) ---- */
function chartUrl_(sym, range, interval) { return 'https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(sym) + '?range=' + range + '&interval=' + interval + '&includePrePost=false'; }
function parseBars_(txt) {
  try {
    var j = JSON.parse(txt), r = j.chart.result[0], ts = r.timestamp || [], q = r.indicators.quote[0], out = [];
    for (var i = 0; i < ts.length; i++) { var c = q.close[i]; if (c == null) continue; out.push({ t: ts[i], o: q.open[i] == null ? c : q.open[i], h: q.high[i] == null ? c : q.high[i], l: q.low[i] == null ? c : q.low[i], c: c, v: q.volume[i] || 0 }); }
    return out;
  } catch (e) { return null; }
}
function fetchBarsMany_(syms, range, interval) {
  var out = {}, CH = 20;
  for (var i = 0; i < syms.length; i += CH) {
    var part = syms.slice(i, i + CH), reqs = part.map(function (s) { return { url: chartUrl_(s, range, interval), muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': '*/*' } }; }), rs;
    try { rs = UrlFetchApp.fetchAll(reqs); } catch (e) { rs = []; }
    part.forEach(function (s, k) { var r = rs[k]; out[s] = r && r.getResponseCode() === 200 ? parseBars_(r.getContentText()) : null; });
  }
  return out;
}
function yfOf_(s) { return /\.BO$/.test(s) ? s : s.replace(/\.NS$/, '') + '.NS'; }
var UNI500_ = 'ABB ADANIENSOL ADANIENT ADANIGREEN ADANIPORTS ADANIPOWER AMBUJACEM APOLLOHOSP ASIANPAINT DMART AXISBANK BSE BAJAJ-AUTO BAJFINANCE BAJAJFINSV BAJAJHLDNG BANKBARODA BEL BPCL BHARTIARTL BOSCHLTD BRITANNIA CGPOWER CANBK CHOLAFIN CIPLA COALINDIA CUMMINSIND DLF DIVISLAB DRREDDY EICHERMOT ETERNAL GAIL GODREJCP GRASIM HCLTECH HDFCAMC HDFCBANK HDFCLIFE HINDALCO HAL HINDUNILVR HINDZINC POWERINDIA HYUNDAI ICICIBANK ITC IOC IRFC INFY INDIGO JSWSTEEL JINDALSTEL JIOFIN KOTAKBANK LTM LT M&M MARUTI MAXHEALTH MAZDOCK MUTHOOTFIN NTPC NESTLEIND ONGC PIDILITIND POLYCAB PFC POWERGRID PNB RELIANCE SBILIFE MOTHERSON SHRIRAMFIN ENRIN SIEMENS SOLARINDS SBIN SUNPHARMA TVSMOTOR TATACAP TCS TATACONSUM TMCV TMPV TATAPOWER TATASTEEL TECHM TITAN TORNTPHARM TRENT ULTRACEMCO UNIONBANK VBL VAML VEDL IDEA WIPRO ZYDUSLIFE 360ONE ACC ACMESOLAR AIAENG APLAPOLLO AUBANK AWL AADHARHFC AARTIIND AAVAS ABBOTINDIA ACE ACUTAAS ATGL ABCAPITAL ABREL ABSLAMC CPPLUS AEGISLOG AEGISVOPAK AETHER AFCONS AFFLE AJANTPHARM ALKEM ABDL ARE&M AMBER ANANDRATHI ANANTRAJ ANGELONE ANTHEM ANURAS APARINDS APOLLOTYRE APTUS ASAHIINDIA ASHOKLEY ASTERDM ASTRAL ATHERENERG ATUL AUROPHARMA AIIL AVANTIFEED AZAD BEML BLS BAGMANE BAJAJHFL BALKRISIND BALRAMCHIN BANDHANBNK BANKINDIA MAHABANK BATAINDIA BELRISE BERGEPAINT BHARATCOAL BDL BHARATFORG BHEL BHARTIHEXA GROWW BIOCON BSOFT BBOX BLUESTARCO FIRSTCRY BRIGADE BIRET CCL CESC CIEINDIA CRISIL CANFINHOME CANHLIFE CAPLIPOINT CGCL CARBORUNIV CARTRADE CASTROLIND CEATLTD CEMPRO CENTRALBK CDSL CMPDI CHAMBLFERT CHENNPETRO CHOICEIN CHOLAHLDNG CUB CLEANMAX CLEAN COCHINSHIP COFORGE COHANCE COLPAL CAMS CONCORDBIO CONCOR COROMANDEL CRAFTSMAN CREDITACC CROMPTON CUPID CYIENT DOMS DABUR DALBHARAT DATAPATTNS DEEPAKFERT DEEPAKNTR DELHIVERY DEVYANI DIXON LALPATHLAB EIDPARRY EMBASSY ELECON ELGIEQUIP EMAMILTD EMCURE EMMVEE ENDURANCE ENGINERSIN ESCORTS EXIDEIND NYKAA FEDERALBNK FACT FINCABLES FSL FIVESTAR FORCEMOT FORTIS FRACTAL GVT&D GMRAIRPORT GABRIEL GALLANTT GRSE GICRE GILLETTE GLAND GLAXO GLENMARK MEDANTA GPIL GODFRYPHLP GODREJIND GODREJPROP GRANULES GRAPHITE GRAVITA GESHIP FLUOROCHEM GMDCLTD HBLENGINE HDBFS HEGAM HFCL HAVELLS HEROMOTOCO HEXT HSCL HINDCOPPER HINDPETRO HOMEFIRST HONASA HONAUT HUDCO ICICIGI ICICIAMC ICICIPRULI IDBI IDFCFIRSTB IFCI IIFL INOXINDIA IRB IRCON ITCHOTELS ITI INDIACEM INDIAMART INDIANB IEX INDHOTEL IOB IRCTC IREDA IGL INDUSTOWER INDUSINDBK NAUKRI INOXWIND INTELLECT IGIL IKS IPCALAB JKCEMENT JBMA JKTYRE JMFINANCIL JSWCEMENT JSWENERGY JSWINFRA JAINREC JPPOWER J&KBANK JINDALSAW JSL JUBLFOOD JUBLINGREA JWL JYOTICNC KPRMILL KEI KPITTECH KSB KAJARIACER KPIL KALYANKJIL KARURVYSYA KAYNES KEC KFINTECH KIRLOSBROS KIRLOSENG KIMS LTF LTTS LGEINDIA LICHSGFIN LTFOODS LAURUSLABS LEMONTREE LENSKART LICI LINDEINDIA LLOYDSME LODHA LUPIN MMTC MRF MTARTECH MGL M&MFIN MANAPPURAM MRPL MANKIND MARICO MFSL MEESHO MINDACORP MSUMI MOTILALOFS MPHASIS MCX NATCOPHARM NBCC NCC NHPC NLCINDIA NMDC NSLNISP NTPCGREEN NH NATIONALUM NAVA NAVINFLUOR NETWEB NEULANDLAB NAM-INDIA NUVAMA NUVOCO OBEROIRLTY OIL OLAELEC OLECTRA PAYTM ONESOURCE OFSS POLICYBZR PCBL PGEL PIIND PNBHOUSING PTCIL PVRINOX PAGEIND PARADEEP PATANJALI PERSISTENT PETRONET PHOENIXLTD PWL PINELABS PIRAMALFIN PPLPHARMA POLYMED POONAWALLA PREMIERENE PRESTIGE PFOCUS PRIVISCL RRKABEL RBLBANK RECLTD RHIM RITES RADICO RVNL RAILTEL RAINBOW RKFORGE REDINGTON RPOWER RUBICON SBICARD SJVN SHRIPISTON SRF SAGILITY SAILIFE SAMMAANCAP SANSERA SARDAEN SCHAEFFLER SCHNEIDER SCI SHREECEM SHYAMMETL SIGNATURE SOBHA SONACOMS STARHEALTH SAIL STLTECH SUMICHEM SUNTV SUNDARMFIN SUPREMEIND SUZLON SWANCORP SWIGGY SYNGENE SYRMA TBOTEK TDPOWERSYS TATACHEM TATACOMM TATAELXSI TATAINVEST TATATECH TTML TECHNOE TEGA TEJASNET TENNIND THANGAMAYL NIACL RAMCOCEM THERMAX TIMKEN TITAGARH TORNTPOWER TARIL TRIDENT TRITURBINE TIINDIA UCOBANK UNOMINDA UPL UTIAMC UBL UNITDSPR URBANCO USHAMART VTL VISL VOGL VEDPOWER VIJAYA VMM VOLTAS WAAREEENER WELCORP WELSPUNLIV WHIRLPOOL WOCKPHARMA YESBANK ZFCVINDIA ZEEL ZENTEC ZENSARTECH ZYDUSWELL ECLERX';
function universe_() {
  var seen = {}, list = [];
  var add = function (s) { s = String(s).toUpperCase(); if (s && !seen[s]) { seen[s] = 1; list.push(s); } };
  try { var wl = JSON.parse(wlLoad_()); (wl.lists || []).forEach(function (l) { (l.syms || []).forEach(add); }); } catch (e) {}
  NIFTY50_.forEach(add);
  UNI500_.split(' ').forEach(add);
  return list;
}
function addDays_(iso, n) { var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/* ---- 08:xx IST: build today's call book ---- */
function callsBuild_(force) {
  var today = istToday_(), dow = istDow_();
  if (dow >= 6 && !force) return JSON.stringify({ ok: true, skipped: 'weekend' });
  return withLock_(function () {
    var cur = callsRead_(); if (cur.days[today] && !force) return JSON.stringify({ ok: true, skipped: 'already built', day: cur.days[today] });
    var uni = universe_(), yf = uni.map(yfOf_), data = fetchBarsMany_(yf.concat(['^NSEI', '^INDIAVIX']), '2y', '1d');
    var stocks = [], missing = [];
    uni.forEach(function (s, i) { var d = data[yf[i]]; if (d && d.length) stocks.push({ sym: s.replace(/\.BO$/, ''), ex: /\.BO$/.test(s) ? 'BO' : 'NS', daily: d }); else missing.push(s); });
    JCE.setRules(rulesLive_());   /* your Live rows of the Rules tab */
    var book = JCE.buildBook({ dateIso: today, stocks: stocks, nifty: data['^NSEI'] || [], vix: data['^INDIAVIX'] || [], maxDay: 10, maxInv: 5 });
    var now = new Date().toISOString(), open = {};
    cur.calls.forEach(function (c) { if (c.type === 'INV' && !FINAL_[c.status]) open[c.sym + '.' + (c.ex || 'NS')] = 1; });
    var recs = [];
    book.day.forEach(function (c) { c.id = 'D-' + today + '-' + c.sym + (c.ex === 'BO' ? '.BO' : ''); c.status = 'WAIT'; c.createdAt = now; c.lockedAt = now; c.src = 'server'; recs.push(c); });
    book.inv.forEach(function (c) { if (open[c.sym + '.' + (c.ex || 'NS')]) return; c.id = 'I-' + today + '-' + c.sym + (c.ex === 'BO' ? '.BO' : ''); c.status = 'WAIT'; c.createdAt = now; c.lockedAt = now; c.src = 'server'; c.expires = addDays_(c.refDate, Math.ceil(c.tenureSessions * 7 / 5) + 2); recs.push(c); });
    var have = {}; cur.calls.forEach(function (c) { have[c.id] = 1; }); recs.forEach(function (r) { if (!have[r.id]) cur.calls.push(r); });
    cur.days[today] = { generatedAt: now, source: 'server', scanned: stocks.length, missing: missing.length, dayCalls: book.day.length, invCalls: book.inv.length, noTrade: book.skipped.length, ctx: book.ctx };
    callsWrite_(cur);
    return JSON.stringify({ ok: true, day: cur.days[today], calls: recs.length });
  });
}

/* ---- 16:xx IST: settle the day ---- */
function callsReconcile_() {
  var today = istToday_();
  return withLock_(function () {
    var cur = callsRead_(), dayOpen = cur.calls.filter(function (c) { return c.type === 'DAY' && c.date === today && !FINAL_[c.status]; }), inv = cur.calls.filter(function (c) { return c.type === 'INV' && !FINAL_[c.status]; });
    var syms5 = {}, symsD = {}; dayOpen.forEach(function (c) { syms5[(c.ex === 'BO' ? c.sym + '.BO' : c.sym + '.NS')] = 1; }); inv.forEach(function (c) { symsD[(c.ex === 'BO' ? c.sym + '.BO' : c.sym + '.NS')] = 1; });
    var b5 = fetchBarsMany_(Object.keys(syms5), '5d', '5m'), bd = fetchBarsMany_(Object.keys(symsD), '1y', '1d'), n1 = 0, n2 = 0, now = new Date().toISOString();
    dayOpen.forEach(function (c) {
      var bars = (b5[(c.ex === 'BO' ? c.sym + '.BO' : c.sym + '.NS')] || []).filter(function (b) { return JCE.istDate(b.t) === today; }); if (bars.length < 20) return;
      var sd = { dir: c.side === 'BUY' ? 1 : -1, entry: c.entry, sl: c.sl, t1: c.t1, t2: c.t2, er: c.er }, ev = JCE.evalDay(sd, bars, c.atr, true);
      c.status = ev.state; c.fill = ev.fill; c.exitPx = ev.exitPx; c.R = ev.R; c.retPct = ev.retPct; c.daysHeld = 0; c.exitDate = today; c.settledAt = now; c.settledBy = 'server'; n1++;
    });
    inv.forEach(function (c) {
      var d = bd[(c.ex === 'BO' ? c.sym + '.BO' : c.sym + '.NS')]; if (!d) return;
      var ev = JCE.evalInvest(c, d, c.expires); c.status = ev.state; c.fill = ev.fill; c.exitPx = ev.exitPx; c.exitDate = ev.exitDate; c.R = ev.R; c.retPct = ev.retPct; c.daysHeld = ev.daysHeld; c.cmp = ev.cmp; c.checkedAt = now; n2++;
    });
    if (n1 || n2) callsWrite_(cur);
    return JSON.stringify({ ok: true, day: n1, invest: n2 });
  });
}

/* ---- triggers ---- */
function callsBuildTrigger() { callsBuild_(false); }
function callsReconcileTrigger() { if (istDow_() <= 5) callsReconcile_(); }
function installCallsTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); if (h === 'callsBuildTrigger' || h === 'callsReconcileTrigger') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('callsBuildTrigger').timeBased().atHour(8).nearMinute(10).everyDays(1).inTimezone('Asia/Kolkata').create();
  ScriptApp.newTrigger('callsReconcileTrigger').timeBased().atHour(16).nearMinute(5).everyDays(1).inTimezone('Asia/Kolkata').create();
  return 'Triggers installed: call book ≈ 08:10–08:25 IST, reconciliation ≈ 16:05–16:20 IST (weekdays).';
}


/* ===================== Telegram auto-poster =====================
   Every 5 minutes, looks at the GitHub Pages report indexes and posts each newly published report (today's date, status ok)
   to your Telegram channel. Runs on Google's servers - needs no Claude session, no subscription.
   ONE-TIME SETUP (you do this, so the bot token never passes through chat):
     1. In Telegram, talk to @BotFather -> /newbot -> copy the token. Add the bot as an ADMINISTRATOR of your channel.
     2. Apps Script editor -> Project Settings (gear) -> Script properties -> add:
          TG_TOKEN = <bot token>      TG_CHAT = @yourchannelname   (or the numeric id like -100123456789)
     3. Run installTelegramTrigger() once (authorise when asked). Run tgTest() to send a test line.            */
var TG_SITE = 'https://ssjs1mu.github.io/jc-stock-analyst/';
var TG_MORNING = { 'morning-pulse': 525 }; // fixed post time (minutes after midnight IST) on trading days: 08:45 - never earlier
// REMOVED 2026-12-08 (not in the booklets): premarket-news, morning-brief, morning-detailed, evening-market-wrap, evening-news-wrap, circuit-watch
var TG_IDS = ['morning-pulse', 'evening-breeze', 'sector-digest'];
var TG_ALBUM = {}; // posted as one photo album (all pages) + the PDF; latest edition, once, as soon as it is published
// Booklet reports are NOT posted page by page: one thumbnail (og.jpg) + the link to the flip-book booklet. id -> site folder.
var TG_BOOKLET = { 'morning-pulse': ['morning', '\uD83C\uDF05 Morning Sunrise'], 'evening-breeze': ['evening', '\uD83C\uDF07 Evening Breeze'], 'sector-digest': ['digest', '\uD83E\uDDED Sector Digest'] };
function tgProps_() { var p = PropertiesService.getScriptProperties(); var t = p.getProperty('TG_TOKEN'), c = p.getProperty('TG_CHAT'); if (!t || !c) throw new Error('Set TG_TOKEN and TG_CHAT in Script properties first'); return { p: p, t: t, c: c }; }
function tgTest() { var s = tgProps_(); var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMessage', { method: 'post', payload: { chat_id: s.c, text: "Joshi's Corner report feed connected." }, muteHttpExceptions: true }); Logger.log(r.getContentText()); return r.getContentText(); }
function installTelegramTrigger() {
  // also removes any trigger that calls THIS function: one was set by mistake and kept deleting the 5-minute poster before it could run
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); if (h === 'tgPostReports' || h === 'installTelegramTrigger') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tgPostReports').timeBased().everyMinutes(5).create();
}
/* NSE equity trading holidays 2026 (exchange circular; cross-checked on two sources). A holiday is treated exactly like a non-trading day: no 5-minute signals, no morning sequence, no client daily post - news only, every 30 minutes. KEEP IN SYNC with NSE_HOLIDAYS in pipeline/auto_reports.py. ADD NEXT YEAR'S LIST EACH DECEMBER. Weekend entries (15-Feb, 21-Mar, 15-Aug) need no entry: weekends are already non-trading. Muhurat session (Sun 08-Nov-2026, timings TBA) is NOT treated as trading. */
var TG_HOLIDAYS = {
  '2026-01-15': 1, '2026-01-26': 1, '2026-03-03': 1, '2026-03-26': 1, '2026-03-31': 1, '2026-04-03': 1, '2026-04-14': 1, '2026-05-01': 1,
  '2026-05-28': 1, '2026-06-26': 1, '2026-09-14': 1, '2026-10-02': 1, '2026-10-20': 1, '2026-11-10': 1, '2026-11-24': 1, '2026-12-25': 1
};
function tgTradingDay_(ymd, dow) { return dow >= 1 && dow <= 5 && !TG_HOLIDAYS[ymd]; }
// Watchdog: GitHub's own cron is often hours late. If GH_TOKEN (fine-grained token, repo ssjs1mu/jc-stock-analyst, Actions: read & write only)
// is set in Script properties, this asks GitHub to build any report that is due but not yet published today. No token = does nothing.
var GH_DUE = [['morning-pulse', 505, 900], ['evening-breeze', 975, 1380]];
function ghWatchdog_() {
  try {
    var p = PropertiesService.getScriptProperties(), tok = p.getProperty('GH_TOKEN'); if (!tok) return;
    var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'), ist = new Date(Date.now() + 19800000), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (!tgTradingDay_(today, ist.getUTCDay())) return;
    var last = parseInt(p.getProperty('GH_LAST') || '0', 10); if (Date.now() - last < 12 * 60000) return; // at most one nudge per 12 minutes
    var due = [];
    GH_DUE.forEach(function (d) {
      if (mins < d[1] || mins > d[2]) return;
      var r = UrlFetchApp.fetch(TG_SITE + 'reports/' + d[0] + '/index.json?t=' + Date.now(), { muteHttpExceptions: true }); if (r.getResponseCode() !== 200) return;
      var runs = (JSON.parse(r.getContentText()).runs || []);
      if (!runs.some(function (x) { return x.date === today && (x.status === 'ok' || x.status === 'holiday'); })) due.push(d[0]);
    });
    if (!due.length) return;
    p.setProperty('GH_LAST', String(Date.now()));
    var res = UrlFetchApp.fetch('https://api.github.com/repos/ssjs1mu/jc-stock-analyst/actions/workflows/auto-reports.yml/dispatches', { method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' }, payload: JSON.stringify({ ref: 'main', inputs: { ids: due.join(' '), force: 'false' } }), muteHttpExceptions: true });
    Logger.log('watchdog ' + due.join(',') + ' -> ' + res.getResponseCode());
  } catch (e) { Logger.log('watchdog ' + e); }
}
function tgPostReports() {
  ghWatchdog_();
  try { apRemind_(); } catch (e) { }   // AP compliance due reminder to the owner (Compliance.server.gs)
  var pp = PropertiesService.getScriptProperties(); if (!pp.getProperty('TG_TOKEN') || !pp.getProperty('TG_CHAT')) return 0; // not configured yet - stay quiet
  var s = tgProps_(), sent = {}; try { sent = JSON.parse(s.p.getProperty('TG_SENT') || '{}'); } catch (e) { }
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'), n = 0;
  var ist0 = new Date(Date.now() + 19800000), dow0 = ist0.getUTCDay(), min0 = ist0.getUTCHours() * 60 + ist0.getUTCMinutes(), tradingDay = tgTradingDay_(today, dow0);
  var dayP = {}; try { dayP = JSON.parse(s.p.getProperty('TG_DAY') || '{}'); } catch (e) { } if (dayP.d !== today) { dayP = { d: today, ids: {} }; Object.keys(sent).forEach(function (k) { if (String(sent[k]).slice(0, 10) === today) dayP.ids[k] = 1; }); } // each report is posted ONCE per day, later rebuilds are never re-posted
  /* reports only exist on trading days, between 07:30 and 23:59 IST: outside that the 5-minute poll skips the GitHub index fetches (saves ~1,500 URL-fetches a day) */
  var lookReports = tradingDay && min0 >= 450;
  TG_IDS.forEach(function (id) {
    try {
      if (TG_ALBUM[id]) { if (min0 >= 450) tgAlbum_(s, id, sent); return; }
      if (!lookReports) return; if (dayP.ids[id]) return; if (TG_MORNING[id] && tradingDay && min0 < TG_MORNING[id]) return; // fixed post time
      var r = UrlFetchApp.fetch(TG_SITE + 'reports/' + id + '/index.json?t=' + Date.now(), { muteHttpExceptions: true });
      if (r.getResponseCode() !== 200) return;
      var runs = (JSON.parse(r.getContentText()).runs || []).filter(function (x) { return x.date === today && x.status === 'ok' && x.files && x.files.length; });
      if (!runs.length) return;
      runs.sort(function (a, b) { return a.generated_at < b.generated_at ? 1 : -1; });
      var run = runs[0]; if (sent[id] && sent[id] >= run.generated_at) return;
      if (TG_BOOKLET[id]) { // booklet: one thumbnail + link, never the individual pages
        var bk = TG_BOOKLET[id], url = TG_SITE + bk[0] + '/' + run.date + '/', tcap = (bk[1] + ' - ' + run.date + (run.caption ? '\n' + run.caption : '') + '\n\nOpen the booklet: ' + url).slice(0, 1000);
        var th = UrlFetchApp.fetch(url + 'og.jpg?t=' + Date.now(), { muteHttpExceptions: true }), bres;
        var clip = run.files.filter(function (x) { return x.type === 'mp4'; })[0];   // living-photo mood clip: posted as a looping animation with the caption + link
        if (clip) { bres = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendAnimation', { method: 'post', payload: { chat_id: s.c, caption: tcap, animation: TG_SITE + clip.path }, muteHttpExceptions: true }); if (bres.getResponseCode() !== 200) { Logger.log(id + ' clip ' + bres.getContentText()); bres = null; } }
        if (bres) { }
        else if (th.getResponseCode() === 200) bres = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendPhoto', { method: 'post', payload: { chat_id: s.c, caption: tcap, photo: th.getBlob().setName('booklet.jpg') }, muteHttpExceptions: true });
        else bres = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMessage', { method: 'post', payload: { chat_id: s.c, text: tcap }, muteHttpExceptions: true });
        if (bres.getResponseCode() === 200) { sent[id] = run.generated_at; dayP.ids[id] = 1; n++; } else Logger.log(id + ' ' + bres.getContentText());
        return;
      }
      var pngs = run.files.filter(function (x) { return x.type === 'png'; }), mob = pngs.filter(function (x) { return /Mobile/.test(x.name); }).sort(function (a, b) { return a.name < b.name ? -1 : 1; }), ok = true; // phones: portrait pages first
      var send = mob.length ? mob : [pngs[0] || run.files[0]], cap = (run.caption || send[0].name).slice(0, 900);
      send.forEach(function (f, i) {
        var blob = UrlFetchApp.fetch(TG_SITE + f.path, { muteHttpExceptions: true }).getBlob().setName(f.name), isP = f.type === 'png', pl = { chat_id: s.c }; if (i === 0) pl.caption = cap; pl[isP ? 'photo' : 'document'] = blob;
        var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/' + (isP ? 'sendPhoto' : 'sendDocument'), { method: 'post', payload: pl, muteHttpExceptions: true });
        if (res.getResponseCode() !== 200) { ok = false; Logger.log(id + ' ' + res.getContentText()); }
      });
      if (ok) { sent[id] = run.generated_at; dayP.ids[id] = 1; n++; }
    } catch (e) { Logger.log(id + ' ' + e); }
  });
  s.p.setProperty('TG_SENT', JSON.stringify(sent)); s.p.setProperty('TG_DAY', JSON.stringify(dayP));
  try { tgLinkGate_(s, min0, today); } catch (e) { Logger.log('autolink ' + e); }
  try { tgLive_(s); } catch (e) { Logger.log('live ' + e); }
  return n;
}

/* album reports (Sector Digest): the newest published edition (session date within the last 4 days), posted once - pages as one album, then the PDF */
function tgAlbum_(s, id, sent) {
  var r = UrlFetchApp.fetch(TG_SITE + 'reports/' + id + '/index.json?t=' + Date.now(), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return;
  var runs = (JSON.parse(r.getContentText()).runs || []).filter(function (x) { return x.status === 'ok' && x.files && x.files.length; });
  if (!runs.length) return;
  runs.sort(function (a, b) { return a.generated_at < b.generated_at ? 1 : -1; });
  var run = runs[0];
  if (sent[id] && sent[id] >= run.generated_at) return;
  if ((Date.now() - new Date(run.date + 'T00:00:00+05:30').getTime()) > 4 * 86400000) return;      // never post a stale edition
  var pg = function (n) { var m = /_(\d+)\.png$/.exec(n); return m ? +m[1] : 0; };
  var pages = run.files.filter(function (x) { return x.type === 'png' && /_Mobile_/.test(x.name); }).sort(function (a, b) { return pg(a.name) - pg(b.name); }).slice(0, 10);
  var pdf = run.files.filter(function (x) { return x.type === 'pdf'; })[0];
  var cap = (TG_ALBUM[id] + ' - ' + run.date + (run.caption ? '\n' + run.caption : '') + '\n\nAll reports: ' + TG_SITE).slice(0, 1000);
  var media = pages.map(function (f, i) { var o = { type: 'photo', media: TG_SITE + f.path + '?v=' + encodeURIComponent(run.generated_at) }; if (i === 0) o.caption = cap; return o; });
  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMediaGroup', { method: 'post', payload: { chat_id: s.c, media: JSON.stringify(media) }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) { Logger.log(id + ' album ' + res.getContentText()); return; }
  if (pdf) UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendDocument', { method: 'post', payload: { chat_id: s.c, document: TG_SITE + pdf.path, caption: TG_ALBUM[id] + ' - ' + run.date + ' (PDF)' }, muteHttpExceptions: true });
  sent[id] = run.generated_at;
}

/* ---------- live news + live stock signals (same 5-minute trigger) ---------- */
function tgSend_(s, html) { var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMessage', { method: 'post', payload: { chat_id: s.c, text: html, parse_mode: 'HTML', disable_web_page_preview: 'true' }, muteHttpExceptions: true }); if (r.getResponseCode() !== 200) Logger.log('send ' + r.getContentText()); return r.getResponseCode() === 200; }
function tgEsc_(x) { return String(x == null ? '' : x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function tgNum_(v, d) { return Number(v).toLocaleString('en-IN', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
function tgLive_(s) {
  var ist = new Date(Date.now() + 19800000), dow = ist.getUTCDay(), m = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  var today = ist.toISOString().slice(0, 10), hhmm = ist.toISOString().slice(11, 16), wk = tgTradingDay_(today, dow); // false on weekends AND NSE holidays
  var trading = wk && m >= 555 && m <= 930; // 09:15-15:30 IST on a trading day
  /* QUIET HOURS: nothing is sent before 08:00 or after 22:00 IST. Trading hours: live stock signals every 15 minutes, live news every 30 minutes.
     Off-market hours (08:00-09:15, 15:30-22:00) and on weekends/holidays: live news every 3 hours, no stock signals. */
  var awake = m >= 480 && m <= 1320;
  if (trading) {
    var ls = parseInt(s.p.getProperty('TG_LS') || '0', 10);
    if (Date.now() - ls >= 14 * 60000 && m >= 560 && m <= 940) { s.p.setProperty('TG_LS', String(Date.now())); tgSignals_(s, m, today, hhmm); }
    var ln = parseInt(s.p.getProperty('TG_LN') || '0', 10);
    if (Date.now() - ln >= 29 * 60000) { s.p.setProperty('TG_LN', String(Date.now())); tgNews_(s); }
  } else if (awake) {
    var lt = parseInt(s.p.getProperty('TG_LN') || '0', 10);
    if (Date.now() - lt >= 179 * 60000) { s.p.setProperty('TG_LN', String(Date.now())); tgNews_(s); }
  }
  if (wk) { try { tgAccum_(s, m, today); } catch (e) { Logger.log('accum ' + e); } }
  if (wk && m >= 495 && m <= 600 && (m >= 555 || cliMornReady_(today))) { try { tgClients_(s, today); } catch (e) { Logger.log('clients ' + e); } } // morning dashboards go out once today's Morning Sunrise is published (09:15 IST at the latest)
  if (wk && m >= 990 && m <= 1110) { try { tgClientsEve_(s, today); } catch (e) { Logger.log('clients eve ' + e); } } // 16:30-18:30 IST Closing Bell
}
/* ---------- pre-market accumulation list (08:45-09:30) and 10 AM live confirmation (10:00-11:00) from data/accum.json ---------- */
function tgAccum_(s, m, today) {
  var phase = (m >= 525 && m <= 570) ? 'LIST' : (m >= 600 && m <= 660) ? 'CONF' : ''; if (!phase) return;
  var st = {}; try { st = JSON.parse(s.p.getProperty('TG_ACC') || '{}'); } catch (e) { } if (st[phase] === today) return;
  var r = UrlFetchApp.fetch(TG_SITE + 'data/accum.json?t=' + Date.now(), { muteHttpExceptions: true }); if (r.getResponseCode() !== 200) return;
  var j = JSON.parse(r.getContentText()), P = j.picks || [], X = j.exits || [], W = j.results_watch || [], NM = { SURGEQ: 'Quality surge', SURGEHOLD: 'Surge holding', RUNLOWDEL: 'Retail-heavy run', ABSORB: 'Absorption', SHAKE: 'Shakeout then quiet', HHHL: 'Higher highs/lows', FIBDRY: 'Fib level, volume dry', CLIMAX: 'Climax reversal', REDHEAVY: 'Red on heavy volume' };
  var nm = function (a) { return a.map(function (k) { return NM[k] || k; }).join(', '); };
  if (phase === 'LIST') {
    var L = ['🌅 <b>Pre-market list</b> · data as of ' + tgEsc_(j.asof) + ' (NSE delivery + prices, ' + j.stocks + ' stocks)', ''];
    if (P.length) { L.push('<b>Accumulation / continuation candidates</b>'); P.slice(0, 8).forEach(function (p) { L.push('• <b>' + tgEsc_(p.sym) + '</b> ' + tgNum_(p.close) + ' — ' + tgEsc_(nm(p.sigs)) + '\n   above ' + tgNum_(p.trigger) + ' · stop ' + tgNum_(p.stop) + ' · plan exit by ~session ' + p.exit_by + (p.results ? ' · ⚠ results ' + tgEsc_(p.results) : '')); }); }
    else L.push('No candidate from the tested signals today.');
    if (X.length) { L.push('', '<b>Exit / avoid watch</b>'); X.slice(0, 6).forEach(function (p) { L.push('• <b>' + tgEsc_(p.sym) + '</b> ' + tgNum_(p.close) + ' — ' + tgEsc_(nm(p.sigs))); }); }
    if (W.length) { L.push('', '<b>Results due within a week after a run-up</b> (a risk flag, not a sell signal)'); W.slice(0, 6).forEach(function (p) { L.push('• <b>' + tgEsc_(p.sym) + '</b> results ' + tgEsc_(p.date) + ' — ' + tgEsc_(p.why)); }); }
    L.push('', 'Confirmation check follows at about 10 AM.', '<i>Back-tested rule-based signals (modest edge, not certainty). Not advice; no outcome is guaranteed. Track record: terminal → Accumulation &amp; Exit.</i>');
    if (tgSend_(s, L.join('\n'))) { st.LIST = today; s.p.setProperty('TG_ACC', JSON.stringify(st)); }
    return;
  }
  var syms = {}; P.concat(X).forEach(function (p) { syms[p.sym] = 1; }); syms = Object.keys(syms); if (!syms.length) { st.CONF = today; s.p.setProperty('TG_ACC', JSON.stringify(st)); return; }
  var q = JSON.parse(liveQ_(syms.map(function (x) { return x + '.NS'; }).join(','))); if (!q.ok) return; q = q.q;
  var frac = Math.min(1, Math.max((m - 555) / 375, 0.06));
  var stat = function (p) {
    var a = q[p.sym + '.NS']; if (!a) return '— no quote'; var px = a[0], pc = a[1], v = a[5], av = a[6], pace = av > 0 ? v / (av * frac) : null, t = tgNum_(px) + ' (' + ((px / pc - 1) * 100).toFixed(1) + '%)' + (pace != null ? ' · vol ' + pace.toFixed(1) + '×' : '');
    if (p.stop && px <= p.stop) return '❌ FAILED (at/below stop) ' + t; if (p.trigger && px >= p.trigger) return '✅ TRIGGERED ' + t;
    if (px >= p.close * 0.995 && (pace == null || pace >= 0.8)) return '🟦 CONFIRMED (holding the close) ' + t; return '🟧 WAIT ' + t;
  };
  var C = ['🕙 <b>10 AM confirmation</b>', ''];
  P.slice(0, 8).forEach(function (p) { C.push('• <b>' + tgEsc_(p.sym) + '</b> — ' + stat(p) + '\n   above ' + tgNum_(p.trigger) + ' · stop ' + tgNum_(p.stop)); });
  if (X.length) { C.push('', '<b>Exit / avoid watch</b>'); X.slice(0, 6).forEach(function (p) { var a = q[p.sym + '.NS']; C.push('• <b>' + tgEsc_(p.sym) + '</b> ' + (a ? tgNum_(a[0]) + ' (' + ((a[0] / a[1] - 1) * 100).toFixed(1) + '%)' : '')); }); }
  C.push('', '<i>Confirmation rules are not back-tested (no intraday history). Not advice; no outcome is guaranteed.</i>');
  if (tgSend_(s, C.join('\n'))) { st.CONF = today; s.p.setProperty('TG_ACC', JSON.stringify(st)); }
}
function tgNews_(s) {
  var qs = ['Sensex OR Nifty OR "Bank Nifty" when:1d', 'RBI OR rupee OR "FII" OR "crude oil" India when:1d', '"Wall Street" OR Nasdaq OR "Fed" stocks when:1d'], tags = ['INDIA', 'MACRO', 'GLOBAL'], items = [];
  qs.forEach(function (q, i) {
    try {
      var x = UrlFetchApp.fetch('https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=en-IN&gl=IN&ceid=IN:en', { muteHttpExceptions: true }).getContentText();
      var doc = XmlService.parse(x), its = doc.getRootElement().getChild('channel').getChildren('item');
      its.slice(0, 12).forEach(function (it) {
        var t = it.getChildText('title') || '', src = it.getChildText('source') || ''; if (src && t.slice(-(src.length + 3)) === ' - ' + src) t = t.slice(0, -(src.length + 3));
        items.push({ t: t, src: src, link: it.getChildText('link') || '', ts: Date.parse(it.getChildText('pubDate') || '') || 0, tag: tags[i] });
      });
    } catch (e) { }
  });
  var seen = {}, first = false; try { seen = JSON.parse(s.p.getProperty('TG_NEWS') || 'null'); } catch (e) { } if (!seen) { seen = {}; first = true; }
  items.sort(function (a, b) { return b.ts - a.ts; });
  var fresh = [], cut = Date.now() - 3 * 3600000;
  items.forEach(function (n) { var k = n.t.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 50); if (!n.t || seen[k]) return; seen[k] = Date.now(); if (!first && n.ts > cut) fresh.push(n); });
  Object.keys(seen).forEach(function (k) { if (Date.now() - seen[k] > 2 * 86400000) delete seen[k]; });
  s.p.setProperty('TG_NEWS', JSON.stringify(seen));
  if (!fresh.length) return;
  fresh = fresh.slice(0, 6);
  tgSend_(s, '📰 <b>Live news</b>\n\n' + fresh.map(function (n) { return '• <b>' + tgEsc_(n.tag) + '</b> — <a href="' + tgEsc_(n.link) + '">' + tgEsc_(n.t) + '</a>' + (n.src ? ' <i>(' + tgEsc_(n.src) + ')</i>' : ''); }).join('\n'));
}
function tgSignals_(s, m, today, hhmm) {
  var uni = universe_(); if (!uni.length) return;
  var r = JSON.parse(liveQ_(uni.map(function (x) { return x + '.NS'; }).join(',')));
  if (!r.ok) return; var q = r.q;
  var seen = {}; try { seen = JSON.parse(s.p.getProperty('TG_SIG') || '{}'); } catch (e) { } if (seen.d !== today) seen = { d: today, k: {} };
  var prev = {}; try { prev = JSON.parse(CacheService.getScriptCache().get('tgq') || '{}'); } catch (e) { }
  var el = Math.max(1, m - 555), frac = Math.min(1, Math.max(el / 375, 0.06)), now = Date.now(), snap = {};
  var G = { BRK: [], BURST: [], VOL: [], RATE: [], H52: [], L52: [] };
  Object.keys(q).forEach(function (k) {
    var a = q[k], px = a[0], pc = a[1], o = a[2], h = a[3], l = a[4], v = a[5], av = a[6], h52 = a[8], l52 = a[9], sym = k.replace(/\.NS$/, '');
    if (!(px > 50 && pc > 0 && av > 2e5 && v > 0)) return;
    snap[sym] = [px, v, now];
    var chg = (px / pc - 1) * 100, pace = v / (av * frac), P = prev[sym], key;
    if (chg >= 2.5 && pace >= 3 && px >= h * 0.985) { G.BRK.push({ sym: sym, px: px, chg: chg, pace: pace }); return; }
    if (P && now - P[2] >= 600000 && now - P[2] <= 1500000) { var dpx = (px / P[0] - 1) * 100, dv = v - P[1]; if (dpx >= 1.5 && dv >= 0.1 * av && chg >= 1.5) { G.BURST.push({ sym: sym, px: px, chg: chg, pace: pace, d: dpx, mins: Math.round((now - P[2]) / 60000) }); return; } }
    if (Math.abs(chg) >= 4) G.RATE.push({ sym: sym, px: px, chg: chg, pace: pace });
    else if (pace >= 3) G.VOL.push({ sym: sym, px: px, chg: chg, pace: pace });
    if (h52 && px >= h52 * 0.999) G.H52.push({ sym: sym, px: px, chg: chg, pace: pace }); else if (l52 && px <= l52 * 1.001) G.L52.push({ sym: sym, px: px, chg: chg, pace: pace });
  });
  try { CacheService.getScriptCache().put('tgq', JSON.stringify(snap), 1800); } catch (e) { }
  var lines = [], cap = { BRK: 4, BURST: 4, RATE: 4, VOL: 4, H52: 3, L52: 3 }, title = { BRK: '🚀 BREAKOUT', BURST: '⚡ VOLUME BURST', RATE: '📊 RATE BLAST', VOL: '🔊 VOLUME BLAST', H52: '🏔 52-WEEK HIGH', L52: '🕳 52-WEEK LOW' };
  Object.keys(G).forEach(function (t) {
    var arr = G[t].filter(function (x) { return !seen.k[x.sym + ':' + t]; });
    arr.sort(function (a, b) { return t === 'RATE' ? Math.abs(b.chg) - Math.abs(a.chg) : b.pace - a.pace; });
    arr.slice(0, cap[t]).forEach(function (x) {
      seen.k[x.sym + ':' + t] = 1;
      var base = '<b>' + tgEsc_(x.sym) + '</b> ' + tgNum_(x.px) + ' (' + (x.chg >= 0 ? '+' : '') + x.chg.toFixed(1) + '%)';
      if (t === 'BRK' || t === 'BURST') { var slp = x.chg >= 6 ? 2 : 1.5; base += (t === 'BURST' ? ' +' + x.d.toFixed(1) + '% in ' + x.mins + 'm' : '') + ' · vol ' + x.pace.toFixed(1) + '×\n   Entry ' + tgNum_(x.px) + ' · SL ' + tgNum_(x.px * (1 - slp / 100)) + ' · T1 ' + tgNum_(x.px * 1.015) + ' · T2 ' + tgNum_(x.px * 1.03) + ' · T3 ' + tgNum_(x.px * 1.05); }
      else if (t === 'VOL' || t === 'RATE') base += ' · vol ' + x.pace.toFixed(1) + '×';
      lines.push(title[t] + '  ' + base);
    });
  });
  s.p.setProperty('TG_SIG', JSON.stringify(seen));
  if (!lines.length) return;
  tgSend_(s, '📡 <b>Live stock signals</b> · ' + hhmm + ' IST\n\n' + lines.join('\n') + '\n\n<i>Rule-based scan of ~500 NSE stocks, delayed quotes. Not advice — levels are mechanical; no outcome is guaranteed.</i>');
}


/* ===== Client dashboards: admin passcode, client store (JC_Clients.json), rolling backups (JC_Backups), Telegram delivery =====
   - Everything is managed from the terminal: Client reports > "Client dashboards". Nothing needs editing in Script properties.
   - Admin passcode: set once from that page. Only a salted hash is stored (ADM_H / ADM_S). Once set, watchlists are no longer readable without it.
   - Linked client lists live in their OWN file (JC_Clients.json), separate from JC_Watchlists.json, so editing or deleting a terminal watchlist never erases them.
     The terminal only ever ADDS new stocks to a linked client; removing stocks or deleting a client is an explicit action, and deleted clients are kept in "trash".
   - Every change first saves the previous file as a dated copy in the Drive folder JC_Backups (watchlists too). */
var CLI_FILE = 'JC_Clients.json', BK_FOLDER = 'JC_Backups', BK_KEEP = 400;
var CL_PAGE = 'https://ssjs1mu.github.io/jc-stock-analyst/c/';
function admP_() { return PropertiesService.getScriptProperties(); }
function admLocked_() { return !!admP_().getProperty('ADM_H'); }
function admHash_(k) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, (admP_().getProperty('ADM_S') || '') + '|' + k)); }
function admOk_(k) {
  var c = CacheService.getScriptCache(), f = parseInt(c.get('adm_fail') || '0', 10);
  if (f >= 8) throw new Error('too many wrong passcodes - try again in 15 minutes');
  var h = admP_().getProperty('ADM_H'); if (!h) return false;
  if (admHash_(String(k || '')) === h) { c.remove('adm_fail'); return true; }
  c.put('adm_fail', String(f + 1), 900); return false;
}
function admClaim_(k) {
  k = String(k || ''); if (admLocked_()) return JSON.stringify({ error: 'a passcode is already set' });
  if (k.length < 8) return JSON.stringify({ error: 'use at least 8 characters' });
  admP_().setProperty('ADM_S', Utilities.getUuid()); admP_().setProperty('ADM_H', admHash_(k)); return JSON.stringify({ ok: true, locked: true });
}
/* ---- rolling backups: the previous content is saved before any overwrite; identical content is not saved twice ---- */
function bkRun_(tag, text) {
  try {
    if (!text) return;
    var it = DriveApp.getFoldersByName(BK_FOLDER), fo = it.hasNext() ? it.next() : DriveApp.createFolder(BK_FOLDER);
    var arr = [], fs = fo.searchFiles("title contains '" + tag + "_'"); while (fs.hasNext()) arr.push(fs.next());
    arr.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    if (arr.length && arr[0].getBlob().getDataAsString() === text) return;
    fo.createFile(tag + '_' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyyMMdd_HHmmss') + '.json', text, MimeType.PLAIN_TEXT);
    for (var i = BK_KEEP; i < arr.length; i++) arr[i].setTrashed(true);
  } catch (e) { Logger.log('backup ' + e); }
}
function cliFile_() { var it = DriveApp.getFilesByName(CLI_FILE); return it.hasNext() ? it.next() : null; }
function cliRead_() {
  var f = cliFile_(), d = { v: 1, updated: 0, clients: {}, trash: {} };
  if (f) { try { d = JSON.parse(f.getBlob().getDataAsString()); } catch (e) { throw new Error('client store unreadable - refusing to overwrite it (see JC_Backups)'); } }
  d.clients = d.clients || {}; d.trash = d.trash || {}; return d;
}
function cliWrite_(d) {
  d.updated = Date.now(); var t = JSON.stringify(d), f = cliFile_();
  if (f) { bkRun_('JC_Clients', f.getBlob().getDataAsString()); f.setContent(t); } else DriveApp.createFile(CLI_FILE, t, MimeType.PLAIN_TEXT);
}
function cliSyms_(a) {
  var seen = {}, out = []; (a || []).forEach(function (x) { var u = String(x).toUpperCase(), bo = /\.BO$/.test(u); u = u.replace(/\.(NS|BO)$/, '').replace(/[^A-Z0-9&\-]/g, ''); if (u) { u = bo ? u + '.BO' : u; if (!seen[u]) { seen[u] = 1; out.push(u); } } });
  return out.slice(0, 60);
}
function cliPub_(c) { return { id: c.id, name: c.name, code: cliCode_(c), joined: c.joined || 0, chat: c.chat, listId: c.listId, listName: c.listName, syms: c.syms, token: c.token, link: CL_PAGE + '?k=' + c.token, created: c.created, updated: c.updated }; }
function cliTx_(fn) { var lk = LockService.getScriptLock(); lk.waitLock(20000); try { return fn(); } finally { lk.releaseLock(); } }
function cliRoute_(a, b) {
  if (a === 'cl_list') { var d = cliRead_(); return JSON.stringify({ ok: true, clients: Object.keys(d.clients).map(function (k) { return cliPub_(d.clients[k]); }), trash: Object.keys(d.trash).length }); }
  if (a === 'tg_updates') return tgUpdates_();
  if (a === 'cl_invite') return cliTx_(function () { // invite link: t.me/<bot>?start=<code>; pressing Start links the client's chat automatically
    var d = cliRead_(), c = d.clients[String(b.id)]; if (!c) throw new Error('client not found');
    if (!c.inv) { c.inv = 'j' + Utilities.getUuid().replace(/-/g, '').slice(0, 15); c.updated = Date.now(); cliWrite_(d); }
    var bot = tgBotName_(); if (!bot) throw new Error('Telegram bot not reachable - check TG_TOKEN');
    return JSON.stringify({ ok: true, bot: bot, code: c.inv, link: 'https://t.me/' + bot + '?start=' + c.inv, linked: !!c.chat, name: c.name });
  });
  if (a === 'cl_push') return clPush_(b);   // robot: Telegram report PDFs to one client's linked chat
  if (a === 'cl_check') return cliCheck_();   // blackboard: look for Start from the clients whose invite is waiting (only those)
  if (a === 'cl_status') return cliStatus_();   // blackboard: who is connected, when, and the last push of each kind
  if (a === 'cl_send') { var d2 = cliRead_(), c2 = d2.clients[String(b.id)]; if (!c2) throw new Error('client not found'); if (!c2.chat) throw new Error('no Telegram chat id for this client'); var s = tgProps_(); var r = tgClientMsg_(s, c2, b.mode === 'closing'); return JSON.stringify(r); }
  return cliTx_(function () {
    var d = cliRead_(), now = Date.now(), c;
    if (a === 'cl_link') {
      var lid = String(b.listId || ''); if (!lid) throw new Error('missing list');
      Object.keys(d.clients).forEach(function (k) { if (d.clients[k].listId === lid) c = d.clients[k]; });
      if (!c) { c = { id: 'c' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), token: Utilities.getUuid().replace(/-/g, '').slice(0, 24), created: now, syms: [] }; d.clients[c.id] = c; }
      c.listId = lid; c.listName = String(b.listName || c.listName || ''); if (b.name != null && String(b.name).trim()) c.name = String(b.name).trim().slice(0, 40); c.name = c.name || c.listName;
      if (b.chat != null) c.chat = String(b.chat).replace(/[^0-9\-]/g, '');
      c.syms = cliSyms_((c.syms || []).concat(b.syms || [])); c.updated = now;
    } else {
      c = d.clients[String(b.id)]; if (!c) throw new Error('client not found');
      if (a === 'cl_merge') { var before = c.syms.length; c.syms = cliSyms_(c.syms.concat(b.syms || [])); if (c.syms.length === before) return JSON.stringify({ ok: true, same: true }); c.updated = now; }
      else if (a === 'cl_set') { if (b.name != null && String(b.name).trim()) c.name = String(b.name).trim().slice(0, 40); if (b.chat != null) c.chat = String(b.chat).replace(/[^0-9\-]/g, ''); if (Array.isArray(b.syms)) c.syms = cliSyms_(b.syms); c.updated = now; }
      else if (a === 'cl_delete') { c.deleted = now; d.trash[c.id] = c; delete d.clients[c.id]; cliWrite_(d); return JSON.stringify({ ok: true, deleted: true }); }
      else throw new Error('unknown action');
    }
    cliWrite_(d); return JSON.stringify({ ok: true, client: cliPub_(c) });
  });
}
function clGet_(k) { // public, read-only: the private link key returns only that client's first name and stock symbols
  k = String(k || ''); if (!/^[a-f0-9]{24}$/.test(k)) return JSON.stringify({ error: 'invalid link' });
  var d = cliRead_(), c = null; Object.keys(d.clients).forEach(function (x) { if (d.clients[x].token === k) c = d.clients[x]; });
  if (!c) return JSON.stringify({ error: 'link not recognised' });
  return JSON.stringify({ name: String(c.name || '').split(' ')[0], symbols: (c.syms || []).filter(function (x) { return !/\.BO$/.test(x); }).slice(0, 40) });
}
function postRoute_(b) {
  var a = String(b.action || '');
  if (a === 'calls_save') return callsSave_(b.data);
  if (a === 'adm_status') return JSON.stringify({ ok: true, locked: admLocked_(), v: 2 });
  if (a === 'adm_claim') return admClaim_(b.key);
  if (a === 'wl_load' || a === 'wl_save') {
    if (admLocked_() && !admOk_(b.key)) return JSON.stringify({ error: 'locked', locked: true });
    return a === 'wl_load' ? wlLoad_() : wlSave_(b.data);
  }
  if (a === 'pf_save' || a === 'pf_load' || a === 'pf_state_save' || a === 'pf_state_load' || a === 'pf_clear') {   // Portfolio <-> Drive (Uploads.server.gs)
    if (!admLocked_()) return JSON.stringify({ error: 'set an admin passcode first' });
    if (!admOk_(b.key)) return JSON.stringify({ error: 'bad passcode' });
    return a === 'pf_save' ? pfSave_(b) : a === 'pf_load' ? pfLoad_() : a === 'pf_state_save' ? pfStateSave_(b) : a === 'pf_state_load' ? pfStateLoad_() : pfClear_();
  }
  if (/^ap_/.test(a)) {   // AP Compliance (Compliance.server.gs)
    if (!admLocked_()) return JSON.stringify({ error: 'set an admin passcode first' });
    if (!admOk_(b.key)) return JSON.stringify({ error: 'bad passcode' });
    return apRoute_(a, b);
  }
  if (a === 'fno_live_set') {   // live F&O OI from the office PC robot (NextCalls.server.gs, separate file in the project)
    if (!admLocked_()) return JSON.stringify({ error: 'set an admin passcode first' });
    if (!admOk_(b.key)) return JSON.stringify({ error: 'bad passcode' });
    return fnoLiveSet_(b);
  }
  if (/^(cl_|tg_)/.test(a)) {
    if (!admLocked_()) return JSON.stringify({ error: 'set an admin passcode first' });
    if (!admOk_(b.key)) return JSON.stringify({ error: 'bad passcode' });
    var fr = famRoute_(a, b); return fr !== null ? fr : cliRoute_(a, b);   // family / client-code add-on (ClientFamily.server.gs, separate file)
  }
  return JSON.stringify({ error: 'unknown action' });
}
function tgUpdates_() {
  var s = tgProps_(), me = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/getMe', { muteHttpExceptions: true }).getContentText());
  var j = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/getUpdates?limit=100&timeout=0', { muteHttpExceptions: true }).getContentText());
  if (!j.ok) throw new Error(j.description || 'Telegram refused getUpdates'); var seen = {};
  (j.result || []).forEach(function (u) { var m = u.message || (u.my_chat_member && { chat: u.my_chat_member.chat, date: u.my_chat_member.date }); if (!m || !m.chat || m.chat.type !== 'private') return; seen[String(m.chat.id)] = { chat: String(m.chat.id), name: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' '), username: m.chat.username || '', date: m.date || 0 }; });
  try { var keep = JSON.parse(s.p.getProperty('TG_SEEN') || '{}'); Object.keys(keep).forEach(function (k) { if (!seen[k]) seen[k] = keep[k]; }); } catch (e) { }
  return JSON.stringify({ ok: true, bot: me.result && me.result.username || '', chats: Object.keys(seen).map(function (k) { return seen[k]; }) });
}
function tgBotName_() {
  var p = PropertiesService.getScriptProperties(), b = p.getProperty('TG_BOT'); if (b) return b;
  try { var s = tgProps_(), me = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/getMe', { muteHttpExceptions: true }).getContentText()); b = me.result && me.result.username; if (b) p.setProperty('TG_BOT', b); return b || ''; } catch (e) { return ''; }
}
/* every 5 minutes: a client who opened the invite link and pressed Start sends "/start <code>" - store that chat id on the client, welcome them and send today's dashboard.
   Updates are read from the last processed id onward (Telegram then drops older ones), and every private chat seen is remembered (TG_SEEN) for "Find Telegram users". */
function cliPending_() { var d = cliRead_(), n = 0; Object.keys(d.clients).forEach(function (k) { var c = d.clients[k]; if (c.inv && !c.chat) n++; }); return n; }
/* RULE: Telegram connections are NOT polled all day. They are looked up (a) once a day, automatically, at or after 08:45 IST, and (b) on request (Schedules Blackboard > Check Connections, action cl_check).
   Both only when at least one client has an invite sent and no chat linked yet - and only those invites can link. */
function tgLinkGate_(s, min0, today) {
  if (min0 < 525 || s.p.getProperty('TG_LNK_D') === today) return;
  s.p.setProperty('TG_LNK_D', today);
  if (cliPending_()) tgAutoLink_(s);
}
function cliCheck_() {
  var s = tgProps_(), n = cliPending_();
  if (!n) return JSON.stringify({ ok: true, pending: 0, msg: 'No invite is waiting - nothing to check.' });
  tgAutoLink_(s);
  return JSON.stringify({ ok: true, pending: n, left: cliPending_(), msg: 'Checked the ' + n + ' client(s) whose invite is waiting.' });
}
function tgAutoLink_(s) {
  var last = parseInt(s.p.getProperty('TG_UPD') || '0', 10);
  var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/getUpdates?timeout=0&limit=100' + (last ? '&offset=' + (last + 1) : '') + '&allowed_updates=' + encodeURIComponent('["message"]'), { muteHttpExceptions: true });
  var j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (e) { } if (!j.ok || !(j.result || []).length) return;
  var seen = {}; try { seen = JSON.parse(s.p.getProperty('TG_SEEN') || '{}'); } catch (e) { }
  var starts = [];
  j.result.forEach(function (u) {
    if (u.update_id > last) last = u.update_id; var m = u.message; if (!m || !m.chat || m.chat.type !== 'private') return;
    seen[String(m.chat.id)] = { chat: String(m.chat.id), name: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' '), username: m.chat.username || '', date: m.date || 0 };
    var g = /^\/start\s+([A-Za-z0-9_-]{6,64})/.exec(String(m.text || '')); if (g) starts.push({ code: g[1], chat: String(m.chat.id) });
  });
  var ks = Object.keys(seen).sort(function (a, b) { return (seen[b].date || 0) - (seen[a].date || 0); }).slice(0, 60), keep = {}; ks.forEach(function (k) { keep[k] = seen[k]; });
  s.p.setProperty('TG_SEEN', JSON.stringify(keep)); s.p.setProperty('TG_UPD', String(last));
  if (!starts.length) return;
  var linked = [];
  cliTx_(function () {
    var d = cliRead_(), ch = false;
    starts.forEach(function (st) { Object.keys(d.clients).forEach(function (k) { var c = d.clients[k]; if (c.inv && c.inv === st.code) { if (c.chat !== st.chat) { c.chat = st.chat; c.updated = Date.now(); c.joined = c.joined || Date.now(); ch = true; } linked.push(c); } }); });
    if (ch) cliWrite_(d);
  });
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'), sent = {}; try { sent = JSON.parse(s.p.getProperty('TG_CL') || '{}'); } catch (e) { }
  linked.forEach(function (c) {
    UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMessage', { method: 'post', payload: { chat_id: c.chat, parse_mode: 'HTML', text: '\u2705 <b>Namaste ' + tgEsc_(cliGreet_(c)) + ', you are connected to Joshi\u2019s Corner.</b>\nYour personal pre-market report will now arrive here automatically every trading morning (from 8:15 AM IST). Today\u2019s report follows below.' }, muteHttpExceptions: true });
    var ist = new Date(Date.now() + 19800000), mi = ist.getUTCHours() * 60 + ist.getUTCMinutes(), eve = mi >= 990 && cliEveReady_(today);
    var o = tgClientMsg_(s, c, eve); if (o.ok && !eve) sent[c.id] = today;
  });
  s.p.setProperty('TG_CL', JSON.stringify(sent));
}
/* the client's greeting name: first name + "ji" (titles like Mr / Shri / Dr dropped, no double "ji") */
function cliCode_(c) { var m = /^pf_(.+)$/.exec(String(c.listId || '')); return m ? m[1] : ''; }
/* Address a client: portfolio clients (watchlist pf_<code>) are keyed by their client code. If a separate name is saved (different from the code) greet "<code> · <Name> ji", else just the code. Non-portfolio clients keep the name-only greeting. */
function cliGreet_(c) {
  var code = cliCode_(c), nm = String(c.name || '').trim();
  if (!code) return cliHello_(nm);
  if (!nm || nm.toUpperCase() === code.toUpperCase() || nm.toUpperCase() === String(c.listName || '').trim().toUpperCase()) return code;
  return code + ' \u00B7 ' + cliHello_(nm);
}
function cliHello_(name) {
  var w = String(name || '').trim().split(/\s+/).filter(function (x) { return !/^(mr|mrs|ms|miss|shri|sri|smt|dr|prof|sh)\.?$/i.test(x); });
  var f = w[0] || 'Investor'; f = f.charAt(0).toUpperCase() + f.slice(1);
  return /ji$/i.test(f) || (w[1] && /^ji$/i.test(w[1])) ? f + (w[1] && /^ji$/i.test(w[1]) ? ' ji' : '') : f + ' ji';
}
/* thumbnail: today's Morning Sunrise cover - used ONLY when the morning report is dated today, else the brand banner (no date on it) */
function cliThumb_(today) {
  var base = 'https://ssjs1mu.github.io/jc-stock-analyst/';
  try { var ix = JSON.parse(UrlFetchApp.fetch(base + 'reports/morning-pulse/index.json?t=' + Date.now(), { muteHttpExceptions: true }).getContentText() || '{}'), r = (ix.runs || [])[0];
    if (r && r.status === 'ok' && r.date === today) return base + 'updates/sunrise.jpg?d=' + today; } catch (e) { }
  return base + 'assets/jc-banner.png';
}
function tgClientMsg_(s, c, eve) {
  var today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  if (eve) return tgClientEveMsg_(s, c, today);
  if (!s.__thumb || s.__thumbD !== today) { s.__thumb = cliThumb_(today); s.__thumbD = today; }
  var url = CL_PAGE + '?k=' + c.token, txt = '🙏 <b>Namaste ' + tgEsc_(cliGreet_(c)) + '</b>\n'
    + 'Your pre-market report for <b>' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'EEE, d MMM yyyy') + '</b> is ready — today’s outlook, world cues, news, calls and your stocks with levels.\n\n'
    + '<b>📖 How to read your report</b>\n'
    + '🟡 <b>Market mood dial</b> (top): below 40 = Bearish, 40-60 = Neutral, above 60 = Bullish. It decides how aggressive to be today.\n'
    + '🔵 <b>Outlook for the day</b>: expected Nifty opening zone, support and resistance.\n'
    + '🟢 <b>World · commodities · currency · bonds</b>: overnight cues. A rise in crude, the US dollar or US bond yields is negative for India.\n'
    + '🟣 <b>Important news</b>: headlines that can move the opening.\n'
    + '🟠 <b>Calls</b>: Entry is a trigger — act only after a 5-minute candle closes beyond it. Exit at Stop, book profit at T1 / T2. Intraday trades close by 3:15 PM.\n'
    + '🟤 <b>Wait-and-buy plans</b> (weak days): Plan A = buy the dip at support, Plan B = breakout only after Nifty recovers. Rules are written above the table.\n'
    + '⚪ <b>Your stocks</b>: Buy / Sell / Avoid with levels. Tap any stock name for its full Master report — a tree grows while it is built.\n'
    + '🔴 <b>Every trade needs a stop-loss.</b> No trigger, no trade.\n\n'
    + '<i>Educational information, not investment advice.</i>';
  return tgClientSend_(s, c, txt, s.__thumb, url);
}
function tgClientSend_(s, c, txt, thumb, url) {
  var lp = JSON.stringify({ url: thumb, prefer_large_media: true, show_above_text: true });
  var kb = { inline_keyboard: [[{ text: '📱 Open my dashboard', web_app: { url: url } }], [{ text: '🌐 Open in browser', url: url }]] };
  var send = function (markup) { var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendMessage', { method: 'post', payload: { chat_id: c.chat, text: txt, parse_mode: 'HTML', link_preview_options: lp, reply_markup: JSON.stringify(markup) }, muteHttpExceptions: true }); var j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (e) { } return { ok: r.getResponseCode() === 200, code: r.getResponseCode(), msg: r.getResponseCode() === 200 ? 'sent' : (j.description || 'failed') }; };
  var o = send(kb);
  if (!o.ok && /button|web_app|url/i.test(o.msg)) { o = send({ inline_keyboard: [[{ text: '\uD83D\uDCF1 Open my dashboard', url: url }]] }); if (o.ok) o.msg = 'sent (link button)'; }
  if (!o.ok && /chat not found|bot was blocked|user is deactivated|Forbidden/i.test(o.msg)) o.msg += ' \u2014 the client must open the bot and press Start first, and the chat id must be theirs';
  return o;
}
/* EVENING: Closing Bell - sent once per trading day 16:30-18:30 IST, only after today's Evening Breeze is published (its cover = thumbnail).
   The dashboard link opens in closing mode: how the client's stocks did against this morning's plan, and today's call results (settled by the server at ~16:10). */
function cliMornReady_(today) {   // today's Morning Sunrise (morning-pulse) published - the client dashboard then opens with today's outlook
  try { var ix = JSON.parse(UrlFetchApp.fetch(TG_SITE + 'reports/morning-pulse/index.json?t=' + Date.now(), { muteHttpExceptions: true }).getContentText() || '{}'), r = (ix.runs || [])[0];
    return !!(r && r.status === 'ok' && r.date === today); } catch (e) { return false; }
}
function cliEveReady_(today) {
  try { var ix = JSON.parse(UrlFetchApp.fetch(TG_SITE + 'reports/evening-breeze/index.json?t=' + Date.now(), { muteHttpExceptions: true }).getContentText() || '{}'), r = (ix.runs || [])[0];
    return !!(r && r.status === 'ok' && r.date === today); } catch (e) { return false; }
}
function tgClientEveMsg_(s, c, today) {
  var url = CL_PAGE + '?k=' + c.token + '&m=closing', thumb = cliEveReady_(today) ? TG_SITE + 'evening/' + today + '/og.jpg?d=' + today : TG_SITE + 'assets/jc-banner.png';
  var txt = '🌇 <b>Namaste ' + tgEsc_(cliGreet_(c)) + '</b>\n'
    + 'Your Closing Bell for <b>' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'EEE, d MMM yyyy') + '</b> is ready — how your stocks did against this morning’s plan, and how today’s calls performed.\n\n'
    + '<b>📖 How to read your Closing Bell</b>\n'
    + '🟡 <b>Mood at the close</b> (top dial): how the market finished the day.\n'
    + '🔵 <b>Closing outlook</b>: where Nifty closed, support and resistance for tomorrow.\n'
    + '🟢 <b>World · commodities · currency · bonds</b>: how global cues closed.\n'
    + '🟠 <b>Your stocks today</b>: this morning’s view for each stock and what happened — trigger hit or not, Target 1 / Target 2 reached, or stop-loss hit, with the day’s move.\n'
    + '🟣 <b>Today’s calls — results</b>: every call with its outcome. Not triggered = no trade, no loss.\n'
    + '⚪ <b>Tap any stock name</b> for its full Master report.\n'
    + '🔴 <b>Results are checked against the day’s actual high / low</b> — the same rules as the morning plan.\n\n'
    + '<i>Educational information, not investment advice.</i>';
  return tgClientSend_(s, c, txt, thumb, url);
}
function tgClientsEve_(s, today) {
  var sent = {}; try { sent = JSON.parse(s.p.getProperty('TG_CLE') || '{}'); } catch (e) { }
  var d = cliRead_(), due = Object.keys(d.clients).filter(function (id) { return d.clients[id].chat && sent[id] !== today; }); if (!due.length) return;
  if (!cliEveReady_(today)) return; // wait for today's Evening Breeze - never post a stale evening report
  due.forEach(function (id) { var c = d.clients[id], r = tgClientMsg_(s, c, true); if (r.ok || r.code === 403 || r.code === 400) sent[id] = today; if (!r.ok) Logger.log('client eve ' + c.name + ' ' + r.msg); });
  s.p.setProperty('TG_CLE', JSON.stringify(sent));
}
function tgClients_(s, today) { // once per day per client, weekdays 08:20-10:00 IST (called from the 5-minute trigger)
  var d = cliRead_(), sent = {}; try { sent = JSON.parse(s.p.getProperty('TG_CL') || '{}'); } catch (e) { }
  var changed = false;
  Object.keys(d.clients).forEach(function (id) {
    var c = d.clients[id]; if (!c.chat || sent[id] === today) return;
    var r = tgClientMsg_(s, c);
    if (r.ok || r.code === 403 || r.code === 400) { sent[id] = today; changed = true; } if (!r.ok) Logger.log('client ' + c.name + ' ' + r.msg);
  });
  if (changed) s.p.setProperty('TG_CL', JSON.stringify(sent));
}

/* cl_status - read-only list for the Schedules Blackboard (admin passcode): every client with connected yes/no, the date and time the chat was linked, and the last morning / closing / holdings push. Chat ids are never returned here. */
function cliStatus_() {
  var s = PropertiesService.getScriptProperties(), d = cliRead_(), mor = {}, clo = {}, hold = {}, tz = 'Asia/Kolkata';
  try { mor = JSON.parse(s.getProperty('TG_CL') || '{}'); } catch (e) { }
  try { clo = JSON.parse(s.getProperty('TG_CLE') || '{}'); } catch (e) { }
  try { hold = JSON.parse(s.getProperty('CLP_LAST') || '{}'); } catch (e) { }
  var rows = Object.keys(d.clients).map(function (k) {
    var c = d.clients[k];
    return { id: c.id, name: c.name, code: cliCode_(c), list: c.listName || '', stocks: (c.syms || []).length, linked: !!c.chat, invited: !!c.inv,
      joined: c.joined ? Utilities.formatDate(new Date(c.joined), tz, "yyyy-MM-dd'T'HH:mm:ssXXX") : '', morning: mor[k] || '', closing: clo[k] || '', holdings: (c.chat && hold[c.chat]) ? hold[c.chat].t : '' };
  });
  return JSON.stringify({ ok: true, today: Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), rows: rows });
}
/* cl_push - the JCGG-Sync robot sends the daily holdings report to the chat id given in the call: b = {chat:'<telegram chat id>', caption, files:[{name, b64}]}.
   Independent of the Client Reports watchlists (no client record is read or changed). The caption goes on the first file. Admin passcode required (routed via cl_). */
function clPush_(b) {
  var chat = String(b.chat || '').replace(/[^0-9\-]/g, '');
  if (!chat && b.client) {   // resolve the chat from the client's own record (pf_<CODE> watchlist) once the client has linked Telegram
    var cd = cliRead_(), ck = Object.keys(cd.clients).filter(function (k) { return cliCode_(cd.clients[k]).toUpperCase() === String(b.client).toUpperCase() && cd.clients[k].chat; })[0];
    if (!ck) return JSON.stringify({ ok: false, sent: 0, of: (b.files || []).length, msg: 'client ' + b.client + ' has not linked Telegram yet' });
    chat = String(cd.clients[ck].chat).replace(/[^0-9\-]/g, '');
  }
  if (!chat) throw new Error('missing Telegram chat id');
  var files = b.files || []; if (!files.length || files.length > 6) throw new Error('1 to 6 files expected');
  var s = tgProps_(), sent = 0, msg = '';
  files.forEach(function (f, i) {
    var name = String(f.name || 'report.pdf').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 80) || 'report.pdf';
    var pl = { chat_id: chat, document: Utilities.newBlob(Utilities.base64Decode(String(f.b64 || '')), 'application/pdf', name) };
    if (i === 0 && b.caption) { pl.caption = String(b.caption).slice(0, 1000); pl.parse_mode = 'HTML'; }
    var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + s.t + '/sendDocument', { method: 'post', payload: pl, muteHttpExceptions: true });
    if (r.getResponseCode() === 200) sent++; else { var j = {}; try { j = JSON.parse(r.getContentText() || '{}'); } catch (e) { } msg = j.description || ('HTTP ' + r.getResponseCode()); }
  });
  if (sent === files.length) { try { var pr = PropertiesService.getScriptProperties(), m = JSON.parse(pr.getProperty('CLP_LAST') || '{}'); m[chat] = { t: Utilities.formatDate(new Date(), 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ssXXX"), n: sent }; pr.setProperty('CLP_LAST', JSON.stringify(m)); } catch (e) { } }   // last holdings push per chat, shown on the blackboard
  return JSON.stringify({ ok: sent === files.length, sent: sent, of: files.length, msg: msg || 'sent' });
}


/* ---------- Early-Mover Radar: candidate screening data (added 2026-10-26 by Claude) ----------
   qstat  : ?action=qstat&symbols=A.NS,B.NS (<=100)  one Yahoo quote call -> [price, mcap, eps, pe, avgVol3m, avgVol10d, ma50, ma200, hi52, lo52]
   qfund  : ?action=qfund&symbols=A.NS,...  (<=30)   Yahoo quoteSummary financialData per symbol -> [revGrowth, profitMargin, roe, debtToEquity, opCashFlow]
   Used only to decide which extra (non-NSE-500) stocks the radar scans; the thresholds live in radarcore.js (JCRadarCore.eligible). */
function qStat_(symbols) {
  var syms = String(symbols || '').split(',').filter(String).slice(0, 100);
  var ck = 'qs:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, syms.join(','))).slice(0, 40), cc = CacheService.getScriptCache();
  try { var h = cc.get(ck); if (h) return h; } catch (e) { }
  var out = {}, codes = [];
  for (var attempt = 0; attempt < 2 && !Object.keys(out).length; attempt++) {
    var a = yahooAuth_(attempt > 0);
    var r = UrlFetchApp.fetch('https://query1.finance.yahoo.com/v7/finance/quote?symbols=' + encodeURIComponent(syms.join(',')) + '&crumb=' + encodeURIComponent(a.crumb), { muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': '*/*', 'Cookie': a.cookies } });
    codes.push(r.getResponseCode());
    try { (JSON.parse(r.getContentText()).quoteResponse.result || []).forEach(function (q) { if (q.regularMarketPrice != null) out[q.symbol] = [q.regularMarketPrice, q.marketCap, q.epsTrailingTwelveMonths, q.trailingPE, q.averageDailyVolume3Month, q.averageDailyVolume10Day, q.fiftyDayAverage, q.twoHundredDayAverage, q.fiftyTwoWeekHigh, q.fiftyTwoWeekLow]; }); } catch (e) { }
  }
  var res = JSON.stringify({ ok: Object.keys(out).length > 0, n: Object.keys(out).length, codes: codes, q: out, ts: Date.now() });
  try { if (res.indexOf('"ok":true') > -1 && res.length < 95000) cc.put(ck, res, 21600); } catch (e) { }
  return res;
}
function qFund_(symbols) {
  var syms = String(symbols || '').split(',').filter(String).slice(0, 30), out = {}, a = yahooAuth_(false);
  var reqs = syms.map(function (s) { return { url: 'https://query2.finance.yahoo.com/v10/finance/quoteSummary/' + encodeURIComponent(s) + '?modules=financialData&crumb=' + encodeURIComponent(a.crumb), muteHttpExceptions: true, headers: { 'User-Agent': UA, 'Accept': '*/*', 'Cookie': a.cookies } }; });
  var rs = UrlFetchApp.fetchAll(reqs), codes = [];
  rs.forEach(function (r, i) {
    codes.push(r.getResponseCode());
    try { var f = JSON.parse(r.getContentText()).quoteSummary.result[0].financialData, g = function (k) { return f[k] && f[k].raw != null ? f[k].raw : null; }; out[syms[i]] = [g('revenueGrowth'), g('profitMargins'), g('returnOnEquity'), g('debtToEquity'), g('operatingCashflow')]; } catch (e) { }
  });
  return JSON.stringify({ ok: Object.keys(out).length > 0, n: Object.keys(out).length, codes: codes.slice(0, 5), f: out, ts: Date.now() });
}


/* =====================================================================
   VISITOR COUNTER + DAILY USAGE (shared by jc-stock-analyst and JCGG)
   • ?action=hit&site=stock|jcgg&new=1&city=&region=&country=   one page visit (no IP or personal data is stored — only counts by place)
   • ?action=vstats&site=...                                    totals, today, top places and today's quota use
   • ?action=usage&site=jcgg&r=<reads>&w=<writes>               Firestore operations reported by the JCGG app (batched)
   Quota use is COUNTED by this app (Google = URL-fetch calls made by this script; Firebase = Firestore reads/writes reported by JCGG),
   shown against the free-plan daily limits. It is an in-app estimate, not Google's billing meter.
   ===================================================================== */
var VC_LIMITS_ = { uf: 20000, fr: 50000, fw: 20000 };   // consumer Apps Script URL-fetch/day; Firestore Spark reads/day, writes/day

function istDay_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'); }
function vcClean_(s, n) { return String(s || '').replace(/[^A-Za-z0-9 .'\-]/g, '').slice(0, n || 40).trim(); }
function qInc_(k, n) {
  try {
    var P = PropertiesService.getScriptProperties(), d = istDay_(), key = 'qt_' + d, o = {};
    try { o = JSON.parse(P.getProperty(key) || '{}'); } catch (e) {}
    o[k] = (o[k] || 0) + (n || 1);
    P.setProperty(key, JSON.stringify(o));
  } catch (e) {}
}
// count every UrlFetchApp call this project makes (once per execution)
(function () {
  try {
    if (UrlFetchApp.__q) return;
    var f = UrlFetchApp.fetch, fa = UrlFetchApp.fetchAll;
    UrlFetchApp.fetch = function () { qInc_('uf'); return f.apply(UrlFetchApp, arguments); };
    UrlFetchApp.fetchAll = function (rs) { qInc_('uf', (rs && rs.length) || 1); return fa.apply(UrlFetchApp, arguments); };
    UrlFetchApp.__q = 1;
  } catch (e) {}
})();

function vcSite_(s) { return /^(stock|jcgg)$/.test(s) ? s : 'stock'; }
function vcLoad_(site) {
  var o = {};
  try { o = JSON.parse(PropertiesService.getScriptProperties().getProperty('vc_' + site) || '{}'); } catch (e) {}
  if (!o.since) { o = { since: istDay_(), total: 0, uniq: 0, days: {}, places: {} }; }
  return o;
}
function vcHit_(p) {
  var site = vcSite_(p.site), lock = LockService.getScriptLock();
  if (!lock.tryLock(4000)) return JSON.stringify({ ok: false, busy: true });
  try {
    var o = vcLoad_(site), d = istDay_();
    o.total++; if (p['new'] === '1') o.uniq++;
    o.days[d] = (o.days[d] || 0) + 1;
    var ks = Object.keys(o.days).sort(); while (ks.length > 120) delete o.days[ks.shift()];
    var city = vcClean_(p.city), reg = vcClean_(p.region), cc = vcClean_(p.country, 40) || 'Unknown';
    var pk = (city || reg || 'Unknown') + '|' + (reg && city ? reg : '') + '|' + cc;
    o.places[pk] = (o.places[pk] || 0) + 1;
    var pks = Object.keys(o.places);
    if (pks.length > 220) { pks.sort(function (a, b) { return o.places[b] - o.places[a]; }); pks.slice(160).forEach(function (k) { delete o.places[k]; }); }
    o.last = new Date().toISOString();
    PropertiesService.getScriptProperties().setProperty('vc_' + site, JSON.stringify(o));
    qInc_('req');
    return JSON.stringify({ ok: true });
  } finally { lock.releaseLock(); }
}
function vcUsage_(p) {
  var r = Math.min(Math.max(parseInt(p.r, 10) || 0, 0), 200000), w = Math.min(Math.max(parseInt(p.w, 10) || 0, 0), 100000);
  if (r) qInc_('fr', r); if (w) qInc_('fw', w);
  return JSON.stringify({ ok: true });
}
function vcStats_(p) {
  var site = vcSite_(p.site), o = vcLoad_(site), d = istDay_(), q = {};
  try { q = JSON.parse(PropertiesService.getScriptProperties().getProperty('qt_' + d) || '{}'); } catch (e) {}
  var places = Object.keys(o.places).map(function (k) { var a = k.split('|'); return { city: a[0], region: a[1], country: a[2], n: o.places[k] }; })
    .sort(function (a, b) { return b.n - a.n; }).slice(0, 40);
  var pct = function (v, l) { return Math.round((v || 0) / l * 1000) / 10; };
  return JSON.stringify({
    ok: true, site: site, since: o.since, total: o.total, uniq: o.uniq, today: o.days[d] || 0, last: o.last || null, places: places, date: d,
    google: { used: q.uf || 0, limit: VC_LIMITS_.uf, pct: pct(q.uf, VC_LIMITS_.uf), requests: q.req || 0 },
    firebase: { reads: q.fr || 0, readLimit: VC_LIMITS_.fr, readPct: pct(q.fr, VC_LIMITS_.fr), writes: q.fw || 0, writeLimit: VC_LIMITS_.fw, writePct: pct(q.fw, VC_LIMITS_.fw) }
  });
}
// housekeeping: drop daily usage keys older than 3 days (add to any daily trigger, or run by hand)
function vcPrune_() {
  var P = PropertiesService.getScriptProperties(), all = P.getProperties(), keep = {};
  [0, 1, 2].forEach(function (i) { keep['qt_' + Utilities.formatDate(new Date(Date.now() - i * 864e5), 'Asia/Kolkata', 'yyyy-MM-dd')] = 1; });
  Object.keys(all).forEach(function (k) { if (/^qt_/.test(k) && !keep[k]) P.deleteProperty(k); });
}


/* ===================== Client uploads -> Google Drive (Portfolio / Trade Audit pages of jcgg-dashboard) =====================
   POST {action:'pf_save', key:<admin passcode>, type:'trade'|'ledger'|'dp', name:<original file name>, files:[{client:<code>, csv:<text>}]}
   Saves one CSV per client code (codes only - the pages never send client names) under
     Joshi's Corner - Client Uploads / Trade files | Ledger | DP holdings / <CLIENT CODE> / <CODE> <type> <yyyy-mm-dd HHmm> (<original name>).csv
   POST {action:'pf_load', key} -> the newest CSV of every client code in each type folder, so an upload made on one device
   (phone app, laptop) loads on every other device: {ok, files:[{type:'trade'|'ledger'|'dp', client, id, t:<created ms>, name, csv}]}
   - every trade file and ledger of a client (oldest first: each covers its own dates, the page merges them date-wise); DP: newest only
   Needs the admin passcode (same as the client watchlists). */
var PF_ROOT_NAME = "Joshi's Corner - Client Uploads";
var PF_TYPES = { trade: 'Trade files', ledger: 'Ledger', dp: 'DP holdings' };
function pfFolder_(parent, name) { var it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); }
function pfRoot_() {
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('PF_ROOT');
  if (id) { try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { } }
  var it = DriveApp.getFoldersByName(PF_ROOT_NAME), r = it.hasNext() ? it.next() : DriveApp.createFolder(PF_ROOT_NAME);
  P.setProperty('PF_ROOT', r.getId()); return r;
}
function pfSave_(b) {
  var type = PF_TYPES[String(b.type || '')]; if (!type) throw new Error('unknown upload type');
  var files = b.files || []; if (!files.length || files.length > 500) throw new Error('nothing to save');
  var orig = String(b.name || 'upload').replace(/[^\w .()+-]/g, '_').slice(0, 80);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmm');
  return pfLock_(function () {
    var tf = pfFolder_(pfRoot_(), type), out = [];
    files.forEach(function (f) {
      var c = String(f.client || '').toUpperCase().trim(), csv = String(f.csv || '');
      if (!/^[A-Z0-9][A-Z0-9_\-\/.]{0,23}$/.test(c)) throw new Error('bad client code: ' + c);
      if (csv.length > 3000000) throw new Error('file too large for ' + c);
      var cf = pfFolder_(tf, c.replace(/\//g, '-'));
      var file = cf.createFile(c + ' ' + type + ' ' + stamp + ' (' + orig + ').csv', csv, MimeType.CSV);
      out.push({ client: c, id: file.getId(), url: file.getUrl(), folder: cf.getUrl() });
    });
    return JSON.stringify({ ok: true, type: type, root: pfRoot_().getUrl(), saved: out });
  });
}
function pfLock_(fn) { var lk = LockService.getScriptLock(); lk.waitLock(20000); try { return fn(); } finally { lk.releaseLock(); } }
function pfLoad_() {
  var root = pfRoot_(), out = [];
  Object.keys(PF_TYPES).forEach(function (k) {
    var it = root.getFoldersByName(PF_TYPES[k]); if (!it.hasNext()) return;
    var cf = it.next().getFolders();
    while (cf.hasNext()) {
      var f = cf.next(), fs = f.getFiles(), all = [];
      while (fs.hasNext()) { var x = fs.next(); if (!x.isTrashed() && /\.csv$/i.test(x.getName())) all.push(x); }
      all.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });
      if (k === 'dp') all = all.slice(-1);   // DP holdings: a snapshot - only the newest counts; trade files and ledgers: every period, oldest first
      all.forEach(function (x) { out.push({ type: k, client: f.getName(), id: x.getId(), t: x.getDateCreated().getTime(), name: x.getName(), csv: x.getBlob().getDataAsString() }); });
    }
  });
  return JSON.stringify({ ok: true, files: out });
}
/* ---------- whole-app backup: the Portfolio pages save their complete data as one JSON after every change ----------
   POST pf_state_save {key, state:<json text>} -> "App state" folder, newest kept + last 40 copies (older go to Drive trash)
   POST pf_state_load {key}                     -> {ok, t, state} newest copy, or {ok, none:true}
   POST pf_clear {key}                          -> every upload and backup moved to Drive trash (recoverable 30 days), an empty state
                                                   saved so every device clears too */
function pfStateFolder_() { return pfFolder_(pfRoot_(), 'App state'); }
function pfStateSave_(b) {
  var s = String(b.state || ''); if (!s || s.length > 25000000) throw new Error('state missing or too large');
  return pfLock_(function () {
    var fo = pfStateFolder_(), stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmmss');
    var f = fo.createFile('portfolio state ' + stamp + '.json', s, MimeType.PLAIN_TEXT), all = [], it = fo.getFiles();
    while (it.hasNext()) { var x = it.next(); if (!x.isTrashed()) all.push(x); }
    all.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    for (var i = 41; i < all.length; i++) all[i].setTrashed(true);
    return JSON.stringify({ ok: true, t: f.getDateCreated().getTime(), id: f.getId() });
  });
}
function pfStateLoad_() {
  var it = pfStateFolder_().getFiles(), best = null;
  while (it.hasNext()) { var x = it.next(); if (!x.isTrashed() && (!best || x.getDateCreated() > best.getDateCreated())) best = x; }
  if (!best) return JSON.stringify({ ok: true, none: true });
  return JSON.stringify({ ok: true, t: best.getDateCreated().getTime(), state: best.getBlob().getDataAsString() });
}
function pfClear_() {
  return pfLock_(function () {
    var root = pfRoot_(), n = 0;
    (function walk(fo) { var fs = fo.getFiles(); while (fs.hasNext()) { var x = fs.next(); if (!x.isTrashed()) { x.setTrashed(true); n++; } }
      var ds = fo.getFolders(); while (ds.hasNext()) walk(ds.next()); })(root);
    var e = JSON.stringify({ v: 1, t: Date.now(), cleared: true, data: {} });
    var f = pfStateFolder_().createFile('portfolio state ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmmss') + ' (cleared).json', e, MimeType.PLAIN_TEXT);
    return JSON.stringify({ ok: true, trashed: n, t: f.getDateCreated().getTime() });
  });
}


/* ===================== Client uploads on Google Drive: keep what matters, trash the rest =====================
   In the "JC_STOCK_URL" Apps Script project (Portfolio backend), at the END of Code.gs.
   Per client folder in  Joshi's Corner - Client Uploads / Trade files | Ledger | DP holdings / <CLIENT CODE>,
   financial year = April to March:
     DP holdings    : previous FYs - the LAST statement of each FY (year-end holding) · current FY - the LAST 3
     Trades, Ledger : previous FYs - the ONE file with the fullest data of that FY  · current FY - the LAST 3 uploads
                      Any other file goes to trash ONLY if newer kept files cover every date it holds (the app merges all
                      trade / ledger files, each replacing its own date range) - so not one trade or entry is ever lost.
                      A file whose dates are not covered stays, and the log says "kept - dates not covered".
     Trash is recoverable for 30 days. App state backups are not touched.
   One time:  select  installPrune  -> Run.   Then it runs every night at about 02:00 IST.
   Dry run (nothing trashed, only the log):  select  prunePreview  -> Run. */
function prunePreview() { return pruneUploads_(true); }
function pruneUploads() { return pruneUploads_(false); }
function pruneDpHoldings() { return pruneUploads_(false); }          // old trigger name still works
function installPrune() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (/^prune(DpHoldings|Uploads)$/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('pruneUploads').timeBased().atHour(2).everyDays(1).inTimezone('Asia/Kolkata').create();
  return pruneUploads();
}
function installDpPrune() { return installPrune(); }
function fyOf_(d) { var y = +d.slice(0, 4), m = +d.slice(5, 7); return m >= 4 ? y : y - 1; }   // 2026-05-10 -> 2026 (FY 2026-27)
function pruneUploads_(dry) {
  var root = pfRoot_(), fyNow = fyOf_(Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd')), out = [];
  [['dp', PF_TYPES.dp], ['trade', PF_TYPES.trade], ['ledger', PF_TYPES.ledger]].forEach(function (T) {
    var it = root.getFoldersByName(T[1]); if (!it.hasNext()) return;
    var cf = it.next().getFolders(), kept = 0, trashed = 0, log = [];
    while (cf.hasNext()) {
      var f = cf.next(), fs = f.getFiles(), all = [];
      while (fs.hasNext()) { var x = fs.next(); if (!x.isTrashed() && /\.csv$/i.test(x.getName())) all.push(T[0] === 'dp' ? { f: x, d: dpAsOf_(x), t: x.getDateCreated().getTime() } : readUp_(x, T[0])); }
      if (!all.length) continue;
      var keep = T[0] === 'dp' ? keepDp_(all, fyNow) : keepRows_(all, fyNow), why = [];
      all.forEach(function (o) {
        if (keep[o.f.getId()]) { kept++; if (keep[o.f.getId()] === 'nc') why.push('kept ' + (o.lo || o.d) + '..' + (o.hi || '') + ' - dates not covered'); }
        else { if (!dry) o.f.setTrashed(true); trashed++; } });
      var nk = Object.keys(keep).length;
      if (nk < all.length || why.length) log.push(f.getName() + ': ' + all.length + ' -> ' + nk + (why.length ? ' (' + why.join('; ') + ')' : ''));
    }
    out.push(T[1] + ': kept ' + kept + ', ' + (dry ? 'would trash ' : 'moved to trash ') + trashed + (log.length ? ' · ' + log.join(' | ') : ''));
  });
  var msg = (dry ? 'PREVIEW - nothing trashed. ' : '') + out.join('\n');
  Logger.log(msg); return msg;
}
/* DP: previous FYs keep the newest statement of each FY, current FY keeps the newest 3 */
function keepDp_(all, fyNow) {
  all.sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.t - a.t; });
  var keep = {}, cur = 0, byFy = {};
  all.forEach(function (o) { var y = fyOf_(o.d);
    if (y >= fyNow) { if (cur < 3) { keep[o.f.getId()] = 1; cur++; } }
    else if (!byFy[y]) { byFy[y] = 1; keep[o.f.getId()] = 1; } });
  return keep;
}
/* Trade / ledger file -> its rows (date, exchange, entered-by-hand flag) */
function readUp_(file, type) {
  var o = { f: file, t: file.getDateCreated().getTime(), rows: [], bal: false, ex: {}, snap: false, lo: '', hi: '' };
  var a = Utilities.parseCsv(file.getBlob().getDataAsString()); if (!a.length) return o;
  var h = a[0].map(function (v) { return String(v).trim().toLowerCase(); });
  if (type === 'ledger' && h[0] === 'client code') { o.bal = true; return o; }          // balance-only file
  for (var i = 1; i < a.length; i++) { var d = String(a[i][0] || '').trim(); if (!/^\d{4}-\d\d-\d\d$/.test(d)) continue;
    var ex = type === 'trade' ? String(a[i][2] || '').trim().toUpperCase() : '', man = type === 'trade' && String(a[i][12] || '').trim().toLowerCase() === 'entered';
    o.rows.push({ d: d, ex: ex, man: man }); o.ex[ex] = 1; if (man) o.snap = true;
    if (!o.lo || d < o.lo) o.lo = d; if (!o.hi || d > o.hi) o.hi = d; }
  return o;
}
/* the same rule the app uses when it loads the files (oldest first): a later file B replaces row x of the client
   if x.d is in B's date range, on B's exchange(s), and x was not entered by hand unless B is a full trade-book snapshot */
function covers_(B, x) { if (B.bal || !B.lo || x.d < B.lo || x.d > B.hi) return false;
  if (x.man && !B.snap) return false;
  return !!(B.ex[''] || !x.ex || B.ex[x.ex]); }
function keepRows_(all, fyNow) {
  all.sort(function (a, b) { return b.t - a.t; });                                     // newest upload first
  var keep = {}, K = [], cur = 0, best = {};
  all.forEach(function (o) { var y = fyOf_(o.hi || Utilities.formatDate(new Date(o.t), 'Asia/Kolkata', 'yyyy-MM-dd'));
    if (y >= fyNow) { if (cur < 3) { keep[o.f.getId()] = 1; cur++; } }
    else { var n = o.rows.filter(function (r) { return fyOf_(r.d) === y; }).length;      // fullest file of that FY
      if (!best[y] || n > best[y].n) best[y] = { n: n, o: o }; } });
  Object.keys(best).forEach(function (y) { keep[best[y].o.f.getId()] = 1; });
  for (var i = 0; i < all.length; i++) { var o = all[i];
    if (keep[o.f.getId()]) { K.push(o); continue; }
    var later = K.filter(function (k) { return k.t > o.t; }), ok;
    if (o.bal) ok = all.some(function (k) { return k.t > o.t && keep[k.f.getId()]; });       // an older balance-only file is always overridden
    else {
      var older = all.slice(i + 1).filter(function (p) { return !p.bal; }), need = o.rows.slice();
      older.forEach(function (p) { p.rows.forEach(function (x) { if (covers_(o, x)) need.push(x); }); });   // what this file erases must stay erased
      ok = need.every(function (x) { return later.some(function (k) { return covers_(k, x); }); });
    }
    if (!ok) { keep[o.f.getId()] = 'nc'; K.push(o); }
  }
  return keep;
}
/* "Holding as on" date of a saved DP CSV (3rd column of the first data row), else the upload date */
function dpAsOf_(file) {
  try {
    var lines = file.getBlob().getDataAsString().split(/\r?\n/), row = (lines[1] || '').split(',');
    var v = String(row[2] || '').replace(/"/g, '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  } catch (e) { }
  return Utilities.formatDate(file.getDateCreated(), 'Asia/Kolkata', 'yyyy-MM-dd');
}


/* ===================== Master Google Sheet "JC Logic & Formula Reference" =====================
   GET ?action=params -> { ok, at, params: { KEY: value } }          (tab Parameters)
   GET ?action=rules  -> { ok, at, rules: [ { 'Rule ID':…, Stage, Side, Left, … } ] }   (tab Rules — your own conditions)
   Read with the script owner's Drive access (no new permission), cached 10 min, so a sheet edit reaches the apps within 10 minutes.
   Pages and jobs fall back to data/params.json / data/rules.json, then to their built-in values. */
var PARAMS_SHEET_ID = '1XCFbXaUEs5cs9hii09dXg5zDweEaYsXnb-ORAzzK7Fg', PARAMS_GID = '1652969610', RULES_GID = '2050886606';
function sheetRows_(gid) {
  var r = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + PARAMS_SHEET_ID + '/export?format=csv&gid=' + gid,
    { muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
  if (r.getResponseCode() !== 200) throw new Error('sheet ' + r.getResponseCode());
  return Utilities.parseCsv(r.getContentText());
}
function paramsGet_() {
  var c = CacheService.getScriptCache(), hit = c.get('jc_params_v1'); if (hit) return hit;
  try {
    var rows = sheetRows_(PARAMS_GID), p = {}, n = 0;
    for (var i = 1; i < rows.length; i++) {
      var k = String(rows[i][0] || '').trim(), v = String(rows[i][1] || '').trim();
      if (!/^[A-Z][A-Z0-9_]+$/.test(k) || v === '') continue;
      var x = Number(v.replace(/,/g, '')); p[k] = isFinite(x) && /^-?[\d.,]+$/.test(v) ? x : v; n++;
    }
    var out = JSON.stringify({ ok: true, n: n, at: new Date().toISOString(), params: p });
    if (n) c.put('jc_params_v1', out, 600);
    return out;
  } catch (e) { return JSON.stringify({ error: String(e) }); }
}
function rulesList_() {   /* every filled row of the Rules tab (all statuses; the engine keeps only Live ones) */
  var rows = sheetRows_(RULES_GID), h = rows[0].map(function (x) { return String(x).trim(); }), out = [];
  for (var i = 1; i < rows.length; i++) {
    var o = {}; h.forEach(function (k, j) { if (k) o[k] = String(rows[i][j] == null ? '' : rows[i][j]).trim(); });
    if (o['Rule ID'] && o['Left']) out.push(o);
  }
  return out;
}
function rulesGet_() {
  var c = CacheService.getScriptCache(), hit = c.get('jc_rules_v1'); if (hit) return hit;
  try { var r = rulesList_(), out = JSON.stringify({ ok: true, n: r.length, at: new Date().toISOString(), rules: r }); c.put('jc_rules_v1', out, 600); return out; }
  catch (e) { return JSON.stringify({ error: String(e) }); }
}
function rulesLive_() { try { var j = JSON.parse(rulesGet_()); return j.rules || []; } catch (e) { return []; } }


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
