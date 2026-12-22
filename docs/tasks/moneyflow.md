# Live Money Flow board (flow/index.html)

Asked 22 Dec 2026: "a live page like this" (a reel of a dark money-flow board: green / red flow lines into gainers and losers). First look only; not linked from any menu yet.

## What it is
- Page: `flow/index.html` → https://ssjs1mu.github.io/jc-stock-analyst/flow/
- Universe dropdown: Nifty 200 (default), Nifty 100, Nifty 50, from `data/constituents.json`.
- Sector of each stock: first matching NSE sectoral index list (order in `SECTORS` at the top of the script); no match = Others.
- Data: backend `?action=liveq` (Yahoo v7 quote, cached 25 s in the script). One call for the whole universe + ^NSEI. Refresh 30 s in market hours, 60 s pre-open, 10 min otherwise. Last good answer saved in localStorage and shown with a "Saved copy" mark if the backend fails.
- Quota pill: `?action=vstats&site=stock` → Google URL-fetch % used (Google renews the quota at midnight Pacific = 1:30 PM IST).
- Lines: sector (left) → market axis (green part = advancers, red = decliners) → stock tile (right). Strand count and width follow traded value (LTP × volume). Moving dots speed up with |% change|.

## Open / next (waits on Joshi)
- Does it go further? Ideas only: link from the terminal menu, F&O stocks universe, true sector index % instead of value-weighted stock %, volume-shock highlight.

## 22 Dec, Joshi's 5 questions (before adding anywhere)
Which jcgg-dashboard page · button on the client link · Large / Mid / Small Cap filters · pivot pop-up with major S/R · volume / order outflow.
- Preview (not linked): `flow/preview.html` — cap chips (Small Cap waits for the Smallcap 250 list), Lines By: Traded Value / Volume Vs 10D Avg / Est. Buy-Sell Pressure (close-location in day range × traded value), tap a stock = daily pivot pop-up (classic, prev day H/L, 20D swing H/L, Camarilla H3/L3; nearest each side shaded).
- Nothing added to menus or client link until Joshi says yes.

## 22 Dec: built into jcgg-dashboard (Joshi: "go ahead and build the plan")
- Page lives at jcgg-dashboard `moneyflow.html` (see that repo's docs/tasks/moneyflow.md). This repo provides `data/caps.json` (pipeline/constituents.py caps()) and the backend `liveq&ttl=60` (60 s shared cache).
