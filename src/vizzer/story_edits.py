"""Owner edits to a story: saved to the story's own file, with the text they replaced kept."""
from contextlib import contextmanager
from datetime import datetime, timezone
import difflib
import hashlib
import json
from pathlib import Path
import os
import re
import secrets

from .story_files import open_nofollow


class StoryEditConflict(ValueError):
    pass


CHANGED = ('The story file changed after you opened it. Your draft is kept in this browser; '
           'nothing was overwritten.')


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def edit_path(root, story_id):
    folder = root / 'vizzer/story-edits'
    if folder.is_symlink() or not folder.resolve().is_relative_to(root.resolve()):
        raise ValueError('Story edits directory must stay inside the project')
    path = folder / (digest(story_id) + '.json')
    if path.is_symlink():
        raise ValueError('Story edit ledger must not be a symlink')
    return path


def read_edit(root, story_id, source):
    return _read(root, story_id, source)[0]


def _read(root, story_id, source):
    """The editor's state, the story's path, and the exact bytes of it and its history (or None)."""
    if not story_id.startswith('story:') or source.suffix != '.md':
        raise ValueError('Only Markdown stories can be edited')
    project = root.resolve()
    relative, history = _named(root, source), _inside(root, edit_path(root, story_id))
    _before_open(source)
    raw = _bytes(project, relative)
    try:
        kept = _bytes(project, history)
    except FileNotFoundError:
        kept = None
    ledger = _ledger(kept, story_id)
    current = _browser_text(raw.decode('utf-8'))
    latest = ledger['revisions'][-1] if ledger['revisions'] else None
    return (dict(storyId=story_id, sourcePath=str(relative), source=current, sourceHash=digest(current),
                 revision=ledger['revision'], latest=latest), relative, raw, kept)


def _ledger(kept, story_id):
    ledger = json.loads(kept) if kept else {'schema': 1, 'storyId': story_id, 'revision': 0, 'revisions': []}
    if ledger.get('storyId') != story_id:
        raise ValueError('Story edit ledger identity mismatch')
    return ledger


def save_edit(root, story_id, source, body):
    if set(body) != {'storyId', 'expectedSourceHash', 'expectedRevision', 'text'}:
        raise ValueError('Expected storyId, expectedSourceHash, expectedRevision and text')
    state, relative, raw, kept = _read(root, story_id, source)
    if isinstance(body['expectedRevision'], bool) or not isinstance(body['expectedRevision'], int):
        raise ValueError('expectedRevision must be an integer')
    if body['expectedSourceHash'] != state['sourceHash'] or body['expectedRevision'] != state['revision']:
        raise StoryEditConflict(CHANGED)
    text = body['text']
    if not isinstance(text, str) or not text.strip() or len(text.encode('utf-8')) > 200000:
        raise ValueError('Story must contain 1–200000 UTF-8 bytes')
    if text == state['source']:
        raise ValueError('No changes to save')
    ledger = _ledger(kept, story_id)
    entry = dict(revision=state['revision'] + 1, status='saved',
                 submittedAt=datetime.now(timezone.utc).isoformat(), submittedBy='owner',
                 sourcePath=state['sourcePath'], baseHash=state['sourceHash'], editedHash=digest(text),
                 original=state['source'], edited=text,
                 diff=''.join(difflib.unified_diff(state['source'].splitlines(True), text.splitlines(True),
                                                fromfile=state['sourcePath'], tofile=state['sourcePath']+' (owner revision)')))
    ledger['revision'] = entry['revision']; ledger['revisions'].append(entry)
    path = edit_path(root, story_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    project, history = root.resolve(), _inside(root, path)
    with _folder(project, relative.parent) as stories, _folder(project, history.parent) as edits:
        with _drafts() as draft:
            # Everything that needs disk space is written first, the way back included.
            # After this, only renames are left.
            story = draft(stories, _with_line_endings_of(raw, text), _mode(stories, relative.name))
            record = draft(edits, (json.dumps(ledger, ensure_ascii=False, indent=2) + '\n').encode('utf-8'),
                           _mode(edits, history.name))
            undo = None if kept is None else draft(edits, kept, _mode(edits, history.name))
            # The replaced text is kept before the story changes, so no edit can lose it.
            _rename(edits, record, history.name)
            try:
                # Other programs do not take our lock, so look again right before the rename.
                # The text is compared last, through the folder that is written to.
                if (not _same_folder(project, relative.parent, stories)
                        or _bytes(stories, Path(relative.name)) != raw):
                    raise StoryEditConflict(CHANGED)
                _rename(stories, story, relative.name)
            except (OSError, ValueError) as error:
                if undo is None:
                    os.unlink(history.name, dir_fd=edits)
                else:
                    _rename(edits, undo, history.name)
                if isinstance(error, FileNotFoundError):
                    raise StoryEditConflict(CHANGED) from error
                raise
    return dict(revision=entry['revision'], status='saved', sourcePath=state['sourcePath'],
                path=str(path.relative_to(root)))


def _before_open(path):
    """Seam for tests: runs between checking a path and opening it."""


def _inside(root, path):
    return path.resolve().relative_to(root.resolve())


def _named(root, source):
    """The story's path as it was named. Resolving it again could lead to another file."""
    for base in (root.resolve(), root):
        if source.is_relative_to(base):
            relative = source.relative_to(base)
            if '..' not in relative.parts:
                return relative
    raise ValueError('Story source must stay inside the project')


def _bytes(folder, relative):
    """Read a file by walking to it from a folder, following no symlink on the way."""
    if isinstance(folder, int):
        fd = os.open(relative.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
    else:
        fd = open_nofollow(folder, relative)
    with os.fdopen(fd, 'rb') as stream:
        return stream.read()


@contextmanager
def _folder(project, relative):
    """Hold a folder open, so files are made and renamed in it wherever its path later points."""
    flags = os.O_RDONLY | os.O_DIRECTORY | getattr(os, 'O_CLOEXEC', 0)
    fd = os.open(project, flags)
    try:
        for part in relative.parts:
            deeper = os.open(part, flags | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = deeper
        yield fd
    finally:
        os.close(fd)


def _same_folder(project, relative, fd):
    with _folder(project, relative) as now:
        return os.path.samestat(os.fstat(now), os.fstat(fd))


def _mode(folder, name):
    try:
        return os.stat(name, dir_fd=folder, follow_symlinks=False).st_mode & 0o777
    except FileNotFoundError:
        return 0o600


@contextmanager
def _drafts():
    """Finished files beside the ones they will replace; those not used are removed."""
    made = []

    def draft(folder, content, mode):
        name = '.story-edit-' + secrets.token_hex(8)
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=folder)
        made.append((folder, name))
        with os.fdopen(fd, 'wb') as stream:
            stream.write(content)
            stream.flush()
            os.fchmod(stream.fileno(), mode)
            os.fsync(stream.fileno())
        return name

    try:
        yield draft
    finally:
        for folder, name in made:
            try:
                os.unlink(name, dir_fd=folder)
            except OSError:
                pass  # renamed into place, or not removable; the save's own outcome is what counts


def _rename(folder, name, target):
    os.replace(name, target, src_dir_fd=folder, dst_dir_fd=folder)
    try:
        os.fsync(folder)
    except OSError:
        pass  # the rename has happened; reporting a failure here would be wrong


_LINE = re.compile(r'[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+')


def _browser_text(text):
    """The browser speaks LF."""
    return text.replace('\r\n', '\n').replace('\r', '\n')


def _with_line_endings_of(raw, text):
    """The edited text as bytes. A line that was left alone keeps the ending it had."""
    before = _LINE.findall(raw.decode('utf-8'))
    endings = [line[len(line.rstrip('\r\n')):] for line in before]
    used = [ending for ending in endings if ending]
    usual = max(sorted(set(used)), key=used.count, default='\n')
    after = _LINE.findall(_browser_text(text))
    if len(set(used)) < 2:
        return ''.join(after).replace('\n', usual).encode('utf-8')
    lines = []
    matcher = difflib.SequenceMatcher(None, [_browser_text(line) for line in before], after, autojunk=False)
    for kind, i, i_end, j, j_end in matcher.get_opcodes():
        if kind == 'equal':
            lines += before[i:i_end]
        else:
            for offset, line in enumerate(after[j:j_end]):
                ending = endings[i + offset] if kind == 'replace' and i + offset < i_end else ''
                lines.append(line.replace('\n', ending or usual))
    return ''.join(lines).encode('utf-8')
