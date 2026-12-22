#!/usr/bin/env python3
"""Index constituents for the dashboard heatmap drill-down -> data/constituents.json
Source: niftyindices.com official constituent CSVs. Keys are the Yahoo symbols used by the dashboard heatmap."""
import csv, io, json, os, sys, urllib.request, datetime

UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36', 'Accept': '*/*'}
BASE = ['https://www.niftyindices.com/IndexConstituent/', 'https://niftyindices.com/IndexConstituent/', 'https://archives.nseindia.com/content/indices/']
IDX = {
    '^NSEI': ['ind_nifty50list.csv'], '^NSEBANK': ['ind_niftybanklist.csv'], '^CNX100': ['ind_nifty100list.csv'], '^CNX200': ['ind_nifty200list.csv'],
    '^CNXAUTO': ['ind_niftyautolist.csv'], '^CNXCMDT': ['ind_niftycommoditieslist.csv'], 'NIFTY_CONSR_DURBL.NS': ['ind_niftyconsumerdurableslist.csv'],
    '^CNXCONSUM': ['ind_niftyconsumptionlist.csv'], '^CNXENERGY': ['ind_niftyenergylist.csv'], '^CNXFIN': ['ind_niftyfinancelist.csv'], '^CNXFMCG': ['ind_niftyfmcglist.csv'],
    'NIFTY_HEALTHCARE.NS': ['ind_niftyhealthcarelist.csv'], 'NIFTY_IND_DEFENCE.NS': ['ind_niftyindiadefence_list.csv', 'ind_niftyindiadefencelist.csv', 'ind_niftyindiadefense_list.csv', 'ind_niftyindiadefence.csv', 'ind_niftyindia_defence_list.csv', 'ind_niftyindiadefencelist .csv'],
    'NIFTY_IND_DIGITAL.NS': ['ind_niftyindiadigital_list.csv', 'ind_niftyindiadigitallist.csv'], '^CNXINFRA': ['ind_niftyinfralist.csv'], '^CNXIT': ['ind_niftyitlist.csv'], '^CNXMEDIA': ['ind_niftymedialist.csv'],
    '^CNXMETAL': ['ind_niftymetallist.csv'], 'NIFTY_MIDCAP_100.NS': ['ind_niftymidcap100list.csv'], '^NSEMDCP50': ['ind_niftymidcap50list.csv'], '^CNXMNC': ['ind_niftymnclist.csv'],
    '^NSMIDCP': ['ind_niftynext50list.csv'], 'NIFTY_OIL_AND_GAS.NS': ['ind_niftyoilgaslist.csv'], '^CNXPHARMA': ['ind_niftypharmalist.csv'], '^CNXPSE': ['ind_niftypselist.csv'],
    '^CNXPSUBANK': ['ind_niftypsubanklist.csv'], 'NIFTY_PVT_BANK.NS': ['ind_nifty_privatebanklist.csv', 'ind_niftyprivatebanklist.csv'], '^CNXREALTY': ['ind_niftyrealtylist.csv'],
    '^CNXSERVICE': ['ind_niftyservicelist.csv', 'ind_niftyservicesectorlist.csv'],
}

def get(url, t=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=t) as r:
        return r.status, dict(r.headers), r.read().decode('utf-8', 'replace')

def main():
    out, bad = {}, []
    for sym, files in IDX.items():
        got = None
        for f in files:
            for b in BASE:
                try:
                    st, _, txt = get(b + f)
                    if 'Symbol' not in txt[:400]: raise ValueError('not a constituent csv')
                    rows = list(csv.DictReader(io.StringIO(txt.lstrip('﻿'))))
                    syms = [(r.get('Symbol') or '').strip() for r in rows if (r.get('Symbol') or '').strip()]
                    syms = [s for s in syms if not s.upper().startswith('DUMMY')]
                    if len(syms) >= 5:
                        got = syms; break
                except Exception as e:
                    last = f'{b}{f}: {type(e).__name__} {e}'
            if got: break
        if got: out[sym] = got
        else: bad.append(f'{sym} -> {last}')
    print(f'::notice::constituents ok for {len(out)}/{len(IDX)} indices')
    for b in bad: print('::warning::' + b[:300])
    for sym in ('^NSEI', '^CNXIT'):
        if sym in out: print(f'::notice::{sym} {len(out[sym])} stocks e.g. {",".join(out[sym][:6])}')
    if out:
        json.dump({'updated': datetime.datetime.utcnow().isoformat(timespec='seconds') + 'Z', 'source': 'niftyindices.com', 'idx': out}, open('data/constituents.json', 'w'), separators=(',', ':'))
    else:
        print('::error::no constituents fetched'); sys.exit(1)

def equity_list():
    """All NSE EQ-series symbols -> data/nse_equity.json (candidates for the radar's conservative screen). Non-fatal."""
    for u in ('https://archives.nseindia.com/content/equities/EQUITY_L.csv', 'https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv'):
        try:
            st, _, txt = get(u)
            rows = list(csv.DictReader(io.StringIO(txt.lstrip('\ufeff'))))
            syms = [(r.get('SYMBOL') or '').strip() for r in rows if (r.get(' SERIES') or r.get('SERIES') or '').strip() == 'EQ' and (r.get('SYMBOL') or '').strip()]
            if len(syms) > 1000:
                json.dump({'updated': datetime.datetime.utcnow().isoformat(timespec='seconds') + 'Z', 'source': u, 'syms': syms}, open('data/nse_equity.json', 'w'), separators=(',', ':'))
                print(f'::notice::NSE EQ list {len(syms)} symbols'); return
        except Exception as e:
            print('::warning::EQUITY_L: ' + str(e)[:160])


def extra():
    """Nifty Microcap 250 -> data/universe_extra.json (stocks outside the NSE-500 the radar also watches). Failure is non-fatal."""
    for f in ('ind_niftymicrocap250_list.csv',):
        for b in BASE:
            try:
                st, _, txt = get(b + f)
                if 'Symbol' not in txt[:400]: raise ValueError('not a constituent csv')
                rows = list(csv.DictReader(io.StringIO(txt.lstrip('\ufeff'))))
                syms = [(r.get('Symbol') or '').strip() for r in rows if (r.get('Symbol') or '').strip() and not (r.get('Symbol') or '').upper().startswith('DUMMY')]
                if len(syms) >= 100:
                    json.dump({'updated': datetime.datetime.utcnow().isoformat(timespec='seconds') + 'Z', 'source': 'niftyindices.com ' + f, 'micro250': syms}, open('data/universe_extra.json', 'w'), separators=(',', ':'))
                    print(f'::notice::microcap250 {len(syms)} stocks'); return
            except Exception as e:
                last = f'{b}{f}: {type(e).__name__} {e}'
    print('::warning::microcap250 not fetched: ' + last[:200])


def caps():
    """Market-cap groups for the Live Money Flow board -> data/caps.json (non-fatal).
    Nifty 500 with NSE industry per stock; Large = Nifty 100, Mid = Nifty Midcap 150, Small = Nifty Smallcap 250."""
    want = {'n500': ['ind_nifty500list.csv'], 'mid150': ['ind_niftymidcap150list.csv'], 'small250': ['ind_niftysmallcap250list.csv']}
    out, ind, names = {}, {}, {}
    for k, files in want.items():
        last = ''
        for f in files:
            for b in BASE:
                try:
                    st, _, txt = get(b + f)
                    if 'Symbol' not in txt[:400]: raise ValueError('not a constituent csv')
                    rows = list(csv.DictReader(io.StringIO(txt.lstrip('\ufeff'))))
                    syms = []
                    for r in rows:
                        sy = (r.get('Symbol') or '').strip()
                        if not sy or sy.upper().startswith('DUMMY'): continue
                        syms.append(sy)
                        if (r.get('Industry') or '').strip(): ind[sy] = r['Industry'].strip()
                        if (r.get('Company Name') or '').strip(): names[sy] = r['Company Name'].strip()
                    if len(syms) >= 50: out[k] = syms; break
                except Exception as e:
                    last = f'{b}{f}: {type(e).__name__} {e}'
            if k in out: break
        if k not in out: print(f'::warning::caps {k} not fetched: {last[:200]}')
    if 'n500' in out:
        json.dump({'updated': datetime.datetime.utcnow().isoformat(timespec='seconds') + 'Z', 'source': 'niftyindices.com', 'groups': out, 'industry': ind, 'name': names}, open('data/caps.json', 'w'), separators=(',', ':'))
        print('::notice::caps ' + ', '.join(f'{k} {len(v)}' for k, v in out.items()))


if __name__ == '__main__':
    main()
    extra()
    equity_list()
    caps()
