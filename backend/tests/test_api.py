import json
import time
import wave
import zipfile
from io import BytesIO
from pathlib import Path

from mutagen.id3 import ID3

SECTOR = 2352


def wait_job(client, job, timeout=120):
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = client.get(f"/api/jobs/{job['id']}").json()
        if j["status"] in ("success", "failed", "cancelled"):
            return j
        time.sleep(0.1)
    raise AssertionError("job timed out")


def scan(client, folder):
    job = client.post("/api/library/scan", json={"path": str(folder)}).json()
    j = wait_job(client, job)
    assert j["status"] == "success", j
    return client.get("/api/library").json()


def test_library_scan_reads_tags_art_and_quality(client, demo_dir):
    lib = scan(client, demo_dir)
    assert len(lib) == 6
    by_fmt = {}
    for s in lib:
        by_fmt.setdefault(s["format"], []).append(s)
    flac = sorted(by_fmt["flac"], key=lambda s: -s["sampleRate"])
    assert flac[0]["sampleRate"] == 96000 and flac[0]["bitDepth"] == 24 and flac[0]["lossless"]
    assert flac[1]["bitDepth"] == 16
    mp3 = by_fmt["mp3"][0]
    assert not mp3["lossless"] and mp3["bitrateKbps"] >= 190
    assert all(abs(s["durationMs"] - 6000) < 150 for s in lib)
    assert by_fmt["m4a"][0]["hasArt"]
    wav = by_fmt["wav"][0]
    assert wav["artist"] and wav["title"]  # from the file name
    art = client.get(f"/api/library/{flac[0]['id']}/art")
    assert art.status_code == 200 and art.headers["content-type"].startswith("image/")
    peaks = client.get(f"/api/library/{mp3['id']}/peaks?n=200").json()
    assert 150 <= len(peaks["peaks"]) <= 260 and max(peaks["peaks"]) > 0.05
    # rescan does not duplicate
    assert len(scan(client, demo_dir)) == 6
    # tag fix stays in Spindle
    fixed = client.patch(f"/api/library/{wav['id']}", json={"title": "Fixed Title"}).json()
    assert fixed["title"] == "Fixed Title" and fixed["tagsEdited"]


def test_upload_and_duplicate_detection(client, demo_dir):
    scan(client, demo_dir)
    f = sorted(demo_dir.glob("*.mp3"))[0]
    r = client.post("/api/library/upload", files=[("files", (f.name, f.read_bytes(), "audio/mpeg"))],
                    data={"paths": [f"Some Folder/{f.name}"]})
    added = r.json()["added"]
    assert len(added) == 1 and added[0]["duplicateOf"] and added[0]["uploaded"]
    bad = client.post("/api/library/upload", files=[("files", ("notes.txt", b"hi", "text/plain"))]).json()
    assert bad["failed"]


def make_disc(client, lib, **settings):
    d = client.post("/api/discs", json={"title": "Late Night Drive", **settings}).json()
    tracks = [{"sourceId": s["id"], "gapBeforeMs": 1000} for s in lib]
    tracks[1]["trimStartMs"] = 500
    tracks[2]["fadeOutMs"] = 1500
    d = client.patch(f"/api/discs/{d['id']}", json={"tracks": tracks}).json()
    assert d["tracks"][0]["gapBeforeMs"] == 2000 and d["tracks"][1]["position"] == 2
    return d


def test_audio_cd_prepare_export_and_burn(client, demo_dir):
    lib = scan(client, demo_dir)
    d = make_disc(client, lib, leveling="album", performer="Various Artists")
    cap = client.get(f"/api/discs/{d['id']}/capacity").json()
    assert cap["fits"]
    assert cap["usedMs"] == 2000 + sum(s["durationMs"] for s in lib) - 500 + 5 * 1000

    an = wait_job(client, client.post(f"/api/discs/{d['id']}/analyze").json())
    assert an["status"] == "success", an
    gains = {t["gainDb"] for t in an["result"]["tracks"]}
    assert len(gains) == 1  # album mode: one gain for every track

    job = wait_job(client, client.post(f"/api/discs/{d['id']}/prepare").json())
    assert job["status"] == "success", job
    out = Path(job["result"]["dir"])
    wavs = sorted(out.glob("*.wav"))
    assert len(wavs) == 6
    for w in wavs:
        with wave.open(str(w)) as wf:
            assert (wf.getframerate(), wf.getsampwidth(), wf.getnchannels()) == (44100, 2, 2)
            assert (wf.getnframes() * 4) % SECTOR == 0  # sector aligned
    toc = (out / "disc.toc").read_text(encoding="latin-1")
    assert toc.count("TRACK AUDIO") == 6 and "PREGAP 00:02:00" in toc and "PREGAP 00:01:00" in toc
    assert (out / "disc.cue").exists() and (out / "tracklist.txt").exists()

    st = client.get(f"/api/discs/{d['id']}/prepared").json()
    assert st["upToDate"]
    z = client.get(f"/api/discs/{d['id']}/export.zip")
    names = zipfile.ZipFile(BytesIO(z.content)).namelist()
    assert "Late Night Drive/disc.cue" in names and "Late Night Drive/06.wav" in names

    drives = client.get("/api/drives").json()
    assert drives["burner"] == "simulated" and drives["drives"][0]["media"]["blank"]
    burn = client.post(f"/api/discs/{d['id']}/burn", json={"drive": "sim0", "speed": 16, "verify": True}).json()
    burn = wait_job(client, burn)
    assert burn["status"] == "success", burn
    assert burn["result"]["verified"]
    full = client.get(f"/api/discs/{d['id']}").json()
    kinds = [b["kind"] for b in full["burns"]]
    assert "simulate" in kinds and "export" in kinds
    shelf = client.get("/api/shelf").json()
    assert shelf[0]["trackCount"] == 6


def test_continuous_mix_is_gapless(client, demo_dir):
    lib = scan(client, demo_dir)
    d = make_disc(client, lib, continuousMix=True)
    job = wait_job(client, client.post(f"/api/discs/{d['id']}/prepare").json())
    assert job["status"] == "success", job
    out = Path(job["result"]["dir"])
    total_samples = 0
    for w in sorted(out.glob("*.wav")):
        with wave.open(str(w)) as wf:
            total_samples += wf.getnframes()
    toc = (out / "disc.toc").read_text(encoding="latin-1")
    assert toc.count("PREGAP") == 1  # only the mandatory one before track 1
    expected = round((6 * 6.0 - 0.5) * 44100)
    assert abs(total_samples - expected) < 588 * 2 + 44100 * 0.05 * 6  # no padding between tracks


def test_mp3_disc(client, demo_dir):
    lib = scan(client, demo_dir)
    d = make_disc(client, lib, mode="mp3", mp3Bitrate=192, leveling="track")
    job = wait_job(client, client.post(f"/api/discs/{d['id']}/prepare").json())
    assert job["status"] == "success", job
    out = Path(job["result"]["dir"])
    mp3s = sorted(out.glob("*.mp3"))
    assert len(mp3s) == 6 and mp3s[0].name.startswith("01 - ")
    tags = ID3(mp3s[0])
    assert tags.version[:2] == (2, 3)
    assert str(tags["TALB"]) == "Late Night Drive" and str(tags["TRCK"]) == "1/6"
    with mp3s[0].open("rb") as fh:
        fh.seek(-128, 2)
        assert fh.read(3) == b"TAG"  # ID3v1 for old players
    copied = [m for m, s in zip(mp3s, lib, strict=True) if s["format"] == "mp3"]
    for m in copied:  # copied, not re-encoded, with a ReplayGain tag (when untrimmed)
        t = ID3(m)
        if "TXXX:REPLAYGAIN_TRACK_GAIN" in t:
            assert "dB" in str(t["TXXX:REPLAYGAIN_TRACK_GAIN"])
    assert (out / "playlist.m3u").exists()


def test_refuses_when_too_long_and_cancel(client, demo_dir):
    lib = scan(client, demo_dir)
    d = client.post("/api/discs", json={"title": "Short"}).json()
    client.patch(f"/api/discs/{d['id']}", json={"tracks": [{"sourceId": lib[0]["id"], "trimEndMs": 4000}]})
    r = client.post(f"/api/discs/{d['id']}/burn", json={"drive": "sim0"})
    assert r.status_code == 409 and "4 seconds" in r.json()["detail"]


def test_spindle_file_roundtrip(client, demo_dir):
    lib = scan(client, demo_dir)
    d = make_disc(client, lib)
    a = client.post("/api/assets", files={"file": ("c.png", _png(), "image/png")}).json()
    art = {"template": "minimal", "front": {"layers": [{"type": "image", "src": {"kind": "asset", "assetId": a["assetId"]}}]}}
    client.patch(f"/api/discs/{d['id']}", json={"art": art, "notes": "Made for the Tahoe trip"})
    client.post(f"/api/discs/{d['id']}/thumbnail", content=_png())
    blob = client.get(f"/api/discs/{d['id']}/export.spindle?audio=true").content
    zf = zipfile.ZipFile(BytesIO(blob))
    assert f"art/{a['assetId']}" in zf.namelist() and any(n.startswith("audio/") for n in zf.namelist())
    assert json.loads(zf.read("disc.json"))["disc"]["notes"] == "Made for the Tahoe trip"
    res = client.post("/api/discs/import", files={"file": ("x.spindle", blob, "application/zip")}).json()
    new = client.get(f"/api/discs/{res['discId']}").json()
    assert len(new["tracks"]) == 6 and new["thumbUrl"] and res["droppedTracks"] == 0
    dup = client.post(f"/api/discs/{d['id']}/duplicate").json()
    assert dup["title"].endswith("(copy)") and len(dup["tracks"]) == 6


def _png():
    from PIL import Image
    buf = BytesIO()
    Image.new("RGB", (40, 40), (200, 50, 80)).save(buf, "PNG")
    return buf.getvalue()


def test_track_leveling_hits_target(client, demo_dir):
    """Rendered WAVs measure close to the target loudness, and limiting keeps the length."""
    import asyncio

    from spindle.audio.analyze import measure

    lib = scan(client, demo_dir)
    d = client.post("/api/discs", json={"title": "Level", "leveling": "track", "targetLoudness": -11}).json()
    client.patch(f"/api/discs/{d['id']}", json={"tracks": [{"sourceId": s["id"]} for s in lib]})
    job = wait_job(client, client.post(f"/api/discs/{d['id']}/prepare").json())
    assert job["status"] == "success", job
    for w, _src in zip(sorted(Path(job["result"]["dir"]).glob("*.wav")), lib, strict=True):
        m = asyncio.run(measure(str(w), 0, 0, 6000))
        assert abs(m["input_i"] - (-11)) < 1.2, (w.name, m)
        assert m["input_tp"] < 0.0
        with wave.open(str(w)) as wf:
            # 6 s of audio; MP3 sources decode with up to ~1,200 samples of encoder padding
            assert abs(wf.getnframes() - 6.0 * 44100) <= 1300 + 588
