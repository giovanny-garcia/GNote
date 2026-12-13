# Roadmap to GNote 1.0

GNote 1.0 should be dependable for a daily, local-first workflow on Windows. Start with a Markdown note, develop an idea into an architecture decision, turn it into implementation work, and return to the note to find the reasoning later. A bug report should be just as easy to trace from reproduction to release. Markdown files remain the source of truth.

| Wave | Outcome | Exit check |
| --- | --- | --- |
| 1. Clear daily editing | A note is easy to read, edit, save, and reopen. | Read and Edit Markdown are distinguishable even on a plain-text note. Live Preview is clearly labeled. Select all, paste, undo, rename, and autosave preserve properties and the expected text. The browser dev loop shows changes without a desktop rebuild. |
| 2. Notes to implementation | A real project can go from idea to decision to implementation with links between them. | Complete the flow in the user's own daily workflow. Use a note for the problem, an ADR when the decision changes a lasting contract, and a tracked task with acceptance checks. Trace the implementation back to its decision. |
| 3. Reliability and triage | Incoming bugs have a reproducible path to resolution. Existing vaults can be trusted across upgrades. | Route a bug from report to triage, a fix, verification and release notes. Verify reopen, a representative existing vault upgrade, a fresh install, and recovery from a bad update in disposable data. |
| 4. Release candidate | The supported workflow is repeatable from a published Windows build. | Run the release checklist on a clean machine or profile. Use the release candidate for real work for a proposed two weeks and resolve any issue that threatens data or blocks a core workflow. |

## What 1.0 promises

- Existing Markdown remains readable outside GNote. A 1.0 upgrade preserves note bodies, stable IDs, links and attachments, and documented changes to stored data have a recovery path.
- Create, edit, read, find, link, rename, and reopen a note in the published Windows app. Test a representative existing vault and start from an empty one.
- Document how to install, update, back up, recover, and report a bug. No open data-loss issues or reproducible blockers in the supported workflows.
- Publish an installer and matching updater files from a verified commit. Record a successful upgrade from the previous public version.
- Judge readiness by successful real use and the checks above. Versions before 1.0 can ship when their own release checks pass.

Keep hosted sync, accounts, a plugin marketplace, and internal rewrites out of the 1.0 critical path unless real use identifies a dependency. Revisit the waves at the end of each one. See the [development loop](docs/development-loop.md).
