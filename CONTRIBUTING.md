# Contributing to Spindle

Thanks for helping out. Bug reports, burner quirks from real drives, new cover templates and fixes are all
welcome.

## Reporting a problem

Open an issue with your system (Windows, macOS or Linux), the Spindle version (shown at the top of the
app), your burner and drive if it's about burning, and what happened. The burner log on the Burn page is
usually the most useful thing to paste.

Security problems go through private reporting instead: see [SECURITY.md](SECURITY.md).

## Making a change

1. Fork the repository and create a branch.
2. Set up the backend and frontend as in the README's *Quick start (from source)*.
3. Run the tests before you open a pull request:

   ```bash
   cd backend && .venv/bin/python -m pytest -q
   cd frontend && npm test && npm run build
   ```

4. Open a pull request that says what changed and why.

Merging a change to `backend/`, `frontend/` or `packaging/` into `main` publishes a new release
automatically. Put `[no release]` in the pull request's title to merge without releasing.

By contributing, you agree that your contribution is licensed under the MIT License, like the rest of
Spindle.
