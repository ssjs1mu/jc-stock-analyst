#!/usr/bin/env python3
"""Shareholding pattern + promoter pledge for every stock the apps follow -> data/holdings.json (free NSE data only).

Per stock (latest filed quarter, plus the quarter before for the change):
  pr  promoter & promoter group %      pl  promoter shares pledged (% of promoter holding)
  fii foreign portfolio investors %    dii mutual funds + insurance + banks + other domestic institutions %
  ret retail = public individuals %    oth everything else (bodies corporate, NRIs, trusts ...)
Sources: NSE corporate-share-holdings-master (quarter list + XBRL link), the XBRL filing itself, NSE corporate-pledgedata.
Run weekly; a stock whose latest quarter is already stored is skipped, so later runs only fetch new filings.
  python pipeline/holdings.py            all stocks
  python pipeline/holdings.py --probe X  print the raw NSE answers for one symbol (debug)
"""
import http.cookiejar, json, os, re, sys, time, urllib.request, urllib.parse, datetime as dt
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "holdings.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
WARM = [0]


def get(url, accept="application/json", referer="https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern", tries=3):
    for i in range(tries):
        try:
            if time.time() - WARM[0] > 240:
                op.open(urllib.request.Request("https://www.nseindia.com/companies-listing/corporate-filings-shareholding-pattern", headers={"User-Agent": UA, "Accept": "text/html", "Accept-Language": "en-US,en;q=0.9"}), timeout=30).read()
                WARM[0] = time.time()
            h = {"User-Agent": UA, "Accept": accept, "Accept-Language": "en-US,en;q=0.9", "Referer": referer}
            with op.open(urllib.request.Request(url, headers=h), timeout=40) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            err = e
            WARM[0] = 0
            time.sleep(2 + 3 * i)
    raise err


def num(v):
    try:
        return round(float(str(v).replace(",", "").strip()), 2)
    except Exception:
        return None


def universe():
    """stocks the apps follow (stock_stats) first, then every other NSE equity (nse_equity.json) - so any stock searched in the
    Pivot Calculator gets its shareholding within a few runs"""
    first, rest = [], []
    try:
        first = list(json.load(open(os.path.join(ROOT, "data", "stock_stats.json")))["stocks"].keys())
    except Exception:
        pass
    try:
        rest = list(json.load(open(os.path.join(ROOT, "data", "nse_equity.json")))["syms"])
    except Exception:
        pass
    seen, out = set(), []
    for s in first + rest:
        if s not in seen and re.match(r"^[A-Z0-9&\-]+$", s):
            seen.add(s)
            out.append(s)
    return out


def local(tag):
    return tag.split("}")[-1]


def xbrl(url):
    """sum the XBRL facts by category; NSE's shareholding taxonomy tags each row with a context per category"""
    x = get(url, accept="application/xml,text/xml,*/*")
    root = ET.fromstring(x.encode("utf-8"))
    ctx = {}
    for c in root.iter():
        if local(c.tag) == "context":
            cid = c.attrib.get("id", "")
            mem = " ".join((m.text or "") for m in c.iter() if local(m.tag) == "explicitMember")
            ctx[cid] = mem
    facts = []
    for e in root:
        n = local(e.tag)
        if n in ("ShareholdingAsAPercentageOfTotalNumberOfShares", "PercentageOfShareholding", "ShareholdingAsPercentageOfTotalNumberOfShares"):
            try:
                v = float(str(e.text).strip())
            except Exception:
                v = None
            if v is not None:
                facts.append((ctx.get(e.attrib.get("contextRef", ""), e.attrib.get("contextRef", "")), v, n))
    return facts


def classify(facts):
    """XBRL members (NSE / BSE shareholding taxonomy) -> % of total shares; facts are fractions (0.4998 = 49.98 %)"""
    def v(*names):
        x = [f[1] for f in facts if f[0].split(":")[-1] in names]
        return round(max(x) * 100, 2) if x else None
    fii = v("InstitutionsForeignMember")
    dii = v("InstitutionsDomesticMember")
    mf = v("MutualFundsOrUTIMember")
    r1, r2 = v("ResidentIndividualShareholdersHoldingNominalShareCapitalUpToRsTwoLakhMember"), v("ResidentIndividualShareholdersHoldingNominalShareCapitalInExcessOfRsTwoLakhMember")
    ret = round((r1 or 0) + (r2 or 0), 2) if (r1 is not None or r2 is not None) else None
    return fii, dii, ret, mf


def one(sym, probe=False, keep=None):
    q = urllib.parse.quote(sym)
    m = json.loads(get("https://www.nseindia.com/api/corporate-share-holdings-master?index=equities&symbol=" + q))
    rows = m if isinstance(m, list) else m.get("data", [])
    if probe:
        print("MASTER", json.dumps(rows[:2], indent=1)[:2500])
    if not rows:
        return None
    rows = sorted(rows, key=lambda r: dt.datetime.strptime(r.get("date", "01-JAN-1900"), "%d-%b-%Y"), reverse=True)
    out = []
    if keep and keep.get("cur", {}).get("q") == rows[0].get("date") and keep["cur"].get("fii") is not None:
        out = [keep["cur"], keep.get("prev")]          # no new filing: keep the parsed quarters, refresh only the pledge
        rows = []
    for r in rows[:2]:
        o = {"q": r.get("date"), "pr": num(r.get("pr_and_prgrp")), "pub": num(r.get("public_val"))}
        u = r.get("xbrl")
        if u:
            try:
                F = xbrl(u)
                if probe:
                    print("XBRL", u, len(F))
                    for f in F[:80]:
                        print("  ", f)
                o["fii"], o["dii"], o["ret"], o["mf"] = classify(F)
            except Exception as e:
                if probe:
                    print("XBRL ERR", e)
        tot = sum(filter(None, [o["pr"], o.get("fii"), o.get("dii"), o.get("ret")]))
        o["oth"] = round(max(0.0, 100 - tot), 2) if o.get("fii") is not None else None
        out.append(o)
    pl = None
    try:
        p = json.loads(get("https://www.nseindia.com/api/corporate-pledgedata?index=equities&symbol=" + q))
        d = p.get("data", p) if isinstance(p, dict) else p
        if probe:
            print("PLEDGE", json.dumps(d[:2] if isinstance(d, list) else d, indent=1)[:1500])
        if isinstance(d, list) and d:
            r = d[0]
            pl = {"q": r.get("shp") or r.get("broadcastDt"), "pct": num(r.get("percPromoterShares")), "tot": num(r.get("percTotShares")), "sh": num(r.get("totIssuedShares"))}
    except Exception as e:
        if probe:
            print("PLEDGE ERR", e)
    return {"cur": out[0], "prev": out[1] if len(out) > 1 else None, "pledge": pl, "name": (m[0] if isinstance(m, list) and m else {}).get("name")}


def main():
    if "--probe" in sys.argv:
        for s in sys.argv[sys.argv.index("--probe") + 1:]:
            print("=====", s)
            print(json.dumps(one(s, True), indent=1))
        return
    lim = int(os.environ.get("LIMIT", "0") or 0)
    try:
        D = json.load(open(OUT))
    except Exception:
        D = {"made": None, "stocks": {}}
    U = universe()
    if lim:
        U = U[:lim]
    n = ok = 0
    t0 = time.time()
    today = dt.date.today()
    def age(x):
        try:
            return (today - dt.date.fromisoformat(x.get("seen", "2000-01-01"))).days
        except Exception:
            return 999
    rank = {s: i for i, s in enumerate(U)}
    U.sort(key=lambda s: (-age(D["stocks"].get(s, {})), rank[s]))          # never-fetched / oldest first, so a cut-short run resumes
    for s in U:
        if time.time() - t0 > 42 * 60:
            print("time budget reached")
            break
        old = D["stocks"].get(s)
        if old and age(old) < 5 and (old.get("pledge") or {}).get("sh"):
            continue
        n += 1
        try:
            r = one(s, keep=old)
            if r:
                r["seen"] = today.isoformat()
                D["stocks"][s] = r
                ok += 1
        except Exception as e:
            print(s, "ERR", str(e)[:120])
        time.sleep(0.3)
        if n % 100 == 0:
            print(n, "done", ok, "ok", round(time.time() - t0), "s")
            D["made"] = dt.datetime.utcnow().isoformat() + "Z"
            json.dump(D, open(OUT, "w"), separators=(",", ":"))
    D["made"] = dt.datetime.utcnow().isoformat() + "Z"
    json.dump(D, open(OUT, "w"), separators=(",", ":"))
    print("fetched", n, "ok", ok, "stored", len(D["stocks"]))


if __name__ == "__main__":
    main()
