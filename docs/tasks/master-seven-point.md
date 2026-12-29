# Master report: seven-point review (29 Dec 2026)

Ask (Joshi, 29 Dec): include the 7 evaluation points in the AI advisory full report (Master report), best fonts, multicoloured theme, professional infographics and data. Sample approved with "Add to Master report".

Done
- master.js: `seven(R)` scores the 7 points 0-10 from data the report already fetches (annual statements, quarters, fundamentals, peers) plus `data/holdings.json`. `sevenPages()` adds pages 5-6; report is 7 pages. Verdict box shows the overall score and call (>= 6.5 Accumulate, >= 5 Hold, else Avoid fresh buying).
- New look: Sora headings, Plus Jakarta Sans text, colour per panel and per point; Brush Script gold brand kept.
- NotebookLM source pack lists the 7 scores.

Known gaps (named in the report, never estimated)
- Promoter pledge: only where `data/holdings.json` has it (about 27 of 2,284 stocks on 28 Dec). APOLLO shows none though 35.6% was pledged in Sep 2026: a pledge source is the next improvement.
- Receivable / inventory days, audit remarks, related-party deals, order book: not in the feed.
- Peer sales growth and debt: not in the peer feed (only P/E, P/B, ROE, market cap).

Next
- Check live on APOLLO after deploy (page fit on A4, PDF).

## 29 Dec 2026 — letterhead and A4 flow
- Letterhead on every page (original tree logo, Brush Script MT brand, address bar); fit() now paginates blocks onto A4 pages and picks the largest type size that gives the fewest pages.
- Price chart: full width, events marked (needs `R.closeDates`, added in engine.js).
- Disclaimer: AI-generated, shared on client request.
- Next: live check on APOLLO.

- 29 Dec 09:35: Joshi: keep the colourful 7-point presentation; only letterhead and page fit were asked. Reverted the block-flow pagination to per-page fit (type scales to fill each A4 page); seven-point review back on its own pages 5-6.

- 29 Dec 2026 10:05 IST (Joshi: "keep report separate from older format this report was from page 5 why not it start from there only"): the seven-point pages left the Master report (back to 5 pages, no seven-point line in the verdict) and became their own report, `build7(R)`, opened with `?embed=1&sym=X&go=seven` (outlook.js treats go=seven like go=master and sets the mode). Page 1 has the full letterhead and the meta strip; page 2 ends with the disclaimer. The jcgg-dashboard Instant Advisor's 📄 7-Point Report PDF opens it with `&pdf=1`.
