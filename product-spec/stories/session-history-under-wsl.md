# Session history finds Windows sessions under WSL

> Status: building
> Deps: [session-history-upstream-integration](session-history-upstream-integration.md)
> Release: R2
> Tags: upstream, session-history, windows

## Problem

The engine needs Unix file locks, so on Windows it runs under WSL. Claude, Codex
and Git usually run on Windows. Session history looked only in the Linux home, so
it found no transcripts. Sessions it could have read were refused as well: their
working directories are drive paths (`G:\work\project`), and Git under WSL cannot
follow the pointers of worktrees that Git for Windows created.

## Origin

Fixed first in a downstream copy of the engine. Upstream had the same
`session_history.py`, so the behavior was absent here. The code holds no
project-specific assumptions.

## Acceptance

- Under WSL, sessions are read from the Linux home and from every Windows profile
  on drive C that holds Claude or Codex transcripts. `session_history.homes`
  replaces that discovery with the listed homes.
- Drive paths match the mounted checkout with either drive-letter case. The WSL
  mount table decides where a drive is.
- A worktree created by Git for Windows is admitted only when the served
  repository's own worktree record points back at it. Sibling repositories,
  removed worktrees and copied `.git` files stay out.
- A session whose working directory is missing, relative, drive-relative, UNC
  or on an unmounted drive is never admitted; `..` stops at the drive root.
- The Codex title database is read without locking it or adding files beside it,
  and relabels only sessions from its own profile and project.
- A profile that cannot be listed is counted unreadable; the scan goes on. A
  profile that is no longer read takes its sessions out of the cache.
- Under WSL, two projects served from `.` do not share one cache.
- On Linux and macOS, homes, path comparison and cache location do not change.

## Not included

- Transcripts in a Windows profile outside drive C, unless `homes` names it.
- Recognizing a project's own Story path layout in messages.

## Named tests

`tests/test_session_history_wsl.py`. The fixtures build made-up drives in a
temporary folder, so the tests run on any system and read no real transcript.
