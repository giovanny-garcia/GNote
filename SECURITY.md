# Security Policy

## Supported versions

| Version | Supported          |
| ------- | ------------------ |
| 0.2.x   | :white_check_mark: |
| < 0.2   | :x:                |

Only the latest 0.2.x release line receives security fixes.

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.

Report them privately through
[GitHub's private vulnerability reporting](https://github.com/giovanny-garcia/GNote/security/advisories/new)
("Report a vulnerability" on the repository's Security tab). Include:

- A description of the vulnerability and its impact
- Steps to reproduce, or a proof of concept
- The affected version(s)

We will acknowledge your report as soon as we can, keep you informed of
progress, and credit you in the fix release notes if you'd like.

## A note on `gnote serve`

`gnote serve` starts a local HTTP server that **has no authentication or
authorization**. It binds to `127.0.0.1` (localhost) by default and is meant
for single-user, local use only.

Do **not**:

- bind it to a non-loopback interface,
- expose it through a reverse proxy or tunnel to untrusted networks, or
- run it on a shared machine where other users should not have full
  read/write access to your vault.

Anyone who can reach the server's port can read, modify and delete notes in
the vault it serves.
