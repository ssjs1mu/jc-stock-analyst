# Fewer Menu Entries

Goal (Joshi, 14 Dec 2026): reduce modules and pages; one place per feature; minimum menu entries, grouped into dropdowns; Back button on every page; capitalised headers. Plan: Claude Doc "Joshi's Corner Apps — Merge Plan" (market apps section).

## Step 1 — done 2026-12-14 (approved: "Start with Stock Analyst")
| Before | After |
| --- | --- |
| Generate 7 + View 19 = 26 entries | Generate 8 + View 8 = 16 entries |

- `menu.js` (loaded last) regroups the View menu after every script has added its entries; entries added later (e.g. schedules) are regrouped too. Nothing removed; unknown entries stay as they are.
- View: Joshi's Dashboard · Stock Report ▸ (Quick Summary, Intraday, Short Term, Long Term) · Calls ▸ (Today's Calls, Our Recommendations, Radar P&L) · Client Reports ▸ (Morning / Closing, Client Stock View) · Scheduled Reports ▸ (Schedule Board + each report) · Results Week · Watchlists · Data Analyzer.
- A sub-tab bar under the top bar switches inside a group and remembers the last tab; ◀ Back returns to the previous view.
- Accumulation & Exit moved to the Generate list (uses the symbol box; Generate opens its panel and runs it).
- `schedules.js` finds grouped entries through `JCMenu.opt()` so today's ✓ / ✗ marks still show.
- Report window / client embed (`JC_LEAN`) unchanged.

## Step 2 — done 2026-12-14 (approved: "make the changes with real looks")
| Before | After |
| --- | --- |
| Generate 8 + View 8 = 16 entries | Generate 8 + View 6 = 14 entries |

- Calls ▸ and Scheduled Reports ▸ left the View menu and became sub-tabs of Joshi's Dashboard: 📊 Dashboard | 🎯 Today's Calls · 📒 Our Recommendations · 📊 Radar P&L | 🗓 Schedule Board · each scheduled report (dividers between the three parts).
- Done only in `menu.js` (dash group: `home: 'pDash'`, `seps`); no page was redrawn or deleted. Picking Joshi's Dashboard in View always opens the Dashboard itself; the Dashboard call tiles, `#schedules` links and ✓ / ✗ marks work as before.
- Live TV was already in the Dashboard header: no change.
- Morning Sunrise both-views setup and MorningBoth untouched.

## Still open
- Data Analyzer: keep or retire.
- Move booklet editions older than 30 days to Drive (site is over the 1 GB Pages limit).

## Cross-app merge with jcgg-dashboard (14 Dec 2026)
Plan and steps live in jcgg-dashboard `docs/tasks/merge.md`. What touches this repo:
- Choice 1: Today's Calls, Our Recommendations, Radar P&L also open as Buzzer tabs (frame of `?embed=1#calls|#recs|#rpnl`). Keep `embed=1`, `showTab()` and the pCalls / pRecs / pRpnl ids working.
- Choice 2 (done): board Live TV tile hidden (`SHOW_TV = false` in dashboard.js v41). TV plays in the Dashboard header only.
- Schedule Board: Dashboard Reports reads `schedules.json` and `reports/<id>/index.json`. Keep both files and their shape.
