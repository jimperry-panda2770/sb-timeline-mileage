# Timeline Mileage

An installable, offline-capable web app (PWA) that reads a Google Maps Timeline export on your device, finds trips between home and your approved customer destinations, and prepares mileage reports (Excel, PDF or CSV). No server, no account, and no Google API: your Timeline file never leaves your device and is not kept after import.

Mileage amounts are **estimates** for preparing a report. Your employer decides what it reimburses.

## Files (10 files go in the repo root)

| File | Purpose |
|---|---|
| `index.html` | Page, styles and navigation |
| `app.js` | Main app: storage, screens, reports, backup |
| `parser.js` | Reads the Timeline file (also runs as the import worker) |
| `legs.js` | Travel-leg model and import merging |
| `validate.js` | Validation, backup checks, data upgrades |
| `sw.js` | Offline support (service worker) |
| `manifest.webmanifest` | Install information |
| `icon-192.png`, `icon-512.png` | App icons |
| `README.md` | This file |

Optional, not needed for the app to run: `REMEDIATION.md` (how each review item was addressed) and the `tests/` folder.

## Deploy (GitHub Pages)
1. Upload the 10 files above to the root of the `sb-timeline-mileage` repository, replacing the old ones.
2. Settings, Pages, Deploy from a branch, `main`, `/ (root)`.
3. Open https://jimperry-panda2770.github.io/sb-timeline-mileage/ and install it.
4. **Updating:** the app now loads the newest files whenever you are online (network first, with the saved copy used offline), so new versions arrive on the next open, and a bar offers a reload if an update appears while the app is open. Still bump the version on each release so installed copies refresh their offline copy and detect the update: run `node tests/bump.js 18` (currently v17), which changes the cache name in `sw.js` and the `APP_VERSION` line in `app.js` together. `node tests/run.js` fails if they ever disagree.

**Upgrading existing data:** the first launch of a new version upgrades your saved data in place without deleting anything, recalculates legs, and keeps your approvals. Anything that now differs from Timeline is flagged for review. Download a backup (Settings) before updating anyway.

## Using the app
The **Help** button at the top shows tips for the screen you are on, plus the full instructions, a quick walkthrough and the setup wizard. In short:
1. Turn on Timeline in the Google Maps phone app and export it, ideally one quarter at a time.
2. **Home:** import the file and confirm the detected home location.
3. **Places:** name each place (use "Verify on Google Maps") and approve the customer destinations.
4. **Trips:** review each leg (outbound, return, or between destinations), check miles, choose the vehicle, and approve. Use **Calendar** to see a month at a time, and **+ Add missing drive** for drives Timeline missed.
5. **Reports:** choose a period, template and format, certify, and finalize. Draft an email, attach the file yourself, then tick Submitted and Paid in report history.
6. **Settings:** vehicles, mileage rates by date (IRS or Employer), decimal places, backup and restore. Back up after each session.

## How trips are counted
An outing runs from leaving home to returning home. It is split into legs, and every recorded drive belongs to exactly one leg, so nothing is counted twice:
- **Outbound:** home to the first approved destination.
- **Return:** the last approved destination to home.
- **Between destinations:** approved destination to the next; only counted if you confirm it started there.
- A missing drive becomes a **tentative** leg that needs your confirmation. You can also add a drive by hand with a required reason.
- Only legs you approved can go in a report, and a leg can appear in only one finalized report.
- Optional rule: under Settings, Reimbursement policy, the app can ask you to confirm something on each trip (for example, that a customer was a passenger) before it can be approved. It is off for new users. Anyone upgrading from version 16 or earlier keeps it on until they turn it off.

## Importing more than once
Google re-segments Timeline on each export, so overlapping files describe the same outings slightly differently. The app matches outings by time overlap and shared stops, so re-importing the same file or overlapping quarters creates no duplicates. A newer export that disagrees with data you already approved never overwrites it; it is shown as a conflict for you to resolve.

## Your data
Everything is stored in this browser on this device. Clearing browser data or losing the device erases it, so download backups (an encrypted option is available). Browser storage is not encrypted and the app has no password lock, so protect the device with a screen lock.

## Tests (optional)
`node tests/run.js` runs the unit tests with no installs. The browser tests in `tests/` need Playwright and the sample Timeline files.

## Status
Version 17. Adds help for each screen, a quick walkthrough, a setup wizard and an optional trip confirmation rule in place of employer-specific wording. Accessibility: visible labels on every field, larger buttons and text, calendar marks as well as colors, stronger contrast in light and dark mode, file pickers that work from the keyboard, and focus that stays in place when the screen updates. Tested in desktop Chrome with sample data; not yet tested with a phone screen reader.
