"""Story: product-spec/stories/text-size-everywhere.md"""
import re

from vizzer.cli import main
from vizzer.render.type_scale import scale_css, scale_page


def test_text_scales_and_boxes_do_not():
    assert scale_css('.a{font:600 11px/16px ui,"X 12px";height:20px}') == (
        '.a{font:600 calc(11px*var(--type-scale,1))/calc(16px*var(--type-scale,1)) ui,"X 12px";height:20px}')
    assert scale_css("a{line-height:1.4;font-size:.9em}") == "a{line-height:1.4;font-size:.9em}"
    once = scale_css("a{font-size:clamp(10px,2vw,14px)}")
    assert once.count("--type-scale") == 2 and scale_css(once) == once
    # A canvas reads this one as plain text, so it stays a plain size.
    assert scale_css('--map-label-font:700 12px "U"') == '--map-label-font:700 12px "U"'


def test_story_text_that_mentions_css_is_left_alone():
    page = "<head><style>a{font-size:12px}</style></head><script>DATA='<style>b{font-size:9px}</style>'</script>"
    scaled = scale_page(page)
    assert "a{font-size:calc(12px*var(--type-scale,1))}" in scaled
    assert "DATA='<style>b{font-size:9px}</style>'" in scaled


def test_a_page_that_mentions_the_setting_still_follows_it():
    page = "<head><style>a{font-size:12px}</style></head><script>DATA='vizzer:type-px'</script>"
    assert "setProperty('--type-scale'" in scale_page(page)
    assert "setProperty('--type-scale'" not in scale_page(page, has_control=True)


def test_every_page_follows_the_chosen_text_size(tmp_path, make_repo):
    repo = make_repo(tmp_path, "mixed_proj")
    assert main(["refresh", "--root", str(repo)]) == 0
    pages = sorted((repo / "vizzer" / "views").rglob("*.html"))
    assert {"constellation.html", "about.html", "evolution.html"} <= {page.name for page in pages}
    for page in pages:
        text = page.read_text(encoding="utf-8")
        if "<style" not in text:
            continue
        assert "vizzer:type-px" in text, page.name
        for style in re.findall(r"<style\b[^>]*>(.*?)</style>", text[:text.find("<script", text.index("<style"))], re.S):
            for value in re.findall(r"(?<![\w-])font(?:-size)?\s*:\s*([^;{}]+)", style):
                plain = re.sub(r"calc\([\d.]+px\*var\(--type-scale,1\)\)|\"[^\"]*\"", "", value)
                assert not re.search(r"\dpx", plain), (page.name, value)
