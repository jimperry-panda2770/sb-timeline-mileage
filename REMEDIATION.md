# Remediation map

Files changed: `parser.js` (rewritten), `legs.js` (new: travel-leg model and merge policy), `validate.js` (new: validation and schema upgrades), `app.js` (rewritten), `index.html`, `sw.js` (cache v4, new files). `README.md` unchanged in behavior.

## Travel-leg model (the point raised before the work started)
`legs.js` defines the model explicitly instead of adjusting the old mileage calculation:

- **Outing**: one trip from home departure to home arrival, with ordered stops and the drives between them.
- **Segment**: travel between two consecutive points (home, stop 1, stop 2 … home). Every recorded drive is assigned to exactly one segment, so nothing can be counted twice.
- **Leg** (the reimbursable record) is built from whole segments:
  - `out`: home to the **first** approved destination
  - `chain`: approved destination to the **next** approved destination. Never reimbursable unless you tick "this trip started at the previous destination".
  - `ret`: **last** approved destination to home
- Single approved destination: matched out/return pair. Several approved destinations: `chained`.
- Unapproved stops in the middle are ignored for naming but their drives stay inside the surrounding leg.
- Tentative legs are created when a drive is missing or the return crosses midnight.
- Old, wrong legs (for example the "second destination outbound") are superseded: open ones are excluded with a note; approved ones are reopened with an `orphan` conflict for you to decide.

## Item map
| Item | What changed | Where | Verified by |
|---|---|---|---|
| P0-1 | No segment is skipped for having `timelinePath`. Every segment is classified (visit, vehicle, other activity, path-only, invalid) and counted in an import summary. **Note:** in your two exports no segment contains both a path and an activity, so this bug did not affect your numbers (counts unchanged: 74 outings/176 drives and 94/250). | `parser.js` `classify`, `scan` | `tests/run.js` §7, real files |
| P0-2 | Explicit leg model above; `rebuild()` logic removed | `legs.js`, `app.js` `recalcOps` | `tests/run.js` §1–5; browser test: no drive in two active legs |
| P0-3 | DB version 4. Migrations only create missing stores; v1 data is archived to a `legacy` store, never deleted; v2/v3 trips are upgraded inside the versionchange transaction; any error aborts and rolls back | `app.js` `migrate`, `DB.open` | `tests/migration-browser.js`: real v3 data from the previous build, 66 legs/3 approvals preserved; injected failure leaves DB at v3 with data intact |
| P0-4 | `DB.finalize` writes the report, trip status changes and audit in one transaction and re-reads trips inside it; UI reports success only after commit | `app.js` | `tests/e2e-browser.js`: injected failure changes nothing; a reported trip is rejected inside the transaction |
| P1-1 | Merge policy in `planMerge`: identical → provenance only; strictly more complete and unprotected → replace (old kept in revisions); protected or ambiguous → keep existing, keep newer as alternative, flag conflict with "Use newer / Keep existing" | `legs.js`, `app.js` `resolveOuting` | real overlapping exports: 0 overlapping outings, repeat imports add nothing |
| P1-2 | Strict coordinate parsing and range checks for imports, home, destinations and edits, with specific messages | `parser.js`, `app.js` | `tests/run.js` §7 |
| P1-3 | Explicit out/ret/chain pairing with `pairStatus`, configurable gap window (`legGapMin`), tentative records, passenger confirmation separate | `legs.js` | `tests/run.js` §1–3 |
| P1-4 | Whole-file validation (versions, types, ranges, relationships, duplicates) before anything changes; current data is downloaded first; replacement is one transaction | `validate.js` `validateBackup`, `app.js` `restore`, `DB.replaceAll` | browser test: 7 bad/truncated files rejected with data unchanged; good backup restores |
| P2-1 | Rates and settings validated (dates, duplicates, ranges); rates used by finalized reports cannot be removed; one decimal setting used everywhere | `validate.js`, `app.js` | `tests/run.js` §8 |
| P2-2 | Eligibility checks every stored report, not just status; excluded legs are listed with reasons | `app.js` `eligible` | browser test |
| P2-3 | Per-segment validation; import summary stored with each import and shown in history | `parser.js`, `app.js` | real files: 0 skipped |
| P2-4 | All writes go through one transactional `batch`; memory is updated only after commit | `app.js` `save` | failure-injection tests |
| P3-1 | Import worker has idle and total time limits and a Cancel button; nothing is saved unless the whole import finishes | `app.js` `runWorker` | browser test: cancel and hung-worker timeout save nothing |
| P3-2 | `ll()` is strict and range-checked; `hav()` returns `Infinity` for bad input and clamps its arcsin | `parser.js` | `tests/run.js` §7 |

## Items P3-2 to P3-5 and the regression table (received after the first delivery)
| Item | What changed | Verified by |
|---|---|---|
| P3-2 | Invalid or missing coordinates give `Infinity` from `hav()` and `null` from `ll()`, never 0 or NaN. Missing mileage is stored as `null` (unavailable) and shown as "Mileage needed", distinct from a real 0. All distances are metres converted once with 1609.344. | `tests/run.js` §9 |
| P3-3 | The decoder is flushed at end of file and run in strict UTF-8 mode. Unbalanced brackets, a file that ends mid-record, empty files and bad UTF-8 raise a clear error and nothing is saved. A balanced file with a corrupt segment is imported but the skipped segment is counted and shown in the import summary. | `tests/run.js` §9 (valid file, 4 truncation points, empty, extra bracket, cut-off UTF-8, multibyte text) |
| P3-4 | Excel writer rewritten: real date cells and numeric cells with number formats (date, miles at your decimal setting, dollars, rate), a Total row, safe sheet names (invalid characters removed, 31 characters, unique), XML-illegal characters stripped, 32,767-character cell cap, columns beyond Z, hyperlink formula guard. Text starting with `=` stays text. | Opened with openpyxl and LibreOffice (round trip and PDF conversion) with special characters (`& < > " '`, emoji, CJK, newlines, 5,000-character purpose); real report: numeric cells, totals equal sum of rows. **I could not test Microsoft Excel itself, so please open one report in Excel and tell me if it shows a repair prompt.** |
| P3-5 | Each leg carries an explicit `from` and `to` (Home, or a destination id) shown on every card as "Origin → Destination". A return leg is only generated from the last approved destination and only from Timeline evidence; otherwise a tentative leg needing your confirmation is created. Actual leg miles are stored separately from any estimate. | `tests/run.js` §1–3, 9 |

Regression table: every scenario is covered by `tests/run.js` or the browser tests (parser path segment; A→home; A→B→home; missing return; missing outbound; same-day pair; identical re-import; overlapping re-import; invalid coordinates; DB upgrade; failed report write; bad restore; duplicate in report; midnight; DST; missing timestamps; duplicate destination visits). Historical rates: each report stores its own copy of the rate table and the rate and amount of every row, so later rate changes cannot alter it.

## Gaps to know about
- Microsoft Excel was not available to me; LibreOffice and openpyxl were.
- The first time the new version opens your existing data it recalculates legs. Approved legs are kept; any whose mileage now differs, or that no longer fit the leg model, are flagged for you to review rather than changed.
- When the two exports disagree about the same outing (they do for several in your files), the app keeps the more complete one and lists the difference as a conflict if an approved leg is involved.
- Not built yet: calendar view, destination splitting, per-trip start-location override, correction reports, resumable imports.

## Running the tests
`node tests/run.js` (no dependencies). The browser tests need Playwright and the two Timeline files; see the top of each file.

## Later additions
- **Manual drives, vehicles and calendar** (requested after the remediation): `+ Add missing drive` on Trips; vehicles under Settings and a vehicle choice on each leg; a Calendar view of Trips. Manual legs are protected from recalculation (`legs.js`), validated in backups (`validate.js`), labeled "Manually added" in reports, and excluded from the shortest-route baselines. Covered by `tests/features-browser.js` and `tests/run.js`.
- **Reset** (Settings, Reset): "Clear imported trips only" and "Erase everything"; both download a backup first and require typing RESET.
- **Set-home tools**: current location, pasted coordinates, "open address in Google Maps" (no address lookup by the app). `homeTools()` in `app.js`.
- **Nearby places**: `TMLegs.matchBest` (pin within 25 m, then place id, then nearest within `matchM`), per-destination `pins`, "Split visits" and "Different place?" tools, safer default `clusterM`.
- **Add destination by hand** (Places and inside Add drive) and **set-aside places** with names and a restorable history.
- **Version 16**: network-first service worker plus an update bar and `APP_VERSION` (kept in step with the cache name by `tests/bump.js` and a unit test); Back up now via the share sheet and backup reminders; bulk "Confirm passenger on shown" (audited, never approves by itself); one-time offer to tighten place matching to 100 m (`tightenAsked`); reminders (`meta.remind`, snooze, repeating `.ics` calendar file); Charts view (SVG, with table fallback); accessibility pass (`a11y()` names unlabeled fields, `aria-pressed`/`aria-current`, focus to heading). Tested in `tests/v16-browser.js`.
- Verified by the owner on real hardware: report opened in Microsoft Excel; install and update on a real phone.
