"""Cached 256 px PNG thumbnails for story-graph images, made with macOS ``sips``.

``thumbnail`` returns ``None`` whenever a thumbnail cannot be produced; it never
returns the original image.
"""
from __future__ import annotations

import hashlib
import logging
import os
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

from vizzer import images

logger = logging.getLogger(__name__)

THUMB_EDGE = 256
MAX_SOURCE_BYTES = 64 * 1024 * 1024
SIPS_TIMEOUT_SECONDS = 10


def _read_valid_source(image: Path) -> Optional[bytes]:
    try:
        info = os.lstat(image)
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISREG(info.st_mode):
            return None
        if info.st_size > MAX_SOURCE_BYTES:
            return None
        data = Path(image).read_bytes()
    except OSError:
        return None
    if len(data) > MAX_SOURCE_BYTES or images.image_media_type(data) is None:
        return None
    return data


_SOURCE_SUFFIXES = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}


def thumbnail(image: Path, cache: Path) -> Optional[Path]:
    data = _read_valid_source(Path(image))
    if data is None:
        return None
    cache = Path(cache)
    if cache.is_symlink():
        logger.warning("thumbnail cache %s is a symlink; refusing", cache)
        return None
    target = cache / "{}-{}.png".format(hashlib.sha256(data).hexdigest(), THUMB_EDGE)
    if target.is_file() and not target.is_symlink():
        return target
    sips = shutil.which("sips")
    if not sips:
        return None
    dims = images.image_dimensions(data)
    shrink = dims is None or max(dims) > THUMB_EDGE  # never upscale a small image
    names = []
    try:
        cache.mkdir(parents=True, exist_ok=True)
        if cache.is_symlink():
            return None
        # sips reads a private copy of the bytes validated above, never the original
        # path again (the file could be swapped between the check and the run).
        fd, src_name = tempfile.mkstemp(
            prefix=".src-", suffix=_SOURCE_SUFFIXES[images.image_media_type(data)],
            dir=str(cache))
        names.append(src_name)
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        fd, tmp_name = tempfile.mkstemp(prefix=".thumb-", suffix=".png", dir=str(cache))
        names.append(tmp_name)
        os.close(fd)
        command = [sips] + (["-Z", str(THUMB_EDGE)] if shrink else []) + [
            "-s", "format", "png", src_name, "--out", tmp_name]
        subprocess.run(command, check=True, capture_output=True,
                       timeout=SIPS_TIMEOUT_SECONDS)
        if os.path.getsize(tmp_name) == 0:
            return None
        os.chmod(tmp_name, 0o644)
        os.replace(tmp_name, target)
        names.remove(tmp_name)
        return target
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("thumbnail failed for %s: %s", image, exc)
        return None
    finally:
        for name in names:
            try:
                os.unlink(name)
            except OSError:
                pass
