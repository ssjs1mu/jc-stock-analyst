# Live Money Flow board (flow/index.html)

Asked 22 Dec 2026: "a live page like this" (a reel of a dark money-flow board: green / red flow lines into gainers and losers). First look only; not linked from any menu yet.

## What it is
- Page: `flow/index.html` → https://ssjs1mu.github.io/jc-stock-analyst/flow/
- Universe dropdown: Nifty 200 (default), Nifty 100, Nifty 50, from `data/constituents.json`.
- Sector of each stock: first matching NSE sectoral index list (order in `SECTORS` at the top of the script); no match = Others.
- Data: backend `?action=liveq` (Yahoo v7 quote, cached 25 s in the script). One call for the whole universe + ^NSEI. Refresh 30 s in market hours, 60 s pre-open, 10 min otherwise. Last good answer saved in localStorage and shown with a "Saved copy" mark if the backend fails.
- Quota pill: `?action=vstats&site=stock` → Google URL-fetch % used (in-app count, resets 00:00 IST).
- Lines: sector (left) → market axis (green part = advancers, red = decliners) → stock tile (right). Strand count and width follow traded value (LTP × volume). Moving dots speed up with |% change|.

## Open / next (waits on Joshi)
- Does it go further? Ideas only: link from the terminal menu, F&O stocks universe, true sector index % instead of value-weighted stock %, volume-shock highlight.
