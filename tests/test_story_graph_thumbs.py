import binascii
import os
import shutil
import struct
import subprocess
import zlib
from pathlib import Path

import pytest

from vizzer import story_graph_thumbs as thumbs


def _chunk(kind, data):
    body = kind + data
    return (struct.pack(">I", len(data)) + body
            + struct.pack(">I", binascii.crc32(body) & 0xFFFFFFFF))


def make_png(width, height):
    row = b"\x00" + b"\x20\x80\xc0" * width
    raw = row * height
    return (b"\x89PNG\r\n\x1a\n"
            + _chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw))
            + _chunk(b"IEND", b""))


def _png_size(path):
    data = Path(path).read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    return struct.unpack(">II", data[16:24])


def test_non_image_returns_none(tmp_path):
    src = tmp_path / "note.png"
    src.write_text("not an image")
    assert thumbs.thumbnail(src, tmp_path / "cache") is None


def test_oversize_returns_none(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(4, 4))
    monkeypatch.setattr(thumbs, "MAX_SOURCE_BYTES", 10)
    assert thumbs.thumbnail(src, tmp_path / "cache") is None


def test_cache_hit_does_not_invoke_tool(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    data = make_png(4, 4)
    src.write_bytes(data)
    import hashlib
    cache = tmp_path / "cache"
    cache.mkdir()
    hit = cache / (hashlib.sha256(data).hexdigest() + "-256.png")
    hit.write_bytes(b"cached")

    def boom(*a, **k):
        raise AssertionError("tool invoked")
    monkeypatch.setattr(subprocess, "run", boom)
    assert thumbs.thumbnail(src, cache) == hit


def test_missing_sips_returns_none(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(4, 4))
    monkeypatch.setattr(shutil, "which", lambda name: None)
    assert thumbs.thumbnail(src, tmp_path / "cache") is None


@pytest.mark.skipif(shutil.which("sips") is None, reason="sips not available")
def test_thumbnail_is_made_when_sips_exists(tmp_path):
    src = tmp_path / "big.png"
    src.write_bytes(make_png(600, 300))
    out = thumbs.thumbnail(src, tmp_path / "cache")
    assert out is not None and out.name.endswith("-256.png")
    w, h = _png_size(out)
    assert max(w, h) <= 256 and max(w, h) > 0
    assert (out.stat().st_mode & 0o777) == 0o644
    assert [p.name for p in out.parent.iterdir()] == [out.name]


def test_failed_tool_leaves_no_temp_file(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(4, 4))
    cache = tmp_path / "cache"
    monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/sips")

    def failing(cmd, **k):
        Path(cmd[cmd.index("--out") + 1]).write_bytes(b"partial")
        raise subprocess.TimeoutExpired(cmd, 10)
    monkeypatch.setattr(subprocess, "run", failing)
    assert thumbs.thumbnail(src, cache) is None
    assert list(cache.iterdir()) == []


def test_symlinked_source_returns_none(tmp_path):
    real = tmp_path / "real.png"
    real.write_bytes(make_png(4, 4))
    link = tmp_path / "link.png"
    os.symlink(real, link)
    assert thumbs.thumbnail(link, tmp_path / "cache") is None


def _fake_sips(monkeypatch, record):
    monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/sips")

    def run(cmd, **k):
        record.append(cmd)
        Path(cmd[cmd.index("--out") + 1]).write_bytes(b"thumb")
    monkeypatch.setattr(subprocess, "run", run)


def test_tool_reads_a_private_copy_not_the_original(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    data = make_png(600, 300)
    src.write_bytes(data)
    cache = tmp_path / "cache"
    seen = []
    monkeypatch.setattr(shutil, "which", lambda name: "/usr/bin/sips")

    def run(cmd, **k):
        source = Path(cmd[cmd.index("--out") - 1])
        seen.append((source, source.read_bytes()))
        src.write_bytes(b"swapped after validation")
        Path(cmd[cmd.index("--out") + 1]).write_bytes(b"thumb")
    monkeypatch.setattr(subprocess, "run", run)
    out = thumbs.thumbnail(src, cache)
    assert out is not None
    assert seen[0][0] != src and seen[0][0].parent == cache and seen[0][1] == data
    assert [p.name for p in cache.iterdir()] == [out.name]


def test_small_image_is_not_upscaled(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(40, 20))
    cmds = []
    _fake_sips(monkeypatch, cmds)
    assert thumbs.thumbnail(src, tmp_path / "c1") is not None
    assert "-Z" not in cmds[0] and "png" in cmds[0]
    big = tmp_path / "b.png"
    big.write_bytes(make_png(600, 300))
    assert thumbs.thumbnail(big, tmp_path / "c2") is not None
    assert "-Z" in cmds[1]


@pytest.mark.skipif(shutil.which("sips") is None, reason="sips not available")
def test_small_image_keeps_its_size_with_real_sips(tmp_path):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(40, 20))
    assert _png_size(thumbs.thumbnail(src, tmp_path / "cache")) == (40, 20)


def test_symlinked_cache_is_refused(tmp_path, monkeypatch):
    src = tmp_path / "a.png"
    src.write_bytes(make_png(4, 4))
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    cache = tmp_path / "cache"
    os.symlink(elsewhere, cache)
    _fake_sips(monkeypatch, [])
    assert thumbs.thumbnail(src, cache) is None
    assert list(elsewhere.iterdir()) == []
