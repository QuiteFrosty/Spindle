from spindle.audio import capacity, leveling
from spindle.audio.prepare import mp3_filename, volume_label
from spindle.burn.cdrdao import WriteProgress, parse_disk_info, parse_scanbus, parse_toc_lengths
from spindle.burn.drutil import parse_list, parse_status
from spindle.burn.imgburn import LogProgress, parse_ps_drives
from spindle.burn.toc_cue import TocTrack, cdtext, write_cue, write_toc


def src(ms, fmt="flac", size=0):
    return {"durationMs": ms, "format": fmt, "sizeBytes": size}


def test_audio_capacity_counts_pregap_and_gaps():
    disc = {"mode": "audio", "discCapacity": 80, "continuousMix": False,
            "tracks": [{"id": "a", "sourceId": "1", "gapBeforeMs": 2000},
                       {"id": "b", "sourceId": "2", "gapBeforeMs": 500, "trimEndMs": 1000}]}
    cap = capacity.compute(disc, {"1": src(60_000), "2": src(30_000)})
    assert cap.used_ms == 2000 + 60_000 + 500 + 29_000
    assert cap.limit_ms == 80 * 60_000 - 3000
    assert cap.fits


def test_continuous_mix_removes_gaps_and_limits():
    tracks = [{"id": str(i), "sourceId": "1", "gapBeforeMs": 2000} for i in range(3)]
    cap = capacity.compute({"mode": "audio", "continuousMix": True, "tracks": tracks}, {"1": src(10_000)})
    assert cap.used_ms == 2000 + 30_000
    over = capacity.compute({"mode": "audio", "discCapacity": 74, "tracks": tracks}, {"1": src(25 * 60_000)})
    assert not over.fits and over.limit_ms == 74 * 60_000 - 3000


def test_short_track_and_99_limit():
    cap = capacity.compute({"mode": "audio", "tracks": [{"id": "x", "sourceId": "1"}]}, {"1": src(3000)})
    assert not cap.fits and "4 seconds" in cap.problems[0]
    many = [{"id": str(i), "sourceId": "1", "gapBeforeMs": 0} for i in range(100)]
    assert not capacity.compute({"mode": "audio", "tracks": many}, {"1": src(5000)}).fits


def test_mp3_capacity_copy_vs_encode():
    tracks = [{"id": "a", "sourceId": "m"}, {"id": "b", "sourceId": "f"}]
    cap = capacity.compute({"mode": "mp3", "mp3Bitrate": 320, "tracks": tracks},
                           {"m": src(60_000, "mp3", 1_000_000), "f": src(60_000)})
    assert cap.used_bytes == int((1_000_000 + 320_000 / 8 * 60) * 1.02)
    trimmed = [{"id": "a", "sourceId": "m", "trimStartMs": 1000}]
    cap2 = capacity.compute({"mode": "mp3", "mp3Bitrate": 192, "tracks": trimmed}, {"m": src(60_000, "mp3", 5)})
    assert cap2.used_bytes == int(192_000 / 8 * 59 * 1.02)


def test_msf():
    assert capacity.msf(150) == "00:02:00"
    assert capacity.msf(75 * 61 + 3) == "01:01:03"


def test_leveling_modes():
    ms = [{"input_i": -10.0, "input_tp": -0.5}, {"input_i": -20.0, "input_tp": -6.0}]
    tr = leveling.compute("track", -14, ms, [1000, 1000])
    assert [g.gain_db for g in tr] == [-4.0, 6.0]
    assert [g.limit for g in tr] == [False, True]
    al = leveling.compute("album", -14, ms, [1000, 1000])
    assert al[0].gain_db == al[1].gain_db  # one gain for the whole disc
    assert abs(leveling.disc_loudness(ms, [1000, 1000]) - (-12.6)) < 0.1
    assert all(g.gain_db == 0 for g in leveling.compute("off", -14, ms, [1, 1]))


def test_cdtext_sanitizes():
    assert cdtext('Say "Hi"') == "Say 'Hi'"
    assert cdtext("Beyoncé") == "Beyoncé"  # Latin-1 survives
    assert cdtext("Sigur Rós – Hoppípolla") == "Sigur Rós - Hoppípolla"
    assert cdtext("東京") == " "


def test_toc_and_cue():
    tracks = [TocTrack("01.wav", "Nightcall", "Kavinsky", 150), TocTrack("02.wav", "Midnight City", "M83", 0),
              TocTrack("03.wav", "Gap", "X", 75)]
    toc = write_toc("Late Night Drive", "Various Artists", tracks)
    assert "CD_DA" in toc and "LANGUAGE_MAP { 0 : EN }" in toc
    assert toc.count("TRACK AUDIO") == 3
    assert "PREGAP 00:02:00" in toc and "PREGAP 00:01:00" in toc
    assert toc.index('TITLE "Nightcall"') < toc.index('FILE "01.wav" 0')
    cue = write_cue("Late Night Drive", "Various Artists", tracks)
    assert 'FILE "02.wav" WAVE\r\n  TRACK 02 AUDIO' in cue
    assert cue.count("PREGAP") == 1 and "PREGAP 00:01:00" in cue


def test_names():
    assert mp3_filename(1, "Sigur Rós", 'What? "Now"/Then') == "01 - Sigur Ros - What NowThen.mp3"
    assert len(mp3_filename(2, "A" * 80, "B" * 80)) <= 63
    assert volume_label("Late Night Drive, Vol. 2!") == "LATE_NIGHT_DRIVE"


SCANBUS = """Cdrdao version 1.2.5 - (C) Andreas Mueller <andreas@daneb.de>
/dev/sr0 : HL-DT-ST, DVDRAM GP65NB60, RF01
/dev/sr1 : ASUS    , SDRW-08D2S-U    , B901  (in use)
"""

DISK_INFO = """CD-RW                : no
Total Capacity       : 79:59:74 (359849 blocks, 702/807 MB)
CD-R medium          : Taiyo Yuden Company Limited
                       Short Strategy Type, e.g. Phthalocyanine
Recording Speed      : 4X - 48X
CD-R empty           : yes
"""


def test_cdrdao_parsers():
    drives = parse_scanbus(SCANBUS)
    assert [d.id for d in drives] == ["/dev/sr0", "/dev/sr1"]
    assert drives[0].name == "HL-DT-ST DVDRAM GP65NB60"
    st = parse_disk_info(DISK_INFO)
    assert st.present and st.blank and st.kind == "CD-R"
    assert st.capacity_frames == (79 * 60 + 59) * 75 + 74
    assert 16 in st.write_speeds and 52 not in st.write_speeds
    assert parse_disk_info("ERROR: Unit not ready, giving up.").present is False
    used = parse_disk_info("CD-RW                : yes\nCD-R empty           : no\n")
    assert used.kind == "CD-RW" and used.blank is False


def test_cdrdao_progress():
    events = []
    wp = WriteProgress(lambda **k: events.append(k), 2)
    for line in ["Starting write at speed 16...", "Writing track 01 (mode AUDIO/AUDIO )...",
                 "Wrote 10 of 100 MB (Buffers 100%  98%).", "Writing track 02 (mode AUDIO/AUDIO )...",
                 "Flushing cache...", "Writing finished successfully."]:
        wp(line)
    stages = [e["stage"] for e in events]
    assert stages == ["leadin", "write", "write", "write", "finishing"]
    assert events[2]["progress"] == 0.1 and wp.success


def test_read_toc_lengths():
    toc = """CD_DA
TRACK AUDIO
SILENCE 00:02:00
FILE "data.wav" 0 03:00:00
START 00:02:00
TRACK AUDIO
FILE "data.wav" 03:00:00 02:00:10
"""
    assert parse_toc_lengths(toc) == [150 + 3 * 60 * 75, 2 * 60 * 75 + 10]


def test_imgburn_and_drutil_parsers():
    assert parse_ps_drives('{"Drive":"E:","Name":"HL-DT-ST","MediaLoaded":true}')[0]["Drive"] == "E:"
    assert len(parse_ps_drives('[{"Drive":"E:"},{"Drive":"F:"}]')) == 2
    ev = []
    lp = LogProgress(lambda **k: ev.append(k))
    lp("I 12:00:01 Writing Track 3 of 18... (AUDIO/2352, LBA: 0 - 1)")
    lp("I 12:05:00 Operation Successfully Completed! - Duration: 00:05:00")
    assert ev[0]["track"] == 3 and lp.ok
    drives = parse_list("   Vendor   Product           Rev   Bus       SupportLevel\n"
                        "1  HL-DT-ST DVDRW  GX40N      RQ00  USB       Unsupported\n")
    assert drives[0].id == "1"
    st = parse_status(" Vendor   Product           Rev \n HL-DT-ST DVDRW  GX40N      RQ00\n"
                      "           Type: CD-R               Name: /dev/disk4\n"
                      "    Writability: appendable, blank, overwritable\n"
                      "     Space Free:   79:59:72         blocks:   359847 /  702.83MB /  737.0MB\n")
    assert st.kind == "CD-R" and st.blank and st.capacity_frames == (79 * 60 + 59) * 75 + 72


def test_damaged_audio_file_is_refused(tmp_path):
    import pytest

    from spindle.library import tags

    bad = tmp_path / "broken.mp3"
    bad.write_bytes(bytes(range(256)) * 200)
    with pytest.raises(ValueError, match="No playable audio"):
        tags.read(bad)


def test_names_keep_letters_from_other_alphabets():
    from spindle.audio.prepare import ascii_fold, mp3_filename
    from spindle.burn.toc_cue import cdtext
    from spindle.main import _safe_name

    assert ascii_fold("Bjørk — Ærø Straße Łódź") == "Bjork - AEro Strasse Lodz"
    assert mp3_filename(1, "Sigur Rós", "Svefn-g-englar") == "01 - Sigur Ros - Svefn-g-englar.mp3"
    assert _safe_name("AC/DC: Best?* <Mix> Ünïcødé") == "ACDC Best Mix Unicode"
    assert _safe_name("日本語") == "Spindle Disc"
    assert cdtext("Café 日本語 «hi» Łódź") == "Café «hi» Lódz"
