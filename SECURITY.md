# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the problem and the steps to reproduce it.

You'll get an answer as soon as possible, and you'll be credited in the fix's release notes unless you'd
rather not be.

## Supported versions

Only the [latest release](https://github.com/QuiteFrosty/Spindle/releases/latest) gets security fixes.
Releases are published automatically, so updating means downloading the newest build.

## How Spindle protects you

- The server listens on `127.0.0.1` only, so other computers can't reach it.
- It answers only requests addressed to `localhost`, `127.0.0.1` or `::1`, which blocks DNS-rebinding
  attacks from websites.
- It refuses API requests that a browser marks as coming from another website, so a page you visit can't
  scan folders, upload files or start a burn in the background.
- Nothing is uploaded anywhere. Your music, covers and database stay in your Spindle data folder.

If you start Spindle with `--host` set to a network address, anyone who can reach that address can use it.
Only do that on a network you trust.
