# Development Loop

GNote uses a maintainer-in-the-loop workflow. The point is not to slow development down; it is to keep every change explainable.

## For a small fix

1. Reproduce the bug.
2. Add or update a focused test when practical.
3. Fix the smallest responsible layer.
4. Run `npm run verify`.
5. Explain what boundary changed in the PR.

## For a feature

1. Write the user-facing intent first.
2. Choose the package seam.
3. If the change affects compatibility, API shape, storage, or dependencies, add an ADR.
4. Implement in small commits.
5. Verify with tests and manual use.
6. Update README/docs only for real, shipped behavior.

## For agent-assisted work

- Give the agent one bounded task at a time.
- Require a test or explicit manual verification path.
- Review the diff for hidden coupling, dead code, invented features, and unrelated edits.
- Do not accept architecture changes that are only described in chat; put the decision in an ADR.
- If the agent needs a private path, credential, or internal project name, stop and sanitize before committing.
