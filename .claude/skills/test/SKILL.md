---
name: test
description: Run this app's checks and tests and report the real results. Use after any change, after bringing in main, before a pull request, or when Jim asks whether the app works.
---

# Test and report

1. **Find the real commands** in `package.json`. Never report a command that doesn't exist.
2. If `node_modules` is missing, run `npm ci`. If Chromium is missing, run `npx playwright install chromium`. It is the only supported and tested browser engine. If that is blocked, continue with what is there and say so.
3. **Run, from quick to slow:**

   | Changed | Run |
   | --- | --- |
   | Anything | `npm run checks` |
   | Screens or styles | `npx playwright test app layout` |
   | What is saved, or backups | `npx playwright test data offline update` |
   | `sw.js` or `version.js` | `npx playwright test offline update` |
   | Feedback or voting | `npx playwright test feedback vote` |
   | The rules for reading, trips, merging and rates, in `parser.js`, `legs.js` or `validate.js` | `npm run test:unit` |
   | Before a pull request | `npm test` |

4. **If something fails,** read the whole message and find the cause. Fix the app, not the test. If the test is wrong, explain why to Jim before changing it. Never add retries, longer waits or `skip` to get a pass.
5. **Check that a new test can fail.** Break the app on purpose, see the test fail, then put the app back.
6. **Report** the commands you ran, the numbers that passed, failed and were skipped, each failure in plain words, and what wasn't tested. Automatic tests never prove that installing works on a real iPhone or Android phone, how a voice sounds, or what a printer does. Say what Jim should try by hand.
