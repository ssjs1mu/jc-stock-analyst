# Report archive on Google Drive (15-day rule)

Joshi, 14 Dec 2026: "Anything booklets above 15 days moved to archive by default. Keep date calendar when reports are available for search on relevant day booklet from archive direct downloads."

## How it works
- `apps-script/ReportsArchive.standalone.gs` (a separate Apps Script project in Joshi's Google account) copies every published report file (PNG, PDF, JSON) into Drive folder "JC Reports Archive/<report>/<yyyy-mm>/" every hour.
- `.github/workflows/archive.yml` runs `pipeline/archive_prune.py` daily at 00:47 IST: files older than 15 days that Drive holds at the same size leave the site; `reports/<id>/index.json` and the old `morning|evening|digest|muhurat/<date>/index.html` booklets are re-pointed to the Drive copies, so old Telegram links still open.
- Dashboard Reports (`jcgg-dashboard/reports.html`) has the 📅 Booklet Calendar: every day with a booklet, Open booklet, and direct downloads (PDF, pages by language) from the site or from Drive.

## Status
- 2026-12-14: Sector Digest added to the archive and prune. Calendar live on Dashboard Reports.
- 2026-12-14 (afternoon): Apps Script project *JC Reports Archive* made in Joshi's account; setup() run (Drive folder JC Reports Archive, shared view-by-link, hourly copy trigger); web app deployed (Execute as Me, Anyone); /exec link in `data/archive.json`. The first copy to Drive takes several hourly runs; the prune only removes files Drive already holds at the same size, so the site shrinks over the next days.
