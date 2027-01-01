# Timeline Mileage

An installable, offline-capable web app (PWA) that reads a Google Maps Timeline export on your device, finds trips between home and your approved customer destinations, and prepares mileage reports (Excel, PDF or CSV). No server, no account, and no Google API: your Timeline file never leaves your device and is not kept after import.

Mileage amounts are **estimates** for preparing a report. Your employer decides what it reimburses.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page, styles and navigation |
| `app.js` | Main app: storage, screens, reports, backup |
| `parser.js` | Reads the Timeline file (also runs as the import worker) |
| `legs.js` | Travel-leg model and import merging |
| `validate.js` | Validation, backup checks, data upgrades |
| `kit.js`, `kit.css` | The shared kit, the same in every app: help, feedback, updates, sharing, read aloud. Never edited here |
| `back.js`, `snapshot.js` and `back.css` | Also the shared kit: the phone's Back button, and the covered picture for feedback |
| `vote.js`, `vote.css` | Vote on ideas. The list comes from the App Feedback script. The same in every app that has it |
| `version.js` | Version number, what's-new notes and web addresses |
| `sw.js` | Offline support and updates |
| `manifest.webmanifest`, `icon-*.png` | Install information and icons |
| `qr.svg` | The code people scan to open the app |
| `working.js`, `working.css` | The message while something is being saved or sent. The same in every app |
| `CHANGELOG.md`, `CLAUDE.md`, `docs/`, `scripts/`, `tests/`, `.github/`, `.claude/` | Notes, rules, guides and checks. Never downloaded by people |
| `REMEDIATION.md` | How each item of an early review was addressed |

## Changing the app

Never change `main` directly: it is what people use. Make a branch, change the version in `version.js` and `CHANGELOG.md`, and open a pull request. The checks run by themselves. Merging publishes the app. The rules are in [CLAUDE.md](CLAUDE.md).

```
npm ci            # once, to get the test tools
npm run checks    # quick checks
npm test          # everything
npm start         # open the app on this computer
```

Nothing has to be built. How it works is in [docs/how-it-works.md](docs/how-it-works.md), and testing in [docs/testing.md](docs/testing.md).

**Upgrading existing data:** the first launch of a new version upgrades your saved data in place without deleting anything, recalculates legs, and keeps your approvals. Anything that now differs from Timeline is flagged for review. Download a backup (Settings) before updating anyway.

## Using the app
The **question mark** at the top opens Help, with a search box, tips for the screen you are on, the full instructions, a quick walkthrough and the setup wizard. In short:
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

Feedback, if someone sends it, includes stars, a comment and the app's version, never a name, email or trip. It can also say which screen and look were in use, and include a picture of the screen with places, dates, miles and money covered. Both can be left out.

## Credits
Made by Jim Perry and Claude, an AI made by Anthropic. With thanks to Google Maps Timeline for travel history, and the IRS for its published mileage rates. This app isn't connected with Google or the IRS.

## Status
Version 18.5.1. See `version.js` for what changed. Tested in desktop Chrome with made-up data; not yet tested with a phone screen reader.
