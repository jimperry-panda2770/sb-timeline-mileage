# How Timeline Mileage works

General guides, such as branches, versions, publishing and recovery, are in [PWA-Template](https://github.com/jimperry-panda2770/PWA-Template/tree/main/docs). This page covers only what is particular to this app.

## From a Timeline file to a report

1. **`parser.js` reads the file** in a worker, piece by piece, so a large file doesn't stop the app. It keeps only visits and drives in a car, checks each one, and counts what it left out. A file that is cut off is refused.
2. **Outings:** everything from leaving home to coming back.
3. **`legs.js` makes trips** (called legs in the code) out of each outing: home to the first approved place, the last one back home, and between places. **Every recorded drive belongs to exactly one trip.** A drive that is missing becomes a trip that needs a yes and miles.
4. **People approve** places, home and trips.
5. **A report** takes approved trips in a period, each with the rate of its day. It is saved, together with the trips it holds, in one step or not at all. After that nothing in it changes.

When a newer file covers the same dates, `planMerge()` compares them. The same: nothing happens. More complete, and nobody decided anything yet: it is used. Otherwise the person is asked.

## What is saved, and where

Everything is on this device. There are no accounts. **Only a backup file survives clearing the browser's data.** The Timeline file itself is never kept.

The database `timeline-mileage-db`, version 4, has these lists. Every record has an `id`.

| List | Holds |
| --- | --- |
| `imports` | The name, dates, fingerprint and counts of each file. Not the file |
| `dests` | Places: `approved`, `excluded` (set aside) or `merged` into another |
| `exc` | Outings: when, where someone stopped, and each drive |
| `trips` | Trips. `status` is `suggested`, `review`, `confirmed`, `excluded` or `reported` |
| `reports` | Finished reports, with their own copy of rows and rates |
| `audit` | A line for every change |
| `meta` | One record: home, rates, vehicles, the optional rule, reminders and other settings |
| `legacy` | What the first test version saved. Kept, never used |

`trips` in short: `dir` is `out`, `ret` or `chain` (between places). `actualMi` is what Timeline recorded, `manualMi` is what the person verified, and `adjMi` is what they want to report. `key` ties a trip to its outing and place, so a recalculation finds it again.

Small settings are beside it, in local storage:

| Name | Holds |
| --- | --- |
| `timeline-mileage.look` | The theme, light or dark, the text size and high contrast |
| `timeline-mileage.version` | The version last opened, to say "Updated to version X" once |
| `timeline-mileage.phone`, `.stars`, `.outbox` | The random number for feedback, the last rating, and feedback waiting to be sent |
| `timeline-mileage.voter`, `.votes`, `.votes.draft`, `.votes.wait`, `.ideas` | Voting |
| `tm.tour`, `tm.setup`, `tm.rate`, `tm.rule` | What someone finished or hid in the walkthrough and setup |

**The app's `id` is `timeline-mileage`, not the name of its folder.** Never "fix" this. All our apps share one web address and one storage area, so these names keep them apart.

### Changing it is high risk

`migrate()` in `app.js` upgrades an older database when the app opens, inside one transaction. If any part fails, everything stays as it was, and the person is told. `upgradeBackup()` in `validate.js` does the same for backup files. Before any change:

1. Keep what the published version saves as a new file beside `tests/saved-18.3.0.json`, and write a test that opens it.
2. Raise `DB_VERSION` and `SCHEMA`, and add a new step. Never edit an old one.
3. Compare every trip, mile and report afterward.
4. Teach `validateBackup()` the new part, and still accept backups without it.

## Rates

`DEF()` in `app.js` has the IRS rates with their sources. They change every year, sometimes in the middle of one. **Look a new rate up at irs.gov, and add it with its notice number.** Settings of people who already use the app are saved, so a new rate in `DEF()` reaches only new people: others add it under Settings, or an upgrade step does.

## What leaves the device

| To | When | What is sent |
| --- | --- | --- |
| Google Maps | When someone taps a map link, or looks up an address | That spot, or the address |
| Their own email app | When they tap Draft email | The dates, total miles and estimate. They attach the report and send it themselves |
| The App Feedback script (Google) | When someone presses Send | Stars, kind, comment, the version and a random number for the phone. Which screen and look, unless that is unticked. A covered picture of the screen, only if its box is ticked. Nothing about trips |
| The App Feedback script (Google) | When someone opens or sends Vote on ideas | To open it, only the app's name. To vote, the thumbs and a random number |

The tests check the last two, and that nothing else is sent. A new address needs Jim's approval, and goes in both `hosts` in `scripts/app-facts.js` and the policy in `index.html`. Help has to say so too.

A backup isn't locked unless someone picks **Download encrypted backup** (AES-GCM, with a key from 250,000 rounds). Help says so.

### The picture for feedback

Everything is covered unless it's marked `data-safe`. `FIXED` in `app.js` lists the headings, buttons and labels that never change, and `markFixed()` marks them after each drawing. Anything that isn't in it is covered, so a new one is safe by default. **Never add a place, a customer, a date, miles or money.** `tests/browser/standards.spec.js` opens every screen with made-up names, and fails if a name or a number is painted. `APP.context` uses the same list to name a window.

## The phone's Back button

`depth()` says how deep a screen is, and `goBack()` goes one step back. Home is the first screen, and a form opened inside Trips or Places counts as one more step. `unsaved()` finds what was typed but isn't saved by itself. The kit closes windows, and asks there too. The app's own window, `#sheet`, is for the walkthrough and setup.

## Offline use and updates

`sw.js` keeps a copy of every file under the app's version. A new version downloads in the background and waits for **Update now**. A download that fails is dropped, and the old version keeps working.

Any change to a file people download needs a higher version. Otherwise it never reaches their devices.

## How it differs from the template

- It uses the shared kit since version 18.4.0. It still has its own Colors and text screen, so `version.js` has no `looks`, and its own message at the bottom, `#toast`.
- Its own saving code and upgrades, and no `data.js` or `saves.js`.
- It has its own window for setup and the walkthrough, besides the kit's.
- It asks with the browser's own questions (`confirm` and `prompt`).
- `qr.svg` has to be made again if the app's address ever changes.
