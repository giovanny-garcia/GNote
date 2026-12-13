# GNote development loop

Use GitHub issues to track work, Markdown notes to develop ideas, ADRs to record decisions that need to last, and pull requests to record what shipped. Keep the links between them.

## See changes as you work

1. Run `npm ci` in the development checkout, then `npm run dev`.
2. Open [GNote Dev](http://127.0.0.1:5173). It uses a persistent scratch vault at `.gnote-dev/vault` in that checkout. The first start copies the example notes. Later starts reuse your edits.
3. Leave the browser tab open. React and CSS changes update through Vite. Changes to backend source restart the development server. Reopen or refresh the browser after a backend restart if the view is stale.
4. Use `npm run dev -- --vault "path/to/a/copy"` to try realistic notes in a separate copy. Use a small sanitized excerpt for a public bug report. Press Ctrl+C in the development terminal to stop it.

Use the installed desktop app for your daily vault and use the packaged build to check Windows-specific behavior such as installers, menus, file associations, and updates.

## Notes → architecture → implementation

1. **Note.** Capture the problem, an example from real use, what should happen, and how you will tell it works. Link the origin note from the work item when it can be shared.
2. **Decision.** Name the package or interface responsible. Write a short ADR when changing a lasting contract such as file format, storage, API, or dependency direction. Use the [ADR guide and example](adr/README.md). A local UI or bug fix can record the decision in the issue or PR.
3. **Implementation.** Work on a focused branch. Put an early version in the dev browser and observe the actual workflow. Add a regression test when it can catch the reported failure. Review the diff for coupling, unused code, and unrelated edits.
4. **Verification.** Run `npm run verify` and check the issue's acceptance steps in the dev browser. Capture enough evidence for someone else to repeat the check. For a desktop change, verify the packaged app in a disposable vault.
5. **Closure.** Link the PR, decision, and release back to the issue. Update documentation when shipped behavior changes.

A useful work item can be four lines: the user problem, expected outcome, scope, and acceptance check.

## User reports → triage

Use the [bug report template](../.github/ISSUE_TEMPLATE/bug_report.md). Record the version, OS, UI mode, steps, expected behavior, actual behavior, and a minimal fixture or screenshot if needed. Confirm whether the issue is a duplicate or reproduces in the current release. A report waiting for reproduction can stay open with the missing detail recorded.

- **Release blocker.** Confirmed data loss, corruption, unsafe upgrade, or a regression that blocks a supported core workflow without a workaround. Pause the affected release.
- **Next patch candidate.** Reproducible bug with clear impact and a bounded fix. Record a workaround and link the regression check.
- **Backlog.** Lower-impact issues and requests for changed behavior. Record the decision and revisit them when related work is planned.

Before closing a report, record where it was verified and the first release that contains the fix.

## Comments and review

Use clear names and small functions to make the code readable on its own. Add a short comment for a decision, invariant, or workaround a reader could miss. Put tradeoffs that need more than a few lines in an ADR or link to the issue that explains them. Update the comment when the behavior changes.

For example, `// Preserve the original YAML so body edits never rewrite its formatting.` states the reason for keeping the source slice.

## Release checklist

- [ ] Confirm the issue's acceptance checks in the dev browser and get maintainer sign-off for visible workflow changes.
- [ ] Run `npm ci`, `npm run verify`, and the high-severity audit. Confirm CI passes on Windows and Linux for the release commit.
- [ ] Build with `npm run dist`. Smoke-test the packaged app in a disposable vault and exercise a previous-version upgrade when preparing a public release.
- [ ] Record the version, commit, release notes, and previous verified installer for recovery.
- [ ] Create a single draft for the intended tag, trigger the Windows release workflow, and check that the installer, blockmap, and `latest.yml` end up together. Compare the downloaded installer with the manifest checksum.
- [ ] Publish the complete release after approval, check it is the desired stable version, and link the release from the resolved issues. For a release regression, document recovery and issue a corrected patch at a higher version.

See the [roadmap to 1.0](../ROADMAP.md) for the scope and exit checks of each wave.
