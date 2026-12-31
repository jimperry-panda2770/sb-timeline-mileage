---
name: prepare-release
description: Get a finished branch ready for Jim to review, and open a pull request. Use when work on a branch is done. It never merges or publishes.
---

# Prepare a pull request

1. **Commit what belongs.** `git status` should hold only this task's files.
2. **Bring in main.** Run `git fetch origin`, then `git merge origin/main`. Follow `/start-change` for conflicts.
3. **Version.** If anything people download changed, raise `version` in `version.js`, add a note at the top, and add the same version to `CHANGELOG.md`. Major: people have to do something, or it can't be undone. Minor: something new. Patch: a fix. If `main` already took that number, use the next one.
4. **Saved information.** If its shape changed, confirm that `migrate()` has a new step, that `validateBackup()` knows the new part, and that a test opens what the published version saved.
5. **Read everything:** `git diff origin/main...HEAD`. Look for secrets, names, leftovers, unrelated changes, new outside addresses, and Help that no longer matches.
6. **Test again** with `npm test`, because `main` was brought in. Fix problems, then repeat.
7. **Tell Jim** the title (`v1.2.0: What changed`), a short summary and the branch, then push: `git push -u origin the-branch`. Never use force. If GitHub refuses, stop and report the exact message.
8. **Open the pull request** into `main`, with every part of the template filled in and real test results.
9. **Watch the checks** if you can see them. Otherwise ask Jim to open the pull request's **Checks** tab. Don't say they passed until someone has seen it.
10. **Stop.** Give Jim the link, what to try by hand, and that merging publishes the app. Wait for his yes to merge.

After a merge that Jim approved: open the live app, confirm the version, and check that the saved trips and reports are still there.
