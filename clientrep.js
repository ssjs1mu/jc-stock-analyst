/* Joshi's Corner — Client Reports: personalised Morning Update (auto-built 08:45 IST) and Closing Bell (auto-built 16:00 IST) for each watchlist (= one client).
   Per stock: conviction rate (stocks are sorted by it), trend and its road-map (where the trend turns), day-trading verdict — TRADE with levels or AVOID — brief view,
   and a news diary from Google News. Everything is computed here in the browser from delayed Yahoo data with the same engine as X-ray and Today's Calls.
   PRIVACY: client names and watchlists never leave this browser / your own Google Drive (the existing watchlist sync); nothing is written to the public repository.
   The automatic build runs while this page is open (a closed browser cannot build anything); otherwise press the button — a list of 15 stocks takes about a minute.
   Rule-based research input — not investment advice and not a guaranteed outcome. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const E = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => typeof v === 'number' && isFinite(v);
  const f2 = (v, d) => (num(v) ? Number(v).toLocaleString('en-IN', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) : '—');
  const sg = (v, d) => (num(v) ? (v >= 0 ? '+' : '') + v.toFixed(d == null ? 2 : d) : '—');
  const LS = 'jc_cr_v1', LSC = 'jc_cr_cache_v1';
  const ist = () => new Date(Date.now() + 19800000), istDay = () => ist().toISOString().slice(0, 10), istMinNow = () => ist().getUTCHours() * 60 + ist().getUTCMinutes();
  let P = { names: {}, auto: true }; try { P = Object.assign(P, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) { }
  const saveP = () => { try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) { } };
  let CACHE = {}; try { CACHE = JSON.parse(localStorage.getItem(LSC) || '{}') || {}; } catch (e) { }
  const saveC = () => { try { const k = Object.keys(CACHE).sort(); while (k.length > 14) delete CACHE[k.shift()]; localStorage.setItem(LSC, JSON.stringify(CACHE)); } catch (e) { try { CACHE = {}; localStorage.removeItem(LSC); } catch (e2) { } } };
  const R = { busy: false, msg: '', cur: null, mode: 'morning', listId: null, prog: '' };

  /* ---------- analysis of one stock ---------- */
  const FLAGS = [[/result|earning|profit|loss|q[1-4]\b|quarter/i, 'Results'], [/order|contract|wins|bags|awarded/i, 'Order / contract'], [/upgrade|downgrade|target price|rating|initiat/i, 'Broker call'], [/block deal|bulk deal|stake|promoter|pledge/i, 'Stake / deal'], [/dividend|bonus|split|buyback|rights issue/i, 'Corporate action'], [/sebi|probe|raid|fraud|penalty|fine|notice|ed \b/i, 'Regulatory'], [/merger|acquisition|acquire|demerger|takeover|ipo|listing/i, 'M&A / listing']];
  async function getNews(base, hours) {
    try {
      const items = await fetchNews(base), now = Date.now(), out = [];
      items.forEach((it) => { const t = Date.parse(it.date) || 0; if (!t || now - t > hours * 3600e3) return; const m = /^(.*) - ([^-]+)$/.exec(it.title || ''), title = m ? m[1] : it.title, src = m ? m[2] : ''; const flags = FLAGS.filter((f) => f[0].test(title)).map((f) => f[1]); out.push({ t, title, src, flags, link: it.link }); });
      return out.sort((a, b) => b.t - a.t).slice(0, 4);
    } catch (e) { return null; }
  }
  function conviction(d) {
    const p = d.plan, pts = p && p.pts ? p.pts : []; let S = p && num(p.score) ? p.score : 0;
    if (!pts.length) { const x = d.x; S = (x.c > x.e20 ? 1 : -1) + (x.e20 > x.e50 ? 1 : -1) + (num(x.rsi) ? (x.rsi > 55 ? 1 : x.rsi < 45 ? -1 : 0) : 0); }
    const tot = pts.reduce((a, q) => a + Math.abs(q.v), 0), same = pts.reduce((a, q) => a + (q.v * S > 0 ? Math.abs(q.v) : 0), 0), agree = tot ? same / tot : 0.5;
    let conv = Math.round(Math.min(1, Math.abs(S) / 9) * 60 + agree * 40), dir = S > 1.5 ? 'Bullish' : S < -1.5 ? 'Bearish' : 'Neutral';
    const ts = d.trend ? ({ up: 1, pull: 1, brk: 1, ext: 1, top: 0, acc: 0, dead: -1, down: -1, dist: -1, side: 0 }[d.trend.type] || 0) : 0;
    if (ts && dir !== 'Neutral' && (ts > 0) !== (S > 0)) { conv = Math.round(conv * 0.6); dir = 'Mixed (day vs trend)'; }
    return { S, conv, dir };
  }
  function stanceOf(T, cv, d) {
    const ns = T.ordered[0] ? T.ordered[0][0] : null, inv = T.invalid;
    switch (T.type) {
      case 'up': return ['Positive', 'g', `Hold; add only on dips that hold ${f2(inv)}. Stop-loss below ${f2(inv)}.`];
      case 'pull': return ['Positive — pull-back', 'g', `Pull-back inside an up-trend: accumulate near support while ${f2(inv)} holds; exit below it.`];
      case 'brk': return ['Positive — fresh breakout', 'g', `Breakout from a base: hold; it fails on a close back below ${f2(inv)}.`];
      case 'ext': return ['Positive but stretched', 'a', `Avoid chasing; protect profits with a stop under ${f2(inv)}.`];
      case 'top': return ['Cautious — topping risk', 'r', `Book part profits; trend breaks below ${f2(inv)}.`];
      case 'acc': return ['Neutral → positive', 'a', `Base/accumulation: wait for a close above ${f2(T.hi20)} on volume before adding.`];
      case 'dead': return ['Negative — relief bounce', 'r', `Avoid fresh buying; rallies toward ${f2(inv)} are for lightening. Weakness below ${ns ? f2(ns) : 'recent lows'}.`];
      case 'down': return ['Negative', 'r', `Avoid; no base yet. Reconsider only above ${f2(inv)}.`];
      case 'dist': return ['Cautious', 'r', `Sellers quietly stronger; a close below ${f2(T.lo20)} confirms weakness.`];
      default: return ['Neutral', 'a', `Range ${f2(T.lo20)} – ${f2(T.hi20)}: wait for a close beyond it.`];
    }
  }
  function roadmap(T, d) {
    const lv = (a) => a.slice(0, 3).map((s) => f2(s[0])).join(' · ');
    if (T.kind === 'down') return { up: T.invalid, dn: T.ordered[0] ? T.ordered[0][0] : null, txt: `Trend turns <b>bullish only above ${f2(T.invalid)}</b> (last lower high), confirmed by volume. Weakness resumes below ${T.ordered[0] ? f2(T.ordered[0][0]) : 'recent lows'}${T.ordered.length ? '; support zones: ' + lv(T.ordered) : ''}.` };
    if (T.kind === 'up') return { up: T.ordered[0] ? T.ordered[0][0] : null, dn: T.invalid, txt: `Trend <b>stays bullish while above ${f2(T.invalid)}</b>; it turns <b>bearish on a close below it</b>. Resistance / stall zones: ${T.ordered.length ? lv(T.ordered) : 'none above (all-time or 52-week high zone)'}.` };
    return { up: T.hi20, dn: T.lo20, txt: `Range-bound: turns <b>bullish above ${f2(T.hi20)}</b>, <b>bearish below ${f2(T.lo20)}</b> (closing basis, ideally on 1.5× volume).` };
  }
  function dayBox(d) {
    const p = d.plan; if (d.idx) return { go: false, why: ['not applicable to indices'], lv: [] };
    const piv = d.piv, lv = [['R1', piv.R1], ['CPR top', piv.cprTop], ['Pivot', piv.P], ['CPR bottom', piv.cprBot], ['S1', piv.S1], ['Prev high', d.x.h], ['Prev low', d.x.l]].filter((q) => num(q[1])).sort((a, b) => b[1] - a[1]);
    if (!p) return { go: false, why: ['plan unavailable'], lv };
    if (p.sides && p.sides.length) { const s = p.sides[0]; return { go: true, side: s.dir > 0 ? 'BUY' : 'SELL', entry: s.entry, sl: s.sl, t1: s.t1, t2: s.t2, rr: s.rr1, grade: p.grade, lv }; }
    return { go: false, why: p.reasons && p.reasons.length ? p.reasons : ['confluence not met'], lv, score: p.score };
  }
  async function today(d, mkt) { // Closing Bell: what happened to this morning's plan
    try {
      const k = d.hist.length - 1, last = d.hist[k], td = istDay(); if (!last || last.date !== td || !d.sbars || d.sbars.length < 25 || d.idx) return null;
      const pl = JCE.dayPlanFor(d.hist, k - 1, mkt || {}); if (!pl || !pl.sides || !pl.sides.length) return { call: false };
      const sd = pl.sides[0], ev = JCE.evalDay(sd, d.sbars, pl.atr, true);
      return { call: true, side: sd.side, entry: sd.entry, sl: sd.sl, t1: sd.t1, t2: sd.t2, state: ev.state, R: ev.R, retPct: ev.retPct };
    } catch (e) { return null; }
  }
  const dayMove = (d) => (num(d.chg) ? d.chg : null);
  async function analyse(sym, mode, mkt) {
    const yf = symYf(sym), base = symBase(sym);
    try {
      const [d, news] = await Promise.all([window.jcXrayApi.load(yf), getNews(base, mode === 'morning' ? 96 : 30)]);
      if (d.err) return { sym: base, err: d.err, news };
      const T = window.jcXrayApi.trendData(d); if (!T) return { sym: base, err: 'not enough history', news };
      d.trend = T; const cv = conviction(d), st = stanceOf(T, cv, d), rm = roadmap(T, d), day = dayBox(d), tdy = mode === 'closing' ? await today(d, mkt) : null;
      const pos = num(d.dayH) && num(d.dayL) && d.dayH > d.dayL ? (d.cmp - d.dayL) / (d.dayH - d.dayL) : null;
      return { sym: base, name: d.name || base, cmp: d.cmp, chg: dayMove(d), conv: cv.conv, dir: cv.dir, S: cv.S, T, st, rm, day, tdy, news, pos, rv: d.x.rv, rsi: d.x.rsi, hi52: d.hi52, lo52: d.lo52, piv: d.piv, atr: d.x.atr, e20: d.x.e20, e50: d.x.e50, e200: d.x.e200, hi20: d.x.hi20, lo20: d.x.lo20, ph: d.x.h, pl: d.x.l, pc: d.x.c };
    } catch (e) { return { sym: base, err: (e && e.message) || 'fetch failed', news: null }; }
  }

  /* ---------- report HTML ---------- */
  const CSS = `.cr{font:12px/1.45 'Segoe UI',-apple-system,Roboto,sans-serif;color:#0a1430;max-width:900px;margin:0 auto;background:#fff}
  .cr *{box-sizing:border-box}.cr .crhd{background:linear-gradient(120deg,#17388a,#0b1d4d);color:#fff;padding:14px 18px;border-bottom:3px solid #c9a24a;-webkit-print-color-adjust:exact;print-color-adjust:exact}.cr .crhd b{font-size:20px;letter-spacing:.3px;display:block}.cr .crhd small{opacity:.85;font-weight:600}.cr .crhd .rt{float:right;text-align:right;font-size:11px;opacity:.95}
  .cr h3{margin:14px 0 6px;font-size:13.5px;color:#0b2260;border-bottom:2px solid #c9a24a;padding-bottom:3px}.cr .pad{padding:0 14px 14px}.cr .mk{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:10px 0}.cr .mk div{border:1px solid #d6def0;border-radius:8px;padding:5px 8px;background:#f6f8fd}.cr .mk small{display:block;font-size:9.5px;letter-spacing:.06em;color:#5a6a8e;font-weight:800}.cr .mk b{font-size:13px}
  .cr table{width:100%;border-collapse:collapse}.cr th{text-align:left;font-size:10px;letter-spacing:.05em;color:#5a6a8e;border-bottom:1px solid #cdd6ea;padding:4px 5px}.cr td{padding:4px 5px;border-bottom:1px solid #e7ecf6;vertical-align:top}
  .cr .g{color:#08783a}.cr .r{color:#c0102e}.cr .a{color:#a86a00}.cr .bar{display:inline-block;width:60px;height:7px;border-radius:4px;background:#e3e8f4;vertical-align:middle;margin-right:5px;overflow:hidden}.cr .bar i{display:block;height:100%;background:#2b59c3}
  .cr .chip{display:inline-block;font-size:10px;font-weight:900;padding:2px 8px;border-radius:99px;background:#e6ebf7;color:#34456a;letter-spacing:.3px}.cr .chip.g{background:#c9f0da;color:#06612f}.cr .chip.r{background:#fbd0d8;color:#a10b27}.cr .chip.a{background:#fdeab6;color:#7a4b00}
  .cr .card{border:1px solid #cdd6ea;border-radius:10px;margin:9px 0;overflow:hidden;break-inside:avoid;page-break-inside:avoid}.cr .crh{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 11px;background:#eef2fb;border-bottom:1px solid #cdd6ea;flex-wrap:wrap}.cr .crh b{font-size:14px}.cr .crc{padding:8px 11px}.cr .crc p{margin:4px 0}
  .cr .go{border-radius:8px;padding:6px 9px;margin:6px 0}.cr .go.g{background:#e3f6ec}.cr .go.r{background:#fde6ea}.cr .go.n{background:#eef1f8}.cr .go b{font-size:13px}.cr .lv{display:flex;gap:6px;flex-wrap:wrap;margin-top:3px}.cr .lv span{background:#fff;border:1px solid #d6def0;border-radius:6px;padding:1px 6px;font-size:10.5px}
  .cr .nw{margin:2px 0;font-size:11.5px}.cr .nw small{color:#5a6a8e}.cr .ft{font-size:10px;color:#5a6a8e;border-top:1px solid #cdd6ea;margin-top:12px;padding-top:6px}
  @media(max-width:700px){.cr .mk{grid-template-columns:repeat(2,1fr)}.cr table{font-size:11px}}
  .cr .crhd{background:linear-gradient(180deg,#fffdf6,#fff8e6)!important;border:3px double #D4AF37!important;outline:1px solid #E4C97A;outline-offset:3px;border-radius:14px;margin:12px 14px}.cr .crhd,.cr .crhd b,.cr .crhd small,.cr .crhd .rt{color:#6b5314!important}
  .cr h3{color:#8A6D1F!important;letter-spacing:.06em;text-transform:uppercase;border-bottom-color:#C7A03C!important}.cr .card{border:2px solid #D4AF37!important;border-radius:14px!important;background:linear-gradient(180deg,#fffdf6,#fff8e6)}.cr .crh{background:#f6ecc9!important}
  .cr th{background:#f6ecc9;color:#6b5314!important}.cr .olWrap{padding:0}.cr .olF h3{text-transform:none}
  @media print{.cr{max-width:none}.cr .card{break-inside:avoid}}`;
  function mktStrip() {
    try {
      const C = window.jdCtx && window.jdCtx(); if (!C) return ''; const q = C.S.q, md = C.moodScore(), g = (s) => q[s] && q[s].p != null ? q[s] : null;
      const it = (n, s, dp) => { const x = g(s); if (!x) return ''; const p = x.pc ? (x.p - x.pc) / x.pc * 100 : null; return `<div><small>${n}</small><b>${f2(x.p, dp)}</b> <span class="${p >= 0 ? 'g' : 'r'}">${p == null ? '' : sg(p) + '%'}</span></div>`; };
      return `<div class="mk">${it('NIFTY 50', '^NSEI', 2)}${it('BANK NIFTY', '^NSEBANK', 2)}${it('SENSEX', '^BSESN', 2)}${it('INDIA VIX', '^INDIAVIX', 2)}${it('USD / INR', 'USDINR=X', 3)}${it('BRENT', 'BZ=F', 2)}${md ? `<div><small>MARKET MOOD</small><b>${md.score} / 100</b> <span>${C.moodLabel(md.score)[0].toLowerCase()}</span></div>` : ''}${it('US 10Y', '^TNX', 2)}</div>`;
    } catch (e) { return ''; }
  }
  const ago = (t) => { const m = Math.max(1, Math.round((Date.now() - t) / 60000)); return m < 90 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; };
  function reportHTML(listName, client, recs, mode, note, frames) {
    const dt = ist(), dstr = dt.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), tstr = dt.toISOString().slice(11, 16);
    const ok = recs.filter((r) => !r.err).sort((a, b) => b.conv - a.conv || Math.abs(b.S) - Math.abs(a.S)), bad = recs.filter((r) => r.err);
    const title = mode === 'morning' ? 'Morning Update' : 'Closing Bell';
    const glance = ok.map((r, i) => `<tr><td>${i + 1}</td><td><b>${E(r.sym)}</b></td><td>${f2(r.cmp)}</td><td class="${(r.chg || 0) >= 0 ? 'g' : 'r'}">${sg(r.chg)}%</td><td><span class="bar"><i style="width:${r.conv}%"></i></span><b>${r.conv}%</b> <small>${r.dir}</small></td><td><span class="chip ${r.st[1]}">${E(r.st[0])}</span></td><td>${r.day.go ? `<b class="${r.day.side === 'BUY' ? 'g' : 'r'}">${r.day.side}</b> ${f2(r.day.entry)}` : '<b class="a">AVOID</b>'}</td><td>${E(r.T.state.replace('UPTREND — ', '↑ ').replace('DOWNTREND — ', '↓ ').replace('SIDEWAYS — ', '↔ '))}</td></tr>`).join('');
    const card = (r) => {
      const dbx = r.day.go
        ? `<div class="go ${r.day.side === 'BUY' ? 'g' : 'r'}"><b>DAY TRADE: ${r.day.side === 'BUY' ? '▲ BUY' : '▼ SELL'}</b> (grade ${E(r.day.grade)}) — enter on a 5-minute close ${r.day.side === 'BUY' ? 'above' : 'below'} <b>${f2(r.day.entry)}</b> · stop-loss <b class="r">${f2(r.day.sl)}</b> · target 1 <b class="g">${f2(r.day.t1)}</b> · target 2 <b class="g">${f2(r.day.t2)}</b> · R:R ${num(r.day.rr) ? r.day.rr.toFixed(1) : '—'}. Square off by 3:15 PM; skip it if the stock gaps beyond the entry.</div>`
        : `<div class="go n"><b>DAY TRADE: AVOID</b> — ${E((r.day.why || []).join(' · '))}.${r.day.lv.length ? `<div class="lv">${r.day.lv.map((l) => `<span>${E(l[0])} ${f2(l[1])}</span>`).join('')}</div>` : ''}</div>`;
      const tdy = mode === 'closing' && r.tdy ? `<p><b>Today:</b> ${sg(r.chg)}% · closed in the ${r.pos == null ? '' : r.pos >= 0.66 ? 'top third' : r.pos <= 0.33 ? 'bottom third' : 'middle'} of the day range${num(r.rv) ? ' · volume ' + r.rv.toFixed(1) + '× average' : ''}. ${r.tdy.call ? `Morning plan (${r.tdy.side} above ${f2(r.tdy.entry)}): <b>${E({ T2: 'Target 2 reached', T1: 'Target 1 reached', SL: 'Stop-loss hit', NT: 'not triggered', SKIP: 'skipped (gap/chase)', WAIT: 'not triggered', LIVE: 'still open', 'EOD+': 'closed in profit at the bell', 'EOD−': 'closed at a loss at the bell' }[r.tdy.state] || r.tdy.state)}</b>${r.tdy.state !== 'NT' && r.tdy.state !== 'SKIP' && r.tdy.state !== 'WAIT' && num(r.tdy.R) ? ' (' + sg(r.tdy.R, 2) + 'R)' : ''}.` : 'No day-trade call was issued today.'}</p>` : mode === 'closing' ? `<p><b>Today:</b> ${sg(r.chg)}%${num(r.rv) ? ' · volume ' + r.rv.toFixed(1) + '× average' : ''}.</p>` : '';
      const nw = r.news && r.news.length ? `<p class="nw">📰 <b>${E(r.news[0].title)}</b> <small>${E(r.news[0].src)} · ${ago(r.news[0].t)}${r.news.length > 1 ? ' · +' + (r.news.length - 1) + ' more in the News Diary' : ''}</small></p>` : '<p class="nw"><small>📰 No fresh headlines found.</small></p>';
      return `<div class="card"><div class="crh"><span><b>${E(r.sym)}</b> <small>${E(r.name)}</small> &nbsp; ${f2(r.cmp)} <b class="${(r.chg || 0) >= 0 ? 'g' : 'r'}">${sg(r.chg)}%</b></span><span><span class="bar"><i style="width:${r.conv}%"></i></span><b>Conviction ${r.conv}%</b> <small>${r.dir}</small> &nbsp; <span class="chip ${r.st[1]}">${E(r.st[0])}</span></span></div>
        <div class="crc"><p><b>View:</b> trend — <b>${E(r.T.state)}</b>. ${E(r.st[2])}</p>${tdy}${dbx}
        <p><b>Trend road-map:</b> ${r.rm.txt}</p>${r.T.ev[0] ? `<p><small>${r.T.ev[0]}</small></p>` : ''}${nw}</div></div>`;
    };
    const diary = ok.concat(bad).filter((r) => r.news && r.news.length).map((r) => `<h4 style="margin:8px 0 2px;font-size:12px">${E(r.sym)}</h4>` + r.news.map((n) => `<div class="nw">• ${E(n.title)} <small>— ${E(n.src)} · ${ago(n.t)}${n.flags.length ? ' · <b>' + n.flags.map(E).join(', ') + '</b>' : ''}</small></div>`).join('')).join('') || '<div class="nw"><small>No news found in the window for these stocks (or the news feed was unreachable).</small></div>';
    return `<div class="cr"><div class="crhd"><span class="rt">${E(dstr)}<br>built ${tstr} IST</span><b>Joshi’s Corner · SSJ Finance</b><small>${title} — prepared for <b>${E(client || listName)}</b> · watchlist “${E(listName)}” · ${recs.length} stocks</small></div><div class="pad">
      ${note ? `<p style="background:#fff8e1;border:1px solid #ecd88a;border-radius:8px;padding:6px 10px"><b>Note:</b> ${E(note)}</p>` : ''}${frames || mktStrip()}<!--BSA-->
      <h3>Watchlist at a glance — sorted by conviction</h3><div style="overflow-x:auto"><table><thead><tr><th>#</th><th>Stock</th><th>CMP</th><th>Day</th><th>Conviction</th><th>Stance</th><th>Day trade</th><th>Trend</th></tr></thead><tbody>${glance}</tbody></table></div>
      <p style="font-size:10.5px;color:#5a6a8e;margin:4px 0">Conviction = how strongly and how consistently trend, ADX, RSI, MACD, volume, CPR and the 20-day range agree (0–100). It measures agreement of signals, not the chance of profit.</p>
      <h3>${mode === 'morning' ? 'Stock-by-stock views, levels and road-map for today' : 'Stock-by-stock review of today and road-map for the next session'}</h3>${ok.map(card).join('')}
      ${bad.length ? `<p><small>Could not analyse: ${bad.map((r) => E(r.sym) + ' (' + E(r.err) + ')').join(', ')}.</small></p>` : ''}
      <h3>News diary</h3>${diary}
      <!--SRCH--><div class="ft"><b>Important:</b> prepared from delayed market data with fixed, rule-based formulas. It is research information for discussion with your adviser — not investment advice, not a recommendation to buy or sell and not a guarantee of any outcome. Levels can fail; markets carry risk. Decide your position size and stop-loss yourself, and review before acting. Past behaviour of a stock does not assure future results.</div></div></div>`;
  }

  /* ---------- building ---------- */
  /* STRICTLY LOCKED: client reports use only the stock list saved on the client record (Drive, behind the admin passcode). Terminal watchlists are never used here. */
  const CDs = () => (window.jcClients && window.jcClients.S) || null;
  const isOpen = () => true;
  /* MERGED: every terminal watchlist + every linked client. A linked client keeps its own stored (backed-up) stock list; an unlinked watchlist uses the terminal list and can be reported on screen but not sent on Telegram until linked in Client dashboards. */
  const listsAll = () => {
    const c = CDs(), cl = c && c.ok ? (c.clients || []) : [], out = [], seen = new Set();
    let T = []; try { if (typeof wlEnsure === 'function') wlEnsure(); T = (typeof WL !== 'undefined' && WL.store && WL.store.lists) || []; } catch (e) { }
    T.forEach((l) => { const x = cl.find((k) => k.listId === l.id); seen.add(l.id); out.push({ id: l.id, cid: x ? x.id : '', name: (x && x.name) || l.name, syms: ((x && x.syms) || l.syms || []).slice(), chat: x ? x.chat || '' : '', linked: !!x }); });
    cl.forEach((x) => { const id = x.listId || x.id; if (!seen.has(id)) out.push({ id, cid: x.id, name: x.name || x.listName, syms: (x.syms || []).slice(), chat: x.chat || '', linked: true }); });
    return out;
  };
  /* which watchlists the bulk / automatic builds cover (ticked in the table); a list never ticked or unticked counts as ticked */
  /* Telegram-linked client (has a chat id): built automatically 08:45 / 16:00 and its dashboard goes to Telegram from the server every trading day.
     Not linked: never built automatically - only when you tick it (or open it) and press build. */
  const tgOn = (l) => !!(l && l.linked && l.chat);
  const isSel = (id) => { const l = listsAll().find((x) => x.id === id); if (tgOn(l)) return !P.sel || P.sel[id] !== false; return !!(P.sel && P.sel[id] === true); };
  const selIds = () => listsAll().filter((l) => isSel(l.id) && l.syms.length).map((l) => l.id);
  const setP = (v) => { R.pct = Math.min(100, (R.base || 0) + (R.span == null ? 100 : R.span) * v / 100); };
  async function build(list, mode, quiet) {
    const syms = (list.syms || []).slice(); if (!syms.length) return null;
    setP(2); R.stage = 'Reading market data'; paintStatus();
    let mkt = {}; try { mkt = (await wlMkt(false)) || {}; } catch (e) { }
    setP(5);
    const out = [], q = syms.slice(); let n = 0;
    const w = async () => { while (q.length) { const s = q.shift(); out.push(await analyse(s, mode, mkt)); n++; setP(5 + 85 * n / syms.length); R.stage = 'Analysing stocks'; R.prog = `${list.name}: ${n}/${syms.length} stocks`; if (!quiet) paintStatus(); else await new Promise((r) => setTimeout(r, 2500)); } };
    await Promise.all(quiet ? [w()] : [w(), w(), w()]);
    setP(92); R.stage = 'Adding the day’s outlook and calls'; paintStatus();
    let frames = ''; try { if (window.jcOutlook) frames = await window.jcOutlook.snapshot(mode); } catch (e) { }
    const html = reportHTML(list.name, list.name, out, mode, P.notes && P.notes[list.id], frames);
    let xl = null; try { if (window.JCXL) xl = window.JCXL.rows(out, mode); } catch (e) { }
    CACHE[istDay() + '|' + mode + '|' + list.id] = { t: Date.now(), html, xl, n: out.length, bad: out.filter((r) => r.err).length }; saveC(); setP(100);
    return html;
  }
  async function run(listIds, mode, auto) {
    if (R.busy) return; R.auto = !!auto; R.busy = true; R.mode = mode; R.msg = 'Building…'; R.pct = 0; R.base = 0; R.span = 100; paintStatus();
    try { let last = null; for (let li = 0; li < listIds.length; li++) { const id = listIds[li]; const l = listsAll().find((x) => x.id === id); if (!l) continue; R.base = 100 * li / listIds.length; R.span = 100 / listIds.length; const h = await build(l, mode, R.auto); if (h) { last = id; } } R.msg = last ? 'Done ' + ist().toISOString().slice(11, 16) + ' IST' : 'Nothing to build — the list is empty.'; if (last) { R.cur = { id: last, mode }; } }
    catch (e) { R.msg = 'Failed: ' + ((e && e.message) || e); } finally { R.busy = false; R.prog = ''; R.pct = null; paint(); }
  }
  function openPrint(html) {
    const old = $('crFrame'); if (old) old.remove(); const f = document.createElement('iframe'); f.id = 'crFrame'; f.style.cssText = 'position:fixed;left:0;top:0;width:210mm;height:297mm;border:0;opacity:0;pointer-events:none;z-index:-1'; document.body.appendChild(f);
    const d = f.contentWindow.document; d.open(); d.write(`<!doctype html><html><head><meta charset="utf-8"><title>Client report ${istDay()}</title><style>@page{size:A4;margin:10mm}body{margin:0}${CSS}</style></head><body>${html}</body></html>`); d.close();
    setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { alert('Print failed: ' + e.message); } }, 500);
  }

  /* ---------- panel ---------- */
  function paintStatus() {
    const el = $('crSt'); if (el) el.innerHTML = R.busy ? `⏳ ${E(R.prog || R.msg)}` : E(R.msg || '');
    const pg = $('crPg'); if (!pg) return;
    if (!R.busy) { pg.innerHTML = ''; return; }
    const v = Math.round(R.pct || 0);
    pg.innerHTML = `<div style="background:#fffdf6;border:2px solid #D4AF37;border-radius:12px;padding:10px 14px;margin:8px 0"><div style="display:flex;justify-content:space-between;align-items:baseline;font-weight:700"><span>${E(R.stage || 'Building report')}${R.prog ? ' · ' + E(R.prog) : ''}</span><span style="font-size:22px;color:#14306e;font-variant-numeric:tabular-nums">${v}%</span></div><div style="height:10px;border-radius:6px;background:#e8ecf6;overflow:hidden;margin-top:6px"><i style="display:block;height:100%;width:${v}%;background:linear-gradient(90deg,#D4AF37,#f4dc8d);transition:width .3s"></i></div><small style="color:#52607f">Please wait — the report appears here when it reaches 100%.</small></div>`;
  }
  function paint() {
    const el = $('pClient'); if (!el || !el.classList.contains('active')) return; const L = listsAll(), td = istDay(), open = isOpen();
    if (!R.listId || !L.find((l) => l.id === R.listId)) R.listId = L[0] && L[0].id;
    const key = (m, id) => CACHE[td + '|' + m + '|' + id], cur = L.find((l) => l.id === R.listId), kc = cur ? key(R.mode, cur.id) : null;
    if (cur && window.jcOutlook) window.jcOutlook.setList({ id: cur.id, name: cur.name, syms: cur.syms }); else if (window.jcOutlook) window.jcOutlook.setList(null);
    const tm = (c) => new Date(c.t + 19800000).toISOString().slice(11, 16);
    const rows = L.map((l) => { const a = key('morning', l.id), b = key('closing', l.id); return `<tr><td><input type="checkbox" data-crsel="${E(l.id)}" ${isSel(l.id) ? 'checked' : ''} title="Include in bulk / automatic builds"></td><td><button class="crName" data-crpop="${E(l.id)}" title="Stocks, rename, Telegram invite">${E(l.name)} <span>${l.syms.length}</span></button></td><td>${l.syms.length}</td><td>${l.linked ? (l.chat ? '<span title="Built automatically 08:45 &amp; 16:00 IST; the server sends the dashboard on Telegram every trading day (morning once the Morning Sunrise is out, closing once the Evening Breeze is out)">✓ linked · auto + 📨</span>' : '<small style="color:#b3261e">no chat id - not auto</small>') : '<small style="color:#8a94ad" title="Not on Telegram: built only when you tick it and press build (or open it)">not linked · on selection</small>'}</td><td>${a ? `<button class="ghostBtn" data-cropen="morning|${E(l.id)}">Open ${tm(a)}</button>` : '<small>—</small>'}</td><td>${b ? `<button class="ghostBtn" data-cropen="closing|${E(l.id)}">Open ${tm(b)}</button>` : '<small>—</small>'}</td></tr>`; }).join('');
    const body = !L.length ? `<div class="note">No watchlist yet — add one below.</div>${addBox()}`
      : `${addBox()}${editBox(cur)}<div class="bar2"><label>Watchlist <select class="sel" id="crList">${L.map((l) => `<option value="${E(l.id)}" ${l.id === R.listId ? 'selected' : ''}>${E(l.name)} (${l.syms.length})</option>`).join('')}</select></label>
        <button class="goBtn ${R.mode === 'morning' ? 'on' : ''}" data-crrun="morning" ${R.busy ? 'disabled' : ''}>☀ Morning Update</button><button class="goBtn ${R.mode === 'closing' ? 'on' : ''}" data-crrun="closing" ${R.busy ? 'disabled' : ''}>🔔 Closing Bell</button><button class="ghostBtn" data-crrun="all" ${R.busy || !selIds().length ? 'disabled' : ''}>Build ${R.mode === 'closing' ? 'Closing Bell' : 'Morning Update'} for ticked (${selIds().length} of ${L.length})</button>
        <label style="font-size:12px"><input type="checkbox" id="crAuto" ${P.auto ? 'checked' : ''}> auto-build 08:45 &amp; 16:00 IST for Telegram-linked clients (page open) · their Telegram dashboards go out from the server daily · other lists only when ticked</label><span id="crSt" style="font-size:12px;color:#34456a"></span></div><div id="crPg"></div>
        <table class="cl"><thead><tr><th><input type="checkbox" id="crSelAll" ${L.every((l) => isSel(l.id)) ? 'checked' : ''} title="Tick / untick all"></th><th>Watchlist / client <small style="font-weight:500">(click to manage)</small></th><th>Stocks</th><th>Telegram</th><th>Morning (today)</th><th>Closing (today)</th></tr></thead><tbody>${rows}</tbody></table>
        ${kc ? `<div class="bar2"><b>${E(cur.name)} · ${R.mode === 'closing' ? 'Closing Bell' : 'Morning Update'}</b><span style="font-size:12px;color:#5a6a8e">built ${tm(kc)} IST${kc.bad ? ' · ' + kc.bad + ' stock(s) failed' : ''}</span>${cur.cid ? `<button class="goBtn" data-crtg="${E(cur.cid)}">📨 Send dashboard to ${E(cur.name)} on Telegram</button>` : '<small style="color:#8a94ad">Telegram sending needs a client link (Client dashboards below)</small>'}<button class="goBtn" data-crprint="1">🖨 Print / Save as PDF</button> <button class="goBtn" data-crxl="1">📊 Excel (CMP + levels)</button></div><div class="pre">${kc.html.replace('<!--BSA-->', window.jcOutlook ? window.jcOutlook.buttons() : '').replace('<!--SRCH-->', window.jcOutlook ? window.jcOutlook.search() : '')}</div>` : `<div class="note">Press <b>${R.mode === 'closing' ? 'Closing Bell' : 'Morning Update'}</b> to build ${E(cur.name)}’s report for today (about a minute for 15 stocks).</div>`}`;
    el.innerHTML = `<style>${CSS}.crb .crName{border:1px solid #D4AF37;background:#fffaf0;border-radius:8px;padding:3px 8px;font-weight:800;color:#14306e;cursor:pointer}.crb .crName span{display:inline-block;min-width:20px;margin-left:4px;padding:0 6px;border-radius:99px;background:#14306e;color:#fff;font-size:11px}.crb .crName:hover{background:#fff1c9}.crb{padding:10px 14px}.crb .bar2{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.crb table.cl{width:100%;border-collapse:collapse;font-size:12.5px}.crb table.cl td,.crb table.cl th{border-bottom:1px solid #dfe5f2;padding:5px 6px;text-align:left}.crb .sel{padding:5px 8px;border:1px solid #b8c6e6;border-radius:8px}.crb .goBtn.on{box-shadow:0 0 0 2px #D4AF37}
      .crb .pre{border:2px solid #D4AF37;border-radius:14px;margin-top:10px;overflow:hidden;background:#fffdf6}</style>
      <div class="crb"><h2 style="margin:0 0 4px;color:#8A6D1F">📋 Client Reports <small style="font-weight:600;color:#5a6a8e">— Morning Update and Closing Bell, one watchlist at a time</small></h2>
      <div style="font-size:12px;color:#34456a">Each report opens with the day’s outlook drawn from the scheduled morning / evening reports, then the client’s Buy · Sell · Avoid view and stock-by-stock reports. All your watchlists are listed here; a watchlist linked to a client uses that client’s saved, backed-up stock list and can be sent on Telegram. Names and lists never go to the public repository.</div>
      ${body}</div>`;
    paintStatus();
    if (window.jcOutlook && open && kc && !window.jcOutlook.loaded()) window.jcOutlook.load().then(() => paint());
  }
  /* add / remove stocks of the selected watchlist. Linked client: saved to the client's record (needs the admin passcode unlocked in Client dashboards) and mirrored in the terminal list. */
  function editBox(l) {
    if (!l) return '';
    const chips = l.syms.map((x) => `<span class="crChip">${E(x.replace(/\.NS$/, ''))}<button data-crrm="${E(x)}" title="Remove ${E(x)}">✕</button></span>`).join('') || '<small>No stocks yet — add some below.</small>';
    return `<div class="note" style="margin:8px 0"><style>.crChip{display:inline-flex;align-items:center;gap:4px;background:#fff;border:1px solid #b8c6e6;border-radius:99px;padding:2px 4px 2px 10px;margin:2px;font-weight:700;font-size:12px}.crChip button{border:0;background:#eef1f8;border-radius:50%;width:18px;height:18px;cursor:pointer;line-height:1;color:#b3261e}</style><b>Stocks in ${E(l.name)}</b> (${l.syms.length}) <button class="ghostBtn" data-crren="1">✎ Rename</button><button class="ghostBtn" data-crdel="1" style="color:#b3261e">🗑 Delete watchlist</button> ${l.linked ? '<small>— linked client: changes are saved to the client record (admin passcode must be unlocked in Client dashboards)</small>' : ''}<div style="margin:6px 0">${chips}</div>
      <div class="bar2" style="margin:4px 0"><input id="crAddSyms" class="sel" placeholder="Add stocks, comma separated e.g. TCS, INFY" style="flex:1;min-width:200px"><button class="goBtn" data-cradds="1">＋ Add</button><small id="crEditMsg" style="color:#8a6d1f"></small></div></div>`;
  }
  async function renameList(listId, nn) {
    const l = listsAll().find((x) => x.id === listId); if (!l) return ''; const n = (nn != null ? String(nn) : (prompt('New name for this watchlist', l.name) || '')).trim().slice(0, 30); if (!n || n === l.name) return '';
    if (l.linked && l.cid) { const C = window.jcClients; if (!C || !C.S.ok) return 'Locked — enter the admin passcode in Client dashboards (Telegram) first to rename a client.'; try { await C.api('cl_set', { id: l.cid, name: n }); await C.reload(); } catch (e) { return 'Not saved: ' + ((e && e.message) || e); } }
    try { wlEnsure(); const t = WL.store.lists.find((x) => x.id === listId); if (t) { t.name = n; wlSave(); if (typeof wlRenderBar === 'function' && $('wlBar')) wlRenderBar(); } } catch (e) { } return '';
  }
  async function deleteList(listId) {
    const l = listsAll().find((x) => x.id === listId); if (!l) return ''; wlEnsure();
    const inTerm = WL.store.lists.some((x) => x.id === listId);
    if (inTerm && WL.store.lists.length < 2) return 'Keep at least one watchlist — add another before deleting this one.';
    if (!confirm('Delete watchlist “' + l.name + '” (' + l.syms.length + ' stocks)?' + (l.linked ? '\n\nIt is linked to a client: the client record, link and stored stocks are NOT deleted (remove the client in Client dashboards if needed).' : ''))) return '';
    if (inTerm) { WL.store.lists = WL.store.lists.filter((x) => x.id !== listId); if (WL.store.active === listId) WL.store.active = WL.store.lists[0].id; wlSave(); try { if (typeof wlRenderBar === 'function' && $('wlBar')) { wlRenderBar(); wlRenderBody(); } } catch (e) { } }
    Object.keys(CACHE).forEach((k) => { if (k.endsWith('|' + listId)) delete CACHE[k]; }); saveC(); R.listId = null; return '';
  }
  async function editSyms(listId, add, remove) {
    const l = listsAll().find((x) => x.id === listId); if (!l) return 'Watchlist not found';
    let next = l.syms.slice(); remove.forEach((r) => { next = next.filter((x) => x !== r); }); add.forEach((a) => { if (!next.includes(a)) next.push(a); });
    if (l.linked && l.cid) { const C = window.jcClients; if (!C || !C.S.ok) return 'Locked — enter the admin passcode in Client dashboards (Telegram) first to change a client’s list.'; try { await C.api('cl_set', { id: l.cid, syms: next }); await C.reload(); } catch (e) { return 'Not saved: ' + ((e && e.message) || e); } }
    try { wlEnsure(); const t = WL.store.lists.find((x) => x.id === listId); if (t) { let ts = t.syms.slice(); remove.forEach((r) => { ts = ts.filter((x) => x !== r); }); add.forEach((a) => { if (!ts.includes(a)) ts.push(a); }); if (!l.linked || add.length) { t.syms = ts; wlSave(); } else { t.syms = ts; wlSave(); } } } catch (e) { }
    Object.keys(CACHE).forEach((k) => { if (k.endsWith('|' + listId)) delete CACHE[k]; }); saveC();
    return '';
  }
  function addBox() {
    return `<div class="bar2" style="background:#fff8e6;border:1px solid #D4AF37;border-radius:10px;padding:8px"><b>＋ Add watchlist</b><input id="crNewName" class="sel" placeholder="Name (e.g. Deepak A)" maxlength="30" style="width:170px"><input id="crNewSyms" class="sel" placeholder="Stocks, comma separated (optional)" style="flex:1;min-width:200px"><button class="goBtn" data-cradd="1">Add</button><small id="crAddMsg" style="color:#8a6d1f"></small></div>`;
  }

  /* ---------- watchlist popup: stocks (add / delete -> Save), rename, and the Telegram invite (WhatsApp / Telegram share) ----------
     Invite = t.me/<bot>?start=<code>. When the client taps it and presses START, the backend (every 5 min) stores their chat id, welcomes them and sends today's
     report; from then on the morning post goes out automatically. Nothing about the client is written to the public repository. */
  const PP = { id: null, add: [], rm: [], name: null, inv: null, msg: '', busy: false, wa: '' };
  const hello = (n) => { const w = String(n || '').trim().split(/\s+/).filter((x) => !/^(mr|mrs|ms|miss|shri|sri|smt|dr|prof|sh)\.?$/i.test(x)); const f = w[0] || 'Investor'; return /ji$/i.test(f) ? f : f.charAt(0).toUpperCase() + f.slice(1) + ' ji'; };
  const greet = (l) => { const m = /^pf_(.+)$/.exec(String(l.id || '')), nm = String(l.name || '').trim(); if (!m) return hello(nm); const code = m[1]; return (!nm || nm.toUpperCase() === code.toUpperCase()) ? code : code + ' · ' + hello(nm); };
  const inviteText = (l, link) => `🙏 Namaste ${greet(l)},\n\nYour personal stock report from Joshi's Corner is ready.\n\n1️⃣ Tap this link: ${link}\n2️⃣ Telegram opens — press START.\n\nThat's all. Every trading morning your report — market outlook, calls and your ${l.syms.length} stocks with levels — will arrive automatically on Telegram.\n\n— Joshi's Corner`;
  function popPaint() {
    let m = $('crPop'); const l = PP.id && listsAll().find((x) => x.id === PP.id);
    if (!l) { if (m) m.remove(); return; }
    if (!m) { m = document.createElement('div'); m.id = 'crPop'; document.body.appendChild(m); }
    const C = CDs(), unlocked = !!(C && C.ok), have = l.syms.filter((x) => !PP.rm.includes(x)).length + PP.add.length, dirty = PP.add.length || PP.rm.length || (PP.name != null && PP.name.trim() && PP.name.trim() !== l.name);
    const rows = l.syms.map((x, i) => { const gone = PP.rm.includes(x); return `<tr class="${gone ? 'gone' : ''}"><td>${i + 1}</td><td><b data-cpm="${E(x)}" class="cpS">${E(x.replace(/\.NS$/, ''))}</b>${/\.BO$/.test(x) ? ' <small>BSE</small>' : ''}</td><td>${gone ? '<small>will be removed</small>' : ''}</td><td><button class="cpB" data-cprm="${E(x)}" title="${gone ? 'Keep' : 'Delete'}">${gone ? '↺' : '✕'}</button></td></tr>`; }).join('')
      + PP.add.map((x, i) => `<tr class="new"><td>${l.syms.length + i + 1}</td><td><b>${E(x.replace(/\.NS$/, ''))}</b></td><td><small>new — not saved yet</small></td><td><button class="cpB" data-cpun="${E(x)}" title="Undo">✕</button></td></tr>`).join('');
    const tg = !l.linked ? `<div class="cpN">Not a client yet. ${unlocked ? '' : '<b>Unlock the admin passcode</b> in “Client dashboards” below first. '}Press <b>Make client &amp; create invite</b> — the stock list is then kept safely in Drive with backups.</div><button class="cpG" data-cplink="1" ${unlocked ? '' : 'disabled'}>👤 Make client &amp; create invite</button>`
      : `<table class="cpT"><tr><th>Greeting</th><td>🙏 Namaste <b>${E(greet(l))}</b></td></tr><tr><th>Telegram</th><td>${l.chat ? `<b style="color:#12894b">✓ Connected</b> <small>chat ${E(l.chat)} · morning report goes automatically</small>` : '<b style="color:#b3261e">⏳ Waiting</b> <small>— send the invite; when the client presses START it connects by itself (within 5 min)</small>'}</td></tr></table>
        ${PP.inv ? `<div class="cpInv"><small>Invite link</small> <code>${E(PP.inv.link)}</code></div>
        <div class="cpRow"><input id="cpWa" placeholder="Client WhatsApp no. (10 digits, optional)" value="${E(PP.wa)}" maxlength="13" inputmode="numeric"><button class="cpWA" data-cpwa="1">🟢 Send invite on WhatsApp</button><button class="cpTG" data-cptg="1">✈ Send invite on Telegram</button><button class="cpB2" data-cpcopy="1">🔗 Copy</button></div>`
        : `<button class="cpG" data-cpinv="1" ${unlocked ? '' : 'disabled'}>✉ Create Telegram invite</button>${unlocked ? '' : ' <small>Unlock the admin passcode in “Client dashboards” below first.</small>'}`}`;
    m.innerHTML = `<style>#crPop{position:fixed;inset:0;z-index:9500;background:rgba(5,12,32,.55);display:flex;align-items:flex-start;justify-content:center;padding:4vh 10px;overflow:auto}
      #crPop .cpW{background:#fffdf6;border:2px solid #D4AF37;border-radius:14px;width:min(640px,96vw);box-shadow:0 20px 50px -20px rgba(0,0,0,.6);font-size:13px;color:#14213d}
      #crPop .cpH{display:flex;gap:8px;align-items:center;padding:10px 12px;background:#14306e;color:#fff;border-radius:12px 12px 0 0}#crPop .cpH input{flex:1;font:700 15px system-ui;padding:5px 8px;border-radius:8px;border:1px solid #D4AF37}
      #crPop .cpH .x{background:#fff;color:#14306e;border:0;border-radius:8px;padding:5px 10px;font-weight:800;cursor:pointer}#crPop .cpBd{padding:10px 12px}
      #crPop h4{margin:10px 0 4px;color:#8A6D1F;font-size:12px;letter-spacing:.06em;text-transform:uppercase}#crPop .cpL{max-height:38vh;overflow:auto;border:1px solid #ecd9a0;border-radius:8px}
      #crPop table{width:100%;border-collapse:collapse}#crPop .cpL td,#crPop .cpL th{padding:3px 8px;border-bottom:1px solid #f1e6c4;text-align:left}#crPop .cpL th{background:#f6ecd0;position:sticky;top:0}
      #crPop tr.gone b{text-decoration:line-through;color:#b3261e}#crPop tr.new b{color:#12894b}#crPop .cpS{cursor:default}
      #crPop .cpB{border:0;background:#eef1f8;border-radius:50%;width:22px;height:22px;cursor:pointer;color:#b3261e;font-weight:800}
      #crPop .cpRow{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0}#crPop .cpRow input{flex:1;min-width:150px;padding:6px 8px;border:1px solid #b8c6e6;border-radius:8px}
      #crPop button.cpG,#crPop .cpWA,#crPop .cpTG,#crPop .cpB2,#crPop .cpSv,#crPop .cpCx{border:1px solid #1f3a85;border-radius:8px;padding:6px 10px;font-weight:700;cursor:pointer;background:#fff;color:#0b1c45}
      #crPop .cpSv{background:#0b1c45;color:#fff}#crPop .cpWA{background:#1fa855;color:#fff;border-color:#1fa855}#crPop .cpTG{background:#229ED9;color:#fff;border-color:#229ED9}#crPop button:disabled{opacity:.45;cursor:not-allowed}
      #crPop .cpT th{width:90px;text-align:left;color:#5a6a8e;font-weight:600;padding:3px 0}#crPop .cpN{background:#fff8e6;border:1px dashed #D4AF37;border-radius:8px;padding:6px 8px;margin:4px 0}
      #crPop .cpInv{margin:6px 0;word-break:break-all}#crPop .cpM{min-height:18px;color:#8a6d1f;font-weight:600;margin-top:6px}</style>
      <div class="cpW"><div class="cpH">📋 <input id="cpName" value="${E(PP.name != null ? PP.name : l.name)}" maxlength="30" title="Rename"><span>${have} stocks</span><button class="x" data-cpx="1">✕</button></div>
      <div class="cpBd"><h4>Stocks</h4><div class="cpL"><table><thead><tr><th>#</th><th>Stock</th><th></th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4"><small>No stocks yet — add below.</small></td></tr>'}</tbody></table></div>
      <div class="cpRow"><input id="cpAdd" placeholder="Add stocks, comma separated e.g. TCS, INFY"><button class="cpB2" data-cpadd="1">＋ Add</button></div>
      <div class="cpRow"><button class="cpSv" data-cpsave="1" ${dirty && !PP.busy ? '' : 'disabled'}>💾 Save changes</button><button class="cpCx" data-cpx="1">Close</button>${l.linked ? '<small>Client list: needs the admin passcode unlocked</small>' : ''}</div>
      <h4>Client &amp; Telegram</h4>${tg}<div class="cpM">${E(PP.msg)}</div></div></div>`;
  }
  const popOpen = (id) => { Object.assign(PP, { id, add: [], rm: [], name: null, inv: null, msg: '', wa: '' }); popPaint(); const l = listsAll().find((x) => x.id === id); if (l && l.linked && l.cid && CDs() && CDs().ok) loadInv(l); };
  async function loadInv(l) { try { const j = await window.jcClients.api('cl_invite', { id: l.cid }); if (PP.id === l.id) { PP.inv = j; popPaint(); } } catch (e) { PP.msg = 'Invite: ' + ((e && e.message) || e); popPaint(); } }
  document.addEventListener('click', async (e) => {
    const c = (q) => e.target.closest && e.target.closest(q);
    const op = c('#pClient [data-crpop]'); if (op) { popOpen(op.getAttribute('data-crpop')); return; }
    if (!c('#crPop')) return; const l = listsAll().find((x) => x.id === PP.id); if (!l) return;
    if (c('[data-cpx]') || e.target.id === 'crPop') { if ((PP.add.length || PP.rm.length) && !confirm('Close without saving the stock changes?')) return; PP.id = null; popPaint(); return; }
    const rm = c('[data-cprm]'); if (rm) { const x = rm.getAttribute('data-cprm'); PP.rm = PP.rm.includes(x) ? PP.rm.filter((y) => y !== x) : PP.rm.concat(x); PP.name = ($('cpName') || {}).value; popPaint(); return; }
    const un = c('[data-cpun]'); if (un) { PP.add = PP.add.filter((y) => y !== un.getAttribute('data-cpun')); PP.name = ($('cpName') || {}).value; popPaint(); return; }
    if (c('[data-cpadd]')) { const raw = ($('cpAdd').value || '').split(/[\s,;]+/).map((x) => cleanSym(x, 'NS')).filter(Boolean); PP.name = ($('cpName') || {}).value; if (!raw.length) { PP.msg = 'Type at least one stock.'; popPaint(); return; }
      raw.forEach((x) => { if (l.syms.includes(x)) PP.rm = PP.rm.filter((y) => y !== x); else if (!PP.add.includes(x)) PP.add.push(x); }); PP.msg = ''; popPaint(); const a = $('cpAdd'); if (a) a.focus(); return; }
    if (c('[data-cpsave]')) { PP.busy = true; PP.msg = 'Saving…'; const nm = (($('cpName') || {}).value || '').trim(); popPaint(); let m = '';
      if (PP.add.length || PP.rm.length) m = await editSyms(PP.id, PP.add, PP.rm);
      if (!m && nm && nm !== l.name) m = await renameList(PP.id, nm);
      PP.busy = false; if (m) { PP.msg = m; } else { PP.add = []; PP.rm = []; PP.name = null; PP.msg = '✓ Saved'; } paint(); popPaint(); return; }
    if (c('[data-cplink]')) { const C = window.jcClients; if (!C || !C.S.ok) return; PP.msg = 'Creating client…'; popPaint();
      try { await C.api('cl_link', { listId: l.id, listName: l.name, name: l.name, syms: l.syms }); await C.reload(); const l2 = listsAll().find((x) => x.id === PP.id); PP.msg = '✓ Client created — invite ready'; paint(); popPaint(); if (l2) await loadInv(l2); } catch (e2) { PP.msg = 'Not created: ' + ((e2 && e2.message) || e2); popPaint(); } return; }
    if (c('[data-cpinv]')) { await loadInv(l); return; }
    if (!PP.inv) return; const txt = inviteText(l, PP.inv.link);
    if (c('[data-cpwa]')) { const n = String(($('cpWa') || {}).value || '').replace(/\D/g, ''); PP.wa = n; const ph = n.length === 10 ? '91' + n : n.length === 12 && n.startsWith('91') ? n : ''; window.open('https://wa.me/' + ph + '?text=' + encodeURIComponent(txt), '_blank'); PP.msg = 'WhatsApp opened with the invite' + (ph ? ' for +' + ph : ' — pick the contact') + '. Press send there.'; popPaint(); return; }
    if (c('[data-cptg]')) { window.open('https://t.me/share/url?url=' + encodeURIComponent(PP.inv.link) + '&text=' + encodeURIComponent(txt.replace(PP.inv.link, '(link above)')), '_blank'); PP.msg = 'Telegram opened — pick the client and press send.'; popPaint(); return; }
    if (c('[data-cpcopy]')) { try { await navigator.clipboard.writeText(txt); PP.msg = '✓ Invite message copied — paste it to the client.'; } catch (e3) { prompt('Copy the invite', txt); } popPaint(); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.id === 'cpAdd') { const b = document.querySelector('#crPop [data-cpadd]'); if (b) b.click(); } if (e.key === 'Escape' && PP.id) { const b = document.querySelector('#crPop [data-cpx]'); if (b) b.click(); } });
  window.addEventListener('jc-clients', () => { if (PP.id) popPaint(); });
  window.addEventListener('jc-clients', () => paint());
  document.addEventListener('click', (e) => {
    const c = (q) => e.target.closest && e.target.closest(q); if (!c('#pClient')) return;
    const r = c('[data-crrun]'); if (r) { const m = r.getAttribute('data-crrun'), ids = m === 'all' ? selIds() : [R.listId]; run(ids, m === 'all' ? R.mode : m); if (m !== 'all') R.mode = m; return; }
    if (c('[data-crren]')) { renameList(R.listId).then((m) => { paint(); if (m) { const e = $('crEditMsg'); if (e) e.textContent = m; } }); return; }
    if (c('[data-crdel]')) { deleteList(R.listId).then((m) => { paint(); if (m) { const e = $('crEditMsg'); if (e) e.textContent = m; } }); return; }
    const rm = c('[data-crrm]'); if (rm) { editSyms(R.listId, [], [rm.getAttribute('data-crrm')]).then((m) => { paint(); if (m) { const e = $('crEditMsg'); if (e) e.textContent = m; } }); return; }
    if (c('[data-cradds]')) { const raw = ($('crAddSyms').value || '').split(/[\s,;]+/).map((x) => cleanSym(x, 'NS')).filter(Boolean); if (!raw.length) { $('crEditMsg').textContent = 'Type at least one stock.'; return; } editSyms(R.listId, raw, []).then((m) => { paint(); if (m) { const e = $('crEditMsg'); if (e) e.textContent = m; } }); return; }
    if (c('[data-cradd]')) { const n = ($('crNewName').value || '').trim().slice(0, 30), raw = ($('crNewSyms').value || '').split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean); if (!n) { $('crAddMsg').textContent = 'Type a name first.'; return; }
      try { wlEnsure(); const l = { id: 'l' + Date.now().toString(36), name: n, syms: [...new Set(raw.map((x) => cleanSym(x, 'NS')).filter(Boolean))] }; WL.store.lists.push(l); wlSave(); R.listId = l.id; R.msg = 'Added ' + n; try { if (typeof wlRenderBar === 'function' && $('wlBar')) wlRenderBar(); } catch (e2) { } paint(); } catch (e3) { $('crAddMsg').textContent = 'Could not add: ' + ((e3 && e3.message) || e3); }
      return; }
    const o = c('[data-cropen]'); if (o) { const [m, id] = o.getAttribute('data-cropen').split('|'); R.mode = m; R.listId = id; paint(); return; }
    const tg = c('[data-crtg]'); if (tg) { (async () => { R.msg = 'Sending…'; paintStatus(); try { const j = await window.jcClients.send(tg.getAttribute('data-crtg'), R.mode); R.msg = j && j.ok ? 'Dashboard sent on Telegram ✓' : 'Telegram said: ' + ((j && j.msg) || 'failed') + ' — the client must open the bot and press Start first'; } catch (e) { R.msg = 'Not sent: ' + ((e && e.message) || e); } paintStatus(); })(); return; }
    if (c('[data-crxl]')) { const kc = CACHE[istDay() + '|' + R.mode + '|' + R.listId], cu = listsAll().find((l) => l.id === R.listId); if (kc && kc.xl && window.JCXL) { R.msg = 'Excel saved: ' + window.JCXL.download(kc.xl, R.mode, (cu && cu.name) || 'Watchlist'); paintStatus(); } else alert('Rebuild this report once (press ' + (R.mode === 'closing' ? 'Closing Bell' : 'Morning Update') + ') to enable Excel.'); return; }
    if (c('[data-crprint]')) { const kc = CACHE[istDay() + '|' + R.mode + '|' + R.listId]; if (kc) openPrint(kc.html); }
  });
  document.addEventListener('change', (e) => {
    if (!e.target.closest || !e.target.closest('#pClient')) return;
    if (e.target.dataset && e.target.dataset.crsel) { P.sel = P.sel || {}; P.sel[e.target.dataset.crsel] = e.target.checked; saveP(); paint(); }
    else if (e.target.id === 'crSelAll') { P.sel = P.sel || {}; listsAll().forEach((l) => { P.sel[l.id] = e.target.checked; }); saveP(); paint(); }
    else if (e.target.id === 'crList') { R.listId = e.target.value; paint(); } else if (e.target.id === 'crAuto') { P.auto = e.target.checked; saveP(); } else if (e.target.dataset && e.target.dataset.crn) { P.names[e.target.dataset.crn] = e.target.value.trim(); saveP(); }
  });

  /* ---------- automatic build: 08:45 and 16:00 IST on weekdays while the page is open ---------- */
  async function autoTick() {
    if (!P.auto || R.busy || document.hidden === undefined) return; const d = ist(), dow = d.getUTCDay(), m = istMinNow(); if (dow < 1 || dow > 5 || typeof WL === 'undefined') return;
    const td = istDay(); let mode = null; if (m >= 525 && m < 560) mode = 'morning'; else if (m >= 935 && m < 1080) mode = 'closing'; if (!mode) return; /* only just before the open / after the close — never while the market is live and the dashboard needs every request */
    const ids = listsAll().filter((l) => l.syms.length && tgOn(l) && isSel(l.id) && !CACHE[td + '|' + mode + '|' + l.id]).map((l) => l.id); if (!ids.length) return;   /* automatic = Telegram-linked clients only */
    if (R.autoTried && R.autoTried[td + mode] && Date.now() - R.autoTried[td + mode] < 600000) return; (R.autoTried = R.autoTried || {})[td + mode] = Date.now();
    await run(ids, mode, true); R.mode = mode;
  }
  function build0() {
    const sel = $('viewSel'), anchor = document.querySelector('details.datasec'); if (!sel || !anchor || $('pClient')) return;
    const o = document.createElement('option'); o.value = 'pClient'; o.textContent = '📋 Client reports (Morning / Closing)'; const g = sel.querySelector('optgroup'); (g || sel).appendChild(o);
    const p = document.createElement('div'); p.className = 'panel'; p.id = 'pClient'; p.innerHTML = '<div class="note">Loading…</div>'; anchor.parentNode.insertBefore(p, anchor);
    const orig = window.showTab; window.showTab = function (id) { orig(id); if (id === 'pClient') { paint(); } };
    setInterval(autoTick, 30000); setTimeout(autoTick, 45000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build0); else build0();
  window.jcClientRep = { build, reportHTML, analyse, run, state: R, cache: () => CACHE };
})();
