---
name: finish-milestone
description: Wrap up a milestone from docs/PLAN.md — run the required checks, update DECISIONS.md, ARCHITECTURE.md and PLAN.md, simplify, code review, commit, summarize and stop for review. Use when a milestone's work looks done, or the user says "milestone done", "wrap up M<n>" or similar.
---

# Finishing a milestone

CLAUDE.md says: work one milestone at a time; when its acceptance criteria pass, stop,
summarize and wait for review. This is that checklist.

1. **Checks.** Run `pnpm lint && pnpm typecheck && pnpm test`. All must pass; fix and
   re-run rather than reporting a partial pass. If the change touched the app's wiring
   (`apps/web/src/net/`, `apps/web/src/store/`, routes), also run `pnpm test:browser`.
   If formatting fails, `pnpm format` fixes it.
2. **Acceptance.** Re-read the milestone's *Accept:* line in `docs/PLAN.md` §3 and check
   each part against what was built. Say plainly if anything is not met.
3. **DECISIONS.md.** Add one row per real decision to the table at the end of
   `docs/DECISIONS.md`, in its format: `| YYYY-MM-DD | decision | why |` (today's date,
   absolute). A decision is a choice someone could reasonably have made differently —
   not a list of what was done.
4. **ARCHITECTURE.md.** Diff the branch (`git diff master...`) and check
   `docs/ARCHITECTURE.md` still describes the packages, data flow and cross-cutting
   mechanisms. Update it if a new package, hook, message type, storage key or mechanism
   appeared. Keep it a one-page map.
5. **PLAN.md.** Delete the milestone from `docs/PLAN.md` §3. Anything it changed in how the code
   fits together must be in `ARCHITECTURE.md` (step 4) or `TESTING.md` first, and anything that
   differs from the plan in the DECISIONS.md rows (step 3); the plan itself is in git history.
6. **Simplify.** For a change that touches source code (not docs- or test-only), read the
   whole diff once more for needless code: duplicated checks, helpers used once, dead
   branches, comments that repeat the code. Fix what's worth it and re-run step 1. (The
   installed `simplify` skill is a *UI design* pass: also run it when the milestone
   changed what a screen looks like, never for server or package code.)
   Check the diff against CLAUDE.md's "Design rules" too: is there a second copy of
   something (extract it; jscpd in `pnpm lint` catches exact copies, not near-copies), a new map keyed by game id (move it to the `GameDefinition` or
   `GameUi`), server code reading a game's state, or a game call outside `guarded()`?
   Did a comment's file path move?
7. **Code review.** Run the `/code-review` skill on the branch (default level; never `max`
   or `ultra` unless the user asks). Fix real findings, re-run step 1, and say which
   findings you skipped and why.
8. **Commit.** One conventional commit per milestone (`feat:`, `fix:`, `refactor:`,
   `chore:`, `test:`, `docs:`), so a broken milestone is easy to find and revert. Commit
   and push only when the user asked for it in this session.
9. **Stop.** Summarize what changed (files, behaviour, tests added) and wait for review.
   Don't start the next milestone unless the user asked to go through several in a row.
