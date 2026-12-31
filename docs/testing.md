# Testing

## The commands

| Command | What it checks | Time |
| --- | --- | --- |
| `npm run check:syntax` | Every JavaScript and JSON file can be read | Seconds |
| `npm run lint` | Common code mistakes and unsafe habits (ESLint) | Seconds |
| `npm run check:pwa` | Manifest, icons, offline list, links, version, security policy | Seconds |
| `npm run check:kit` | The shared kit wasn't changed inside this app | Seconds |
| `npm run check:production` | Secrets, leftovers and size | Seconds |
| `npm run test:unit` | That the checks themselves work, and the app's own first tests for reading a file, trips, merging and rates | Seconds |
| `npm run checks` | All of the above | About ten seconds |
| `npm run test:browser` | Browser tests in Chromium, at computer and phone sizes | About 20 minutes |
| `npm test` | Everything | About 20 minutes |

Run one file with `npx playwright test data`. Watch it happen with `npx playwright test data --headed --project=chromium`. After a failure, `npx playwright show-report` shows pictures and steps if you ran it with `--reporter=html`.

There is no build, so "production build" means: serve the real files in a folder the way GitHub Pages does, open the app, then open it again without a signal. Every browser test runs that way, at an address like `/sb-timeline-mileage/`. Nothing is served at the top address, so an app that only works there fails.

## What the browser tests cover

| File | Covers |
| --- | --- |
| `app.spec.js` | A new person's first month, trips and miles, approving, rates, reports as CSV, Excel and PDF, importing again, files that are no good, places, vehicles, the calendar, reminders, Help and themes |
| `data.spec.js` | What the published version saved, upgrades from older databases, damage, backups with and without a password, both resets |
| `feedback.spec.js` | Feedback, with a pretend answer, and exactly what is sent |
| `vote.spec.js` | Voting on ideas, with a pretend list |
| `injection.spec.js` | Harmful code in everything people can type, in requests, forms, private links, backups and answers from outside. Also that the security policy blocks code that gets through |
| `offline.spec.js` | Offline files, using the app without a signal, whether it can be installed |
| `update.spec.js` | Updates that wait, fail, or meet other apps' files |
| `layout.spec.js` | Five screen sizes, the largest words, accessibility in each theme, light and dark, button size |

`tests/run.js` was here first. It has 83 checks of the rules, and `npm run checks` runs it. **The older browser scripts, `tests/*-browser.js`, aren't run.** They need a real Timeline file, and that must never be in this repository. The new tests cover the same things with a made-up one.

The tests never reach the real feedback script. The driver in `tests/samples.js` is made up. Home is an empty square of country at 40, -100, with the customers Acme and Birch to the north. The clock is set to noon on Wednesday, January 6, 2027. `tests/saved-18.3.0.json` is what version 18.3.0 really saved after a made-up month. Never edit it.

`tests/browser/site.js` helps: `site.open()` starts the app with something saved, `stored()` reads the whole database, `answers()` answers the browser's questions, `site.publish('99.1.0')` releases a pretend update, and `site.broken.add('app.js')` makes a download fail.

A new screen that shows words from people, files or a service belongs in `injection.spec.js`. Nothing adds it by itself.

## Known and not fixed yet

The tests name these. Those in `app.spec.js`, `data.spec.js` and `injection.spec.js` are expected to fail, and start complaining as soon as they are fixed.

- **The Reload buttons do nothing.** They show when the app can't open its information, or another copy is still open. The security policy blocks the way they were written.
- **A backup made in the app's first days is refused,** because one setting didn't exist yet.
- **An upgrade from the database before version 4 turns off the question about each trip.** It was meant to stay on.
- **The numbers of records in a backup are put into the page without protection.** Someone would have to bring back a file that was changed on purpose. It could change how a page looks, but the security policy still stops any code.
- **Opening a table on a phone or tablet stretches the page:** Preview the rows, Business miles by month, and Show as a table. The page then slides sideways, and the words on Finalize are off the screen. **On a phone, the menu at the bottom stops responding** until the table is closed, because taps land on what is under it. `app.spec.js` names this one.
- **Feedback and Colors and text can slide sideways,** because of invisible controls.
- **With the largest words on a phone,** theme names run past their tiles, Walkthrough in Help past its button, and on the smallest phones Reimbursement policy is too wide.
- **On the smallest phones, where letters are wide,** "Standard" under Text size runs a few pixels past its button. GitHub's computers have such letters, so it shows there and not on every computer.
- **Headings that open are 43 pixels tall.** Our rule is 44.

One more was found by reading the code: the very first test version's trips are put aside when upgraded, but a copy without a place also stays in the list.

If you find something and don't fix it, write it here, and give its test a clear name.

## Which browser

The tests run in **Chromium**, the engine inside Chrome and Edge. It is the only engine our apps support. Each test runs twice: at a computer's size (`chromium`) and at a phone's size with touch (`phone`).

Firefox and Safari aren't tested, so they may break without anyone noticing. That includes every iPhone and iPad. If someone you know uses the app there, try it by hand before a release.

## What automatic tests can't show

Try these on a real phone after changing `sw.js`, the manifest or icons:

- [ ] Android, Chrome: install it, and open it from its icon in airplane mode
- [ ] Computer, Chrome or Edge: install it, and open it from its icon
- [ ] Optional, if anyone uses an iPhone (not supported): Safari, **Add to Home Screen**, and open it from its icon in airplane mode
- [ ] The icon isn't cut off, and the name fits under it
- [ ] Publish a small update: the message shows, **Later** and **Update now** both work, and saved information is still there
- [ ] Import a real Timeline file on the phone. Never copy it here
- [ ] Use my current location, for home
- [ ] Save a backup to Drive or Files, and bring it back on another phone
- [ ] Open the Excel file in Excel or Google Sheets, and print the PDF
- [ ] Draft an email, and add a reminder to the calendar
- [ ] Read aloud, with TalkBack turned on as well
- [ ] The phone's own largest text size

A phone-sized window on a computer isn't a phone. Never write that installing was tested on Android or iPhone unless someone did it.

## Good habits

- Fixing a bug? First write a test that fails because of it.
- After writing a test, break the app on purpose and see it fail.
- Never loosen a test just to make it pass. If it is wrong, say why in the pull request.
- Write down what wasn't tested.
