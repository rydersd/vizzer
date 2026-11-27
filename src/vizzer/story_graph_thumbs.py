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


def thumbnail(image: Path, cache: Path) -> Optional[Path]:
    data = _read_valid_source(Path(image))
    if data is None:
        return None
    cache = Path(cache)
    target = cache / "{}-{}.png".format(hashlib.sha256(data).hexdigest(), THUMB_EDGE)
    if target.is_file():
        return target
    sips = shutil.which("sips")
    if not sips:
        return None
    tmp_name = None
    try:
        cache.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(prefix=".thumb-", suffix=".png", dir=str(cache))
        os.close(fd)
        subprocess.run(
            [sips, "-Z", str(THUMB_EDGE), "-s", "format", "png", str(image),
             "--out", tmp_name],
            check=True, capture_output=True, timeout=SIPS_TIMEOUT_SECONDS,
        )
        if os.path.getsize(tmp_name) == 0:
            return None
        os.chmod(tmp_name, 0o644)
        os.replace(tmp_name, target)
        tmp_name = None
        return target
    except (OSError, subprocess.SubprocessError) as exc:
        logger.warning("thumbnail failed for %s: %s", image, exc)
        return None
    finally:
        if tmp_name is not None:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
