---
name: start-change
description: Start any change to this app safely on its own branch. Use before editing files for a feature, fix or document, and before going back to an existing branch.
---

# Start a change

1. **Look first.** Run `git status` and `git branch --show-current`. If there are uncommitted changes you didn't make, stop and ask Jim. Never stash, reset or delete them.
2. **Get the latest.** Run `git fetch origin`. Read `git log --oneline HEAD..origin/main` and tell Jim in a line or two what is new.
3. **Is it one task?** If the request holds separate tasks, suggest a branch for each.
4. **Choose the branch.**
   - New work: `git switch -c feature/short-name origin/main` (or `fix/`, `docs/`, `chore/`).
   - An existing branch: `git switch the-branch`, then check whether GitHub has newer work on it with `git log --oneline HEAD..@{u}`. If `main` moved on, tell Jim, then run `git merge origin/main`. Run the checks again.
   - If a name is already taken, look at what is in it. Never reuse or replace it blindly.
5. **If a merge conflicts,** settle it only when both sides' purpose is clear and both are kept. Otherwise run `git merge --abort` and report the files and what each side changed.
6. **Know the starting point.** Run `npm ci` if `node_modules` is missing, then `npm run checks`. If something already fails, tell Jim before changing anything.
7. **Is it in the kit?** `kit.js`, `working.js`, `back.js`, `vote.js`, `snapshot.js` and their styles are the same in every app. If the change would touch one, stop and tell Jim: it belongs in PWA-Template.
8. **What is this app missing?** Run `npm run check:standards -- --online` and `npm run check:kit -- --online`. Put what they warn about in the plan: what is missing, how big it is, and whether to add it now, on its own, or later. Jim chooses. Never hold up an urgent fix for it.
9. **Agree on the plan.** Say what will change, in which files, whether saved information is affected, and the likely version number. For small, clear changes one sentence is enough.

Nothing goes to GitHub in this skill.
