import sys

import pytest

import vizzer


def _package(root, installed=False):
    package = (
        root / "vizzer/engine/vizzer" if installed else root / "src/vizzer"
    )
    package.mkdir(parents=True)
    (package / "__init__.py").write_text("VALUE = 1\n", encoding="utf-8")
    (package / "view.js").write_text("const value = 1;\n", encoding="utf-8")
    return package


def test_render_identity_survives_source_to_vendored_layout_and_line_endings(tmp_path):
    source_root = tmp_path / "source"
    installed_root = tmp_path / "installed"
    _package(source_root)
    installed = _package(installed_root, installed=True)
    (installed / "view.js").write_bytes(b"const value = 1;\r\n")

    assert vizzer.render_id(source_root) == vizzer.render_id(installed_root)


def test_render_identity_moves_with_content_but_not_ignored_debris(tmp_path):
    package = _package(tmp_path)
    before = vizzer.render_id(tmp_path)
    (package / ".DS_Store").write_bytes(b"noise")
    assert vizzer.render_id(tmp_path) == before
    (package / "view.js").write_text("const value = 2;\n", encoding="utf-8")
    assert vizzer.render_id(tmp_path) != before


def test_render_identity_fails_closed_on_unclassified_or_symlinked_content(tmp_path):
    package = _package(tmp_path)
    (package / "runtime.wasm").write_bytes(b"runtime")
    with pytest.raises(vizzer.RenderIdError, match="unclassified"):
        vizzer.render_id(tmp_path)
    (package / "runtime.wasm").unlink()
    (package / "linked.py").symlink_to(package / "__init__.py")
    with pytest.raises(vizzer.RenderIdError, match="symlink"):
        vizzer.render_id(tmp_path)


def test_marker_roundtrips_and_rejects_malformed_identity(tmp_path):
    identity = "0123456789abcdef"
    vizzer.write_marker(tmp_path, identity)
    assert vizzer.read_marker(tmp_path).render_id == identity
    (tmp_path / vizzer.MARKER_RELPATH).write_text("not-an-id\n", encoding="utf-8")
    assert vizzer.read_marker(tmp_path) is None
    with pytest.raises(vizzer.RenderIdError, match="malformed"):
        vizzer.write_marker(tmp_path, "nope")


def test_process_identity_refuses_to_adopt_replacement_package(tmp_path, monkeypatch):
    package = _package(tmp_path)
    previous_id = getattr(sys, vizzer._PROCESS_ID_ATTR, None)
    previous_reason = getattr(sys, vizzer._PROCESS_ID_REASON_ATTR, None)
    monkeypatch.setattr(vizzer, "package_root", lambda: tmp_path)
    monkeypatch.delattr(sys, vizzer._PROCESS_ID_ATTR, raising=False)
    monkeypatch.delattr(sys, vizzer._PROCESS_ID_REASON_ATTR, raising=False)
    try:
        captured = vizzer.process_render_id()
        assert captured == vizzer.render_id(tmp_path)
        (package / "view.js").write_text("const value = 2;\n", encoding="utf-8")
        assert vizzer.process_render_id() is None
        assert "changed after process start" in vizzer.process_render_id_reason()
    finally:
        if previous_id is not None:
            setattr(sys, vizzer._PROCESS_ID_ATTR, previous_id)
        if previous_reason is not None:
            setattr(sys, vizzer._PROCESS_ID_REASON_ATTR, previous_reason)


@pytest.fixture
def process_package(tmp_path, monkeypatch):
    """A tmp package adopted as this process's engine; the real identity is restored after."""
    package = _package(tmp_path)
    previous = {name: getattr(sys, name, None)
                for name in (vizzer._PROCESS_ID_ATTR, vizzer._PROCESS_ID_REASON_ATTR)}
    monkeypatch.setattr(vizzer, "package_root", lambda: tmp_path)
    for name in previous:
        monkeypatch.delattr(sys, name, raising=False)
    watch = getattr(vizzer, "_WATCH", None)
    monkeypatch.setattr(vizzer, "_WATCH", None, raising=False)
    yield package
    for name, value in previous.items():
        if value is None:
            monkeypatch.delattr(sys, name, raising=False)
        else:
            setattr(sys, name, value)
    vizzer._WATCH = watch


def test_serve_refuses_with_409_text_after_a_package_file_is_edited(process_package, tmp_path):
    from vizzer import cli
    assert vizzer.process_render_id() is not None
    assert cli._serve_version_error(tmp_path) is None
    (process_package / "view.js").write_text("const value = 22;\n", encoding="utf-8")
    error = cli._serve_version_error(tmp_path)
    assert error and "package bytes changed after process start" in error


def test_same_size_edit_with_new_mtime_is_caught_and_revert_recovers(process_package):
    import os
    first = vizzer.process_render_id()
    target = process_package / "view.js"
    original = target.read_bytes()
    target.write_bytes(b"const value = 2;\n")  # same length
    os.utime(target, ns=(1_700_000_000_000_000_000, 1_700_000_000_000_000_000))
    assert vizzer.process_render_id() is None
    target.write_bytes(original)
    os.utime(target, ns=(1_800_000_000_000_000_000, 1_800_000_000_000_000_000))
    assert vizzer.process_render_id() == first


def test_added_or_removed_package_file_is_caught(process_package):
    first = vizzer.process_render_id()
    (process_package / "extra.py").write_text("X = 1\n", encoding="utf-8")
    assert vizzer.process_render_id() is None
    (process_package / "extra.py").unlink()
    assert vizzer.process_render_id() == first
    sub = process_package / "sub"
    sub.mkdir()
    (sub / "deep.py").write_text("Y = 1\n", encoding="utf-8")
    assert vizzer.process_render_id() is None


def test_unchanged_tree_is_not_reread_and_only_changed_files_are(process_package, monkeypatch):
    first = vizzer.process_render_id()
    reads = []
    real = vizzer._file_digest
    monkeypatch.setattr(vizzer, "_file_digest", lambda path: (reads.append(path.name), real(path))[1])
    for _ in range(5):
        assert vizzer.process_render_id() == first
    assert reads == []
    (process_package / "view.js").write_text("const value = 3;\n", encoding="utf-8")
    assert vizzer.process_render_id() is None
    assert reads == ["view.js"]


def test_concurrent_checks_agree(process_package):
    import threading
    first = vizzer.process_render_id()
    out = []
    threads = [threading.Thread(target=lambda: out.append(vizzer.process_render_id()))
               for _ in range(16)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert out == [first] * 16


def _flip_in_place_keep_times(path):
    import os
    info = os.stat(path)
    data = bytearray(path.read_bytes())
    data[data.index(b"1")] = ord("2")
    with open(path, "r+b") as handle:
        handle.write(bytes(data))
    os.utime(path, ns=(info.st_atime_ns, info.st_mtime_ns))


def test_same_size_in_place_edit_with_restored_mtime_is_caught(process_package):
    from vizzer import cli
    assert vizzer.process_render_id() is not None
    _flip_in_place_keep_times(process_package / "view.js")
    assert vizzer.process_render_id() is None
    assert "changed after process start" in (cli._serve_version_error(process_package.parents[1]) or "")


def test_file_added_while_listing_is_found_by_a_later_check(process_package, monkeypatch):
    watch = vizzer._PackageWatch(process_package, "x")
    real = vizzer._source_files
    armed = [True]

    def hooked(package):
        result = real(package)
        if armed[0]:
            armed[0] = False
            (process_package / "late.py").write_text("X = 1\n", encoding="utf-8")
        return result

    monkeypatch.setattr(vizzer, "_source_files", hooked)
    (process_package / ".DS_Store").write_text("noise")  # moves the directory stat, forces a relist
    first = watch.unchanged()
    second = watch.unchanged()
    assert first is False or second is False


def test_bytes_changed_between_id_and_watch_are_not_baked_in(process_package, monkeypatch):
    real = vizzer.render_id
    state = {"n": 0}

    def racing(root=None):
        result = real(root)
        state["n"] += 1
        if state["n"] == 1:
            (process_package / "view.js").write_text("const value = 9;\n", encoding="utf-8")
        return result

    monkeypatch.setattr(vizzer, "render_id", racing)
    captured = vizzer.process_render_id()
    monkeypatch.setattr(vizzer, "render_id", real)
    assert captured is None or captured == real()
    (process_package / "view.js").write_text("const value = 10;\n", encoding="utf-8")
    assert vizzer.process_render_id() is None
