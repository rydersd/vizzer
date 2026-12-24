"""The story panel's header folds to a strip while the panel scrolls.

Story: product-spec/stories/panel-header-folds.md
"""
from __future__ import annotations

from test_attention_pulse import _run

SETUP = r"""
  const styles={};dossierHead.style.setProperty=(k,v)=>{styles[k]=v;};
  const gap={};dbody.style.setProperty=(k,v)=>{gap[k]=v;};
  const close=document.getElementById('close');Object.assign(close,{offsetHeight:28,offsetTop:13});
  dossierIdentity.offsetLeft=71;
  const at=(height,scroll)=>{dossierHead.offsetHeight=height+3;dossierHead.clientHeight=height;dbody.scrollTop=scroll;measureDossierHead();
    return [styles['--head-shift'],+styles['--head-fold'],styles['--close-lift'],dossierHead.classList.contains('folded')];};
"""


def test_header_slides_up_to_a_strip_and_back():
    out, html = _run(SETUP + r"""
      out.top=at(258,0);out.gap=gap['--head-full'];out.left=dossierSliver.style.paddingLeft;
      out.part=at(258,100);out.near=at(258,194);out.far=at(258,900);out.back=at(258,0);
      out.bounce=at(258,-40);out.tiny=at(40,500);
      at(258,300);at(278,300);out.grown=dbody.scrollTop;
    """)
    assert out["top"] == out["back"] == out["bounce"] == ["0px", 0, "0px", False]
    assert out["gap"] == "261px" and out["left"] == "71px"
    assert out["part"][:2] == ["100px", 0]  # the big title is still whole
    assert out["near"][1] == 0.5  # the point where one title has gone and the other starts
    assert out["far"] == ["218px", 1, "-7px", True]  # 258 less the 40 px strip
    assert out["tiny"][0] == "0px"
    assert out["near"][3] is True and out["part"][3] is False  # what fades cannot be clicked
    assert out["grown"] == 320  # a header 20 px taller leaves the text where it was
    # The gap that keeps the text still, and room for a question under the strip.
    assert '#dbody::before{content:"";display:block;height:var(--head-full,0px)}' in html
    assert "scroll-padding-top:48px" in html


def test_strip_carries_the_title_and_question_stepper():
    out, _ = _run(SETUP + r"""
      dossierIdentity.querySelector=()=>({textContent:'A <long> title'});
      const real=questionNavigatorState;
      questionNavigatorState=()=>null;fillDossierSliver();out.plain=dossierSliver.innerHTML;
      questionNavigatorState=()=>({position:0,total:3,previous:null,next:{}});
      const buttons=['-1','1'].map(step=>({dataset:{sliverStep:step},addEventListener(_,run){this.press=run;}}));
      dossierSliver.querySelectorAll=()=>buttons;const steps=[];navigateOwnerQuestion=step=>steps.push(step);
      fillDossierSliver();out.stepper=dossierSliver.innerHTML;buttons.forEach(b=>b.press());out.steps=steps;
    """)
    assert out["plain"] == '<b title="A &lt;long&gt; title">A &lt;long&gt; title</b>'
    assert "1 of 3" in out["stepper"]
    assert 'data-sliver-step="-1" disabled' in out["stepper"]
    assert 'data-sliver-step="1" >' in out["stepper"]
    assert out["stepper"].count('tabindex="-1"') == 2  # the header has the reachable pair
    assert out["steps"] == [-1, 1]
