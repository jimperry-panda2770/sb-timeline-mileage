---
name: update-from-template
description: Compare Timeline Mileage with PWA-Template and bring over chosen improvements. Use when Jim asks to update this app from the template or to match its standards.
---

# Bring template improvements to an existing app

**Never copy the template over this app.** It is used every day, and it differs on purpose. `scripts/app-facts.js` and the notes in `scripts/check-pwa.js` say how.

1. **This app only.** Follow `/start-change`, with a branch such as `chore/template-1.1.0`.
2. **Get the template** in a separate folder: `git clone https://github.com/jimperry-panda2770/PWA-Template`. Read its `CHANGELOG.md` from the app's `template` version onward. No `template` in `version.js` means the app is older than the template.
3. **Compare every file, and change nothing yet.** `git diff --no-index --stat app-folder template-folder`, then read each difference. Sort them:

   | Group | Files | What to do |
   | --- | --- | --- |
   | Usually safe to add | `.github/`, `.claude/`, `CLAUDE.md`, `scripts/`, `eslint.config.js`, `.gitignore`, `package.json`, `docs/` | Add when missing. Merge by hand when present. Fit the checks to the app |
   | The shared kit | `kit.js`, `kit.css`, `working.js`, `working.css`, `saves.js`, `beta.js` | If `npm run check:kit` passes, copy the newer kit as it is, and do what its changelog says. If the app still has an older kit of its own, follow `docs/moving-to-the-kit.md` in PWA-Template, in its own pull request |
   | High risk | `sw.js`, `data.js`, all saving and upgrade code | Only with Jim's yes for that exact change, and an upgrade test from the published version |
   | The app's own | `version.js`, `manifest.webmanifest`, `index.html`, `app.js`, `styles.css`, icons, words | Never replace. Edit single lines when needed |

4. **Look for trouble, and write it down:**
   - `version.js`: `id` never changes. Some apps' `id` differs from their folder name, because their information is saved under it. Look for fields only this app has.
   - `sw.js`: the offline copy's name, extra copies such as a photo reader, `config.js` handling, notifications, and addresses it must not touch.
   - `manifest.webmanifest`: the `id` must stay `"/repository-name/"`. Changing it makes phones see a different app.
   - `kit.js`: **never edit a kit file inside an app.** Everything an older kit did differently becomes a setting or the app's own code: `data-k` buttons, sign-in, admin roles, colors, icons. Food Roulette, Fun Roulette and Needs List had none. Don't add it without a reason.
   - Saving: find every storage name (`grep -nE "localStorage|indexedDB|store\.(get|set)"`). Existing names and shapes stay. `data.js` can't read them until someone writes steps for them.
   - Google sign-in and Apps Script apps: keep their policy addresses, `config.js`, and any inline styles Google needs.
5. **Report to Jim:** what differs, what is this app's own, what could break, and a numbered list of suggestions with the benefit, risk and size of each. Say which you would leave out. **Wait for him to choose.**
6. **Make only the chosen changes,** in small commits. Start with checks and rules, which people never download. Leave saving and `sw.js` for their own pull requests.
7. **Test the app itself:** its own tests and the new checks. For anything people download, open the published version, save realistic information, update to the branch, and confirm that everything is still there, also without a signal.
8. When Jim agrees that the app matches, set `template` in `version.js`.
9. Use `/prepare-release`. List what was left out, and why. **Never merge.** Finish one app before starting another.
