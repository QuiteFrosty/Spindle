# Spindle

[![Latest release](https://img.shields.io/github/v/release/QuiteFrosty/Spindle?label=download)](https://github.com/QuiteFrosty/Spindle/releases/latest)
[![CI](https://github.com/QuiteFrosty/Spindle/actions/workflows/ci.yml/badge.svg)](https://github.com/QuiteFrosty/Spindle/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Windows | macOS | Linux](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey)

**Burn it. Design it. Shelve it.** A free, open-source mix-CD studio for Windows, macOS and Linux.

<p align="center">
  <a href="https://spindle-dk8.pages.dev/"><img src="docs/demo.gif" width="800"
     alt="Spindle in use: building a playlist, leveling the volume, trying cover templates, opening the 3D jewel case and burning the disc"></a>
</p>

<p align="center">
  <a href="https://github.com/QuiteFrosty/Spindle/releases/latest"><b>Download</b></a> ·
  <a href="https://spindle-dk8.pages.dev/">Website</a> ·
  <a href="https://spindle-dk8.pages.dev/guides/">Guides</a>
</p>

Make a mix CD the way it should feel: pick songs from your own music, watch an exact capacity meter fill to the
second, even out the volume so nothing jumps, and burn an Audio CD (with track names via CD-Text) or an MP3 CD.
Then design the case: front cover, back tray card with spines, booklet and disc label, built from your playlist
and album art. Check it in a 3D jewel case and print it at exact size. Every disc you make goes on the Shelf, so
you can burn another copy later.

### Why Spindle

- **Discs that play everywhere.** Disc-at-once burning with CD-Text (cdrdao, ImgBurn), the 2-second pregap the CD standard requires,
  and warnings about CD-RWs and too-short tracks.
- **Even volume.** EBU R128 loudness leveling per track or per album, at streaming (−14 LUFS) or car (−11 LUFS)
  levels, with a true-peak limiter only when needed.
- **Covers that fit.** Five templates, layers, film looks and textures, and a print PDF with bleed and crop marks
  that matches the editor exactly.
- **Gapless mixes.** Trim, fade and preview the transition between any two songs.
- **Private.** Everything runs on your computer. No account, no uploads, no internet needed.

### Guides

- [How to burn a music CD on Windows 11](https://spindle-dk8.pages.dev/guides/burn-music-cd-windows-11/)
- [How to burn an audio CD on a Mac](https://spindle-dk8.pages.dev/guides/burn-cd-mac/)
- [How to make a mix CD that plays everywhere](https://spindle-dk8.pages.dev/guides/make-a-mix-cd/)
- [CD jewel case insert sizes, and how to print them](https://spindle-dk8.pages.dev/guides/cd-jewel-case-insert-size/)

### How it's built

Spindle has two parts:

- **backend/**: a local Python server (FastAPI) that handles the library, FFmpeg audio work, burning and storage.
- **frontend/**: the web app (React + TypeScript + Vite) you use in your browser.

Nothing leaves your machine. The server listens on `127.0.0.1` only.

---

## Download

Ready-to-run builds are on the [Releases page](https://github.com/QuiteFrosty/Spindle/releases/latest):

| System | File | Notes |
|---|---|---|
| Windows 10/11 (64-bit) | `Spindle-windows-x64.zip` | FFmpeg included. Install [ImgBurn](https://www.imgburn.com/) to burn. |
| macOS (Apple silicon) | `Spindle-macos-arm64.tar.gz` | Needs `brew install ffmpeg`. Burns with the built-in `drutil`. |
| Linux (x86-64) | `Spindle-linux-x64.tar.gz` | FFmpeg included. `sudo apt install cdrdao xorriso` to burn. |

Unpack it and start **Spindle** (`Spindle.exe` on Windows). A small console window opens and your browser shows
the app; close the window to quit. Each download has a `README-FIRST.txt` with the details, including the
one-time `xattr` step for unsigned apps on macOS.

The builds aren't code-signed, so Windows SmartScreen asks you to confirm (**More info → Run anyway**) and
macOS blocks the first launch until you clear the quarantine flag.

There's also a website for Spindle in [`site/`](site/) (see [The website](#the-website)).

---

## Quick start (from source)

You need **Python 3.11+**, **Node 20+** and **FFmpeg** (on your `PATH`).

```bash
# 1. backend
cd backend
python -m venv .venv
.venv/bin/pip install -e ".[dev]"        # Windows: .venv\Scripts\pip install -e ".[dev]"

# 2. frontend (build once; the backend serves it)
cd ../frontend
npm install
npm run build

# 3. run
cd ../backend
.venv/bin/spindle                          # opens http://127.0.0.1:8000
```

`spindle --help` lists `--port`, `--host`, `--no-browser` and `--reload`.

### No music handy? Make a demo library

```bash
cd backend
.venv/bin/python -m spindle.demo ~/SpindleDemo --count 8 --seconds 30
```

This writes synthesized songs in mixed formats (FLAC 24/96 and 16/44.1, WAV, MP3 320/192, AAC) with tags and
album art. Scan that folder from the Library page.

### Try burning without a burner

```bash
SPINDLE_SIMULATE_BURNER=1 .venv/bin/spindle
```

A simulated drive runs the whole pipeline (conversion, progress, verify, history), but no disc is written.

### Developing

```bash
cd backend && .venv/bin/spindle --reload --no-browser     # API on :8000
cd frontend && npm run dev                                # UI on :5173, proxies /api to :8000
```

Tests:

```bash
cd backend && .venv/bin/python -m pytest -q      # library, audio pipeline, burn files, parsers, API
cd frontend && npm test                          # capacity maths, PDF text outlines for every bundled font
```

---

## Burners

Spindle picks the burning tool for your system automatically. The current one is shown at the top right.

| System  | Tool                          | Install                                         | CD-Text |
|---------|-------------------------------|-------------------------------------------------|---------|
| Linux   | `cdrdao` (+ `xorriso` for MP3 discs) | `sudo apt install cdrdao xorriso` (or your distro's packages) | yes |
| Windows | ImgBurn (free)                | install from imgburn.com; found in its default folder | yes |
| macOS   | `drutil` (built in)           | nothing to install; `brew install cdrdao` gives CD-Text | no with drutil |
| any     | Export only                   | used automatically when no burner is found      | in the CUE |

**Export burn-ready folder** works everywhere. It gives you a zip with sector-aligned 44.1 kHz/16-bit WAVs
plus `disc.cue` (CD-Text in the CUE), `disc.toc` (cdrdao), a tracklist and `README-BURN.txt`. MP3 discs get
numbered MP3s with ID3 tags and cover art, plus an `.m3u`.

Environment variables:

| Variable | Meaning |
|---|---|
| `SPINDLE_DATA` | where the database, uploads, caches and burn folders live (default `./data` from source; in the downloaded app `%APPDATA%\Spindle`, `~/Library/Application Support/Spindle` or `~/.local/share/spindle`) |
| `SPINDLE_SIMULATE_BURNER=1` | use the simulated drive |
| `SPINDLE_BURNER` | force `cdrdao`, `imgburn`, `drutil`, `export` or `simulated` |
| `SPINDLE_FRONTEND` | folder of a built frontend to serve (default `frontend/dist`) |
| `SPINDLE_ALLOWED_HOSTS` | extra host names the server answers to, comma-separated, or `*` for any (set for you when `--host` is a network address) |
| `SPINDLE_ALLOWED_ORIGINS` | extra web origins allowed to call the API, comma-separated (the Vite dev server is always allowed) |

While burning, Spindle stops the computer from sleeping (`systemd-inhibit`, `caffeinate` or
`SetThreadExecutionState`). It refuses non-blank discs and DVDs, and warns about CD-RWs, which many car stereos
can't read.

---

## Using it

1. **Library**: scan a folder, drop files or folders onto the window, or set a watch folder. Tags and embedded
   album art are read (FLAC, MP3, AAC/ALAC, OGG/Opus, WAV, AIFF). Duplicates are flagged, and you can fix tags here.
2. **Build**: add songs, drag to reorder, and watch the capacity meter (74 or 80 minutes; or MB for MP3 discs).
   The first track always gets the 2-second pregap the CD standard requires; later gaps are 0–2 s, or turn on
   *Continuous mix* for gapless discs. Each track has a waveform trim editor with fades. The ⇢ button previews a
   transition (the last 10 s of one song into the first 10 s of the next). **Measure loudness** runs EBU R128
   analysis; leveling is *per track* (every song equally loud) or *album* (keeps the songs' relative levels), at
   −14 LUFS (streaming) or −11 LUFS (car). Leveling applies a single gain per track, plus a true-peak limiter
   only when needed. There's no dynamic compression.
3. **Design**: Spindle starts you from a template built from your playlist (title, track list, album art):
   *Minimal, Collage, Handwritten, Retro Burn, Polaroid*. Edit layers: text with tokens (`{title}`, `{year}`,
   `{tracks}`, `{duration}`…), images with film looks (sun-bleached, faded, B&W, duotone, halftone), the
   automatic track list (auto-fit, columns, ruled lines), shapes (tape, sticker labels) and textures (grain,
   paper, scratches, coffee ring, light leaks). Guides show the trim line, the 3 mm bleed, the safe margin and
   the spine/booklet folds. The editor warns about low-resolution images, text too small to read, text near the
   trim, and track lists that don't fit. **3D preview** shows the whole case and opens the lid.
4. **Print**: the PDF is laid out on US Letter or A4 (or one piece per page for print shops), at exact size with
   3 mm bleed and crop and fold marks. **Print at 100% / "Actual size"**, never "Fit to page". Print the test page
   first: its ruler must measure 150 mm.
5. **Burn**: choose the drive and speed (16× recommended), verify, eject. Or export the burn-ready folder.
6. **Shelf**: all your discs with their covers and burn history. Open, *Burn another copy*, duplicate as a
   starting point, or export/import `.spindle` files (the project and art, with or without the audio).

### Print sizes

| Piece | Trim size | Notes |
|---|---|---|
| Front insert | 120 × 120 mm | + 3 mm bleed |
| Booklet | 240 × 120 mm, folded | outside = back page + front cover; inside = liner notes |
| Back tray card | 151 × 118 mm | includes two 6.5 mm spines |
| Disc face | Ø 118 mm, hub Ø 41 mm | for inkjet-printable discs or labels |

Measure your own cases before printing a batch: cases differ slightly.

---

## How it fits together

```
frontend (React)                                  backend (FastAPI, 127.0.0.1)
├─ Library / Build / Burn / Shelf pages   ──/api──▶ library: scan, tags, art, peaks, previews (SQLite)
├─ Art engine (lib/art)                           audio: FFmpeg loudnorm analysis, gain + limiter,
│   layers ──▶ DrawOps ──┬─▶ Canvas (editor, PNG, 3D)      soxr resampling + dither, sector alignment
│                        └─▶ PDF (pdf-lib)        burn: TOC/CUE writers, cdrdao / ImgBurn / drutil
└─ 3D case (three.js)                                    drivers, progress parsing, verify
                                                  jobs: background tasks with live progress (SSE)
```

- **One renderer for screen and print.** Each layer is laid out once (all units in millimetres; text measured
  with the same bundled fonts) into drawing operations. Those operations are drawn on the editor canvas and
  into the PDF, so the print matches the editor. PDF text is drawn as vector outlines taken from the same TTF
  files. That avoids font-embedding bugs, and outlined text prints identically on any printer.
- **Everything is converted before the laser starts.** Prepared audio is cached by a signature of the
  playlist and settings, so *Burn another copy* starts right away.
- **Capacity maths** live in one formula, mirrored in the browser (`frontend/src/lib/capacity.ts`) and the
  server (`backend/spindle/audio/capacity.py`); both are tested.

API: all routes are under `/api` (for example `GET /api/discs`, `POST /api/discs/{id}/burn`,
`GET /api/jobs/{id}/events`). Open `http://127.0.0.1:8000/docs` for the interactive reference.

### Design notes

- The print PDF is made **in the browser** with the same engine as the editor, so fonts, filters and
  textures come out identical to what you see on screen.
- **Verify** for Audio CDs reads the disc's table of contents back and compares every track's length; MP3
  discs are verified with checksums (`xorriso -check_md5`). Spindle doesn't re-rip audio for a bit-exact comparison.
- The desktop app is the Python server and the web app bundled into one program (PyInstaller) that opens
  your browser, so it works the same way on Windows, macOS and Linux.
- Burner support follows each tool's documented output and is covered by tests with a simulated drive.
  Drives can have quirks, so the burner log is shown on the Burn page. Please open an issue if yours misbehaves.

### Fonts

The bundled fonts are under the SIL Open Font License or the Apache 2.0 license. See
`frontend/public/fonts/README.md`.

---

## Making a release

GitHub Actions builds the downloadable apps and publishes them for you
([`.github/workflows/release.yml`](.github/workflows/release.yml)).

**Automatically:** every change to the app that lands on `main` (anything under `backend/`, `frontend/` or
`packaging/`, or the release workflow itself) runs the tests, builds Spindle for Windows, macOS and Linux, and
publishes the next version as a GitHub Release. The version goes up by 0.0.1 each time (0.1.0, 0.1.1, 0.1.2 …).
Changes to only the website, the docs or the tests don't make a release. To merge app changes without
releasing, put `[no release]` in the commit message or in the pull request's title (GitHub puts the title in
the merge commit's message).

**By hand**, for example to jump to 0.2.0 or 1.0.0, do either of these:

- Open **Actions → Release → Run workflow**. Leave the version empty for the next number, or type one, then run it.
- Or push a tag:

  ```bash
  git tag v0.2.0
  ```

  ```bash
  git push origin v0.2.0
  ```

Later automatic releases count up from the newest version (0.2.0, then 0.2.1 …).

Each build is started and checked before it's packed: the server has to answer and serve the web app. The
release gets the three files and notes listing the changes since the last release. A version with a hyphen
(such as `0.3.0-beta.1`), or ticking *pre-release*, makes a pre-release, which doesn't replace "latest".
Releases run one at a time, so two quick merges can't claim the same number.

Pull requests that change the packaging run the same builds without publishing. The zips are attached to the
workflow run as artifacts, so you can try them first. A separate CI workflow
([`ci.yml`](.github/workflows/ci.yml)) runs the backend and frontend tests on every push to `main` and every
pull request.

Things to know:

- **Private repository:** release files can only be downloaded by people who can see the repository. For
  public downloads (including the website's buttons), make the repository public.
- **Actions minutes:** builds are free on public repositories. On private ones, they use your monthly Actions
  minutes, and macOS and Windows minutes count several times more than Linux minutes.
- **FFmpeg:** the Windows and Linux builds include a static FFmpeg from
  [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) (GPL; its license is in `bin/LICENSE.txt`
  inside the app). The macOS build uses the FFmpeg you install with Homebrew.
- **Mac:** builds are for Apple silicon only. Intel Mac users can run from source.

### Building the app on your own computer

```bash
cd backend
.venv/bin/pip install pyinstaller
```

```bash
.venv/bin/python ../packaging/build.py --smoke
```

This writes `packaging/dist/Spindle-<os>-<arch>.zip` (or `.tar.gz`). Options: `--version 1.2.3`,
`--ffmpeg DIR` (a folder with `ffmpeg`/`ffprobe` to bundle), `--skip-frontend` (reuse `frontend/dist`) and
`--smoke` (start the built app and check it answers). `packaging/make_icons.py` draws the app icon.

---

## The website

[`site/`](site/) is a static website for Spindle: what it does, screenshots, why it runs on your computer,
downloads and an FAQ. It has no build step: plain HTML, CSS and a small script.

**Cloudflare Pages** has two kinds of project, and you can't change a project from one kind to the other:

- **Connected to GitHub** (*Import an existing Git repository*), like the `spindle` project: nothing to set.
  [`wrangler.toml`](wrangler.toml) tells Pages to serve the `site` folder, and every push to `main` redeploys
  the site by itself. Pull requests get their own preview address. (Because that file is in charge, the
  dashboard shows the output directory but won't let you edit it there.)

- **Uploaded by hand** (*Direct Upload*, drag and drop): open the project, choose *Create deployment*, and drop
  the `site` folder (or a zip of it). Repeat that whenever the site changes. For automatic deploys, create a new
  project connected to GitHub instead. It gets a new `*.pages.dev` address unless you add your own domain.

`site/_headers` sets caching and security headers, and `site/404.html` is the not-found page.

The download buttons point at `releases/latest/download/<file>` on GitHub, so they always give the newest
release without editing the site. The page also asks GitHub's API for the latest version number and file sizes;
if that fails (for example while the repository is private), the buttons still work for anyone who can see the
releases. The repository name appears in `site/index.html` and `site/main.js` (`REPO`); change both if it moves.
The screenshots in `site/img/` were taken from the real app with demo music.

---

## Security

The server only answers on this computer and refuses requests from other websites. See
[SECURITY.md](SECURITY.md) for details and for how to report a problem privately.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Spindle is open source under the [MIT License](LICENSE). The downloadable builds also include Mutagen and
FFmpeg, which are under the GPL; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
