# Morning Sunrise: Infographic And Booklet

Asked (Joshi, 14 Dec 2026): "Show both and push both to clients and bazaar baatein".

## Why it looked changed
Since 11 Nov 2026 the morning build also publishes a 1-page infographic (PDF + PNG). On a computer in English the tab embedded that PDF, so the 9-page booklet seemed gone. It was still built every day (English, Hindi, Bengali).

## Step 1 — done 2026-12-14: show both
- `schedules.js` v12: a run that has booklet pages shows Infographic (1 Page) and Booklet (9 Pages) together; side by side on wide screens, stacked on phones. Language chips switch the booklet language.

## Step 2 — code ready 2026-12-14 (Joshi: "yes go ahead send both"): push both
| Who | Today (before) | From the next trading morning |
| --- | --- | --- |
| Telegram channel (TG_CHAT, Bazaar Baatein) | 08:45 clip + booklet link | same, then infographic picture + booklet album |
| Telegram-linked clients | dashboard message 08:15-10:00 | same, then infographic picture + booklet album |

- Code: `apps-script/MorningBoth.addon.gs`, a separate file in the same Apps Script project (Code.gs not changed, so live-only code such as cl_push stays).
- Booklet sent in English (clients have no language setting yet).
- Waiting on Joshi: paste the file in Apps Script, Save, run `installMorningBothTrigger()` once. Check after the next morning with `morningBothStatus()`.
- Off switch: `removeMorningBothTrigger()`.
