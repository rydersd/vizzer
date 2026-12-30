# Hub contract (read product-spec/stories/project-hub.md first; it is the acceptance)

Python >=3.9, standard library only, code in src/vizzer/. Modules have one owner each. Match repo style:
small functions, comments only for non-obvious reasons. No stubs, no TODOs. Loopback only.

## hub_registry.py
- `class HubError(ValueError)`: message is shown to the owner as is.
- `@dataclass(frozen=True) class Project: id: str; name: str; root: Path; watch: bool = True`
- `registry_path() -> Path`: `local_themes.home() / "hub.json"` (honours VIZZER_HOME). File `{"schema":1,"projects":[...]}`, mode 0600, atomic replace, locked with the repo's file_lock.
- `load() -> list[Project]` (missing file: []; malformed: HubError). Entries whose folder is gone stay listed.
- `add(folder, *, name=None, allow_worktree=False) -> Project`; `remove(name_or_id) -> Project`; `set_watch(name_or_id, on: bool) -> Project`.
- id = sha256(str(resolved root))[:12] (as startup.py). Default name = config `project.name`, else folder name.
- add refuses: not a folder, no `vizzer/vizzer.toml`, already registered, name taken (say to use --name), a linked git worktree unless allow_worktree (compare `git rev-parse --git-dir` with `--git-common-dir`; no git repo is fine).
- `atomic_write(path, data, mode=None)` is the shared atomic-replace primitive; registry writes and `vizzer ask` use it. `is_linked_worktree(root)` is the shared bounded Git check.
- Never writes inside the project.
- CLI in cli.py: `hub add <folder> [--name N] [--worktree]`, `hub remove <name>`, `hub list`, `hub watch <name> on|off`, `hub family <name> [<family>]`, `hub serve [--port 8470] [--open]`. Exit 2 and print HubError text on failure. `hub serve` calls `vizzer.hub.serve(port, open_browser)`, imported lazily.

## hub_refresh.py
- `class Refresher`: the only code that runs a project's refresh, shared by the watcher and by opening. `run(root, *, join=False, timeout=600.0) -> str` never runs two refreshes of one project at once; `join=True` accepts the result of one under way. `close()` stops what is running (SIGTERM, then SIGKILL after 5 s) and refuses new ones.
- `run_refresh(root) -> str`: one refresh with its own Refresher. `stop_groups(children)`: stops process groups the hub created, together. Only the thread that owns a child waits for it or signals it: a refresh's own thread, an open's thread until the server is ready, then the Supervisor under its lock.

## hub_servers.py
- `@dataclass(frozen=True) class ServerStatus: state: str; url: str|None=None; port: int|None=None; started_by_hub: bool=False; detail: str=""`; state is one of running, starting, stopped, failed, missing.
- `discover(projects) -> dict[project_id, port]`: finds existing servers from the process table, never by asking HTTP (old engines cannot identify themselves and may take >4 s). Match processes running `<root>/vizzer/engine serve` (absolute, or relative to the process cwd). If `--root` is given it must resolve to the project root, else the cwd must. Then the pid's LISTEN port on loopback. Use `ps -axo pid=,command=` and `lsof -nP`, each with a timeout; paths may contain spaces. Everything before the engine path must be a Python interpreter and its flags, so a program that only mentions an engine is not a server. Tool missing or failing: {} for what cannot be proved. A command over 8 KB is ignored. Never guess from a port number.
- `class Supervisor(projects: Callable[[], list[Project]], *, start_timeout=90.0)`
  - `status(project) -> ServerStatus`: from memory, never blocks.
  - `rescan()`: one discovery pass. `run(stop: threading.Event, interval=3.0)`: loop of it.
  - `open(project) -> ServerStatus`: returns at once. Rescans in a worker thread; running server for this root: reuse. Else start the project's own engine: `[sys.executable, "-u", <root>/vizzer/engine, "serve", "--root", root, "--port", port]`, cwd=root, stdin DEVNULL, output to `home()/hub-logs/<id>.log` (0600, truncated per start), start_new_session=True, PYTHONPATH removed. If the graph or rendered views are missing run the engine's `refresh` first.
  - Port: the project's configured `server.port` if nonzero and free, else a free one the OS picks. Early exit on a bind clash: retry once on another port. Ready = child alive and accepts a TCP connection AND the listener belongs to the child. Failure keeps the last log line in detail.
  - Two concurrent opens of one project start one server.
  - `close()`: final. Stop any refresh, terminate (then kill after 5 s) the process groups this Supervisor started, and wait for opens under way; never any other process. A child found dead is reported stopped/failed, not running.
- url is `http://127.0.0.1:<port>/constellation.html`.

## hub_watch.py
- `source_signature(root) -> tuple`: sorted (path, mtime_ns, size) for every file the project's config names as a source (sources globs, source_area paths unless their adapter is "none", dag_import, conflicts), `vizzer/vizzer.toml`, the active-work, answers and planning-overlay files, plus git HEAD commit. Excludes everything refresh writes (graph, output_dir, velocity merges, RENDER_ID, vizzer/engine) and .git, node_modules, .build, DerivedData. Do not follow symlinked directories. Read-only. Reuse Config; look up the real config keys, do not invent them.
- `@dataclass(frozen=True) class WatchStatus: refreshing: bool=False; last_refreshed: str|None=None; error: str=""; error_at: str|None=None; retry_at: str|None=None` (ISO UTC).
- `class Watcher(projects, *, refresh=run_refresh, clock=time.monotonic, interval=5.0, quiet=3.0, stuck_after=60.0)`
  - `tick()`: one synchronous pass over projects with watch on. First sight: needs a refresh only if the graph is missing or older than the newest source; otherwise take a baseline. Later: changed signature that has been stable for `quiet` seconds -> refresh. Used by tests; `run(stop)` scans every interval and refreshes in a thread, so scanning never waits. One project refreshes at a time, except that a refresh running longer than `stuck_after` no longer holds up the others.
  - Signature is read before and after a refresh. If it changed during the refresh, exactly one more refresh follows; if that one also ends changed, take the new baseline and stop.
  - Failure: keep the reason and time, retry after 15, 30, 60, 120, 300, then 600 s; a new source change retries once quiet, and so does a change made during the first failed refresh. Success clears it.
  - An error in one project never stops the others. Missing folder: error "folder not found", no refresh.
  - `status(project_id) -> WatchStatus` never blocks (not even during a refresh).
- A refresh runs `[sys.executable, <root>/vizzer/engine, "refresh", "--root", root]`, PYTHONPATH removed, 600 s timeout, returns "" or a one-line reason. Nothing else is ever run apart from read-only git rev-parse.

## hub_facts.py
Dashboard figures from parsed files; [hub-master-dashboard](../../product-spec/stories/hub-master-dashboard.md) has the rule for each. No file access. None means unknown and is never turned into 0.

## hub_questions.py and ask.py
- `QuestionReader.read(project) -> QuestionScan` reads the project's configured activity and answer ledgers directly. It lists every unanswered exact question fingerprint, including malformed, historical, and linked-worktree-only entries, with a plain reason when the built graph would hide one. Main-checkout ids, including answered ids, suppress copies in side checkouts.
- The built graph is consulted only to check Story ids; aliases count as known. A missing or unreadable graph produces `storyStatus: "not checked"`, never an invented unknown Story. Older project files tolerate fields this engine does not know.
- Reads are bounded and cached. `git worktree list --porcelain` has a five-second timeout and a short cache. The reader is called by the hub's facts workers, never by an HTTP handler.
- `vizzer ask <file.json>|- [--project <name-or-folder>]` validates a complete question, refuses ids used in any linked checkout or answer ledger, locks and atomically appends to the registered main checkout while preserving the existing JSON text. `--example` prints a complete input; `--check` reports every listed hidden reason and exits 1 when it finds one.

## hub.py and hub_page.py
- `class Hub(supervisor, watcher, projects=hub_registry.load)`; `payload() -> dict` `{"schema":1,"projects":[{id,name,root,engineVersion,state,url,detail,openQuestions,questions,questionError,lastRefreshed,watch,refreshing,refreshError,refreshErrorAt,retryAt,total,shipped,inProgress,blocked,bugs,release,shippedRecently,data,ageDays,questionUrl}],"summary":{projects,oldOrNoData,openQuestions,inProgress,shippedRecently},"addCommand","watchCommand"}`, built from memory. `release` is null or `{label,shipped,total}`. `data` is fresh, old (over 7 days), unreadable or none. Summary progress figures cover fresh rows; the question summary covers every project whose source ledger is readable. A null figure is unknown. `scan_facts()` is the only part that reads projects, run in a background thread, regular files of bounded size only, one thread per project so a slow one delays only its own row. Figures come from the graph, settings, progress-history ledger and built constellation page (which tells how it addresses a story), each cached by file identity; question inventory comes from `QuestionReader`; engineVersion is read as text, never imported. `openQuestions` is the number of entries in `questions`; `lastRefreshed` is the later of graph mtime and the hub's own refresh. Unreadable is null, never an exception.
- `make_server(port, hub, csrf_token=None) -> ThreadingHTTPServer` on 127.0.0.1. GET `/` page, GET `/api/projects` (payload + csrfToken), POST `/api/projects/<id>/open` -> 202 with that project's status. GET `/local/themes.js` and `/local/fonts/<family>/<file>` answer only names held in memory: what `local_themes.served_files()` validated (the fonts some theme names, no others), with `Cross-Origin-Resource-Policy: same-origin`; a thread of its own rereads them when a theme or font changes. CSP adds `font-src 'self'; img-src data:`. The theme menu, palette and preference code are read from the constellation's `shell.html`, `tokens.css` and `preferences.js`. All else 404. The page sends `X-Frame-Options: DENY` and a CSP starting `default-src 'none'` without `unsafe-inline`. Same Host rule (421) and Origin + X-Vizzer-CSRF rule (403) as `_serve_handler` in cli.py. No route registers, removes, reads files or takes a path.
- `serve(port, open_browser) -> int`: starts supervisor, watcher and facts threads, prints the URL, on SIGINT/SIGTERM stops threads and calls supervisor.close(). Port taken: message, exit 2.
- hub_page.py `render_page(csrf_token) -> str`: one self-contained page, CSP with nonce, no external requests, light and dark. Colours come from the repo's render tokens, not new hex values. All project text is set with `textContent`. The grouped question inventory comes immediately after the summary; prompts clamp to three lines and a keyboard-reachable `details` control exposes the full prompt, options/trade-offs, recommendation, default, age, location, and hidden reason. Selecting a question opens its Story, starting the project first when necessary. Project rows retain the existing progress, state, age, commands, focus, polling, and 44 px target contracts.
