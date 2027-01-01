"""The local and GitHub checks overlay (intake-ci-overlay amendment)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time

import pytest

from vizzer import checks
from vizzer.cli import main
from vizzer.config import Config, DEFAULTS
from vizzer.model import Graph, Item
from vizzer.render import render_all


def git(root, *args):
    return subprocess.run(['git', '-C', str(root), *args], check=True,
                          capture_output=True, text=True).stdout.strip()


@pytest.fixture
def repo(tmp_path):
    root = tmp_path / 'repo'
    root.mkdir()
    git(root, 'init', '-b', 'main')
    git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com',
        'commit', '--allow-empty', '-m', 'Initial')
    return root, git(root, 'rev-parse', 'HEAD')


def record(root, run):
    return checks.directory(root) / (run + '.json')


def local(root, now=None):
    return checks.payload(root, False, now=now)


def wait_for(predicate, timeout=3):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(.01)
    raise AssertionError('refresh did not finish')


@pytest.fixture
def fake_gh(repo, tmp_path, monkeypatch):
    if os.name == 'nt':
        pytest.skip('fake executable fixture uses a Unix shebang')
    root, sha = repo
    git(root, 'remote', 'add', 'origin', 'https://github.com/example/checks.git')
    bin_dir = tmp_path / 'bin'
    bin_dir.mkdir()
    gh = bin_dir / 'gh'
    gh.write_text(f'#!{sys.executable}\n' + '''import json, os, sys, time
from pathlib import Path
folder = Path(__file__).parent
mode = json.loads((folder / 'reply.json').read_text())
with (folder / 'calls').open('a') as stream:
    stream.write(json.dumps(sys.argv[1:]) + '\\n')
assert sys.stdin.read() == ''
if 'commits' in ' '.join(sys.argv):  # with 100 pull requests GitHub refuses the whole question
    sys.exit('GraphQL: requesting up to 1,000,000 possible nodes')
if mode.get('gate') and sys.argv[1] == 'pr':
    while not (folder / 'release').exists():
        time.sleep(.02)
if mode.get('delay'):
    time.sleep(mode['delay'])
if mode.get('error'):
    print(mode['error'], file=sys.stderr)
    sys.exit(1)
if mode.get('malformed'):
    print('{')
else:
    print(json.dumps(mode['prs'] if sys.argv[1] == 'pr' else mode['main']))
''', encoding='utf-8')
    gh.chmod(0o755)
    monkeypatch.setenv('PATH', str(bin_dir) + os.pathsep + os.environ['PATH'])

    def reply(prs=None, main_checks=None, main_commit=sha, **extra):
        mode = {'prs': prs or [], 'main': {'data': {'repository': {'defaultBranchRef': {
            'name': 'main', 'target': {'oid': main_commit, 'statusCheckRollup': {'contexts': {
                'pageInfo': {'hasNextPage': False}, 'nodes': main_checks or []}}}}}}}, **extra}
        (bin_dir / 'reply.json').write_text(json.dumps(mode))
    reply()
    return bin_dir, reply


def pr(sha, *, branch='feature', body='Spec: docs/one.md', draft=False, entries=None):
    return {'number': 1, 'title': 'A change', 'body': body, 'url': 'https://github.com/example/checks/pull/1',
            'isDraft': draft, 'headRefOid': sha, 'headRefName': branch,
            'statusCheckRollup': entries or []}


def gh_check(name='lint', state='SUCCESS', **extra):
    return {'context': name, 'state': state, **extra}


def refresh(root):
    checks._refresh(root, checks.directory(root), checks.github_repo(root))
    return checks.payload(root)


def test_a_run_is_written_whole_and_shared_by_every_worktree(repo, tmp_path, capsys):
    root, sha = repo
    other = tmp_path / 'other'
    git(root, 'worktree', 'add', '--detach', str(other), sha)
    assert main(['checks', 'start', '--root', str(root), '--commit', sha,
                 '--name', 'lint', '--name', 'unit', '--where', 'computer']) == 0
    run = capsys.readouterr().out.strip()
    path = record(root, run)
    assert path == record(other, run)
    assert json.loads(path.read_text())['finishedAt'] is None
    gate = threading.Barrier(3)
    errors = []

    def update(name):
        try:
            gate.wait(timeout=2)
            checks.set_check(other, run, name, 'passed', 3)
        except Exception as exc:
            errors.append(exc)

    workers = [threading.Thread(target=update, args=(name,)) for name in ('lint', 'unit')]
    for worker in workers:
        worker.start()
    gate.wait(timeout=2)
    while any(worker.is_alive() for worker in workers):
        current = json.loads(path.read_bytes())
        assert current['schema'] == 1 and len(current['checks']) == 2
    for worker in workers:
        worker.join()
    assert not errors
    assert main(['checks', 'finish', '--root', str(other), run]) == 0
    data = json.loads(path.read_bytes())
    assert data['commit'] == sha and data['branch'] == 'main' and data['where'] == 'computer'
    assert data['finishedAt'] and [c['state'] for c in data['checks']] == ['passed', 'passed']
    assert local(root)['runs'][0]['state'] == 'passed'


def test_names_and_ids_never_become_paths(repo):
    root, sha = repo
    for name in ('../outside', '/absolute', 'bad\nname', 'x' * 257, ''):
        with pytest.raises(ValueError):
            checks.start(root, sha, [name])
    with pytest.raises(ValueError):
        checks.start(root, sha, ['same', 'same'])
    run = checks.start(root, sha, ['build / lint'])
    assert list(checks.directory(root).glob('*.json')) == [record(root, run)]
    for bad in ('../outside', '/absolute', 'a' * 33, 'github'):
        with pytest.raises(ValueError):
            checks.finish(root, bad)
    with pytest.raises(ValueError):
        checks.set_check(root, run, '../../outside', 'passed')
    with pytest.raises(ValueError):
        checks.set_check(root, run, 'build / lint', 'passed', float('nan'))
    assert not (checks.directory(root).parent / 'outside.json').exists()
    assert local(root)['runs'][0]['state'] == 'running'


def test_a_run_that_stopped_reporting_is_unknown(repo):
    root, sha = repo
    run = checks.start(root, sha, ['lint'])
    checks.set_check(root, run, 'lint', 'passed')
    updated = json.loads(record(root, run).read_bytes())['updatedAt']
    result = local(root, updated + checks.STOPPED + 1)
    assert result['runs'][0]['state'] == 'unknown'
    assert result['runs'][0]['message'] == 'stopped reporting'
    assert result['chip'] == '' and result['failing'] is None


def test_old_runs_are_not_read_and_start_removes_them(repo):
    root, sha = repo
    run = checks.start(root, sha, ['lint'])
    checks.finish(root, run)
    path = record(root, run)
    data = json.loads(path.read_bytes())
    for key in ('startedAt', 'updatedAt', 'finishedAt'):
        data[key] -= checks.WEEK + 1
    checks._write(path, data)
    assert local(root)['runs'] == [] and path.exists()
    new = checks.start(root, sha, ['unit'])
    assert not path.exists() and record(root, new).exists()


def test_skipped_and_missing_checks_are_never_a_pass(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    run = checks.start(root, sha, ['lint', 'unit', 'format'])
    checks.set_check(root, run, 'lint', 'passed')
    checks.set_check(root, run, 'unit', 'skipped')
    checks.finish(root, run)
    result = local(root)['runs'][0]
    assert result['state'] == 'unknown' and '1 of 3 passed' in result['summary']
    assert result['failing'] == result['running'] == 0
    reply(main_checks=[gh_check('lint'), {'name': 'format', 'status': 'COMPLETED', 'conclusion': 'CANCELLED'}])
    result = refresh(root)['runs'][0]
    assert result['state'] == 'unknown' and result['failing'] == 0
    assert {check['name'] for check in result['checks']} == {'lint', 'unit', 'format'}


def test_each_github_problem_has_its_own_words_and_is_unknown(repo, fake_gh, monkeypatch):
    root, _ = repo
    bin_dir, reply = fake_gh
    reply(main_checks=[gh_check()])
    assert refresh(root)['runs'][0]['state'] == 'passed'
    path = checks.directory(root) / 'github.json'
    def expire():
        snapshot = json.loads(path.read_bytes())
        snapshot['at'] -= checks.REFRESH + 1
        checks._write(path, snapshot)
    cases = [({'error': 'please run gh auth login'}, 'not signed in'),
             ({'error': 'HTTP 403'}, 'no access'), ({'malformed': True}, 'unreadable'),
             ({'delay': 1}, 'timed out')]
    for mode, words in cases:
        expire()
        reply(**mode)
        with monkeypatch.context() as patch:
            if 'delay' in mode:
                patch.setattr(checks, 'GH_TIMEOUT', .2)
            result = refresh(root)
        assert words in result['message'] and result['runs'][0]['state'] == 'unknown'
        assert result['chip'] == ''
    expire()
    with monkeypatch.context() as patch:
        patch.setenv('PATH', str(bin_dir / 'missing'))
        patch.setattr(checks, 'GH_PLACES', ())
        checks._refresh(root, path.parent, 'example/checks')
    result = checks.payload(root)
    assert 'not installed' in result['message'] and result['runs'][0]['state'] == 'unknown'
    # A once-good answer ages out even without another request.
    reply(main_checks=[gh_check()])
    expire()
    assert refresh(root)['runs'][0]['state'] == 'passed'
    at = json.loads(path.read_bytes())['at']
    stale = checks.payload(root, now=at + checks.STALE + 1)
    assert '10m ago' in stale['message'] and 'stale' in stale['message']
    assert stale['runs'][0]['state'] == 'unknown'


def test_the_last_answer_returns_at_once_while_one_refresh_runs(repo, fake_gh):
    root, _ = repo
    bin_dir, reply = fake_gh
    reply(main_checks=[gh_check()])
    assert refresh(root)['runs'][0]['state'] == 'passed'
    path = checks.directory(root) / 'github.json'
    snapshot = json.loads(path.read_bytes())
    snapshot['at'] -= checks.REFRESH + 1
    checks._write(path, snapshot)
    reply(main_checks=[gh_check(state='FAILURE')], gate=True)
    calls = bin_dir / 'calls'
    before = len(calls.read_text().splitlines())
    try:
        started = time.monotonic()
        first = checks.payload(root, refresh=True)
        assert time.monotonic() - started < .5
        assert first['runs'][0]['state'] == 'passed' and '1m ago' in first['message']
        wait_for(lambda: len(calls.read_text().splitlines()) == before + 1)
        for _ in range(3):
            assert checks.payload(root, refresh=True)['runs'][0]['state'] == 'passed'
        assert len(calls.read_text().splitlines()) == before + 1
    finally:
        (bin_dir / 'release').touch()
    wait_for(lambda: path.parent not in checks._refreshing)
    assert checks.payload(root, refresh=True)['runs'][0]['state'] == 'failed'
    assert len(calls.read_text().splitlines()) == before + 2


def test_gh_is_found_by_a_service_with_a_short_path(repo, fake_gh, monkeypatch):
    # A background service starts with /usr/bin and little else; gh is usually elsewhere.
    root, _ = repo
    bin_dir, reply = fake_gh
    reply(main_checks=[gh_check()])
    which = checks.shutil.which  # git may share a folder with gh, so the PATH itself stays
    monkeypatch.setattr(checks.shutil, 'which', lambda name, mode=os.F_OK | os.X_OK, path=None:
                        None if name == 'gh' and path is None else which(name, mode, path))
    monkeypatch.setattr(checks, 'GH_PLACES', (str(bin_dir),))
    assert refresh(root)['runs'][0]['state'] == 'passed'


def test_checks_not_begun_are_waiting_and_progress_counts_what_is_done(repo):
    root, sha = repo
    run = checks.start(root, sha, ['lint', 'unit', 'format'])
    assert local(root)['chip'] == '0 of 3 done' and local(root)['runs'][0]['summary'].startswith('3 waiting')
    checks.set_check(root, run, 'lint', 'passed')
    checks.set_check(root, run, 'unit', 'running')
    result = local(root)
    assert result['chip'] == '1 of 3 done' and result['runs'][0]['state'] == 'running'
    assert '1 running, 1 waiting' in result['runs'][0]['summary']
    checks.finish(root, run)
    result = local(root)
    assert result['chip'] == '' and '2 unknown' in result['runs'][0]['summary']


def test_an_older_commit_of_the_main_branch_needs_no_attention(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    run = checks.start(root, sha, ['lint'])
    checks.set_check(root, run, 'lint', 'failed')
    checks.finish(root, run)
    assert local(root)['failing'] == 1
    reply(main_checks=[gh_check()], main_commit='e' * 40)  # main moved on and passes there
    result = refresh(root)
    assert result['chip'] == '' and result['failing'] == 0
    assert {row['commit']: row['state'] for row in result['runs']} == {sha: 'failed', 'e' * 40: 'passed'}


def test_a_pull_request_left_alone_for_a_week_is_listed_and_not_counted(repo, fake_gh):
    root, _ = repo
    _, reply = fake_gh
    for days, state, chip in ((1, 'FAILURE', '1 failing'), (8, 'FAILURE', ''), (1, 'PENDING', '0 of 1 done'), (8, 'PENDING', '')):
        at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - days * 86400))
        reply([pr('f' * 40, entries=[gh_check(state=state, startedAt=at)])])
        (checks.directory(root) / 'github.json').unlink(missing_ok=True)
        result = refresh(root)
        assert result['chip'] == chip and len(result['runs']) == 1


def commit(root, text, when):
    subprocess.run(['git', '-C', str(root), '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com',
                    'commit', '--allow-empty', '-m', text], check=True, capture_output=True,
                   env={**os.environ, 'GIT_COMMITTER_DATE': when, 'GIT_AUTHOR_DATE': when})
    return git(root, 'rev-parse', 'HEAD')


def test_only_the_newest_commit_of_the_main_branch_counts(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    reply(main_checks=[gh_check(state='FAILURE')])
    assert refresh(root)['failing'] == 1
    # The repair is committed here and passes; its clock is behind, which decides nothing.
    fixed = commit(root, 'Repair', '2020-01-01T00:00:00Z')
    assert checks.payload(root)['failing'] == 1, 'nothing is known of the repair yet'
    run = checks.start(root, fixed, ['lint'])
    checks.set_check(root, run, 'lint', 'passed')
    checks.finish(root, run)
    assert checks.payload(root)['failing'] == 0
    broken = commit(root, 'Broken again', '2019-01-01T00:00:00Z')
    run = checks.start(root, broken, ['lint'])
    checks.set_check(root, run, 'lint', 'failed')
    checks.finish(root, run)
    assert checks.payload(root)['failing'] == 1


def test_two_checks_of_one_name_never_hide_a_failure(repo, fake_gh):
    root, _ = repo
    _, reply = fake_gh
    def named(workflow, conclusion, at):
        return {'name': 'build', 'workflowName': workflow, 'status': 'COMPLETED', 'conclusion': conclusion,
                'startedAt': at, 'completedAt': at}
    now = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    old = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 60))
    # Run again, a workflow's newest answer counts, as on GitHub. Without a workflow nothing says it is a rerun.
    reply([pr('f' * 40, entries=[named('Mac', 'FAILURE', old), named('Linux', 'SUCCESS', now), named('Linux', 'FAILURE', old),
                                 gh_check('size', 'ODD', startedAt=old), gh_check('size', startedAt=now)])])
    row = refresh(root)['runs'][0]
    assert {check['name']: check['state'] for check in row['checks']} == {
        'Mac / build': 'failed', 'Linux / build': 'passed', 'size': 'unknown'}


def test_more_pull_requests_than_were_read_is_not_nothing_failing(repo, fake_gh, monkeypatch):
    root, _ = repo
    _, reply = fake_gh
    monkeypatch.setattr(checks, 'MAX_PRS', 1)
    reply([pr('f' * 40, entries=[gh_check()])])
    result = refresh(root)
    assert result['failing'] is None and 'only the newest 1' in result['message']


def test_a_story_names_the_newest_commit_not_the_newest_check(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    git(root, 'checkout', '-b', 'feature')
    older = commit(root, 'First', '2026-01-01T00:00:00Z')
    head = commit(root, 'Second', '2026-01-02T00:00:00Z')
    at = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    reply([pr(older, entries=[gh_check(startedAt=at)])])  # the pushed commit, checked just now
    run = checks.start(root, head, ['lint'])
    checks.set_check(root, run, 'lint', 'failed')
    refresh(root)
    items = [Item(id='story:one', title='One', source={'path': 'docs/one.md'})]
    assert checks.payload(root, stories=checks.story_paths(items))['stories']['story:one']['commit'] == head


def test_a_report_gives_up_when_another_process_keeps_the_file(repo, monkeypatch):
    root, sha = repo
    run = checks.start(root, sha, ['lint'])
    monkeypatch.setattr(checks, 'LOCK_WAIT', .2)
    with checks.exclusive_file_lock(checks.directory(root) / 'runs.lock'):
        started = time.monotonic()
        with pytest.raises(OSError):
            checks.set_check(root, run, 'lint', 'passed')
        assert time.monotonic() - started < 2


def test_pull_requests_without_checks_are_counted_not_listed(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    reply([pr('f' * 40)], main_checks=[gh_check(startedAt='2026-10-18T19:01:27Z')])
    result = refresh(root)
    assert [row['commit'] for row in result['runs']] == [sha]
    assert '1 pull request reports no checks' in result['message'] and result['failing'] == 0
    assert result['runs'][0]['checks'][0]['time'] == 'time not recorded'  # a posted status has one time only


def test_one_commit_known_twice_is_shown_once(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    run = checks.start(root, sha, ['lint', 'unit'], where='computer')
    checks.set_check(root, run, 'lint', 'passed')
    checks.set_check(root, run, 'unit', 'running')
    reply(main_checks=[gh_check('lint', 'FAILURE', targetUrl='https://github.com/example/checks/actions/runs/1')])
    result = refresh(root)
    assert len(result['runs']) == 1
    row = result['runs'][0]
    assert row['state'] == 'failed' and result['chip'] == '1 failing · 1 of 2 done'
    assert {check['name']: check['where'] for check in row['checks']} == {'lint': 'GitHub', 'unit': 'computer'}
    checks.set_check(root, run, 'lint', 'passed')
    assert checks.payload(root)['runs'][0]['state'] == 'running'


def test_a_pull_request_maps_to_stories_by_its_spec_lines_only(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    git(root, 'checkout', '-b', 'decoy')
    git(root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.com',
        'commit', '--allow-empty', '-m', 'Feature')
    head = git(root, 'rev-parse', 'HEAD')
    run = checks.start(root, head, ['lint'])
    checks.set_check(root, run, 'lint', 'failed')
    reply([pr('f' * 40, branch='decoy', body='Spec: `docs/one.md`\nSpec: docs/other.md\nSee docs/decoy.md',
              draft=True, entries=[gh_check()])])
    refresh(root)
    items = [Item(id='story:actual', title='Actual', source={'path': 'docs/one.md'}),
             Item(id='story:other', title='Other', source={'path': 'docs/other.md'}),
             Item(id='story:decoy', title='Decoy', source={'path': 'docs/decoy.md'})]
    result = checks.payload(root, stories=checks.story_paths(items))
    rows = {row['commit']: row for row in result['runs']}
    assert {story['id'] for story in rows[head]['stories']} == {'story:actual', 'story:other'}
    assert {story['id'] for story in rows['f' * 40]['stories']} == {'story:actual', 'story:other'}
    assert sha not in rows and 'story:decoy' not in result['stories']
    assert result['chip'] == ''  # a failure on a draft's branch needs no chip


def test_rendered_files_hold_no_check_results(repo, fake_gh):
    root, sha = repo
    _, reply = fake_gh
    secret = 'CHECK_RESULT_FIXTURE_7A'
    run = checks.start(root, sha, [secret])
    checks.set_check(root, run, secret, 'failed')
    reply(main_checks=[gh_check(secret)])
    refresh(root)
    config = Config(DEFAULTS)
    graph = Graph(items=[], groups=[], vocab=config.vocab)
    pages = render_all(graph, config, root, only={'constellation'})
    assert pages and all(secret not in text and run not in text for text in pages.values())
    assert checks.payload(root)['runs'][0]['checks'][0]['name'] == secret


def test_github_is_not_asked_when_off_or_for_another_host(repo, fake_gh):
    root, _ = repo
    bin_dir, _ = fake_gh
    folder = checks.directory(root)
    assert checks.payload(root, False, refresh=True)['message'] == ''
    git(root, 'remote', 'set-url', 'origin', 'https://github.com.example.org/example/checks.git')
    assert checks.payload(root, refresh=True)['message'] == ''
    assert not (bin_dir / 'calls').exists() and folder not in checks._refreshing
