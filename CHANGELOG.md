# Changelog

What changed in each version, for developers. People using the app see the notes in `version.js` instead.
The newest version is first, and must match `version` in `version.js`. The checks fail if it doesn't.

Use these headings when they apply: Added, Changed, Fixed, Removed, Security, **Saved data** (any change to what is stored, and how it is upgraded).

Versions up to 18.3.0 were copied from `version.js` when this file was started.

## [18.5.1] - 2027-01-01

### Added
- `npm run check:standards`, with this app's answers in `scripts/standards-here.json`. It only warns. The workflow and skills use it.

### Changed
- Shared kit **2.3.1**. The walkthrough uses `Kit.walk()`. Setup keeps its own window, because people type in it.
- The kit keeps its short messages above the buttons at the bottom, so the app's own style for that is gone.
- The scripts in `index.html` have quotes around their names, as in our other apps, so the standards check can see them.

### Saved data
- No change. Who has seen the walkthrough is kept under the same name.

## [18.5.0] - 2027-01-01

### Added
- The search on Trips understands a month: its name or at least its first three letters, with or without a year. Presence Billing has the same rule. A line under the search says which month was understood.
- A search with no match says so, and points to All.

### Changed
- `vTrips()` and the buttons for many trips at once now use the same `shown()`, so they can't differ.

### Saved data
- No change. What is searched for isn't kept.

## [18.4.0] - 2027-01-01

### Added
- The phone's Back button, with `back.js`. A form opened inside a page counts as one more step, and asks before something typed is lost.
- Feedback in the walkthrough and setup too. It names the screen and the look, and can include a covered picture.
- `tests/browser/standards.spec.js`, and Help topics about feedback and the Back button.

### Changed
- The app uses the shared kit, version 2.2.3, in place of its own older one. Its theme tiles are in `index.html` now.
- Light or dark has the choices System, Light and Dark.
- The styles for the app's own window apply only to `#sheet`, so they don't reach into the kit's.

### Saved data
- No change.

## [18.3.1] - 2026-12-31

### Fixed
- Tables scroll inside their own frame. Before, an open table stretched the page on phones and tablets, and taps on the bottom menu landed on what was under it.
- The Reload buttons work. The security policy blocked the way they were written.
- Hidden choices no longer make the Feedback and Colors and text sheets slide sideways.
- Theme names, Walkthrough in Help and long headings fit with the largest words and wide letters. Headings that open are 44 pixels tall.
- A damaged look setting with a name such as "constructor" falls back to Green.

### Changed
- The example coordinates are a well-known landmark.

### Security
- The numbers of records, and counts from an import, are protected before they go into the page. A backup that was changed on purpose could put its own parts there.

### Saved data
- Backups of version 2 are accepted without the visit-to-drive gap, which didn't exist yet.
- The upgrade from database version 2 or 3 keeps the question about each trip on, as it was meant to. The first test version's trips are only put aside. **These two correct old upgrade steps.** People who already upgraded see no change, and the current shape is the same.

## [18.3.0] - 2026-12-30

### Changed
- Vote on ideas, under More: give a thumbs up or a thumbs down to ideas for the app. You have only a few thumbs up, so pick the ones you want most.
- The same screen shows what’s planned and what’s already here. The list can change every Sunday.
- Votes send your thumbs and a random number for your phone, so each phone counts once. No name or email.
- For developers: rules, automatic checks and tests. No file that people download changed for this.

## [18.2.0] - 2026-12-29

### Changed
- Under Feedback, choose Comment when it isn’t an idea, a problem or a question.

## [18.1.1] - 2026-12-29

### Changed
- The feedback screen and Help now say that feedback includes a random number for your phone. It always did, and it isn’t your name or email.

## [18.1.0] - 2026-12-26

### Changed
- Approving, excluding and changing settings now always say when they’re finished.
- Reports, backups and recalculating show a message until they’re done, so an extra tap can’t do anything by mistake.

## [18.0.2] - 2026-12-26

### Changed
- More of our apps is now its own choice in the menu. It opens the list of all our apps.
- Credits is now called About this app. It still shows who made it.

## [18.0.1] - 2026-12-26

### Changed
- The read aloud button is now a letter A with sound waves, so it doesn’t look like a volume switch.

## [18.0.0] - 2026-12-26

### Changed
- Settings is a short list now. Each setting opens on its own screen.
- Home, Places and Reports are shorter, with the details one tap away.
- Search your places and past reports. Searches follow along as you type.
- Six color themes, including Fantastic, in light and dark, plus four text sizes and high contrast.
- Send feedback and a 1 to 5 star rating from the speech bubble at the top. No account, name or email needed.
- Help has a search box that looks through every instruction, and shows the version at the top.
- The speaker button reads any screen aloud.
- A new More menu has Settings, Help, sharing, What’s new and Credits.
- Updates now wait for you. A message shows your version, the new one and the main change.

## [17.0.0] - 2026-12-23

### Changed
- Help for each screen, a quick walkthrough and a setup wizard.
- An optional question to confirm on each trip, for employers who only pay for certain ones.
- Bigger buttons and text, stronger contrast, and better support for keyboards and screen readers.
