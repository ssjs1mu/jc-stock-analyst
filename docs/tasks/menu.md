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

## Step 2 — waits on Joshi's approval (see the plan doc)
- Calls ▸ into the Dashboard Buzzer; Scheduled Reports ▸ into Dashboard Reports / Schedules; TV tile into the Dashboard header. That brings View to 6 entries (14 in all).
- Data Analyzer: keep or retire.
- Move booklet editions older than 30 days to Drive (site is over the 1 GB Pages limit).
