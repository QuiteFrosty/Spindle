SPINDLE {version}  -  Burn it. Design it. Shelve it.
=====================================================

Start Spindle
-------------
  Windows : double-click  Spindle.exe
  macOS   : double-click  Spindle   (see "macOS: first launch" below)
  Linux   : run  ./Spindle  from this folder

A small window opens and your web browser shows Spindle. Everything runs on
this computer; nothing is uploaded. Keep that window open while you use
Spindle and close it to quit. Opening Spindle again while it is running just
brings the browser page back.

Your discs, covers and settings are saved in:
  Windows : %APPDATA%\Spindle
  macOS   : ~/Library/Application Support/Spindle
  Linux   : ~/.local/share/spindle

What else you need
------------------
  FFmpeg  : {ffmpeg_note}
  Burning : Windows - install ImgBurn (free, imgburn.com).
            macOS   - works out of the box (drutil); `brew install cdrdao` adds CD-Text.
            Linux   - sudo apt install cdrdao xorriso
            Without a burner you can still export a burn-ready folder.

macOS: first launch
-------------------
The app is not signed by Apple, so macOS blocks it the first time. In
Terminal, inside this folder, run once:

    xattr -dr com.apple.quarantine .

then double-click Spindle (or right-click it and choose Open).

Printing covers
---------------
Always print at 100% / "Actual size", never "Fit to page". Print the test
page first: its ruler must measure 150 mm.

More: https://github.com/QuiteFrosty/Spindle
