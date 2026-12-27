"""Turning the map keeps the selected story where it is.

Story: product-spec/stories/orbit-about-selection.md
"""
from __future__ import annotations

import pytest

from constellation_scripts import readable_page
from test_attention_pulse import _run

SETUP = r"""
  size();panX=30;panY=-12;zoom=1.4;cc={x:12,y:-7,z:20};ct={...cc};sel=-1;
  const seen=i=>{project();return [P[i].x,P[i].y,P[i].d,P[i].s];};
  const turn40=()=>{for(let k=0;k<40;k++)turnMap(.05,.02);};
"""


def test_a_turn_keeps_the_selected_story_in_place():
    out, _ = _run(SETUP + r"""
      const before=seen(b);sel=b;out.selected=[before,seen(b)];
      turn40();out.turned=[before,seen(b)];
      const other=seen(a);turnMap(.4,0);out.other=[other,seen(a)];
      // Choosing another story afterwards does not jump either.
      const next=seen(c);sel=c;turnMap(.3,.1);out.next=[next,seen(c)];
      // A glide under way still ends on its target, seen from the new side.
      sel=b;ct={x:80,y:30,z:-10};turnMap(.2,.1);out.gliding=Math.hypot(ct.x-cc.x,ct.y-cc.y,ct.z-cc.z)>50;
    """)
    assert out["gliding"] is True
    for key in ("selected", "turned", "next"):
        assert out[key][1] == pytest.approx(out[key][0], abs=1e-6), key
    assert out["other"][1][0] != pytest.approx(out["other"][0][0], abs=1)


def test_without_a_selection_the_map_turns_about_its_centre():
    out, html = _run(SETUP + r"""
      const centre=()=>{project();const n=[mapCentre.x-cc.x,mapCentre.y-cc.y,mapCentre.z-cc.z];
        const c=Math.cos(ry),s=Math.sin(ry),e=Math.cos(rx),f=Math.sin(rx);
        const z=-n[0]*s+n[2]*c;return [n[0]*c+n[2]*s,n[1]*e-z*f,n[1]*f+z*e];};
      turn40();out.untouched=[cc.x,cc.y,cc.z];
      sel=b;turn40();sel=-1;const before=centre();turn40();out.after=[before,centre()];
      // Aiming the camera elsewhere, as a filter does, gives the map a new centre.
      ct={x:1,y:2,z:3};cc={...ct};turn40();out.aimed=[cc.x,cc.y,cc.z];
    """)
    assert out["untouched"] == [12, -7, 20]
    assert out["after"][1] == pytest.approx(out["after"][0], abs=1e-6)
    assert out["aimed"] == [1, 2, 3]
    # Dragging and two-finger scrolling are the only ways to turn; both use it.
    html = readable_page(html)
    assert html.count("turnMap((e.clientX-lx)*.005,(e.clientY-ly)*.005)") == 1
    assert html.count("turnMap(e.deltaX*.0035,e.deltaY*.0035)") == 1
