// The hub page. Data arrives through /api/projects and reaches the page as text only.
(() => {
  const byId = id => document.getElementById(id);
  const themeChoice = byId("themechoice");
  let themeAction = () => {};
  window.VizzerReact = {renderRegion(name, model, actions) {
    if (name === "sidebartype") {
      const group = byId("typesize"), at = [...group.children].indexOf(document.activeElement);
      group.replaceChildren(...model.sizes.map(size => {
        const button = document.createElement("button"); button.type = "button"; button.textContent = "A";
        button.setAttribute("aria-label", size + " pixel text");
        button.setAttribute("aria-pressed", String(size === model.size));
        button.addEventListener("click", () => { actions.size(size); layout(); });
        return button;
      }));
      group.children[at]?.focus();
      return;
    }
    if (name === "scheme") {
      for (const button of byId("schemechoice").children) {
        button.setAttribute("aria-disabled", String(Boolean(model.fixed)));
        button.title = model.fixed ? model.theme + " has one version only" : button.getAttribute("aria-label");
        button.setAttribute("aria-pressed", String(!model.fixed && model.scheme === button.dataset.scheme));
        button.onclick = () => { if (!model.fixed) actions.scheme(button.dataset.scheme); };
      }
      return;
    }
    if (name !== "themes") return;
    themeAction = actions.theme;
    themeChoice.replaceChildren(...model.options.map(item => {
      const parent = document.createElement(item.options ? "optgroup" : "option");
      if (item.options) {
        parent.label = item.label;
        parent.append(...item.options.map(option => {
          const child = document.createElement("option"); child.value = option.value; child.textContent = option.label; return child;
        }));
      } else { parent.value = item.value; parent.textContent = item.label; }
      return parent;
    }));
    themeChoice.value = model.theme;
  }};
  themeChoice.addEventListener("change", () => { themeAction(themeChoice.value); layout(); });
/*APPEARANCE*/
  const csrf = "__CSRF__";
  const list = byId("projects"), side = byId("side"), notice = byId("notice"), live = byId("live");
  const questionFold = byId("questions"), questionGroups = byId("question-groups");
  const hiddenFold = byId("hidden"), watchFold = byId("watch");
  const SORTS = [["suggested", "Suggested order"], ["mine", "My order"], ["unblocks", "Unblocks the most"], ["name", "Name"]];

  let rows = [], totals = null, computers = [], addCommand = "", watchCommand = "";
  let selected = null; // the project whose details are open
  let asked = 0, answered = 0; // an answer older than the last one used is dropped
  const saves = new Map(); // "order" or a project id -> its moves still being saved
  let held = false, waiting = false; // a press or a drag puts redrawing and new data off
  let menu = 0; // the timer of an open menu
  const quiet = []; // what waits until nothing is pressed
  const opening = new Set(), openingAt = new Map(); // project id -> the question, step or view to go to
  const unfolded = new Set(); // questions someone is reading
  const drawnAs = new Map(); // part of the page -> what it was last drawn from
  const cards = new Map(); // project id -> {from, node}
  const sorts = new Map();

  const element = (tag, text, className) => {
    const made = document.createElement(tag);
    if (className) made.className = className;
    if (text) made.textContent = text;
    return made;
  };
  const counted = (count, noun) => count + " " + noun + (count === 1 ? "" : "s");
  const shownRows = () => rows.filter(project => !project.hidden);
  const rowOf = id => rows.find(project => project.id === id);
  // True once for every new value: a poll redraws only what changed.
  const changed = (part, value) => {
    const text = JSON.stringify(value);
    if (drawnAs.get(part) === text) return false;
    drawnAs.set(part, text);
    return true;
  };
  function button(label, key, action, spoken) {
    const made = element("button", label); made.type = "button";
    if (key) made.dataset.focus = key;
    if (spoken) { made.setAttribute("aria-label", spoken); made.title = spoken; }
    made.addEventListener("click", action);
    return made;
  }
  function relative(value) {
    if (!value) return "not refreshed";
    const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
    if (seconds < 60) return "just now";
    if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
    return Math.floor(seconds / 86400) + "d ago";
  }
  function headline(summary) {
    if (!summary || !summary.projects) return "";
    const off = summary.offProjects || 0, current = summary.projects - summary.oldOrNoData - off;
    const total = (figure, one, many, eligible = current) => {
      if (figure.value == null) return many + " unknown";
      const partial = figure.projects < eligible ? " (" + figure.projects + " of " + eligible + " projects)" : "";
      return figure.value + " " + (figure.value === 1 ? one : many) + partial;
    };
    return [total(summary.openQuestions, "open question", "open questions", summary.projects - off),
      total(summary.inProgress, "in progress", "in progress"),
      total(summary.shippedRecently, "shipped in the last 7 days", "shipped in the last 7 days"),
      summary.oldOrNoData ? summary.oldOrNoData + " of " + counted(summary.projects - off, "project") + " have old or no data, not counted" : off ? "" : "all data current",
      off ? off + " of " + counted(summary.projects, "project") + " are on computers that are off, not counted" : "",
    ].filter(Boolean).join(" \u00b7 ");
  }
  function age(project) {
    if (project.data === "none") return project.state === "missing" ? "No data" : "No data yet: no work graph";
    if (project.data === "unreadable") return "The work graph could not be read";
    if (project.data === "old") return project.ageDays == null ? "Data of unknown age" : "Data from " + counted(project.ageDays, "day") + " ago";
    return "Updated " + relative(project.lastRefreshed);
  }
  const hasData = project => project.data === "fresh" || project.data === "old";
  const stateOf = project => project.off ? "off" : opening.has(project.id) ? "starting" : project.state;
  const openOn = project => "open it on " + project.computer;
  const offSince = project => project.computer + " is off, as of " + (project.asOf || "unknown time");

  // How much of a plan has shipped: a bar and the words, or why there is none.
  function bar(parent, label, shipped, total, only) {
    const words = text => parent.append(element("span", text, "meta"));
    if (shipped == null || total == null) return words(label + ": " + (total == null ? "progress unknown" : "shipped unknown of " + total));
    if (!total) return words(only ? "No items yet" : label + ": no items");
    const share = shipped + " of " + total + " shipped", percent = Math.floor(100 * shipped / total) + "%";
    const meter = element("progress"); meter.max = total; meter.value = shipped;
    meter.setAttribute("aria-label", label + ": " + share + ", " + percent);
    if (only) { words(share); words(percent); } // on a card, what does not fit drops out whole
    else words(label + ": " + share + ", " + percent);
    parent.append(meter);
  }
  // A link while the project runs; otherwise a button that starts it and then goes there.
  function goControl(project, label, url, at, key) {
    if (project.remote) return element("span", label);
    let control;
    if (project.state === "running" && project.url) { control = element("a", label); control.href = url || project.url; }
    else { control = element("button", label); control.type = "button"; control.addEventListener("click", () => open(project, at)); }
    control.dataset.focus = project.id + ":" + key;
    return control;
  }
  function figureLine(value, words, className) {
    const line = element("span", "", className);
    if (value == null) line.append(words + ": unknown");
    else line.append(element("strong", String(value)), " " + words);
    return line;
  }
  function questionFigure(project, key = "questions") {
    const control = goControl(project, "", project.questionUrl, {question: (project.todos || project.questions || [])[0]}, key);
    control.className = "you";
    control.setAttribute("aria-label", counted(project.openQuestions, "open question") + " in " + project.name);
    control.append(element("strong", String(project.openQuestions)), element("span", "for you"));
    return control;
  }
  function testingControl(project, label, key, address) {
    const url = !project.remote && (address || (project.state === "running" && project.testing.url) || project.testing.page);
    const control = element(url ? "a" : "span", label);
    if (url) {
      control.href = url;
      control.dataset.focus = project.id + ":" + key;
    }
    return control;
  }
  function testingFigure(project) {
    const control = testingControl(project, "", "testing");
    control.className = "to-test";
    control.append(element("strong", String(project.testing.ready)), " ", element("span", "to test"));
    control.setAttribute("aria-label", project.testing.ready + " to test in " + project.name);
    return control;
  }

  // Cards
  function card(project) {
    const node = element("li", "", "project" + (project.data === "fresh" ? "" : " old") + (selected === project.id ? " selected" : "") + (project.computer ? " located" : "") + (project.off ? " off" : ""));
    node.dataset.id = project.id;
    const head = element("div", "", "card-head"), title = element("h2");
    const name = button(project.name, project.id + ":card", () => {});
    name.title = project.remote ? openOn(project) : project.root;
    name.setAttribute("aria-expanded", String(selected === project.id));
    title.append(name);
    head.append(title);
    const more = button("\u2026", project.id + ":menu", () => openMenu(project.id, more), "Actions for " + project.name);
    more.className = "card-more";
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", String(menuOf === project.id));
    const state = stateOf(project), aside = [state === "stopped" ? state : "", project.family ? project.family + " family" : ""].filter(Boolean);
    if (aside.length) head.append(element("span", aside.join(" \u00b7 "), "card-family meta"));
    node.append(head, more);
    if (project.computer) {
      const where = element("span", project.remote ? openOn(project) : project.computer, "card-computer meta");
      node.append(where);
    }
    if (project.off) node.append(element("span", offSince(project), "computer-off meta"));
    const bad = state === "failed" || state === "missing" || Boolean(project.refreshError);
    const status = [state === "running" || state === "stopped" || state === "off" ? "" : state, project.refreshError ? "refresh failed" : "", project.data === "fresh" ? "" : age(project)].filter(Boolean);
    if (status.length) node.append(element("span", status.join(" \u00b7 "), "card-status meta" + (bad ? " bad" : "")));
    if (hasData(project)) {
      const progress = element("div", "", "card-progress");
      bar(progress, "All items", project.shipped, project.total, true);
      node.append(progress);
    }
    const figures = element("div", "", "figures");
    if (project.openQuestions) figures.append(questionFigure(project));
    if (project.testing?.ready && !project.testing.error) figures.append(testingFigure(project));
    if (project.failingChecks) figures.append(figureLine(project.failingChecks, "checks failing", "bugs"));
    if (hasData(project)) {
      if (project.bugs) figures.append(figureLine(project.bugs, project.bugs === 1 ? "bug" : "bugs", "bugs"));
      if (project.inProgress) figures.append(figureLine(project.inProgress, "in progress"));
      if (project.blocked) figures.append(figureLine(project.blocked, "blocked", "extra"));
      if (project.shippedRecently) figures.append(figureLine(project.shippedRecently, "shipped in 7 days", "extra"));
    }
    node.append(figures);
    const steps = stepsOf(project);
    if (steps.length) {
      const next = element("ol", "", "card-next");
      next.setAttribute("aria-label", "Next steps in " + project.name);
      steps.forEach(step => { const line = element("li"); line.append(element("span", step.title)); next.append(line); });
      node.append(next);
    }
    node.addEventListener("click", event => {
      if (!event.target.closest(".you,a.to-test,.card-more")) choose(project.id);
    });
    draggable(node, {kind: "project", id: project.id});
    return node;
  }
  // What can be done with a project from its card. A new action is one more line here.
  const cardActions = project => [["Hide", () => setHidden(project, true)]];
  const cardMenu = byId("card-menu");
  let menuOf = null; // the project whose menu is open
  const menuButton = () => menuOf && document.querySelector('[data-focus="' + CSS.escape(menuOf + ":menu") + '"]');
  function openMenu(id, from) {
    if (menuOf === id) return closeMenu();
    const project = rowOf(id);
    if (!project) return;
    closeMenu();
    cardMenu.setAttribute("aria-label", "Actions for " + project.name);
    cardMenu.replaceChildren(...cardActions(project).map(([label, act]) => {
      const item = button(label, "", () => { closeMenu(); act(); });
      item.setAttribute("role", "menuitem");
      return item;
    }));
    menuOf = id;
    from.setAttribute("aria-expanded", "true");
    cardMenu.showPopover();
    cardMenu.firstElementChild.focus();
  }
  function closeMenu(back) {
    const from = menuButton();
    menuOf = null;
    from?.setAttribute("aria-expanded", "false");
    if (cardMenu.matches(":popover-open")) cardMenu.hidePopover();
    if (back) from?.focus();
  }
  // A press elsewhere closes it too; on its own button that press must not open it again.
  cardMenu.addEventListener("toggle", event => { if (event.newState === "closed" && menuOf) closeMenu(); });
  cardMenu.addEventListener("keydown", event => {
    const items = [...cardMenu.children], at = items.indexOf(document.activeElement);
    const to = {ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1}[event.key];
    if (to !== undefined) { event.preventDefault(); items[(to + items.length) % items.length].focus(); }
    else if (event.key === "Escape") { event.preventDefault(); closeMenu(true); }
    else if (event.key === "Tab") closeMenu(true);
  });
  function choose(id) {
    const before = selected;
    selected = selected === id ? null : id;
    draw();
    // Beside the cards focus stays where it was; over them it goes along and comes back.
    if (!selected) focusOn(before + ":card");
    else if (window.matchMedia?.("(max-width:700px)").matches) focusOn(id + ":close");
    else focusOn(id + ":card");
  }
  function drawCards(shown) {
    const nodes = shown.map(project => {
      const from = JSON.stringify([project, selected === project.id, sortOf(project.id), opening.has(project.id), age(project)]);
      const kept = cards.get(project.id);
      if (kept?.from === from) return kept.node;
      const node = card(project);
      cards.set(project.id, {from, node});
      return node;
    });
    if (!shown.length) nodes.push(element("li", rows.length ? "Every project is hidden." : "No projects yet. Run " + addCommand, "empty"));
    const now = [...list.children];
    if (now.length !== nodes.length || nodes.some((node, i) => node !== now[i])) list.replaceChildren(...nodes);
  }
  // The less room a card has, the less it says: what it shows, and from which width and height in rem.
  const DETAIL = [["all", 17, 11.5], ["some", 13, 8], ["few", 10, 5.5], ["least", 9, 3.5]];
  // The most detail for which every card fits the window, and the columns nearest to a card's best shape.
  function gridFor(count, width, height) {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize), gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    for (const [detail, leastWidth, leastHeight] of DETAIL) {
      let best = null, bestScore = Infinity, most = 1;
      for (let columns = 1; columns <= Math.min(8, count); columns++) {
        const down = Math.ceil(count / columns);
        const wide = (width - gap * (columns - 1)) / columns, high = (height - gap * (down - 1)) / down;
        if (wide < leastWidth * rem) break;
        most = columns;
        const score = Math.abs(Math.log(wide / high / 1.25)) + (columns * down - count) * .02;
        if (high >= leastHeight * rem && score < bestScore) { bestScore = score; best = columns; }
      }
      // With more projects than can stay readable the grid scrolls inside itself.
      if (best || detail === "least") return [detail, best || most];
    }
  }
  // Columns and detail for the room there is, then only figures and next steps that fit whole.
  function layout() {
    const count = shownRows().length, width = list.clientWidth, height = list.clientHeight;
    // On a phone the details cover the page, so what is under them cannot be reached.
    const phone = window.innerWidth <= 700, covered = phone && Boolean(selected);
    list.inert = byId("foot").inert = covered;
    for (const part of byId("top").children) part.inert = covered && !(part === questionFold && questionFold.open);
    if (!count || !width) return;
    const [detail, best] = phone ? ["phone", 1] : gridFor(count, width, height), columns = String(best);
    if (list.dataset.cols !== columns) list.dataset.cols = columns;
    if (list.dataset.detail !== detail) list.dataset.detail = detail;
    for (const node of list.querySelectorAll("[data-tight]")) node.removeAttribute("data-tight");
    // Read every position first, then write: one layout pass however many cards there are.
    const fits = [...list.querySelectorAll(".project")].map(node => {
      const end = node.getBoundingClientRect().bottom + (phone ? 1 : -4);
      const steps = node.querySelector(".card-next")?.getBoundingClientRect().bottom + .5;
      return [node, [...node.querySelectorAll(".figures>*,.card-next li")].map(part => {
        const box = part.getBoundingClientRect(), step = part.localName === "li";
        return [part, box.bottom <= (step ? steps : end), step && box.height > 0];
      })];
    });
    for (const [node, parts] of fits) {
      // A question for the owner is always in view: on a tiny card the progress makes room.
      const you = parts.find(([part]) => part.classList.contains("you"));
      if (you && !you[1]) { node.setAttribute("data-tight", ""); you[1] = true; }
      for (const [part, whole] of parts) whole ? part.removeAttribute("data-cut") : part.setAttribute("data-cut", "");
      node.querySelector(".card-next")?.classList.toggle("none", !parts.some(([, whole, step]) => whole && step));
    }
  }

  // Next steps
  // The order the owner chose to see; without a choice their own order, once there is one.
  function sortOf(id) {
    if (!sorts.has(id)) {
      let kept = null;
      try { kept = localStorage.getItem("vizzer-hub-sort:" + id); } catch (_) { /* storage refused */ }
      sorts.set(id, SORTS.some(([value]) => value === kept) ? kept : "");
    }
    return sorts.get(id) || (rowOf(id)?.nextSteps?.lists?.mine?.some(step => step.placed) ? "mine" : "suggested");
  }
  function setSort(id, value) {
    sorts.set(id, value);
    try { localStorage.setItem("vizzer-hub-sort:" + id, value); } catch (_) { /* kept for this visit */ }
  }
  const stepsOf = project => project.nextSteps?.lists?.[sortOf(project.id)] || [];
  function stepList(project) {
    const place = element("div", "", "steps"), head = element("div", "", "row"), state = project.nextSteps || {};
    if (project.remote) {
      place.append(element("h3", "Proposed next steps"));
      if (state.error) place.append(element("p", state.error, "error"));
      const items = element("ol");
      stepsOf(project).forEach(step => items.append(element("li", step.title + " · " + step.reason)));
      place.append(items);
      return place;
    }
    const sort = element("select");
    sort.setAttribute("aria-label", "Sort next steps");
    sort.dataset.focus = project.id + ":sort";
    sort.append(...SORTS.map(([value, label]) => { const option = element("option", label); option.value = value; return option; }));
    sort.value = sortOf(project.id);
    sort.addEventListener("change", () => { setSort(project.id, sort.value); letGo(); draw(); });
    head.append(element("h3", "Proposed next steps"), sort);
    place.append(head);
    if (state.error) place.append(element("p", state.error, "error"));
    const steps = stepsOf(project);
    if (!steps.length) { place.append(element("span", "No stories to propose yet", "meta")); return place; }
    const items = element("ol", "", "side-steps");
    steps.forEach((step, i) => {
      const line = element("li"), text = element("div"), key = "step:" + step.id;
      line.dataset.id = step.id;
      const control = goControl(project, step.title, step.url, {step: step.id}, key);
      if (!control.href) control.className = "step";
      text.append(control, element("span", step.reason, "meta"));
      const moves = element("div", "", "moves");
      moves.append(...[["\u2191", "Move up", i - 1], ["\u2193", "Move down", i + 1], ["\u21c8", "Move to top", 0]].map(([sign, words, to]) =>
        button(sign, project.id + ":" + key + ":" + words, () => moveStep(project.id, step.id, to), words + ": " + step.title)));
      line.append(text, moves);
      draggable(line, {kind: "step", id: step.id, project: project.id});
      items.append(line);
    });
    place.append(items);
    if (state.total > steps.length) place.append(element("span", "and " + (state.total - steps.length) + " more", "meta"));
    return place;
  }

  // Moving. The page shows the result at once; what the hub answers wins.
  function moved(items, id, to) {
    const next = [...items], from = next.findIndex(item => item.id === id);
    const [item] = next.splice(from, 1), at = Math.max(0, Math.min(to, next.length));
    if (from < 0 || at === from) return null;
    next.splice(at, 0, item);
    live.textContent = (item.title || item.name) + " is now number " + (at + 1) + " of " + next.length;
    return {next, at};
  }
  // Moves of one list are saved one after the other. When one fails, those after it were made
  // on an order that does not exist: they are dropped and what is saved comes back.
  function save(key, path, confirmed, body, restore) {
    notice.textContent = "";
    const line = saves.get(key) || {left: 0, last: Promise.resolve(), confirmed, problem: ""};
    saves.set(key, line);
    line.left += 1;
    line.last = line.last.then(async () => {
      if (!line.problem) {
        try {
          const response = await fetch(path, {method: "POST", headers: {"X-Vizzer-CSRF": csrf, "Content-Type": "application/json"}, body: JSON.stringify(body(line.confirmed))});
          const data = await response.json();
          line.confirmed = data.nextSteps || data.projects || line.confirmed;
          if (!response.ok) line.problem = data.error || "The change could not be saved.";
        } catch (_) { line.problem = "The change could not be saved: the hub does not answer."; }
      }
      // The order on the page is not changed under a press; a move made with it is saved next.
      while (held || drag?.active) await new Promise(done => quiet.push(done));
      line.left -= 1;
      if (line.left) return;
      saves.delete(key);
      restore(line.confirmed);
      if (line.problem) notice.textContent = line.problem;
      answered = ++asked; // whatever was asked before the change is out of date now
      draw();
      await refresh();
    });
  }
  function orderRows(ids) {
    const at = new Map(ids.map((id, i) => [id, i]));
    rows = [...rows].sort((a, b) => (at.get(a.id) ?? ids.length) - (at.get(b.id) ?? ids.length));
  }
  function moveProject(id, to) {
    const before = rows.map(project => project.id), result = moved(shownRows(), id, to);
    if (!result) return;
    const after = result.next[result.at - 1]?.id ?? null, order = before.filter(other => other !== id);
    order.splice(after ? order.indexOf(after) + 1 : 0, 0, id);
    orderRows(order);
    draw();
    save("order", "/api/order", before, () => ({project: id, after}), orderRows);
  }
  function moveStep(projectId, id, to) {
    const project = rowOf(projectId), result = project && moved(stepsOf(project), id, to);
    if (!result || project.remote) return;
    const before = project.nextSteps;
    // Only what the move needs gets a fixed place; the rest stays as suggested.
    const order = result.next.slice(0, result.at + 1).map(step => step.id);
    project.nextSteps = {...before, lists: {...before.lists, mine: result.next}};
    setSort(projectId, "mine");
    draw();
    save(projectId, "/api/projects/" + encodeURIComponent(projectId) + "/next-steps", before,
      confirmed => ({revision: confirmed.revision, order}),
      confirmed => { const row = rowOf(projectId); if (row) row.nextSteps = confirmed; });
  }

  // Dragging, with a mouse at once and by touch after a short hold, so a swipe still scrolls.
  let drag = null, skipClick = false;
  function draggable(node, what) {
    node.addEventListener("pointerdown", event => {
      if (event.button || event.target.closest(".moves,.you,a.to-test,.card-more,select")) return;
      drag = {...what, node, x: event.clientX, y: event.clientY, touch: event.pointerType === "touch", active: false, ready: false, over: null};
      if (drag.touch) { const mine = drag; setTimeout(() => { if (drag === mine) { mine.ready = true; startDrag(); } }, 350); }
    });
    node.addEventListener("dragstart", event => event.preventDefault()); // links have a drag of their own
  }
  function startDrag() { drag.active = true; drag.node.classList.add("moving"); }
  function endDrag(drop) {
    const done = drag;
    drag = null;
    if (!done?.active) return;
    done.node.classList.remove("moving");
    done.over?.classList.remove("drop");
    skipClick = true;
    setTimeout(() => { skipClick = false; }, 50);
    if (!drop || !done.over) return;
    const siblings = [...done.over.parentNode.children].map(node => node.dataset.id);
    letGo();
    if (done.kind === "project") moveProject(done.id, siblings.indexOf(done.over.dataset.id));
    else moveStep(done.project, done.id, siblings.indexOf(done.over.dataset.id));
  }
  document.addEventListener("pointermove", event => {
    if (held && !event.buttons && !drag) return release(); // a menu closed without telling
    if (!drag) return;
    const far = Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 8;
    if (!drag.active) {
      if (!far) return;
      if (drag.touch) { drag = null; return; }
      startDrag();
    }
    const over = document.elementFromPoint(event.clientX, event.clientY)?.closest(drag.kind === "project" ? "#projects .project" : ".side-steps li");
    const target = over && over !== drag.node ? over : null;
    if (target === drag.over) return;
    drag.over?.classList.remove("drop");
    target?.classList.add("drop");
    drag.over = target;
  });
  document.addEventListener("touchmove", event => { if (drag?.active) event.preventDefault(); }, {passive: false});
  document.addEventListener("contextmenu", event => { if (drag?.touch) event.preventDefault(); });
  document.addEventListener("click", event => {
    if (skipClick) { skipClick = false; event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);

  // A press is over before anything under it is replaced.
  function letGo() { held = false; clearTimeout(menu); menu = 0; }
  function release() {
    letGo();
    setTimeout(() => {
      if (held) return;
      quiet.splice(0).forEach(done => done());
      if (waiting) { draw(); refresh(); }
    }, 0);
  }
  // An open menu holds the page too. Closing one without a choice is not always reported,
  // so the hold also ends by itself.
  const isMenu = node => Boolean(node?.closest?.("select"));
  function holdMenu() { held = true; clearTimeout(menu); menu = setTimeout(release, 60000); }
  document.addEventListener("pointerdown", event => {
    if (isMenu(event.target)) holdMenu(); else { letGo(); held = true; }
    for (const fold of [questionFold, hiddenFold, watchFold]) if (fold.open && !fold.contains(event.target)) fold.open = false;
  }, true);
  document.addEventListener("pointerup", event => {
    endDrag(true);
    if (!isMenu(event.target)) release(); // else its menu is open now
  });
  document.addEventListener("pointercancel", () => { endDrag(false); release(); });
  document.addEventListener("keydown", event => {
    if (isMenu(event.target)) {
      if ([" ", "Enter", "ArrowUp", "ArrowDown"].includes(event.key)) holdMenu();
      else if (menu) release();
    } else if (event.key === " ") held = true;
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (drag?.active) { endDrag(false); return; }
    const fold = [questionFold, hiddenFold, watchFold].find(item => item.open);
    if (fold) {
      fold.open = false;
      layout();
      if (fold.inert) focusOn(selected + ":more"); else fold.querySelector("summary").focus();
    }
    else if (selected) choose(selected);
  });
  document.addEventListener("keyup", event => { if (event.key === " " && !isMenu(event.target)) release(); });
  document.addEventListener("change", event => { if (isMenu(event.target)) release(); });
  document.addEventListener("focusout", event => { if (menu && isMenu(event.target)) release(); });
  window.addEventListener("blur", () => { if (!menu) { endDrag(false); release(); } });

  // Details
  function testingDetails(project) {
    const testing = project.testing;
    if (!testing) return [];
    if (testing.error) return [element("p", "The records of your tests cannot be read.", "error")];
    const parts = [];
    if (testing.ready) {
      const words = counted(testing.ready, "check") + (testing.ready === 1 ? " is" : " are") + " ready for you";
      const minutes = testing.minutes == null ? "" : ", about " + counted(testing.minutes, "minute");
      const control = testingControl(project, words + minutes + ".", "side-testing");
      control.className = "testing-detail";
      parts.push(control);
    }
    if (testing.held) parts.push(element("p", (testing.ready ? testing.held + " more" : counted(testing.held, "check")) + (testing.held === 1 ? " waits." : " wait."), "meta"));
    if (!project.remote && testing.page) {
      const control = testingControl(project, "Testing page", "side-testing-page", testing.page);
      control.className = "testing-detail";
      parts.push(control);
    }
    return parts;
  }
  function todoList(project) {
    const place = element("div", "", "todos"), todos = project.todos || [];
    place.append(element("h3", "Your to-dos"));
    todos.forEach(todo => {
      const text = todo.prompt || todo.id;
      const control = goControl(project, text, todo.url, {question: todo}, "todo:" + todo.id + ":" + todo.storyId);
      control.title = text;
      place.append(control);
      const why = todo.reason || (!project.remote && project.state === "running" && !todo.url ? "Opens the map: this project's pages cannot open one story yet" : "");
      if (why) place.append(element("span", why, "meta"));
    });
    if (project.moreQuestions) {
      const more = button("and " + project.moreQuestions + " more", project.id + ":more", () => {
        questionFold.open = true;
        layout(); // on a phone the list was out of reach until now
        const group = [...questionGroups.children].find(item => item.dataset.project === project.id);
        if (group) { group.scrollIntoView(); group.querySelector("summary").focus({preventScroll: true}); }
      }, project.moreQuestions + " more questions in " + project.name);
      more.className = "more";
      place.append(more);
    }
    if (project.questionError) place.append(element("span", project.questionError, "error"));
    else if (!todos.length) place.append(element("span", project.openQuestions == null ? "Questions could not be read" : "Nothing waiting for you", "meta"));
    return place;
  }
  function details(project) {
    const parts = [], head = element("div", "", "row"), go = element("div", "", "row");
    head.append(element("h2", project.name), button("Close", project.id + ":close", () => choose(project.id), "Close details"));
    go.append(project.remote ? element("span", openOn(project)) : goControl(project, "Open project", project.url, null, "open"), hideControl(project));
    parts.push(head, go);
    if (project.off) parts.push(element("p", offSince(project), "meta"));
    const problem = (project.refreshError && "Refresh failed: " + project.refreshError) || project.detail;
    if (problem) parts.push(element("p", problem, "error"));
    const figures = element("div", "", "figures");
    figures.append(project.openQuestions ? questionFigure(project, "side-questions") : figureLine(project.openQuestions, project.openQuestions == null ? "questions" : "need your answer", "you"));
    if (project.failingChecks != null) figures.append(figureLine(project.failingChecks, "checks failing", project.failingChecks ? "bugs" : ""));
    // Graph figures require a readable graph.
    if (hasData(project)) {
      figures.append(figureLine(project.inProgress, "in progress"), figureLine(project.bugs, project.bugs === 1 ? "bug" : "bugs", project.bugs ? "bugs" : ""),
        figureLine(project.blocked, "blocked"), figureLine(project.shippedRecently, "shipped in 7 days"));
    }
    parts.push(figures, ...testingDetails(project));
    if (hasData(project)) {
      const progress = element("div");
      if (project.release) bar(progress, "Toward " + project.release.label, project.release.shipped, project.release.total);
      bar(progress, "All items", project.shipped, project.total);
      parts.push(progress);
    }
    parts.push(todoList(project), stepList(project));
    if (!project.remote && (project.views || []).length) {
      const views = element("nav");
      views.setAttribute("aria-label", "Views of " + project.name);
      project.views.forEach(view => views.append(goControl(project, view.label, view.url, {view: view.id}, "view:" + view.id)));
      parts.push(views);
    }
    const shown = shownRows(), at = shown.findIndex(row => row.id === project.id), order = element("div", "", "row");
    order.append(element("span", "Place " + (at + 1) + " of " + shown.length, "meta"),
      ...[["Earlier", at - 1], ["Later", at + 1], ["First", 0]].map(([words, to]) =>
        button(words, project.id + ":" + words, () => moveProject(project.id, to), words + ": " + project.name)));
    parts.push(order);
    const engine = project.engineVersion || "version unknown";
    parts.push(element("p", [stateOf(project), age(project), project.watch ? "Automatic refresh on" : "Automatic refresh off",
      engine.startsWith("shared ") ? "Shared engine " + engine.slice(7) : "Own copy of the engine, " + engine].join(" \u00b7 "), "meta"));
    return parts;
  }
  function drawSide(shown) {
    const project = shown.find(row => row.id === selected);
    if (!project) selected = null;
    const from = project && [project, sortOf(project.id), shown.map(row => row.id), opening.has(project.id), age(project)];
    if (!changed("side", from || null)) return;
    const top = side.dataset.project === selected ? side.scrollTop : 0;
    side.hidden = !project;
    side.dataset.project = selected || "";
    side.className = project ? (project.data !== "fresh" ? "old " : "") + (project.off ? "off" : "") : "";
    side.replaceChildren(...(project ? details(project) : []));
    side.scrollTop = top;
  }
  function field(place, name, value) { place.append(element("dt", name), element("dd", value || "(not provided)")); }
  function questionDetails(project, question, key) {
    const place = element("details", "", "question");
    // A redraw never closes a question someone is reading.
    place.open = unfolded.has(key);
    place.addEventListener("toggle", () => place.open ? unfolded.add(key) : unfolded.delete(key));
    const summary = element("summary");
    summary.dataset.focus = key;
    summary.append(element("span", question.prompt || question.id, "question-prompt"));
    if (question.reason) summary.append(element("span", question.reason, "meta"));
    const values = element("dl"), options = element("dd"), optionList = element("ul");
    field(values, "Story", question.storyStatus === "not checked" ? question.storyId + " (story not checked)" : question.storyId);
    (question.options || []).forEach(option => optionList.append(element("li", (option.label || option.id || "Option") + ": " + (option.tradeoff || "(tradeoff not provided)"))));
    options.append(optionList);
    values.append(element("dt", "Options"), options);
    const recommendation = question.recommendation || {};
    const pick = (question.options || []).find(option => option.id === recommendation.optionId);
    field(values, "Recommended", ((pick && pick.label) || recommendation.optionId || "(not provided)") + (recommendation.rationale ? ": " + recommendation.rationale : ""));
    field(values, "If you don't answer", question.default);
    field(values, "Asked", question.openedAt ? relative(question.openedAt) : "time not recorded");
    place.append(summary, values);
    if (!project.remote) {
      const answer = goControl(project, "Answer in " + project.name, question.url, {question}, "answer");
      answer.dataset.focus = key + ":answer";
      place.append(answer);
    }
    return place;
  }
  function drawQuestions(shown) {
    const online = shown.filter(project => !project.off);
    const count = online.reduce((sum, project) => sum + (project.questions || []).length, 0);
    const unread = online.some(project => project.questionError || project.openQuestions == null && project.data !== "none");
    const old = shown.some(project => project.off && ((project.questions || []).length || project.questionError));
    questionFold.hidden = !count && !unread && !old;
    byId("question-summary").textContent = unread ? (count ? "At least " + counted(count, "open question") : "Open questions could not be read")
      : (count === 1 ? "1 open question" : "All " + count + " open questions") + (old ? " · older questions below" : "");
    if (!changed("questions", shown.map(project => [project.id, project.name, project.questions, project.questionError, project.state, project.url, project.computer, project.off, project.asOf]))) return;
    questionGroups.replaceChildren(...shown.filter(project => (project.questions || []).length || project.questionError).map(project => {
      const group = element("li", "", "question-group"), repeats = new Map();
      group.dataset.project = project.id;
      group.append(element("h2", project.name + " \u00b7 " + counted((project.questions || []).length, "question")));
      if (project.remote) group.append(element("p", project.off ? offSince(project) : openOn(project), "meta"));
      if (project.questionError) group.append(element("p", project.questionError, "error"));
      (project.questions || []).forEach(question => {
        const base = project.id + ":" + question.id + ":" + (question.folder || ""), nth = (repeats.get(base) || 0) + 1;
        repeats.set(base, nth);
        group.append(questionDetails(project, question, base + ":" + nth));
      });
      return group;
    }));
  }
  function hideControl(project) {
    const label = project.hidden ? "Show" : "Hide";
    return button(label, project.id + ":" + label, () => setHidden(project, !project.hidden), label + " " + project.name);
  }
  function drawHidden(projects) {
    if (!changed("hidden", [projects, [...opening]])) return;
    hiddenFold.hidden = !projects.length;
    if (!projects.length) hiddenFold.open = false;
    const online = projects.filter(project => !project.off);
    const questions = online.reduce((sum, project) => sum + (project.openQuestions || 0), 0);
    const unknown = online.some(project => project.openQuestions == null || project.questionError);
    const summary = element("summary", counted(projects.length, "hidden project") + " \u00b7 " + (!unknown ? counted(questions, "open question") : questions ? "at least " + counted(questions, "open question") : "questions unknown"));
    summary.dataset.focus = "hidden";
    const kept = element("ul");
    kept.append(...projects.map(project => {
      const row = element("li");
      row.append(goControl(project, project.name, project.url, null, "name"), element("span", (project.off ? offSince(project) : project.remote ? openOn(project) : stateOf(project)) + " \u00b7 " + (project.openQuestions == null ? "questions unknown" : counted(project.openQuestions, "question")), "meta"), hideControl(project));
      if (project.questionError) row.append(element("span", project.questionError, "error"));
      return row;
    }));
    hiddenFold.replaceChildren(summary, kept);
  }
  function drawWatch(shown) {
    const off = shown.filter(project => !project.remote && !project.watch).map(project => project.name);
    if (!changed("watch", [off, watchCommand])) return;
    watchFold.hidden = !off.length || !watchCommand;
    const help = element("div");
    help.append(" To turn it on for one: ", element("code", watchCommand || ""), element("p", "Off for: " + off.join(", "), "meta"));
    watchFold.replaceChildren(element("summary", "Automatic refresh is off for " + counted(off.length, "project") + "."), help);
  }
  function draw() {
    if (held || drag?.active) { waiting = true; return; }
    waiting = false;
    const focused = document.activeElement?.dataset?.focus, shown = shownRows();
    byId("summary").textContent = byId("summary").title = headline(totals);
    const problems = computers.filter(computer => computer.reason).map(computer => computer.name + ": " + computer.reason);
    byId("computer-status").textContent = problems.join(" · ");
    byId("computer-status").hidden = !problems.length;
    if (menuOf && !shown.some(project => project.id === menuOf)) closeMenu(); // hidden from somewhere else
    drawSide(shown);
    drawCards(shown);
    drawQuestions(shown);
    drawHidden(rows.filter(project => project.hidden));
    drawWatch(shown);
    layout();
    if (focused && document.activeElement?.dataset?.focus !== focused) focusOn(focused);
  }
  function focusOn(key) { document.querySelector('[data-focus="' + CSS.escape(key) + '"]')?.focus({preventScroll: true}); }

  async function setHidden(project, hidden) {
    notice.textContent = "";
    let problem = "";
    try {
      const response = await fetch("/api/projects/" + encodeURIComponent(project.id) + (hidden ? "/hide" : "/show"), {method: "POST", headers: {"X-Vizzer-CSRF": csrf}});
      if (!response.ok) problem = (await response.json()).error;
    } catch (_) { problem = "The change could not be saved: the hub does not answer."; }
    if (problem) { notice.textContent = problem; return; }
    answered = ++asked; // whatever was asked before the change is out of date now
    await refresh();
    // Redrawing removed the button that was used; focus someone moved meanwhile stays put.
    if (!document.activeElement || document.activeElement === document.body) focusOn(hidden ? "hidden" : project.id + ":card");
  }
  async function open(project, at) {
    if (project.remote) return;
    if (at) openingAt.set(project.id, at); else openingAt.delete(project.id);
    opening.add(project.id); draw();
    try { await fetch("/api/projects/" + encodeURIComponent(project.id) + "/open", {method: "POST", headers: {"X-Vizzer-CSRF": csrf}}); }
    finally { await refresh(); }
  }
  function whereTo(project) {
    const at = openingAt.get(project.id) || {};
    const found = at.view ? (project.views || []).find(view => view.id === at.view)
      : at.step ? Object.values(project.nextSteps?.lists || {}).flat().find(step => step.id === at.step)
      : (project.questions || []).find(question => at.question && question.id === at.question.id && question.storyId === at.question.storyId);
    return (found && found.url) || project.url;
  }
  async function refresh() {
    if (document.hidden) return;
    const turn = ++asked;
    let payload;
    try {
      const response = await fetch("/api/projects", {cache: "no-store"});
      if (!response.ok) return;
      payload = await response.json();
    } catch (_) { return; }
    if (turn < answered) return; // an older answer, arrived late
    // What someone is pressing or dragging acts on the order they see.
    if (held || drag?.active) { waiting = true; return; }
    answered = turn;
    const before = rows;
    rows = payload.projects || [];
    const present = new Set(rows.map(project => project.id));
    for (const id of new Set([...cards.keys(), ...sorts.keys(), ...before.map(project => project.id)])) {
      if (present.has(id)) continue;
      cards.delete(id);
      sorts.delete(id);
      opening.delete(id);
      openingAt.delete(id);
      try { localStorage.removeItem("vizzer-hub-sort:" + id); } catch (_) { /* storage refused */ }
    }
    if (saves.has("order")) orderRows(before.map(project => project.id));
    for (const project of rows) {
      if (saves.has(project.id)) project.nextSteps = before.find(row => row.id === project.id)?.nextSteps || project.nextSteps;
    } totals = payload.summary || null;
    computers = payload.computers || [];
    addCommand = payload.addCommand || ""; watchCommand = payload.watchCommand || "";
    for (const project of rows) {
      if (opening.has(project.id) && project.state === "running" && project.url) { location.assign(whereTo(project)); return; }
      if (project.state === "failed" || project.state === "missing") { opening.delete(project.id); openingAt.delete(project.id); }
    }
    draw();
  }
  document.addEventListener("visibilitychange", refresh);
  questionFold.addEventListener("toggle", layout);
  window.addEventListener("resize", () => { closeMenu(); layout(); });
  // A theme's font arrives after the page was measured and may need more room.
  document.fonts?.addEventListener("loadingdone", layout);
  refresh(); setInterval(refresh, 3000);
})();
