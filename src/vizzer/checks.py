"""Runtime check reports, shared by every worktree of a Git repository."""
from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime
import json
import math
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit
from uuid import uuid4

from .file_lock import exclusive_file_lock
from .hub_registry import atomic_write

RUN_ID = re.compile(r"[a-f0-9]{32}")
COMMIT = re.compile(r"[a-f0-9]{40}|[a-f0-9]{64}")
STATES = ("failed", "running", "waiting", "unknown", "passed", "skipped")
WEEK = 7 * 86400
STOPPED = 30 * 60
STALE = 10 * 60
REFRESH = 60
GH_TIMEOUT = 8
LOCK_WAIT = 5
# Where gh usually is when a background service's PATH does not name it.
GH_PLACES = ('/opt/homebrew/bin', '/usr/local/bin', os.path.expanduser('~/.local/bin'), '/home/linuxbrew/.linuxbrew/bin')
MAX_RUN_BYTES = 256 * 1024
MAX_GH_BYTES = 8 * 1024 * 1024
MAX_CHECKS = 200
MAX_PRS = 100


def _text(value, limit=256):
    return (isinstance(value, str) and 0 < len(value) <= limit
            and value.strip() == value and value.isprintable())


def _number(value):
    return (type(value) in (int, float) and 0 <= value <= 10**12
            and math.isfinite(value))


def _sha(value):
    return isinstance(value, str) and COMMIT.fullmatch(value) is not None


def _id(value):
    return isinstance(value, str) and RUN_ID.fullmatch(value) is not None


def _name(value):
    return (_text(value) and not value.startswith(('/', '\\'))
            and not re.match(r'^[A-Za-z]:', value)
            and not any(part in ('.', '..') for part in re.split(r'[/\\]', value)))


def _link(value):
    if not _text(value, 2048) or not value.startswith('https://github.com/'):
        return None
    try:
        parsed = urlsplit(value)
        if parsed.netloc == 'github.com' and '\\' not in value:
            return value
    except ValueError:
        pass
    return None


def _git(root, *args):
    try:
        return subprocess.run(['git', '-C', str(root), *args], stdin=subprocess.DEVNULL,
                              capture_output=True, text=True, check=True, timeout=3).stdout.strip()
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return ''


def directory(root: Path) -> Path | None:
    common = _git(root, 'rev-parse', '--git-common-dir')
    return (root / common).resolve() / 'vizzer-checks' if common else None


def _folder(root):
    folder = directory(root)
    if folder is None:
        raise ValueError('checks require a Git repository')
    folder.mkdir(exist_ok=True)
    return folder


def _read(path, limit=MAX_RUN_BYTES):
    try:
        if path.is_symlink() or not path.is_file():
            return None
        with path.open('rb') as stream:
            data = stream.read(limit + 1)
        if len(data) <= limit:
            return json.loads(data)
    except (OSError, ValueError, RecursionError):
        pass
    return None


def _write(path, data):
    atomic_write(path, json.dumps(data, sort_keys=True, allow_nan=False).encode(), mode=0o600)


def _check(raw, updated):
    if not isinstance(raw, dict) or not _text(raw.get('name')):
        return None
    state, seconds = raw.get('state'), raw.get('seconds')
    at = raw.get('updatedAt', updated)
    if state not in STATES or not _number(at) or (seconds is not None and not _number(seconds)):
        return None
    return {'name': raw['name'], 'state': state, 'seconds': seconds,
            'updatedAt': at, 'where': raw.get('where') if _text(raw.get('where')) else None,
            'url': _link(raw.get('url'))}


def _local(raw, run_id):
    if (not isinstance(raw, dict) or type(raw.get('schema')) is not int or raw['schema'] != 1 or raw.get('id') != run_id
            or not _sha(raw.get('commit')) or not _text(raw.get('branch'))
            or not _text(raw.get('where')) or not _number(raw.get('startedAt'))
            or not _number(raw.get('updatedAt'))
            or (raw.get('finishedAt') is not None and not _number(raw['finishedAt']))):
        return None
    entries = raw.get('checks')
    if not isinstance(entries, list) or not 0 < len(entries) <= MAX_CHECKS:
        return None
    checks = [_check(entry, raw['updatedAt']) for entry in entries]
    if any(check is None or not _name(check['name']) for check in checks):
        return None
    if len({check['name'] for check in checks}) != len(checks):
        return None
    return {key: raw.get(key) for key in ('schema', 'id', 'commit', 'branch', 'where',
                                          'startedAt', 'updatedAt', 'finishedAt')} | {
        'checks': checks, 'commitAt': raw['commitAt'] if _number(raw.get('commitAt')) else raw['startedAt']}


@contextmanager
def _runs_lock(folder):
    """A report is never worth waiting for without end."""
    deadline = time.monotonic() + LOCK_WAIT
    while True:
        lock = exclusive_file_lock(folder / 'runs.lock', wait=False)
        try:
            lock.__enter__()
            break
        except BlockingIOError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(.02)
    try:
        yield
    finally:
        lock.__exit__(None, None, None)


def _run_files(folder):
    if folder is not None and folder.is_dir():
        for path in sorted(folder.glob('*.json')):
            if _id(path.stem):
                yield path


def start(root: Path, commit: str, names: list[str], where: str | None = None) -> str:
    if not _sha(commit) or not _git(root, 'cat-file', '-t', commit) == 'commit':
        raise ValueError('commit must be a full commit SHA in this repository')
    if (not 0 < len(names) <= MAX_CHECKS or not all(_name(name) for name in names)
            or len(set(names)) != len(names)):
        raise ValueError('check names must be unique, printable names of at most 256 characters')
    where = socket.gethostname() if where is None else where
    branch = _git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD') or 'detached HEAD'
    if not _text(where) or not _text(branch):
        raise ValueError('invalid computer or branch name')
    folder = _folder(root)
    now = time.time()
    commit_at = _git(root, 'show', '-s', '--format=%ct', commit)
    run_id = uuid4().hex
    with _runs_lock(folder):
        for path in _run_files(folder):
            old = _local(_read(path), path.stem)
            if old and now - old['updatedAt'] > WEEK:
                path.unlink(missing_ok=True)
        _write(folder / (run_id + '.json'), {
            'schema': 1, 'id': run_id, 'commit': commit, 'branch': branch, 'where': where,
            'startedAt': now, 'updatedAt': now, 'finishedAt': None,
            'commitAt': int(commit_at) if commit_at.isdigit() else now,
            'checks': [{'name': name, 'state': 'waiting', 'seconds': None, 'updatedAt': now}
                       for name in names],
        })
    return run_id


def _change(root, run_id, name=None, state=None, seconds=None):
    if not _id(run_id):
        raise ValueError('invalid run id')
    if name is not None and (not _name(name) or state not in ('running', 'passed', 'failed', 'skipped')
                             or seconds is not None and not _number(seconds)):
        raise ValueError('invalid check name, state or seconds')
    folder = _folder(root)
    path = folder / (run_id + '.json')
    with _runs_lock(folder):
        run = _local(_read(path), run_id)
        if run is None:
            raise ValueError('unknown or unreadable run')
        if run['finishedAt'] is not None:
            if name is None:
                return
            raise ValueError('run is finished')
        now = time.time()
        if name is None:
            run['finishedAt'] = now
            for check in run['checks']:
                if check['state'] in ('running', 'waiting'):
                    check.update(state='unknown', updatedAt=now)
        else:
            check = next((check for check in run['checks'] if check['name'] == name), None)
            if check is None:
                raise ValueError('check is not declared for this run')
            check.update(state=state, seconds=seconds, updatedAt=now)
        run['updatedAt'] = now
        _write(path, run)


def set_check(root, run_id, name, state, seconds=None):
    _change(root, run_id, name, state, seconds)


def finish(root, run_id):
    _change(root, run_id)


def read_local(folder, now):
    runs = []
    for path in _run_files(folder):
        run = _local(_read(path), path.stem)
        if run is None or now - run['updatedAt'] > WEEK:
            continue
        stopped = run['finishedAt'] is None and now - run['updatedAt'] > STOPPED
        for check in run['checks']:
            check['where'] = run['where']
            if stopped:
                check['state'] = 'unknown'
        run['message'] = 'stopped reporting' if stopped else ''
        runs.append(run)
    return runs


def github_repo(root):
    remote = _git(root, 'remote', 'get-url', 'origin')
    match = re.fullmatch(r'(?:https://github\.com/|git@github\.com:|ssh://git@github\.com/)'
                         r'([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)', remote)
    if match:
        repo = match[1]
        if repo.endswith('.git'):
            repo = repo[:-4]
        if all(part not in ('', '.', '..') and len(part) <= 100 for part in repo.split('/')):
            return repo
    return None


class GithubProblem(Exception):
    pass


def _gh_path():
    return shutil.which('gh') or shutil.which('gh', path=os.pathsep.join(GH_PLACES) or os.devnull)


def _gh(root, args, deadline):
    """Read two bounded pipes, including diagnostics, within the shared deadline."""
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise GithubProblem('GitHub timed out')
    env = dict(os.environ, GH_PROMPT_DISABLED='1', GH_NO_UPDATE_NOTIFIER='1')
    try:
        process = subprocess.Popen([_gh_path() or 'gh', *args], cwd=root, stdin=subprocess.DEVNULL,
                                   env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except FileNotFoundError:
        raise GithubProblem('gh is not installed') from None
    except OSError:
        raise GithubProblem('GitHub answer unreadable') from None
    outputs = {}

    def drain(name, pipe, limit):
        with pipe:
            outputs[name] = pipe.read(limit + 1)
        if len(outputs[name]) > limit:
            try:
                process.kill()
            except OSError:
                pass

    readers = [threading.Thread(target=drain, args=(name, pipe, limit), daemon=True)
               for name, pipe, limit in [('out', process.stdout, MAX_GH_BYTES),
                                         ('err', process.stderr, 64 * 1024)]]
    for reader in readers:
        reader.start()
    try:
        process.wait(timeout=max(0, deadline - time.monotonic()))
        for reader in readers:
            reader.join(max(0, deadline - time.monotonic()))
        if any(reader.is_alive() for reader in readers):
            raise subprocess.TimeoutExpired('gh', GH_TIMEOUT)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()
        raise GithubProblem('GitHub timed out') from None
    if len(outputs.get('out', b'')) > MAX_GH_BYTES or len(outputs.get('err', b'')) > 64 * 1024:
        raise GithubProblem('GitHub answer unreadable')
    if process.returncode:
        error = outputs.get('err', b'').decode('utf-8', 'replace').lower()
        if any(word in error for word in ('not logged', 'not signed', 'gh auth login', 'authentication required', '401', 'bad credentials')):
            raise GithubProblem('GitHub: not signed in')
        if any(word in error for word in ('403', '404', 'forbidden', 'not found', 'could not resolve', 'permission', 'access')):
            raise GithubProblem('GitHub: no access')
        raise GithubProblem('GitHub answer unreadable')
    try:
        return json.loads(outputs['out'])
    except (ValueError, KeyError, RecursionError):
        raise GithubProblem('GitHub answer unreadable') from None


def _stamp(value, fallback):
    if isinstance(value, str) and len(value) <= 40:
        try:
            stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if stamp.tzinfo is not None and _number(stamp.timestamp()):
                return stamp.timestamp()
        except (ValueError, OverflowError, OSError):
            pass
    return fallback


def _github_check(raw, now):
    if not isinstance(raw, dict):
        return None
    name = raw.get('name', raw.get('context'))
    if not _text(name):
        return None
    status = raw.get('status', raw.get('state'))
    conclusion = raw.get('conclusion', status)
    if status in ('QUEUED', 'IN_PROGRESS', 'PENDING', 'WAITING', 'REQUESTED', 'EXPECTED'):
        state = 'running'
    elif conclusion == 'SUCCESS':
        state = 'passed'
    elif conclusion in ('FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'):
        state = 'failed'
    elif conclusion in ('SKIPPED', 'CANCELLED', 'NEUTRAL', 'STALE'):
        state = 'skipped'
    else:
        state = 'unknown'
    started = _stamp(raw.get('startedAt'), None)
    updated = _stamp(raw.get('completedAt'), None) or _stamp(raw.get('createdAt'), None) or started or now
    # A posted status has one time, when it was posted, and no duration.
    timed = 'status' in raw and started is not None
    seconds = max(0, (now if state == 'running' else updated) - started) if timed else None
    return _check({'name': name, 'state': state, 'seconds': seconds, 'updatedAt': updated,
                   'where': 'GitHub', 'url': raw.get('detailsUrl', raw.get('targetUrl'))}, now)


def _told_apart(checks, entries):
    """Two workflows may have a check of one name. A workflow's newest answer counts, as on
    GitHub. Where no workflow is named, the least good answer stays: nothing hides a failure."""
    order = {'failed': 3, 'running': 2, 'unknown': 1}
    names = [check['name'] for check in checks]
    for check, entry in zip(checks, entries):
        flow = entry.get('workflowName')
        try:
            flow = flow or entry['checkSuite']['workflowRun']['workflow']['name']
        except (KeyError, TypeError):
            pass  # not from a workflow
        check['flow'] = _text(flow, 120)
        if names.count(check['name']) > 1 and check['flow']:
            check['name'] = f"{flow} / {check['name']}"[:256]
    kept = {}
    for check in sorted(checks, key=lambda check: (
            0 if check.pop('flow') else order.get(check['state'], 0), check['updatedAt'])):
        kept[check['name']] = check
    return list(kept.values())


def _spec_paths(body):
    # Match literal paths from Spec lines; never resolve a path supplied by GitHub.
    if not isinstance(body, str) or len(body) > 65536:
        return []
    paths = []
    for line in body.splitlines():
        match = re.match(r'^\s*(?:[-*]\s+)?Spec:\s*(.+)$', line)
        if match:
            for part in re.findall(r'`[^`]+`|[^,;\s`]+', match[1]):
                path = part.strip('`').removeprefix('./')
                if _text(path, 1024):
                    paths.append(path)
    return sorted(set(paths))[:MAX_CHECKS]


def _github_run(raw, now, *, main=False):
    if not isinstance(raw, dict):
        raise GithubProblem('GitHub answer unreadable')
    sha, branch = raw.get('headRefOid'), raw.get('headRefName')
    if not _sha(sha) or not _text(branch):
        raise GithubProblem('GitHub answer unreadable')
    entries = raw.get('statusCheckRollup')
    if entries is None and 'statusCheckRollup' in raw:
        entries = []
    if not isinstance(entries, list) or len(entries) >= MAX_CHECKS:
        raise GithubProblem('GitHub answer unreadable')
    checks = [_github_check(entry, now) for entry in entries]
    if any(check is None for check in checks):
        raise GithubProblem('GitHub answer unreadable')
    checks = _told_apart(checks, entries)
    pr = None
    if not main:
        if (type(raw.get('number')) is not int or not 0 < raw['number'] < 10**9
                or not _text(raw.get('title'), 512) or type(raw.get('isDraft')) is not bool):
            raise GithubProblem('GitHub answer unreadable')
        pr = {'number': raw['number'], 'title': raw['title'], 'url': _link(raw.get('url')),
              'draft': raw['isDraft']}
    # gh's PR rollup can be capped at 100 contexts. A full page cannot prove a pass.
    if not main and len(entries) >= 100:
        checks.append({'name': 'Other checks', 'state': 'unknown', 'seconds': None,
                       'updatedAt': now, 'where': 'GitHub', 'url': None})
    commit_at = _stamp(raw.get('committedDate'), None)
    updated = max((check['updatedAt'] for check in checks), default=now)
    return {'commit': sha, 'branch': branch, 'where': 'GitHub', 'main': main, 'pr': pr,
            'paths': _spec_paths(raw.get('body')), 'checks': checks,
            'updatedAt': updated, 'commitAt': commit_at if commit_at is not None else updated,
            'message': ''}


_MAIN_QUERY = '''query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
 defaultBranchRef{name target{... on Commit{oid committedDate statusCheckRollup{contexts(first:100){
 pageInfo{hasNextPage} nodes{... on CheckRun{name status conclusion startedAt completedAt detailsUrl
 checkSuite{workflowRun{workflow{name}}}}
 ... on StatusContext{context state createdAt targetUrl}}}}}}}}}'''


def read_github(root, repo):
    now = time.time()
    deadline = time.monotonic() + GH_TIMEOUT
    if not _gh_path():
        raise GithubProblem('gh is not installed')
    prs = _gh(root, ['pr', 'list', '--repo', 'github.com/' + repo, '--state', 'open',
                     '--limit', str(MAX_PRS), '--json',
                     'number,title,body,url,isDraft,headRefName,headRefOid,statusCheckRollup'], deadline)
    if not isinstance(prs, list) or len(prs) > MAX_PRS:
        raise GithubProblem('GitHub answer unreadable')
    runs = [_github_run(pr, now) for pr in prs]
    owner, name = repo.split('/')
    data = _gh(root, ['api', 'graphql', '--hostname', 'github.com', '-f', 'query=' + _MAIN_QUERY, '-f', 'owner=' + owner,
                      '-f', 'name=' + name], deadline)
    try:
        if data.get('errors'):
            raise GithubProblem('GitHub: no access')
        ref = data['data']['repository']['defaultBranchRef']
        target = ref['target']
        rollup = target['statusCheckRollup']
        entries = [] if rollup is None else rollup['contexts']['nodes']
        if rollup is not None and rollup['contexts']['pageInfo']['hasNextPage'] is not False:
            raise GithubProblem('GitHub answer unreadable (too many checks)')
        runs.append(_github_run({'headRefOid': target['oid'], 'headRefName': ref['name'],
                                 'statusCheckRollup': entries, 'committedDate': target.get('committedDate')}, now, main=True))
    except (KeyError, TypeError, AttributeError):
        raise GithubProblem('GitHub answer unreadable') from None
    # GitHub's answer has no commit dates for pull requests; this copy usually knows them.
    dates = dict(line.split() for line in _git(
        root, 'log', '--no-walk', '--ignore-missing', '--format=%H %ct',
        *[run['commit'] for run in runs]).splitlines()) if runs else {}
    for run in runs:
        if run['commit'] in dates:
            run['commitAt'] = int(dates[run['commit']])
    for run in runs:
        if run['pr'] and not run['pr']['url']:
            run['pr']['url'] = f"https://github.com/{repo}/pull/{run['pr']['number']}"
        for check in run['checks']:
            if check['state'] == 'failed' and not check['url']:
                check['url'] = f"https://github.com/{repo}/commit/{run['commit']}/checks"
    return runs


def _cached_run(raw):
    if (not isinstance(raw, dict) or not _sha(raw.get('commit')) or not _text(raw.get('branch'))
            or type(raw.get('main')) is not bool or not _number(raw.get('updatedAt'))):
        return None
    pr = raw.get('pr')
    if pr is not None:
        if (not isinstance(pr, dict) or type(pr.get('number')) is not int or not 0 < pr['number'] < 10**9
                or not _text(pr.get('title'), 512) or type(pr.get('draft')) is not bool):
            return None
        pr = {'number': pr['number'], 'title': pr['title'], 'draft': pr['draft'], 'url': _link(pr.get('url'))}
    entries, paths = raw.get('checks'), raw.get('paths')
    if (not isinstance(entries, list) or len(entries) > MAX_CHECKS or not isinstance(paths, list)
            or len(paths) > MAX_CHECKS or not all(_text(path, 1024) for path in paths)):
        return None
    checks = [_check(entry, raw['updatedAt']) for entry in entries]
    if any(check is None for check in checks):
        return None
    for check in checks:
        check['where'] = 'GitHub'
    return {'commit': raw['commit'], 'branch': raw['branch'], 'where': 'GitHub',
            'updatedAt': raw['updatedAt'],
            'commitAt': raw['commitAt'] if _number(raw.get('commitAt')) else raw['updatedAt'], 'main': raw['main'], 'pr': pr, 'paths': paths,
            'checks': checks, 'message': ''}


def _snapshot(folder, repo):
    data = _read(folder / 'github.json', MAX_GH_BYTES)
    if (not isinstance(data, dict) or data.get('repo') != repo or not _number(data.get('at'))
            or data['at'] > time.time() + 60
            or not isinstance(data.get('runs'), list) or len(data['runs']) > MAX_PRS + 1
            or not isinstance(data.get('message'), str) or len(data['message']) > 256):
        return None
    runs = [_cached_run(run) for run in data['runs']]
    if any(run is None for run in runs):
        return None
    return {'at': data['at'], 'runs': runs, 'message': data['message'], 'more': data.get('more') is not False}


def _refresh(root, folder, repo):
    try:
        folder.mkdir(exist_ok=True)
        with exclusive_file_lock(folder / 'github.lock', wait=False):
            last = _snapshot(folder, repo)
            if last and time.time() - last['at'] < REFRESH:
                return
            # A failed request retains the identity of the runs, but not their authority.
            try:
                runs, message = read_github(root, repo), ''
            except GithubProblem as exc:
                runs, message = last['runs'] if last else [], str(exc)
            snapshot = {'repo': repo, 'at': time.time(), 'runs': runs, 'message': message,
                        'more': sum(run['pr'] is not None for run in runs) >= MAX_PRS}
            if len(json.dumps(snapshot).encode()) > MAX_GH_BYTES:
                snapshot.update(runs=[], message='GitHub answer unreadable (too large)')
            _write(folder / 'github.json', snapshot)
    except OSError:
        pass


_refreshing = set()
_last_attempt = {}
_refresh_lock = threading.Lock()


def _schedule(root, folder, repo, last, now):
    if last and now - last['at'] < REFRESH:
        return
    with _refresh_lock:
        if folder in _refreshing or time.monotonic() - _last_attempt.get(folder, -math.inf) < REFRESH:
            return
        _refreshing.add(folder)
        _last_attempt[folder] = time.monotonic()

    def refresh():
        try:
            _refresh(root, folder, repo)
        finally:
            with _refresh_lock:
                _refreshing.discard(folder)

    threading.Thread(target=refresh, daemon=True).start()


def _age(seconds):
    seconds = max(0, int(seconds))
    if seconds < 60:
        return 'just now'
    if seconds < 3600:
        return f'{seconds // 60}m ago'
    if seconds < 86400:
        return f'{seconds // 3600}h ago'
    return f'{seconds // 86400}d ago'


def _duration(seconds):
    if seconds is None:
        return 'time not recorded'
    seconds = int(seconds)
    return f'{seconds // 60}m {seconds % 60}s' if seconds >= 60 else f'{seconds}s'


def _wording(checks):
    counts = {state: sum(check['state'] == state for check in checks) for state in STATES}
    state = next((word for word, found in [('failed', counts['failed']),
                                           ('running', counts['running'] or counts['waiting'])] if found),
                 'passed' if checks and counts['passed'] == len(checks) else 'unknown')
    parts = [f"{counts['passed']} of {len(checks)} passed"] if counts['passed'] else []
    parts.extend(f'{counts[key]} {word}' for key, word in [('failed', 'failed'), ('running', 'running'), ('waiting', 'waiting'),
                 ('skipped', 'skipped or cancelled'), ('unknown', 'unknown')] if counts[key])
    return state, ', '.join(parts) if parts else 'Unknown — no checks reported', counts


def _main_commit(root, github, tested):
    """The newest commit of the main branch: GitHub's, or this copy's when it continues from that and was checked."""
    there = next((run for run in github if run['main']), None)
    branches = [there['branch']] if there else ['main', 'master']
    here = next(filter(None, (_git(root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + name)
                              for name in branches)), None)
    if there is None or here == there['commit']:
        return here
    ahead = here in tested and _git(root, 'merge-base', there['commit'], here) == there['commit']
    return here if ahead else there['commit']


def merge(local, github, stories, now, main_commit=None):
    """A commit owns one row. Latest observation of each named check wins."""
    by_commit = {}
    by_branch = {}
    for run in github:
        if run['pr'] is not None:
            by_branch.setdefault(run['branch'], set()).update(run['paths'])
    for run in sorted([*local, *github], key=lambda run: (run['updatedAt'], run['where'], run.get('id', ''))):
        row = by_commit.setdefault(run['commit'], {'commit': run['commit'], 'branch': run['branch'],
            'updatedAt': run['updatedAt'], 'commitAt': run['commitAt'], 'checks': {}, 'paths': set(), 'prs': {}, 'messages': set(),
            'main': False, 'places': set()})
        row['updatedAt'] = max(row['updatedAt'], run['updatedAt'])
        row['commitAt'] = max(row['commitAt'], run['commitAt'])
        row['main'] = run['commit'] == main_commit
        if run.get('pr') or run.get('main') or not row['prs'] and not row['main']:
            row['branch'] = run['branch']
        row['places'].add(run['where'])
        row['paths'].update(run.get('paths', []))
        row['paths'].update(by_branch.get(run['branch'], ()))
        if run.get('pr'):
            row['prs'][run['pr']['number']] = run['pr']
        if run.get('message'):
            row['messages'].add(run['message'])
        for check in run['checks']:
            previous = row['checks'].get(check['name'])
            if previous is None or check['updatedAt'] >= previous['updatedAt']:
                row['checks'][check['name']] = check
    rows = []
    for row in by_commit.values():
        checks = sorted(row['checks'].values(), key=lambda check: (STATES.index(check['state']), check['name']))
        state, words, counts = _wording(checks)
        prs = [row['prs'][number] for number in sorted(row['prs'])]
        recent = now - row['updatedAt'] <= WEEK
        attention = row['main'] or recent and any(not pr['draft'] for pr in prs)
        # The PR's head decides attention; an older local commit is still listed.
        identities = [story for path in sorted(row['paths']) for story in stories.get(path, [])]
        places = sorted({check['where'] for check in checks if check['where']} or row['places'])
        where = ', '.join(places)
        rows.append({'commit': row['commit'], 'branch': row['branch'], 'prs': prs,
                     'stories': sorted({story['id']: story for story in identities}.values(), key=lambda story: story['id']),
                     'where': where, 'age': _age(now - row['updatedAt']), 'updatedAt': row['updatedAt'],
                     'commitAt': row['commitAt'],
                     'state': state, 'summary': words + ', on ' + where,
                     'message': '; '.join(sorted(row['messages'])), 'attention': attention, 'failing': counts['failed'] if attention else 0,
                     'running': counts['running'] + counts['waiting'] if recent else 0,
                     'done': counts['passed'] + counts['failed'] + counts['skipped'], 'total': len(checks),
                     'checks': [{**check, 'time': '' if check['state'] == 'waiting' else _duration(check['seconds'])} for check in checks]})
    rows.sort(key=lambda row: (STATES.index(row['state']), -row['updatedAt'], row['commit']))
    return rows


def payload(root, github_enabled=True, *, stories=None, refresh=False, now=None):
    now = time.time() if now is None else now
    folder = directory(root)
    repo = github_repo(root) if folder is not None and github_enabled is True else None
    local = read_local(folder, now)
    answer = _snapshot(folder, repo) if repo else None
    if repo and refresh:
        _schedule(root, folder, repo, answer, now)
    message, github = '', []
    if repo:
        if answer is None:
            message = 'GitHub answer pending (unknown)' if _gh_path() else 'gh is not installed (unknown)'
        else:
            message = 'GitHub answer ' + _age(now - answer['at'])
            if answer['message']:
                message += ' · ' + answer['message'] + ' (unknown)'
            if now - answer['at'] > STALE:
                message += ' · stale (unknown)'
            github = answer['runs']
            if answer['message'] or now - answer['at'] > STALE:
                for run in github:
                    run['message'] = message
                    for check in run['checks']:
                        check['state'] = 'unknown'
    if answer and answer['more']:
        message += f' · only the newest {MAX_PRS} pull requests were read'
    rows = merge(local, github, stories or {}, now, _main_commit(root, github, {run['commit'] for run in local}) if local or github else None)
    silent = sum(len(row['prs']) for row in rows if not row['total'])
    rows = [row for row in rows if row['total']]
    if silent:
        message += f" · {silent} pull request{' reports' if silent == 1 else 's report'} no checks"
    if repo:
        for row in rows:
            for check in row['checks']:
                if check['state'] == 'failed' and not check['url']:
                    check['url'] = f"https://github.com/{repo}/commit/{row['commit']}/checks"
    failing = sum(row['failing'] for row in rows)
    running = sum(row['running'] for row in rows)
    words = []
    if failing:
        words.append(f'{failing} failing')
    if running:
        active = [row for row in rows if row['running']]
        words.append(f"{sum(row['done'] for row in active)} of {sum(row['total'] for row in active)} done")
    newest = {}
    for row in sorted(rows, key=lambda row: (-row['commitAt'], -row['updatedAt'], row['commit'])):
        for story in row['stories']:
            newest.setdefault(story['id'], {'commit': row['commit'], 'summary': row['summary']})
    relevant = [row for row in rows if row.pop('attention')]
    github_known = not repo or (answer is not None and not answer['message'] and not answer['more'] and now - answer['at'] <= STALE)
    known = github_known and bool(relevant) and all(check['state'] != 'unknown' for row in relevant for check in row['checks'])
    return {'chip': ' · '.join(words), 'failing': failing if failing or known else None, 'message': message,
            'runs': rows, 'stories': newest}


def story_paths(items):
    paths = {}
    for item in items:
        path = item.source.get('path')
        if _text(path, 1024) and _text(item.id, 512) and _text(item.title, 1024):
            paths.setdefault(path, []).append({'id': item.id, 'title': item.title})
    return paths


def command(args):
    try:
        root = Path(args.root).resolve()
        if args.checks_action == 'start':
            print(start(root, args.commit, args.name, args.where))
        elif args.checks_action == 'set':
            set_check(root, args.run, args.check, args.state, args.seconds)
        else:
            finish(root, args.run)
        return 0
    except (ValueError, OSError) as exc:
        print(f'checks: {exc}', file=sys.stderr)
        return 2
