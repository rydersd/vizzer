"""Direct relationships stay visible while a story is selected."""
from test_attention_pulse import _run


def test_links_to_other_clusters_keep_full_strength_in_a_cluster_view():
    out, _ = _run(r"""
      DATA.edges=[[a,b]]; DATA.relations=[[a,c]];
      nbr[a].dn=[b];relNbr[a].out=[[c,0]];
      sel=a;clusterFocus=DATA.nodes[a].c;DATA.nodes[b].c='another';DATA.nodes[c].c='another';
      searchTerms=['nothing'];searchMatches=DATA.nodes.map(()=>false);
      place();bgctx.calls=[];draw();out.calls=bgctx.calls;out.points=[P[a],P[b],P[c]];
    """)
    calls = out["calls"]
    for end, alpha in ((out["points"][1], "0.9"), (out["points"][2], "0.75")):
        line = ["lineTo", end["x"], end["y"]]
        at = calls.index(line)
        assert ["globalAlpha", alpha] in calls[max(0, at - 8):at]


def test_every_direct_link_stays_while_turning_and_zooming():
    out, _ = _run(r"""
      const other=DATA.nodes.findIndex((_,i)=>![a,b,c].includes(i));
      DATA.edges=[[a,b],[other,a]];DATA.relations=[[c,a]];
      nbr[a].dn=[b];nbr[a].up=[other];relNbr[a].inc=[[c,0]];
      sel=a;out.frames=[];
      for(const [turn,scale] of [[0,1],[.8,1],[2.4,1],[3.9,2.5],[5.2,6]]){
        ry=turn;zoom=scale;project();bgctx.calls=[];draw();
        const bounds=canvasInteractionBounds(),origin=selectedLinkOrigin(bounds);
        // A line counts from its start, at its strength, and only with a stroke.
        const from=i=>P[a].on||P[i].on?origin:selectedLinkOrigin(bounds,LINK_STUB);
        const drawn=(start,end,alpha)=>bgctx.calls.some((call,at)=>call[0]==='lineTo'&&call[1]===end.x&&call[2]===end.y&&
          bgctx.calls[at-1].join()===['moveTo',start.x,start.y].join()&&bgctx.calls[at+1][0]==='stroke'&&
          bgctx.calls.slice(0,at).filter(earlier=>earlier[0]==='globalAlpha').pop()[1]===alpha);
        out.frames.push([[b,'0.9'],[c,'0.75'],[other,'0.9']].map(([i,alpha])=>
          drawn(from(i),P[i].on?P[i]:selectedLinkBoundary(from(i),P[i],bounds),alpha)));
      }
    """)
    assert out["frames"] == [[True, True, True]] * 5


def test_a_link_to_a_hidden_story_stops_at_the_edge_with_a_mark():
    out, _ = _run(r"""
      DATA.edges=[[a,b]];nbr[a].dn=[b];sel=a;place();
      P[a].x=500;P[a].y=300;P[b].x=2000;P[b].y=300;P[b].on=false;
      bgctx.calls=[];draw();out.calls=bgctx.calls;out.bounds=canvasInteractionBounds();
      out.marks=[...selectedLinkButtons.keys()];out.b=b;
      DATA.relations=[[a,c]];relNbr[a].out=[[c,0]];
      P[c].x=2100;P[c].y=301;P[c].on=false;draw();
      out.grouped=[...selectedLinkButtons.keys()];out.c=c;
      // A pulled prerequisite is already on the map and must not gain a mark.
      P[b].on=true;draw();out.pulled=[...selectedLinkButtons.keys()];
      P[c].x=P[a].x;P[c].y=P[a].y;
      out.coincident=selectedLinkBoundary(P[a],P[c],canvasInteractionBounds());
    """)
    assert ["lineTo", out["bounds"]["right"], 300] in out["calls"]
    assert out["marks"] == [str(out["b"])]
    assert out["grouped"] == [",".join(str(i) for i in sorted((out["b"], out["c"])))]
    assert out["pulled"] == [str(out["c"])]
    assert out["coincident"] == {"x": out["bounds"]["right"], "y": 300}


def test_a_story_behind_the_panel_keeps_its_lines_on_the_open_map():
    out, _ = _run(r"""
      DATA.edges=[[a,b]];nbr[a].dn=[b];sel=a;place();
      const bounds=canvasInteractionBounds();out.right=bounds.right;
      P[a].x=bounds.right+200;P[a].y=300;P[a].on=false;P[b].x=bounds.right-300;P[b].y=400;P[b].on=true;
      bgctx.calls=[];draw();const at=bgctx.calls.findIndex(call=>call[0]==='lineTo'&&call[2]===400);
      out.from=bgctx.calls[at-1];
    """)
    assert out["from"] == ["moveTo", out["right"], 300]


def test_two_hidden_ends_still_show_a_line_to_the_mark():
    out, _ = _run(r"""
      DATA.edges=[[a,b]];nbr[a].dn=[b];sel=a;place();
      const bounds=canvasInteractionBounds();out.right=bounds.right;
      P[a].x=bounds.right+200;P[a].y=300;P[a].on=false;P[b].x=bounds.right+400;P[b].y=300;P[b].on=false;
      bgctx.calls=[];draw();const at=bgctx.calls.findIndex(call=>call[0]==='lineTo'&&call[1]===bounds.right);
      out.from=bgctx.calls[at-1];out.marks=selectedLinkButtons.size;
    """)
    assert out["from"][0] == "moveTo" and out["right"] - out["from"][1] >= 60
    assert out["marks"] == 1


def test_a_mark_moves_off_a_prerequisite_label():
    out, _ = _run(r"""
      const bounds={left:0,right:900,top:100,bottom:700},label={left:700,right:890,top:280,bottom:330};
      const free={x:300,y:300},covered={x:880,y:300},taken=[label];
      clearLinkMark(free,taken,bounds);clearLinkMark(covered,taken,bounds);
      const low={x:880,y:688};clearLinkMark(low,[{left:700,right:890,top:600,bottom:699}],bounds);
      out.free=free;out.top=covered.y-12;out.low=low.y+12;
    """)
    assert out["free"] == {"x": 300, "y": 300}
    assert out["top"] > 330
    assert 100 < out["low"] < 600


def test_marks_never_cover_each_other():
    out, _ = _run(r"""
      const others=DATA.nodes.map((_,i)=>i).filter(i=>i!==a);
      DATA.edges=others.map(i=>[a,i]);nbr[a].dn=others;sel=a;place();
      const bounds=canvasInteractionBounds();P[a].x=(bounds.left+bounds.right)/2;P[a].y=(bounds.top+bounds.bottom)/2;
      others.forEach((i,n)=>{P[i].on=false;P[i].x=P[a].x+5000*Math.cos(n*.37);P[i].y=P[a].y+5000*Math.sin(n*.37);});
      draw();const marks=[...selectedLinkButtons.values()];
      out.listed=marks.flatMap(mark=>mark.indexes).sort((x,y)=>x-y);out.others=others;
      out.clear=marks.every((mark,i)=>marks.every((other,j)=>i===j||
        Math.abs(mark.at.x-other.at.x)>=40||Math.abs(mark.at.y-other.at.y)>=24));
    """)
    assert out["listed"] == out["others"]
    assert out["clear"] is True


def test_a_lit_link_in_another_cluster_can_be_clicked():
    out, _ = _run(r"""
      DATA.edges=[[a,b]];nbr[a].dn=[b];sel=a;clusterFocus=DATA.nodes[a].c;
      DATA.nodes[b].c='another';DATA.nodes[c].c='another';place();
      for(const i of [a,b,c]){P[i].on=true;P[i].y=300;}
      P[a].x=400;P[b].x=600;P[c].x=800;
      updatePointerState(600,300);out.linked=hover===b;updatePointerState(800,300);out.unlinked=hover===c;
    """)
    assert out["linked"] is True
    assert out["unlinked"] is False


def test_nothing_selected_draws_as_before():
    out, _ = _run(r"""
      sel=-1;DATA.edges=[];DATA.relations=[];place();bgctx.calls=[];draw();out.before=bgctx.calls;
      DATA.edges=[[a,b]];DATA.relations=[[a,c]];place();bgctx.calls=[];draw();out.after=bgctx.calls;
      out.marks=selectedLinkButtons.size;
    """)
    assert out["after"] == out["before"]
    assert out["marks"] == 0
