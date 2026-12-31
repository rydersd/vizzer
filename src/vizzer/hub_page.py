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
                "--accent:var(--ink);--owner-override:var(--ink);--progress-fill:var(--ink)}")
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
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink)}}main{{max-width:1200px;margin:0 auto;padding:48px 24px}}header{{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}}h1{{font-size:1.1rem;font-weight:600;letter-spacing:.02em;margin:0}}h2{{font-size:1rem;margin:0}}select{{font:inherit;min-height:44px;min-width:44px;background:var(--bg2);color:var(--ink);border:1px solid var(--line);padding:0 8px}}select:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}#typesize{{display:flex}}#typesize button{{min-width:44px;min-height:44px;text-align:center}}#typesize button:nth-child(2){{font-size:1.17em}}#typesize button:nth-child(3){{font-size:1.33em}}#typesize button[aria-pressed="true"]{{font-weight:700;color:var(--ink)}}#summary{{color:var(--mut);margin:0 0 12px}}#question-groups,#projects,.rows{{list-style:none;margin:0;padding:0}}.family{{margin-bottom:28px}}.family>h2{{margin-bottom:8px}}.line{{display:flex;flex-wrap:wrap;align-items:center;gap:0 16px}}.line button,.line a{{min-width:44px}}#hidden summary{{cursor:pointer;min-height:44px;padding:11px 0;color:var(--mut)}}#hidden summary:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}#notice{{margin:0}}#questions{{margin-bottom:28px}}.question-group{{border-top:1px solid var(--line);padding:14px 0}}.question-group>h2{{margin-bottom:8px}}.question{{max-width:56rem;margin:0 0 4px}}.question summary{{cursor:pointer;min-height:44px;padding:9px 0;list-style-position:outside;margin-left:18px}}.question summary:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}.question summary .meta{{display:block}}.question-prompt{{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}}.question[open] .question-prompt{{-webkit-line-clamp:unset;font-weight:600}}.question dl,.question>a,.question>button{{margin-left:18px}}.question dl{{margin-top:0;margin-bottom:4px}}.question dt{{font-weight:600;margin-top:8px}}.question dd{{margin-left:0}}.question ul{{margin:4px 0;padding-left:22px}}.project{{display:grid;grid-template-columns:13rem 15rem minmax(0,1fr);gap:8px 28px;align-items:start;border-top:1px solid var(--line);padding:18px 0 10px}}.project>*{{min-width:0;overflow-wrap:anywhere}}a,button{{color:var(--active);font:inherit;text-align:left}}button{{appearance:none;background:none;border:0;padding:11px 0;min-height:44px;min-width:44px;cursor:pointer;text-decoration:underline}}a{{display:inline-block;padding:11px 0;min-height:44px;min-width:44px}}button:focus-visible,a:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}.cell{{display:flex;flex-direction:column;align-items:flex-start}}.meta{{color:var(--mut);font-size:.84rem}}progress{{appearance:none;width:100%;height:8px;margin:4px 0;border:1px solid var(--line);--track:color-mix(in srgb,var(--ink) 8%,var(--bg));background:var(--track)}}progress::-webkit-progress-bar{{background:var(--track)}}progress::-webkit-progress-value{{background:var(--progress-fill)}}progress::-moz-progress-bar{{background:var(--progress-fill)}}.old .figure,.old .figure strong{{color:var(--mut)}}.old progress::-webkit-progress-value{{background:var(--mut)}}.old progress::-moz-progress-bar{{background:var(--mut)}}.age{{font-size:.9rem}}.old .age{{color:var(--accent)}}.state-running{{color:var(--ready)}}.state-failed,.state-missing{{color:var(--buggap)}}.error{{grid-column:1/-1;font-size:.84rem}}#watch{{color:var(--mut);font-size:.84rem;border-top:1px solid var(--line);margin:0;padding-top:14px;overflow-wrap:anywhere}}#watch:empty{{display:none}}#watch code{{display:block;margin-top:4px}}.error{{color:var(--buggap)}}.empty{{color:var(--mut);padding:20px 0}}code{{font:inherit;color:var(--ink);user-select:all}}
.project h2,.project h3{{margin:0;font-size:1.15rem}}.about>h2,.about>h3{{margin-top:-8px}}.project h2 a,.project h2 button,.project h3 a,.project h3 button{{color:var(--ink);font-weight:600}}.project .todos>h3{{font-size:.84rem;font-weight:600;color:var(--mut)}}.figures{{display:grid;grid-template-columns:1fr 1fr;gap:0 16px;align-items:baseline}}.figures .wide{{grid-column:1/-1}}.figures strong{{font-size:1.3rem;color:var(--ink);margin-right:4px;font-variant-numeric:tabular-nums}}.figures .open a{{padding:0 8px 0 0;min-height:44px;line-height:44px}}.figures .open strong{{font-size:1.9rem;color:var(--owner-override)}}.figures .bugs strong{{color:var(--buggap)}}.todos{{gap:0}}.todos a,.todos button{{display:block;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--ink)}}.todos button.more{{color:var(--mut)}}.project nav{{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:0 18px}}.project nav a,.project nav button{{color:var(--ink);font-size:.92rem}}.project nav :first-child{{font-weight:700}}#questions,#hidden{{border-top:1px solid var(--line)}}#questions>summary{{cursor:pointer;min-height:44px;padding:11px 0}}#questions>summary:focus-visible{{outline:2px solid var(--accent);outline-offset:3px}}
@media(max-width:760px){{main{{padding:28px 18px}}.project{{grid-template-columns:minmax(0,1fr)}}}}
</style></head><body><main><header><h1>Vizzer hub</h1><select id="themechoice" aria-label="Theme" title="Theme">{options}</select><div id="typesize" role="group" aria-label="Text size"></div></header><p id="summary"></p><p id="notice" class="error" role="status"></p><ul id="projects"></ul><details id="questions" hidden><summary id="question-summary"></summary><ul id="question-groups"></ul></details><details id="hidden" hidden></details><p id="watch"></p></main>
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
  const questionFold = document.getElementById("questions");
  const questionGroups = document.getElementById("question-groups");
  let rows = [];
  let totals = null;
  let addCommand = "";
  let watchCommand = "";
  let opening = new Set();
  let openingAt = new Map(); // project id -> the question or view to go to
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
  function bar(parent, label, shipped, total, only) {{
    if (shipped == null || total == null) {{ parent.append(element("span", label + ": " + (total == null ? "progress unknown" : "shipped unknown of " + total), "meta")); return; }}
    if (!total) {{ parent.append(element("span", label + ": no items", "meta")); return; }}
    const text = label + ": " + shipped + " of " + total + " shipped, " + Math.floor(100 * shipped / total) + "%";
    const meter = element("progress"); meter.max = total; meter.value = shipped; meter.setAttribute("aria-label", text);
    parent.append(element("span", only ? text.slice(label.length + 2) : text), meter);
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
    control.title = project.root;
    control.dataset.focus = project.id + ":name";
    return control;
  }}
  function figures(row, project) {{
    const place = cell(row, "figures figure");
    const add = (value, words, className) => {{
      const line = element("span", "", "meta" + (className ? " " + className : ""));
      if (value == null) line.append(words + ": unknown");
      else line.append(element("strong", String(value)), " " + words);
      place.append(line);
    }};
    add(project.openQuestions, project.openQuestions === 1 ? "needs your answer" : "need your answer", project.openQuestions ? "wide open" : "wide");
    if (project.openQuestions && project.questionUrl) {{
      const count = place.querySelector(".open strong"), link = element("a");
      link.href = project.questionUrl;
      link.dataset.focus = project.id + ":questions";
      link.setAttribute("aria-label", counted(project.openQuestions, "open question") + " in " + project.name);
      count.replaceWith(link);
      link.append(count);
    }}
    // No graph means no figures at all, rather than a column of zeros.
    if (project.data !== "fresh" && project.data !== "old") return;
    add(project.inProgress, "in progress");
    add(project.bugs, project.bugs === 1 ? "bug" : "bugs", project.bugs ? "bugs" : "");
    add(project.blocked, "blocked", "wide");
    add(project.shippedRecently, "shipped in 7 days", "wide");
  }}
  // A link while the project runs; otherwise a button that starts it and then goes there.
  function goControl(project, label, url, at, key) {{
    let control;
    if (project.state === "running" && project.url) {{ control = element("a", label); control.href = url || project.url; }}
    else {{ control = element("button", label); control.type = "button"; control.addEventListener("click", () => open(project, at)); }}
    control.dataset.focus = project.id + ":" + key;
    return control;
  }}
  function todoList(row, project) {{
    const place = cell(row, "todos");
    place.append(element("h3", "Your to-dos"));
    const todos = project.todos || [];
    todos.forEach(todo => {{
      const text = todo.prompt || todo.id;
      const control = goControl(project, text, todo.url, {{question: todo}}, "todo:" + todo.id + ":" + todo.storyId);
      control.title = text;
      place.append(control);
      const why = todo.reason || (project.state === "running" && !todo.url ? "Opens the map: this project's pages cannot open one story yet" : "");
      if (why) place.append(element("span", why, "meta"));
    }});
    if (project.moreQuestions) {{
      const more = element("button", "and " + project.moreQuestions + " more", "more"); more.type = "button";
      more.setAttribute("aria-label", project.moreQuestions + " more questions in " + project.name);
      more.dataset.focus = project.id + ":more";
      more.addEventListener("click", () => {{
        questionFold.open = true;
        const group = [...questionGroups.children].find(item => item.dataset.project === project.id);
        if (group) {{ group.scrollIntoView(); group.querySelector("summary").focus({{preventScroll: true}}); }}
      }});
      place.append(more);
    }}
    if (project.questionError) place.append(element("span", project.questionError, "error"));
    else if (!todos.length) place.append(element("span", project.openQuestions == null ? "Questions could not be read" : "Nothing waiting for you", "meta"));
  }}
  function viewLinks(row, project) {{
    if (!(project.views || []).length) return;
    const nav = element("nav"); nav.setAttribute("aria-label", "Views of " + project.name);
    project.views.forEach(view => nav.append(goControl(project, view.label, view.url, {{view: view.id}}, "view:" + view.id)));
    row.append(nav);
  }}
  function field(list, name, value) {{
    list.append(element("dt", name), element("dd", value || "(not provided)"));
  }}
  function answerControl(project, question, key) {{
    const target = question.url || (project.state === "running" && project.url ? project.url : null);
    const label = "Answer in " + project.name;
    let control;
    if (target) {{ control = element("a", label); control.href = target; }}
    else {{ control = element("button", label); control.type = "button"; control.addEventListener("click", () => open(project, {{question}})); }}
    control.dataset.focus = key + ":answer";
    return control;
  }}
  function drawQuestions() {{
    questionGroups.replaceChildren();
    rows.filter(project => !project.hidden).forEach(project => {{
      const questions = project.questions || [];
      if (!questions.length && !project.questionError) return;
      const group = element("li", "", "question-group");
      group.dataset.project = project.id;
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
    const count = shown.reduce((sum, project) => sum + (project.questions || []).length, 0);
    const unread = shown.some(project => project.questionError || project.openQuestions == null && project.data !== "none");
    questionFold.hidden = !count && !unread;
    document.getElementById("question-summary").textContent = unread ? (count ? "At least " + counted(count, "open question") : "Open questions could not be read")
      : count === 1 ? "1 open question" : "All " + count + " open questions";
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
      const about = cell(row, "about figure");
      const title = element(families ? "h3" : "h2");
      title.append(nameControl(project));
      about.append(title);
      if (project.data === "fresh" || project.data === "old") {{
        if (project.release) bar(about, "Toward " + project.release.label, project.release.shipped, project.release.total);
        bar(about, "All items", project.shipped, project.total, !project.release);
      }}
      about.append(element("span", age(project), "meta age"));
      if (!project.watch) about.append(element("span", "Automatic refresh off", "meta"));
      const engine = project.engineVersion || "version unknown";
      about.append(element("span", engine.startsWith("shared ") ? "Shared engine " + engine.slice(7) : "Own copy of the engine, " + engine, "meta"));
      const line = element("div", "", "line");
      line.append(element("span", opening.has(project.id) ? "starting" : project.state, "meta state-" + project.state), hideControl(project));
      about.append(line);
      figures(row, project);
      todoList(row, project);
      viewLinks(row, project);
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
  async function open(project, at) {{
    if (at) openingAt.set(project.id, at); else openingAt.delete(project.id);
    opening.add(project.id); draw();
    try {{ await fetch("/api/projects/" + encodeURIComponent(project.id) + "/open", {{method:"POST",headers:{{"X-Vizzer-CSRF":csrf}}}}); }}
    finally {{ await refresh(); }}
  }}
  function whereTo(project) {{
    const at = openingAt.get(project.id) || {{}};
    const found = at.view ? (project.views || []).find(view => view.id === at.view)
      : (project.questions || []).find(question => at.question && question.id === at.question.id && question.storyId === at.question.storyId);
    return (found && found.url) || project.url;
  }}
  async function refresh() {{
    if (document.hidden) return;
    const turn = ++asked;
    try {{ const response = await fetch("/api/projects", {{cache:"no-store"}}); if (response.ok) {{ const payload = await response.json(); if (turn < answered) return; /* an older answer, arrived late */ answered = turn; rows = payload.projects || []; totals = payload.summary || null; addCommand = payload.addCommand || ""; watchCommand = payload.watchCommand || ""; for (const project of rows) {{ if (opening.has(project.id) && project.state === "running" && project.url) {{ location.assign(whereTo(project)); return; }} if (project.state === "failed" || project.state === "missing") {{ opening.delete(project.id); openingAt.delete(project.id); }} }} draw(); }} }} catch (_) {{}}
  }}
  document.addEventListener("visibilitychange", refresh);
  refresh(); setInterval(refresh, 3000);
}})();
</script></body></html>'''
