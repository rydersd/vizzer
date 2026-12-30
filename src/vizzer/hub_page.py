"""The intentionally quiet, local-only Vizzer hub page."""
from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

from .local_themes import BUILT_IN

_FRONTEND = Path(__file__).parent / "render" / "constellation"


def _nonce(token: str) -> str:
    return base64.b64encode(hashlib.sha256(token.encode("utf-8")).digest()).decode("ascii")


def _theming() -> tuple[str, str, str]:
    """The constellation's palette, theme menu and preference code, not copies of them."""
    def read(name: str) -> str:
        return (_FRONTEND / name).read_text(encoding="utf-8")

    preference = (_FRONTEND.parent / "web" / "hub-appearance.js").read_text(encoding="utf-8")
    # A private theme that leaves a dashboard colour out would inherit the default
    # palette's, unreadable on its own background. Its own ink stands in; any
    # value the theme does set comes later and wins.
    others = ",".join(f'[data-theme="{name}"]' for name in sorted(BUILT_IN - {"system"}))
    fallback = (f":root[data-theme]:where(:not({others})){{--bg2:var(--bg);--mut:var(--ink);"
                "--line:var(--ink);--active:var(--ink);--ready:var(--ink);--buggap:var(--ink);"
                "--accent:var(--ink)}")
    return read("tokens.css") + fallback, "", preference


def render_page(csrf_token: str) -> str:
    """Return the self-contained hub page; project data arrives through its API."""
    nonce = _nonce(csrf_token)
    token = json.dumps(csrf_token)
    palette, options, preference = _theming()
    return f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vizzer hub</title>
<style nonce="{nonce}">
{palette}
:root{{font:calc(16px*var(--type-scale,1))/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink)}}main{{max-width:1200px;margin:0 auto;padding:48px 24px}}header{{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}}h1{{font-size:1.1rem;font-weight:600;letter-spacing:.02em;margin:0}}h2{{font-size:1rem;margin:0}}select{{font:inherit;min-height:44px;min-width:44px;background:var(--bg2);color:var(--ink);border:1px solid var(--line);padding:0 8px}}select:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}#typesize{{display:flex}}#typesize button{{min-width:44px;min-height:44px;text-align:center}}#typesize button:nth-child(2){{font-size:1.17em}}#typesize button:nth-child(3){{font-size:1.33em}}#typesize button[aria-pressed="true"]{{font-weight:700;color:var(--ink)}}#summary{{color:var(--mut);margin:0 0 12px}}#question-groups,#projects,.rows{{list-style:none;margin:0;padding:0}}.family{{margin-bottom:28px}}.family>h2{{margin-bottom:8px}}.line{{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px}}.line button,.line a{{min-width:44px}}#hidden{{border-top:1px solid var(--line)}}#hidden summary{{cursor:pointer;min-height:44px;padding:11px 0;color:var(--mut)}}#hidden summary:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}#notice{{margin:0}}#questions{{margin-bottom:28px}}.question-group{{border-top:1px solid var(--line);padding:14px 0}}.question-group>h2{{margin-bottom:8px}}.question{{max-width:56rem;margin:0 0 4px}}.question summary{{cursor:pointer;min-height:44px;padding:9px 0;list-style-position:outside;margin-left:18px}}.question summary:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}.question summary .meta{{display:block}}.question-prompt{{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}}.question[open] .question-prompt{{-webkit-line-clamp:unset;font-weight:600}}.question dl,.question>a,.question>button{{margin-left:18px}}.question dl{{margin-top:0;margin-bottom:4px}}.question dt{{font-weight:600;margin-top:8px}}.question dd{{margin-left:0}}.question ul{{margin:4px 0;padding-left:22px}}.project{{display:grid;grid-template-columns:minmax(10rem,1.2fr) minmax(14rem,1.6fr) 7rem 8rem 8rem 8rem;gap:4px 16px;align-items:start;border-top:1px solid var(--line);padding:14px 0}}.project>*{{min-width:0;overflow-wrap:anywhere}}a,button{{color:var(--active);font:inherit;text-align:left}}button{{appearance:none;background:none;border:0;padding:11px 0;min-height:44px;cursor:pointer;text-decoration:underline}}a{{display:inline-block;padding:11px 0;min-height:44px;min-width:44px}}button:focus-visible,a:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}.cell{{display:flex;flex-direction:column;align-items:flex-start}}.cell>span{{display:block;padding:11px 0 0}}.cell>a+span,.cell>button+span,.cell>span+span{{padding-top:0}}.meta{{color:var(--mut);font-size:.84rem}}.questions.open{{color:var(--accent);font-size:1.25rem;font-weight:700}}a.questions{{text-decoration:underline}}progress{{appearance:none;width:100%;height:8px;margin:4px 0;border:1px solid var(--line);--track:color-mix(in srgb,var(--ink) 8%,var(--bg));background:var(--track)}}progress::-webkit-progress-bar{{background:var(--track)}}progress::-webkit-progress-value{{background:var(--active)}}progress::-moz-progress-bar{{background:var(--active)}}.old .figure,.old .figure .questions{{color:var(--mut);font-weight:400}}.old progress::-webkit-progress-value{{background:var(--mut)}}.old progress::-moz-progress-bar{{background:var(--mut)}}.age{{font-size:.9rem}}.old .age{{color:var(--accent)}}.state-running{{color:var(--ready)}}.state-failed,.state-missing{{color:var(--buggap)}}.secondary,.error{{grid-column:1/-1;font-size:.84rem}}.secondary,#watch{{color:var(--mut)}}#watch{{font-size:.84rem;border-top:1px solid var(--line);margin:0;padding-top:14px;overflow-wrap:anywhere}}#watch:empty{{display:none}}#watch code{{display:block;margin-top:4px}}.error{{color:var(--buggap)}}.empty{{color:var(--mut);padding:20px 0}}code{{font:inherit;color:var(--ink);user-select:all}}@media(max-width:1000px){{.project{{grid-template-columns:1fr 1fr 1fr}}}}@media(max-width:720px){{main{{padding:28px 18px}}.project{{grid-template-columns:1fr 1fr}}.progress{{grid-column:1/-1}}}}
</style></head><body><main><header><h1>Vizzer hub</h1><select id="themechoice" aria-label="Theme" title="Theme">{options}</select><div id="typesize" role="group" aria-label="Text size"></div></header><p id="summary"></p><p id="notice" class="error" role="status"></p><section id="questions" aria-label="Owner questions"><ul id="question-groups"></ul></section><ul id="projects"></ul><details id="hidden" hidden></details><p id="watch"></p></main>
<script nonce="{nonce}" src="local/themes.js"></script>
<script nonce="{nonce}">
(() => {{
  const themeChoice = document.getElementById("themechoice");
  let themeAction = () => {{}};
  window.VizzerReact = {{renderRegion(name, model, actions) {{
    if (name === "sidebartype") {{
      const group = document.getElementById("typesize"), at = [...group.children].indexOf(document.activeElement);
      group.replaceChildren(...model.sizes.map(size => {{
        const button = document.createElement("button"); button.type = "button"; button.textContent = "A";
        button.setAttribute("aria-label", size + " pixel text");
        button.setAttribute("aria-pressed", String(size === model.size)); button.addEventListener("click", () => actions.size(size));
        return button;
      }}));
      group.children[at]?.focus();
      return;
    }}
    if (name !== "themes") return;
    themeAction = actions.theme;
    themeChoice.replaceChildren(...model.options.map(item => {{
      const parent = document.createElement(item.options ? "optgroup" : "option");
      if (item.options) {{ parent.label = item.label; parent.append(...item.options.map(option => {{
        const child = document.createElement("option"); child.value = option.value; child.textContent = option.label; return child;
      }})); }} else {{ parent.value = item.value; parent.textContent = item.label; }}
      return parent;
    }}));
    themeChoice.value = model.theme;
  }}}};
  themeChoice.addEventListener("change", () => themeAction(themeChoice.value));
{preference}
  const csrf = {token};
  const list = document.getElementById("projects");
  const questionGroups = document.getElementById("question-groups");
  let rows = [];
  let totals = null;
  let addCommand = "";
  let watchCommand = "";
  let opening = new Set();
  let openingQuestion = new Map();
  const unfolded = new Set();
  let asked = 0, answered = 0;
  let drawn = "";
  const relative = value => {{
    if (!value) return "not refreshed";
    const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
    return Math.floor(seconds / 86400) + "d ago";
  }};
  const element = (tag, text, className) => {{ const made = document.createElement(tag); if (className) made.className = className; if (text) made.textContent = text; return made; }};
  const counted = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");
  const known = (value, words) => value == null ? words + " unknown" : value + " " + words;
  function headline(summary) {{
    if (!summary || !summary.projects) return "";
    const current = summary.projects - summary.oldOrNoData;
    const total = (figure, one, many, eligible = current) => {{
      if (figure.value == null) return many + " unknown";
      const partial = figure.projects < eligible ? " (" + figure.projects + " of " + eligible + " projects)" : "";
      return figure.value + " " + (figure.value === 1 ? one : many) + partial;
    }};
    const parts = [total(summary.openQuestions, "open question", "open questions", summary.projects),
      total(summary.inProgress, "in progress", "in progress"),
      total(summary.shippedRecently, "shipped in the last 7 days", "shipped in the last 7 days")];
    parts.push(summary.oldOrNoData ? summary.oldOrNoData + " of " + counted(summary.projects, "project") + " have old or no data, not counted" : "all data current");
    return parts.join(" \u00b7 ");
  }}
  function bar(parent, label, shipped, total) {{
    if (shipped == null || total == null) {{ parent.append(element("span", label + ": " + (total == null ? "progress unknown" : "shipped unknown of " + total), "meta")); return; }}
    if (!total) {{ parent.append(element("span", label + ": no items", "meta")); return; }}
    const text = label + ": " + shipped + " of " + total + " shipped, " + Math.floor(100 * shipped / total) + "%";
    const meter = element("progress"); meter.max = total; meter.value = shipped; meter.setAttribute("aria-label", text);
    parent.append(element("span", text), meter);
  }}
  function cell(row, className) {{ const made = element("div", "", "cell " + className); row.append(made); return made; }}
  function age(project) {{
    if (project.data === "none") return project.state === "missing" ? "No data" : "No data yet: no work graph";
    if (project.data === "unreadable") return "The work graph could not be read";
    if (project.data === "old") return project.ageDays == null ? "Data of unknown age" : "Data from " + counted(project.ageDays, "day") + " ago";
    return "Updated " + relative(project.lastRefreshed);
  }}
  function nameControl(project) {{
    let control;
    if (project.state === "running" && project.url) {{ control = element("a", project.name); control.href = project.url; }}
    else {{
      control = element("button", project.name); control.type = "button";
      control.addEventListener("click", () => open(project));
    }}
    control.dataset.focus = project.id + ":name";
    return control;
  }}
  function figures(row, project) {{
    const progress = cell(row, "progress figure");
    if (project.release) {{
      bar(progress, "Toward " + project.release.label, project.release.shipped, project.release.total);
      bar(progress, "All items", project.shipped, project.total);
    }} else bar(progress, "All items", project.shipped, project.total);
    questionFigure(row, project);
    const work = cell(row, "figure");
    work.append(element("span", known(project.inProgress, "in progress")), element("span", known(project.blocked, "blocked")), element("span", known(project.bugs, project.bugs === 1 ? "open bug" : "open bugs")));
    cell(row, "figure").append(element("span", project.shippedRecently == null ? "shipped in 7 days unknown" : project.shippedRecently + " shipped in 7 days"));
  }}
  function questionFigure(row, project) {{
    const questions = cell(row, "figure");
    const open = project.openQuestions > 0;
    const count = element(project.questionUrl ? "a" : "span", project.openQuestions == null ? "questions unknown" : counted(project.openQuestions, "question"), "questions" + (open ? " open" : ""));
    if (project.questionUrl) {{ count.href = project.questionUrl; count.dataset.focus = project.id + ":questions"; count.setAttribute("aria-label", counted(project.openQuestions, "open question") + " in " + project.name); }}
    questions.append(count);
  }}
  function field(list, name, value) {{
    list.append(element("dt", name), element("dd", value || "(not provided)"));
  }}
  function answerControl(project, question, key) {{
    const target = question.url || (project.state === "running" && project.url ? project.url : null);
    const label = "Answer in " + project.name;
    let control;
    if (target) {{ control = element("a", label); control.href = target; }}
    else {{ control = element("button", label); control.type = "button"; control.addEventListener("click", () => open(project, question)); }}
    control.dataset.focus = key + ":answer";
    return control;
  }}
  function drawQuestions() {{
    questionGroups.replaceChildren();
    rows.filter(project => !project.hidden).forEach(project => {{
      const questions = project.questions || [];
      if (!questions.length && !project.questionError) return;
      const group = element("li", "", "question-group");
      group.append(element("h2", project.name + " · " + counted(questions.length, "question")));
      if (project.questionError) group.append(element("p", project.questionError, "error"));
      const repeats = new Map();
      questions.forEach(question => {{
        const base = project.id + ":" + question.id + ":" + (question.folder || "");
        const nth = (repeats.get(base) || 0) + 1;
        repeats.set(base, nth);
        const key = base + ":" + nth;
        const details = element("details", "", "question");
        // A redraw never closes a question someone is reading.
        details.open = unfolded.has(key);
        details.addEventListener("toggle", () => details.open ? unfolded.add(key) : unfolded.delete(key));
        const summary = element("summary");
        summary.dataset.focus = key;
        summary.append(element("span", question.prompt || question.id, "question-prompt"));
        if (question.reason) summary.append(element("span", question.reason, "meta"));
        details.append(summary);
        const values = element("dl");
        field(values, "Story", question.storyStatus === "not checked" ? question.storyId + " (story not checked)" : question.storyId);
        const options = element("dd");
        const optionList = element("ul");
        (question.options || []).forEach(option => optionList.append(element("li", (option.label || option.id || "Option") + ": " + (option.tradeoff || "(tradeoff not provided)"))));
        options.append(optionList); values.append(element("dt", "Options"), options);
        const recommendation = question.recommendation || {{}};
        const pick = (question.options || []).find(option => option.id === recommendation.optionId);
        field(values, "Recommended", ((pick && pick.label) || recommendation.optionId || "(not provided)") + (recommendation.rationale ? ": " + recommendation.rationale : ""));
        field(values, "If you don't answer", question.default);
        field(values, "Asked", question.openedAt ? relative(question.openedAt).replace("refreshed ", "") : "time not recorded");
        details.append(values, answerControl(project, question, key)); group.append(details);
      }});
      questionGroups.append(group);
    }});
  }}
  function hideControl(project) {{
    const label = project.hidden ? "Show" : "Hide";
    const control = element("button", label); control.type = "button";
    control.setAttribute("aria-label", label + " " + project.name);
    control.dataset.focus = project.id + ":" + label;
    control.addEventListener("click", () => setHidden(project, !project.hidden));
    return control;
  }}
  function drawHidden(projects) {{
    const fold = document.getElementById("hidden");
    fold.hidden = !projects.length;
    const questions = projects.reduce((sum, project) => sum + (project.openQuestions || 0), 0);
    const unknown = projects.some(project => project.openQuestions == null || project.questionError);
    const summary = element("summary", counted(projects.length, "hidden project") + " \u00b7 " + (!unknown ? counted(questions, "open question") : questions ? "at least " + counted(questions, "open question") : "questions unknown"));
    summary.dataset.focus = "hidden";
    const kept = element("ul", "", "rows");
    projects.forEach(project => {{
      const row = element("li", "", "line");
      row.append(nameControl(project), element("span", (opening.has(project.id) ? "starting" : project.state) + " \u00b7 " + (project.openQuestions == null ? "questions unknown" : counted(project.openQuestions, "question")), "meta"), hideControl(project));
      if (project.questionError) row.append(element("span", project.questionError, "error"));
      kept.append(row);
    }});
    fold.replaceChildren(summary, kept);
  }}
  function draw() {{
    // Redraw only what changed, so a poll never replaces a link mid-click.
    const next = JSON.stringify([rows, totals, watchCommand, [...opening], rows.map(row => relative(row.lastRefreshed))]);
    if (next === drawn) return;
    drawn = next;
    const focused = document.activeElement && document.activeElement.dataset.focus;
    document.getElementById("summary").textContent = headline(totals);
    drawQuestions();
    list.replaceChildren();
    const shown = rows.filter(row => !row.hidden);
    drawHidden(rows.filter(row => row.hidden));
    const off = shown.filter(row => !row.watch).length;
    const help = document.getElementById("watch");
    help.replaceChildren();
    if (off && watchCommand) help.append("Automatic refresh is off for " + counted(off, "project") + ". To turn it on for one:", element("code", watchCommand));
    if (!rows.length) {{ list.append(element("li", "No projects yet. Run " + addCommand, "empty")); return; }}
    if (!shown.length) list.append(element("li", "Every project is hidden.", "empty"));
    const families = shown.some(project => project.family);
    let heading = null, place = list;
    shown.forEach(project => {{
      if (families && project.family !== heading) {{
        heading = project.family;
        const family = element("li", "", "family");
        place = element("ul", "", "rows");
        family.append(element("h2", heading ? heading + " family" : "Other projects"), place);
        list.append(family);
      }}
      const current = project.data === "fresh";
      const row = element("li", "", "project" + (current ? "" : " old"));
      const name = cell(row, "");
      const line = element("div", "", "line");
      line.append(element("span", opening.has(project.id) ? "starting" : project.state, "meta state-" + project.state), hideControl(project));
      name.append(nameControl(project), line);
      // No graph means no figures at all, rather than a row of zeros.
      if (project.data === "fresh" || project.data === "old") figures(row, project);
      else {{ cell(row, "progress"); questionFigure(row, project); cell(row, ""); cell(row, ""); }}
      const when = cell(row, "");
      when.append(element("span", age(project), "age"));
      if (!project.watch) when.append(element("span", "Automatic refresh off", "meta"));
      const folder = element("div", (project.engineVersion ? "Engine " + project.engineVersion : "Engine version unknown") + " \u00b7 ", "secondary");
      const path = element("span");
      // Break a long path after a slash, not inside a name.
      for (const part of project.root.split(/(?<=[/])/)) path.append(part, element("wbr"));
      folder.append(path);
      row.append(folder);
      const detail = (project.refreshError && "Refresh failed: " + project.refreshError) || project.detail;
      if (detail) row.append(element("div", detail, "error"));
      place.append(row);
    }});
    if (focused) focusOn(focused);
  }}
  function focusOn(key) {{
    const next = document.querySelector('[data-focus="' + CSS.escape(key) + '"]'); if (next) next.focus();
  }}
  async function setHidden(project, hidden) {{
    const notice = document.getElementById("notice");
    notice.textContent = "";
    let problem = "";
    try {{
      const response = await fetch("/api/projects/" + encodeURIComponent(project.id) + (hidden ? "/hide" : "/show"), {{method:"POST",headers:{{"X-Vizzer-CSRF":csrf}}}});
      if (!response.ok) problem = (await response.json()).error;
    }} catch (_) {{ problem = "The change could not be saved: the hub does not answer."; }}
    if (problem) {{ notice.textContent = problem; return; }}
    answered = ++asked; // whatever was asked before the change is out of date now
    await refresh();
    // Redrawing removed the button that was used; focus someone moved meanwhile stays put.
    if (!document.activeElement || document.activeElement === document.body) focusOn(hidden ? "hidden" : project.id + ":Hide");
  }}
  async function open(project, question) {{
    if (question) openingQuestion.set(project.id, question.id);
    opening.add(project.id); draw();
    try {{ await fetch("/api/projects/" + encodeURIComponent(project.id) + "/open", {{method:"POST",headers:{{"X-Vizzer-CSRF":csrf}}}}); }}
    finally {{ await refresh(); }}
  }}
  async function refresh() {{
    if (document.hidden) return;
    const turn = ++asked;
    try {{ const response = await fetch("/api/projects", {{cache:"no-store"}}); if (response.ok) {{ const payload = await response.json(); if (turn < answered) return; /* an older answer, arrived late */ answered = turn; rows = payload.projects || []; totals = payload.summary || null; addCommand = payload.addCommand || ""; watchCommand = payload.watchCommand || ""; for (const project of rows) {{ if (opening.has(project.id) && project.state === "running" && project.url) {{ const questionId = openingQuestion.get(project.id); const question = (project.questions || []).find(value => value.id === questionId); location.assign((question && question.url) || project.url); return; }} if (project.state === "failed" || project.state === "missing") {{ opening.delete(project.id); openingQuestion.delete(project.id); }} }} draw(); }} }} catch (_) {{}}
  }}
  document.addEventListener("visibilitychange", refresh);
  refresh(); setInterval(refresh, 3000);
}})();
</script></body></html>'''
