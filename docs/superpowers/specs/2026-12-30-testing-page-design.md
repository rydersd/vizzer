# Testing page (design)

Status: proposed, waits for the owner's approval. Nothing is built.
Created: 2026-12-30

## Intent

The owner, 2026-12-30: "need a strategy for human testing. (me) and machine testing where
mechanical tests can be automated ... and human centric testing is targeted at me ... testing
needs to be tracked in vizzer as well to understand coverage and blind spots."

The page answers three questions for one project:

1. What have machines proved, and on which commit?
2. What has the owner judged, and on which build?
3. What has nobody checked?

It also gives the owner one short list to test next.

## Already decided by the owner (2026-12-30)

- The facts are **worked out from records**. Nobody keeps a list
  (`question:testing-coverage-approach`).
- The owner tests **the main jobs plus what changed visibly**, and ten minutes of free use,
  about 20 minutes a session (`question:owner-release-test-scope`).

## Approaches considered

| | Gives | Costs |
|---|---|---|
| **Work it out from records (chosen)** | Cannot drift, works for every project | Each project's test run has to hand over its results once |
| A coverage table kept by hand | Quick to start | Goes out of date unnoticed |
| A separate testing tool | More features | A second place to look, which knows nothing about stories |

## What the owner sees

```
Testing                                             last build tested: 412

  Next for you: 7 rows, about 15 minutes                 [ Start testing ]

  Area        Machines             You                         Blind spots
  Drawing     41 of 50 passed      2 of 6 jobs passed          4
  Colour      12 of 12 passed      not tested                  1
  Export      11 of 18 passed      passed on 398, out of date  9

  Blind spots (14)
    Export PDF        shipped 12 Nov, no test is named
    Colour wheel      changed 3 Dec, you last judged it 25 Oct
    Save a copy       its test is named, but no run is recorded
```

(Made-up figures.)

- An area opens to its stories, and a story shows its tests, their last results and the
  owner's verdicts.
- "Start testing" opens the existing review page at the first row. This page records nothing
  itself.
- A figure that is not known reads as unknown, never as 0 and never as passed.

## Records

### 1. Tests a story names (exists)

Vizzer reads test names from the story's test and acceptance sections: a file path, a file path
with a test name, or a class with a test name. It then looks for that name in the project's test
files. A name marked "(planned)" is not a test yet.

### 2. Test results (new)

One command turns a finished test run into results:

```
vizzer results add <file> --commit <sha> --target <name>
```

- It reads JUnit XML, which pytest, Playwright and most runners already write, and the JSON that
  Apple's `xcresulttool` gives for a Swift run. No project has to invent a format.
- `--target` says where it ran, for example `mac` or `ipad`. The same test can pass on one and
  fail on the other, and both are kept.
- It keeps the newest result for each test and target: passed, failed or skipped, with commit,
  date and duration. Runs can be partial: tests that were not in the run keep their older result.
- The file is `vizzer/test-results.json`, outside git, because it changes with every run.
- A project adds this one line to the end of its test script. That is the one-time change.

### 3. The owner's verdicts (exists)

Vizzer's review plans and run records, unchanged. The main jobs become one review plan per app.
Only a verdict the owner gave counts as the owner's. An agent's run is shown as a machine result
that covers that row.

A project that keeps its verdicts in another form gets a reader for it. Vizzer never rewrites
that project's record.

### 4. Merged changes (exists)

Vizzer already records each merge with its stories, its files and whether it is visible to the
user. This decides what changed since the last check.

## States of one story

| State | Rule, first match wins |
|---|---|
| Failed | The newest result of a named test, or the owner's newest verdict, is a fail |
| Out of date | It passed, and later a merge that names the story landed or a named test's file changed |
| You passed | The owner's newest verdict on it is a pass |
| Waiting for you | Its named tests passed, and it has an open row in a review plan |
| Machine passed | Every named test that exists has passed on at least one target |
| Test exists | A named test is present, and at least one has no recorded result |
| Not checked | No test is named, or none of the named tests exists |

Machine and owner states are worked out separately and shown side by side, so one never hides
the other.

## Blind spots, in this order

1. Failed, with no note or no story that follows it up.
2. Shipped, and no test is named.
3. A test is named, and it does not exist.
4. Shipped with a visible change since the owner's last session, and no review row covers it.
5. Checked, then changed.
6. A test exists, and no run is recorded.
7. A row has waited for the owner for more than 14 days.

Number 6 stays folded into one line until the project has recorded its first results. Otherwise
the first day would list every story.

## The owner's next list

Main jobs not passed on the current build come first, then visible changes with no verdict,
newest first. It holds at most 10 rows; the rest waits and is counted. A row is offered only when
its machine part has passed and nothing unbuilt or undecided is behind it. Mac and iPad are
separate lists.

## Order of building

Each step is merged and usable before the next.

1. The page with machine coverage from named tests, the owner's verdicts, and blind spots 1 to 5
   and 7. No project has to change anything.
2. `vizzer results add`, the results in the page, and blind spot 6. Vizzer's own test run is the
   first to use it.
3. The main jobs as review plans, and "Next for you".
4. One count on the hub's block for each project: rows waiting for the owner to test.
5. Projects that run their own copy of the engine: the hub's engine reads their records and
   shows the page for them.

## Not included

- Running tests from the page.
- Code coverage in percent of lines. It says which lines ran, not whether a feature works.
- Changing any project's test suite, or deciding which tests are good.
- Blocking a merge or a release. The page informs; the owner decides.

## What would make this a failure

- A green figure that nobody can trace to a run or a verdict.
- A list so long that nobody reads it.
- Any step where somebody has to update coverage by hand.

## Checks

- Every state and every blind spot has a test with records that lead to it, and one that comes
  close and does not.
- A missing, old or unreadable record gives "unknown".
- The page opens and reacts within 60 ms on a project with 1,300 stories.
- The first version is compared by hand with 20 stories picked at random from a real project.

## My calls, for the owner to correct

- Results stay out of git. The cost: a run on another computer is not seen here until there is
  one hub for all computers, or its results file is copied over.
- "Out of date" follows merges that name the story. A change that breaks a feature without naming
  its story is not noticed by this rule; only the tests notice it.
- 10 rows and 14 days are first guesses, to be adjusted after three sessions.
