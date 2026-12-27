# Keep a long workstream discussion in sealed segments

> Status: building
> Deps: none
> Release: R3
> Tags: workstreams, migration, storage

## Owner intent

Ryder, 27 Dec 2026: "can you use codex to migrate illdraw?" A project moving to the shared
Vizzer may already keep its workstreams in the segmented (schema-2) form its own copy of the
engine wrote. The shared engine refuses that file, so the project would open with no
workstreams at all.

## Who uses it

The owner reading the Workstreams view daily, and agents posting to it. Today they stay on
the project's own older engine, without the shared version's themes, reader or text size.

## Acceptance

- **Reads both forms.** A schema-1 file works as before. A schema-2 file opens
  together with the earlier segments it links back to. The Workstreams view, the served API and
  the graph show every discussion, oldest first, sealed and current.
- **Seals on request.** `vizzer workstreams rollover` copies the exact current file to
  `workstream-journal/revision-<n>-<sha256>.json` beside it, then starts an empty discussion
  segment linked to it. Workstream definitions carry over. A sealed file is never edited.
- **Adding keeps the form.** Posting to or editing a schema-2 file keeps it schema 2 with
  its link. Current discussions cannot be dropped or rewritten. A reply may name a sealed
  discussion, and an id used in any segment cannot be used again.
- **Refuses what it cannot trust, changing nothing.** A sealed file that is missing,
  altered, reached through a symlink, outside the project, or part of a loop stops the read
  with a reason. So does a journal over its limits (64 segments, 512 MB).
- **A failed refresh restores the file byte for byte**, in either form.
- **Stays a size Git hosts accept.** Once a file has been sealed,
  the new one keeps its latest 20 history entries (an unsealed file still keeps 100), because
  each holds the full state. A segment holds up to 1,500 discussions.
- **A reviewed test packet keeps its author.** Progress on a packet already published is
  accepted only from its first author; others reply instead.
- **Retired Story ids** in any segment still resolve through the project's alias file, and
  a sealed file keeps the ids as written.
- **Large sealed segments do not slow every request.** A sealed file is read and checked once
  per process, and again only if the file on disk changes.

## Non-goals

- Rolling over automatically.
- Packing or deleting sealed segments.
- The older engine's packet export command.

## Named tests

- `tests/test_workstream_journal.py`

## Approval

- 2026-12-27: written as a needed step of the migration Ryder directed (quote above), for
  their review.
