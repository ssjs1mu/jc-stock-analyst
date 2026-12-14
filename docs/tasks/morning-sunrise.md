# Morning Sunrise: Infographic And Booklet

Asked (Joshi, 14 Dec 2026): "Show both and push both to clients and bazaar baatein".

## Why it looked changed
Since 11 Nov 2026 the morning build also publishes a 1-page infographic (PDF + PNG). On a computer in English the tab embedded that PDF, so the 9-page booklet seemed gone. It was still built every day (English, Hindi, Bengali).

## Step 1 — done 2026-12-14: show both
- `schedules.js` v12: a run that has booklet pages shows Infographic (1 Page) and Booklet (9 Pages) together; side by side on wide screens, stacked on phones. Language chips switch the booklet language.

## Step 2 — live 2026-12-14 (Joshi: "yes go ahead send both"): push both
| Who | Today (before) | From the next trading morning |
| --- | --- | --- |
| Telegram channel (TG_CHAT, Bazaar Baatein) | 08:45 clip + booklet link | same, then infographic picture + booklet album |
| Telegram-linked clients | dashboard message 08:15-10:00 | same, then infographic picture + booklet album |

- Code: `apps-script/MorningBoth.addon.gs`, a separate file in the same Apps Script project (Code.gs not changed, so live-only code such as cl_push stays).
- Booklet sent in English (clients have no language setting yet).
- Installed 2026-12-14 ~14:32 IST by Claude in Joshi's browser session (he asked: "write in app scrip directly thru your own browser"): new file MorningBoth.gs saved in the Apps Script project, `installMorningBothTrigger()` run (no new permission asked). Trigger list now 7: callsBuildTrigger, callsReconcileTrigger, pruneUploads, morningBothRun (new), ncSend09, ncSend20, tgPostReports. Code.gs and the other files untouched.
- Next: first send is the next trading morning (08:40-10:30 IST window had passed on 14 Dec). Check after it with `morningBothStatus()` or the Executions page.
- Off switch: `removeMorningBothTrigger()`.
