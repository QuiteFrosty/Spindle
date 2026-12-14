# Third-party notices

Spindle's own code is under the MIT License (see `LICENSE`). It builds on the open-source projects below,
which keep their own licenses.

## In the downloadable app (GPL)

The ready-to-run builds on the Releases page bundle two components under the GNU General Public License:

| Component | License | Where |
|---|---|---|
| [Mutagen](https://github.com/quodlibet/mutagen) (audio tags) | GPL-2.0-or-later | every build |
| [FFmpeg](https://ffmpeg.org/) static build from [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) | GPL (license text in `bin/LICENSE.txt`) | Windows and Linux builds |

Because of these, each downloadable app as a whole is distributed under the terms of the GNU GPL. The
complete source code for Spindle is in this repository, and the source code for the bundled FFmpeg is
published by the FFmpeg project and BtbN/FFmpeg-Builds. Running Spindle from source, or reusing Spindle's
own code, is covered by the MIT License alone.

## Backend (Python)

| Package | License |
|---|---|
| FastAPI | MIT |
| Starlette | BSD-3-Clause |
| Uvicorn | BSD-3-Clause |
| SQLModel, SQLAlchemy, Pydantic | MIT |
| python-multipart | Apache-2.0 |
| Pillow | MIT-CMU |
| Mutagen | GPL-2.0-or-later |

## Frontend (JavaScript)

React, React DOM, React Router, three.js, @react-three/fiber, @react-three/drei, Konva, react-konva,
pdf-lib, @pdf-lib/fontkit, dnd-kit and Zustand are all under the MIT License.

## Fonts

The bundled fonts are under the SIL Open Font License 1.1 or the Apache License 2.0. See
`frontend/public/fonts/README.md` and the license files next to the fonts.

## External programs

Spindle runs these if they are installed on your computer; they are not part of Spindle:
cdrdao (GPL), xorriso (GPL), ImgBurn (freeware) and macOS `drutil`.
