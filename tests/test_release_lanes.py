"""The map's release lanes are the ones the project configured.

Story: product-spec/stories/release-lanes-use-project-names.md
"""
import copy

import pytest

import test_attention_pulse as page
from vizzer.config import DEFAULTS

SCENARIO = r"""
  out.lanes=RELS;out.names=RELS.map(releaseLabel);
  out.chips=filterChipsModel().releases.map(({label,title})=>[label,title]);
  out.ring=RELS.map(r=>versionOpacity({r}));out.other=relKey({r:'Nowhere'});
"""


def lanes(monkeypatch, releases):
    data = copy.deepcopy(DEFAULTS)
    data["render"]["releases"] = releases
    monkeypatch.setattr(page, "DEFAULTS", data)
    return page._run(SCENARIO)[0]


def test_lanes_follow_the_configured_names_in_order(monkeypatch):
    out = lanes(monkeypatch, ["Mac", "Slice1", "Release 2"])
    assert out["lanes"] == ["Mac", "Slice1", "Release 2", "R?"]
    assert out["names"] == ["Mac", "Slice1", "Release 2", "v?"]
    assert out["chips"][2] == ["Release 2", "Click to toggle Release 2; hold to show only Release 2"]
    assert out["ring"] == [1, .75, .5, .5]
    assert out["other"] == "R?"


@pytest.mark.parametrize("releases", [["R0", "R1", "R2", "R3"], []])
def test_the_default_lanes_do_not_change(monkeypatch, releases):
    out = lanes(monkeypatch, releases)
    assert out["names"] == ["v0", "v1", "v2", "v3", "v?"]
    assert out["ring"] == [1, .83, .67, .5, .5]


def test_one_release_and_a_listed_unscheduled_lane(monkeypatch):
    assert lanes(monkeypatch, [1, "1"])["lanes"] == ["1", "R?"]
    out = lanes(monkeypatch, ["Mac", "R?"])
    assert out["lanes"] == ["Mac", "R?"]
    assert out["ring"] == [1, .5]
