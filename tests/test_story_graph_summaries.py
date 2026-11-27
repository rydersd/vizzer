import contextlib
import io
import json
import os
import shutil
from pathlib import Path

import pytest

from vizzer import install
from vizzer import story_graph_store as store
from vizzer import story_graph_summaries as sm
from vizzer.cli import main
from vizzer.config import Config
from vizzer.story_graph_store import StoryGraphError

STORE = "Lantern Road - viz"
FIXTURE = Path(__file__).parent / "fixtures" / "mixed_proj"


def _project(tmp_path):
    root = tmp_path / "project"
    root.mkdir(exist_ok=True)
    return root, Config(data={"story_graph": {"store": STORE}})


def _add(level, title, parent=None):
    return {"op": "add_node", "level": level, "title": title, "parent": parent}


def _beat(tmp_path):
    """n0001 movement, n0002 scene, n0003 beat."""
    root, cfg = _project(tmp_path)
    store.apply(root, cfg, [_add("movement", "Act One"), _add("scene", "Arrival", "n0001"),
                            _add("beat", "The lamp", "n0002")], actor="agent")
    return root, cfg


def _put(root, cfg, node_id, folder, name, text):
    graph = store.load(root, cfg)
    path = store.node_dir(root, cfg, graph.nodes[node_id]) / folder / name
    if isinstance(text, bytes):
        path.write_bytes(text)
    else:
        path.write_text(text, encoding="utf-8")
    return path


def _long(word="lamp"):
    return " ".join([f"The {word} burns low over the road."] * 20)


def _packet(root, cfg, node_id):
    return next(p for p in sm.pending(root, cfg) if p["node_id"] == node_id)


def _record(root, cfg, node_id, summary="A lamp burns. Someone arrives."):
    packet = _packet(root, cfg, node_id)
    return {"node_id": node_id, "text_sha256": packet["text_sha256"],
            "summary": summary, "model": "test-model"}


def _ids(root, cfg):
    return [p["node_id"] for p in sm.pending(root, cfg)]


def test_long_text_is_pending_short_is_not(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.md", "x" * sm.LONG_TEXT)
    assert _ids(root, cfg) == []
    _put(root, cfg, "n0003", "script", "b.md", "y")
    packet = _packet(root, cfg, "n0003")
    assert packet["kind"] == "text" and packet["level"] == "beat" and packet["title"] == "The lamp"
    graph = store.load(root, cfg)
    assert packet["text"] == sm.node_text(root, cfg, graph, "n0003")
    assert packet["text_sha256"] == sm.text_sha256(packet["text"])


def test_write_then_not_pending(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.md", _long())
    assert sm.write(root, cfg, [_record(root, cfg, "n0003")]) == []
    assert _ids(root, cfg) == ["n0002"]          # only the parent scene, now a roll-up
    saved = json.loads((store.store_dir(root, cfg) / "summaries.json").read_text())
    entry = saved["summaries"]["n0003"]
    assert saved["schema"] == 1 and entry["pinned"] is False and entry["kind"] == "text"
    assert entry["model"] == "test-model" and entry["at"]
    assert (store.store_dir(root, cfg) / "summaries.json").stat().st_mode & 0o777 == 0o644


def test_text_change_marks_stale_and_pending_again(tmp_path):
    root, cfg = _beat(tmp_path)
    path = _put(root, cfg, "n0003", "story", "a.md", _long())
    sm.write(root, cfg, [_record(root, cfg, "n0003")])
    assert sm.summaries_view(root, cfg)["n0003"]["stale"] is False
    path.write_text(_long("torch"), encoding="utf-8")
    view = sm.summaries_view(root, cfg)["n0003"]
    assert view["stale"] is True and view["text"] == "A lamp burns. Someone arrives."
    assert "n0003" in _ids(root, cfg)
    sm.write(root, cfg, [_record(root, cfg, "n0003", "A torch burns.")])
    assert sm.summaries_view(root, cfg)["n0003"] == {
        "text": "A torch burns.", "stale": False, "pinned": False, "kind": "text"}


def test_three_sentences_rejects_that_record_only(tmp_path):
    root, cfg = _beat(tmp_path)
    root_b = None
    store.apply(root, cfg, [_add("beat", "Second", "n0002")], actor="agent")
    _put(root, cfg, "n0003", "story", "a.md", _long())
    _put(root, cfg, "n0004", "story", "a.md", _long("torch"))
    bad = _record(root, cfg, "n0003", "One. Two. Three.")
    good = _record(root, cfg, "n0004")
    rejected = sm.write(root, cfg, [bad, good])
    assert [r["node_id"] for r in rejected] == ["n0003"] and "sentences" in rejected[0]["reason"]
    assert set(sm.summaries_view(root, cfg)) == {"n0004"}
    assert root_b is None
    too_long = _record(root, cfg, "n0003", "x" * (sm.MAX_SUMMARY + 1))
    empty = _record(root, cfg, "n0003", "   ")
    reasons = [r["reason"] for r in sm.write(root, cfg, [too_long, empty])]
    assert "characters" in reasons[0] and "empty" in reasons[1]
    missing = {"node_id": "n9999", "text_sha256": "0", "summary": "Fine."}
    assert "does not exist" in sm.write(root, cfg, [missing, "junk"])[0]["reason"]


def test_abbreviations_are_not_sentence_ends():
    assert sm.sentence_count("Dr. Hale met Mr. Ono and Ms. Ito at St. Mark's vs. the rain. Then she left.") == 2
    assert sm.sentence_count("Lamps, ropes, etc. were left behind.") == 1
    assert sm.sentence_count("The U.S. Army arrived. J. R. Smith waved.") == 2
    assert sm.sentence_count("One. Two! Three?") == 3
    assert sm.sentence_count("Wait... what? Yes.") == 2
    assert sm.sentence_count('She said "no." Then left.') == 2
    assert sm.sentence_count("No terminal stop") == 1
    assert sm.sentence_count("Version 3.5 shipped. Done.") == 2
    assert sm.sentence_count("") == 0


def test_more_abbreviations_and_ellipsis():
    for text in ("Acme Inc. hires her. She quits.", "He is called Lt. Hale. She trusts him.",
                 "Wait... then go. Done."):
        assert sm.sentence_count(text) == 2, text
    assert sm.sentence_count("Arrives at 9 a.m. Leaves at 5 p.m.") == 1
    assert sm.sentence_count("Mara finds the key, e.g. in the drawer, and leaves.") == 1
    assert sm.sentence_count("Gen. Ito and Capt. Ray met Sgt. Poe at Mt. Hale.") == 1
    assert sm.sentence_count("Room No. 5 is locked.") == 1
    assert sm.sentence_count("It was late... and dark. Done.") == 2
    assert sm.sentence_count('"Run!" Mara shouts.') == 2


def test_lone_surrogate_rejects_that_record_only(tmp_path):
    root, cfg = _beat(tmp_path)
    store.apply(root, cfg, [_add("beat", "Second", "n0002")], actor="agent")
    _put(root, cfg, "n0003", "story", "a.md", _long())
    _put(root, cfg, "n0004", "story", "a.md", _long("torch"))
    bad = _record(root, cfg, "n0003", "Bad \ud800 text.")
    bad_model = {**_record(root, cfg, "n0004"), "model": "m\ud800"}
    good = _record(root, cfg, "n0004")
    rejected = sm.write(root, cfg, [bad, bad_model, good])
    assert [r["node_id"] for r in rejected] == ["n0003", "n0004"]
    assert all("UTF-8" in r["reason"] for r in rejected)
    assert set(sm.summaries_view(root, cfg)) == {"n0004"}


def test_duplicate_node_in_batch_is_rejected(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.md", _long())
    first = _record(root, cfg, "n0003", "First.")
    second = _record(root, cfg, "n0003", "Second.")
    rejected = sm.write(root, cfg, [first, second])
    assert [(r["node_id"], r["reason"]) for r in rejected] == [("n0003", "duplicate node in this batch")]
    assert sm.summaries_view(root, cfg)["n0003"]["text"] == "First."


def test_abbreviation_summary_is_accepted_by_write(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.md", _long())
    record = _record(root, cfg, "n0003", "Dr. Hale lights the lamp. Mr. Ono arrives at St. Mark's.")
    assert sm.write(root, cfg, [record]) == []


def test_stale_hash_rejected(tmp_path):
    root, cfg = _beat(tmp_path)
    path = _put(root, cfg, "n0003", "story", "a.md", _long())
    record = _record(root, cfg, "n0003")
    path.write_text(_long("torch"), encoding="utf-8")
    rejected = sm.write(root, cfg, [record])
    assert "no longer matches" in rejected[0]["reason"]
    assert not (store.store_dir(root, cfg) / "summaries.json").exists()


def test_pinned_is_never_pending_or_overwritten(tmp_path):
    root, cfg = _beat(tmp_path)
    path = _put(root, cfg, "n0003", "story", "a.md", _long())
    record = _record(root, cfg, "n0003")
    sm.pin(root, cfg, "n0003", "Owner words.")
    assert "n0003" not in _ids(root, cfg)
    assert "pinned" in sm.write(root, cfg, [record])[0]["reason"]
    path.write_text(_long("torch"), encoding="utf-8")
    assert "n0003" not in _ids(root, cfg)
    assert sm.summaries_view(root, cfg)["n0003"] == {
        "text": "Owner words.", "stale": False, "pinned": True, "kind": "text"}
    with pytest.raises(StoryGraphError):
        sm.pin(root, cfg, "n9999", "x")
    with pytest.raises(StoryGraphError):
        sm.pin(root, cfg, "n0003", " ")


def test_rollup_from_child_summaries(tmp_path):
    root, cfg = _project(tmp_path)
    store.apply(root, cfg, [_add("movement", "Act One"), _add("scene", "Arrival", "n0001"),
                            _add("beat", "One", "n0002"), _add("beat", "Two", "n0002")],
                actor="agent")
    _put(root, cfg, "n0003", "story", "a.md", _long())
    _put(root, cfg, "n0004", "story", "a.md", _long("torch"))
    assert _ids(root, cfg) == ["n0003", "n0004"]          # no text of its own: no packet until a child has a summary
    sm.write(root, cfg, [_record(root, cfg, "n0003", "First happens.")])
    scene = _packet(root, cfg, "n0002")
    assert scene["kind"] == "rollup" and scene["text"] == "First happens."
    sm.write(root, cfg, [_record(root, cfg, "n0004", "Second happens.")])
    scene = _packet(root, cfg, "n0002")
    assert scene["text"] == "First happens.\nSecond happens."
    assert scene["text_sha256"] == sm.text_sha256(scene["text"])
    sm.write(root, cfg, [_record(root, cfg, "n0002", "Both happen.")])
    assert sm.summaries_view(root, cfg)["n0002"]["kind"] == "rollup"
    sm.pin(root, cfg, "n0004", "Changed by the owner.")     # child summary changes: the roll-up is stale
    assert sm.summaries_view(root, cfg)["n0002"]["stale"] is True
    assert "n0002" in _ids(root, cfg)


def test_movement_prefers_rollup_over_own_text(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0001", "story", "a.md", _long("movement"))
    assert _packet(root, cfg, "n0001")["kind"] == "text"
    _put(root, cfg, "n0002", "story", "a.md", _long("scene"))
    _put(root, cfg, "n0003", "story", "a.md", _long("beat"))
    sm.write(root, cfg, [_record(root, cfg, "n0003", "Beat summary.")])
    assert _packet(root, cfg, "n0002")["kind"] == "rollup"
    sm.write(root, cfg, [_record(root, cfg, "n0002", "Scene summary.")])
    movement = _packet(root, cfg, "n0001")
    assert movement["kind"] == "rollup" and movement["text"] == "Scene summary."


def test_short_beat_with_summarised_child_stays_unsummarised_but_empty_one_rolls_up(tmp_path):
    root, cfg = _beat(tmp_path)
    store.apply(root, cfg, [_add("shot", "Close", "n0003")], actor="agent")
    _put(root, cfg, "n0004", "story", "a.md", _long())
    sm.write(root, cfg, [_record(root, cfg, "n0004", "Close shot.")])
    assert _packet(root, cfg, "n0003")["kind"] == "rollup"       # beat with no text of its own
    _put(root, cfg, "n0003", "story", "a.md", "short own text")
    assert "n0003" not in _ids(root, cfg)                        # short own text, non-scene: no summary needed


def test_binary_and_oversize_files_are_skipped(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.bin", b"\xff\xfe\x00" + b"z" * 900)
    _put(root, cfg, "n0003", "story", "huge.md", "h" * (sm.MAX_FILE_BYTES + 1))
    _put(root, cfg, "n0003", "images", "pic.png", "p" * 900)
    _put(root, cfg, "n0003", "notes", "n.md", "n" * 900)
    assert _ids(root, cfg) == []
    _put(root, cfg, "n0003", "images", "prompt.txt", "A lantern. " * 80)
    _put(root, cfg, "n0003", "script", "s.md", "HALE: Light it.")
    graph = store.load(root, cfg)
    text = sm.node_text(root, cfg, graph, "n0003")
    assert text.startswith("HALE: Light it.\n\nA lantern.")   # story/, script/, then images/ prompts
    assert "h" * 50 not in text and "p" * 50 not in text and "n" * 50 not in text
    assert _ids(root, cfg) == ["n0003"]


def test_summary_text_ignores_symlinked_files(tmp_path):
    root, cfg = _beat(tmp_path)
    outside = tmp_path / "outside.md"
    outside.write_text("secret " * 200, encoding="utf-8")
    story = store.node_dir(root, cfg, store.load(root, cfg).nodes["n0003"]) / "story"
    (story / "link.md").symlink_to(outside)
    assert sm.node_text(root, cfg, store.load(root, cfg), "n0003") == ""
    shutil.rmtree(story)
    (story).symlink_to(tmp_path)
    (tmp_path / "x.md").write_text("secret " * 200, encoding="utf-8")
    assert sm.node_text(root, cfg, store.load(root, cfg), "n0003") == ""
    assert _ids(root, cfg) == []


def test_damaged_summaries_file_is_refused_and_untouched(tmp_path):
    root, cfg = _beat(tmp_path)
    _put(root, cfg, "n0003", "story", "a.md", _long())
    record = _record(root, cfg, "n0003")
    path = store.store_dir(root, cfg) / "summaries.json"
    path.write_text("{ not json")
    with pytest.raises(StoryGraphError):
        sm.write(root, cfg, [record])
    with pytest.raises(StoryGraphError):
        sm.pending(root, cfg)
    assert path.read_text() == "{ not json"


# --------------------------------------------------------------------------- CLI and install

def _run(*argv):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        code = main(list(argv))
    return code, out.getvalue(), err.getvalue()


def test_summaries_cli_pending_then_write(tmp_path):
    repo = tmp_path / "proj"
    shutil.copytree(FIXTURE, repo)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + f'\n[story_graph]\nstore = "{STORE}"\n')
    cfg = Config.load(repo)
    store.apply(repo, cfg, [_add("movement", "Act One"), _add("scene", "A", "n0001"),
                            _add("beat", "B", "n0002")], actor="agent")
    _put(repo, cfg, "n0003", "story", "a.md", _long())
    _put(repo, cfg, "n0002", "story", "a.md", _long("scene"))
    code, out, err = _run("story", "summaries", "pending", "--root", str(repo))
    assert code == 0 and err == ""
    packet = json.loads(out)
    assert [n["node_id"] for n in packet["nodes"]] == ["n0002", "n0003"]
    good = {"node_id": "n0003", "text_sha256": packet["nodes"][1]["text_sha256"],
            "summary": "A lamp burns.", "model": "cli"}
    bad = {"node_id": "n0002", "text_sha256": packet["nodes"][0]["text_sha256"],
           "summary": "One. Two. Three.", "model": "cli"}
    request = tmp_path / "records.json"
    request.write_text(json.dumps({"records": [bad, good]}))
    code, out, err = _run("story", "summaries", "write", "--root", str(repo), "--file", str(request))
    assert code == 2
    assert "n0002" in out + err and "sentences" in out + err
    assert set(sm.summaries_view(repo, cfg)) == {"n0003"}
    request.write_text(json.dumps([_record_for(repo, cfg, "n0002")]))
    code, out, _ = _run("story", "summaries", "write", "--root", str(repo), "--file", str(request))
    assert code == 0 and "stored 1" in out
    request.write_text("not json")
    assert _run("story", "summaries", "write", "--root", str(repo), "--file", str(request))[0] == 2


def _record_for(root, cfg, node_id):
    return {**_record(root, cfg, node_id, "A scene."), "model": "cli"}


def test_summaries_cli_needs_configuration(tmp_path):
    repo = tmp_path / "proj"
    shutil.copytree(FIXTURE, repo)
    code, _, err = _run("story", "summaries", "pending", "--root", str(repo))
    assert code == 2 and "story graph is not configured" in err


def test_install_note_only_when_story_graph_is_configured(tmp_path):
    target = tmp_path / "t"
    (target / "vizzer").mkdir(parents=True)
    doc = target / "AGENTS.md"
    install._upsert_managed_block(doc, target)
    assert "story summaries" not in doc.read_text()
    (target / "vizzer" / "vizzer.toml").write_text('[story_graph]\nstore = "x"\n')
    install._upsert_managed_block(doc, target)
    text = doc.read_text()
    assert text.count("story summaries pending") == 1 and text.count("vizzer:begin") == 1
    assert "story summaries write --file" in text
    for body in ("", '[story_graph]\nstore = ""\n'):
        (target / "vizzer" / "vizzer.toml").write_text(body)
        install._upsert_managed_block(doc, target)
        assert "story summaries" not in doc.read_text()
    (target / "vizzer" / "vizzer.toml").write_text('story_graph.store = "x"\n')
    install._upsert_managed_block(doc, target)
    # the bundled TOML subset does not read dotted keys, so story mode is not enabled either
    assert "story summaries pending" not in doc.read_text()


def test_cli_surrogate_summary_does_not_trace_back(tmp_path):
    repo = tmp_path / "proj"
    shutil.copytree(FIXTURE, repo)
    toml = repo / "vizzer" / "vizzer.toml"
    toml.write_text(toml.read_text() + f'\n[story_graph]\nstore = "{STORE}"\n')
    cfg = Config.load(repo)
    store.apply(repo, cfg, [_add("movement", "Act One")], actor="agent")
    _put(repo, cfg, "n0001", "story", "a.md", _long())
    record = _record(repo, cfg, "n0001", "Bad \ud800 text.")
    request = tmp_path / "r.json"
    request.write_text(json.dumps([record]))      # json.dumps escapes the surrogate
    code, out, err = _run("story", "summaries", "write", "--root", str(repo), "--file", str(request))
    assert code == 2 and "UTF-8" in out and "Traceback" not in out + err
