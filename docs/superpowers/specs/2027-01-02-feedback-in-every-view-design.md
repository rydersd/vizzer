# Feedback in every view (design)

Status: draft, waits for the owner's yes. Nothing is built.
Created: 2027-01-02

## Intent

The owner, 2027-01-02: "lets set up vizzer so that user feedback is also depicted, and can be processed / prioritiy sorted ... color them
differently or make them distinct in each visualization."

Three things follow from it:

1. In every view it is visible where people struggle.
2. Feedback can be worked through in one place, most important first.
3. Feedback never looks like a question, a selection or a state of the story.

## What exists today

- Reports come in from GitHub issues, from the App Store and by hand. An agent can draft a judgement, the owner rules on it.
- The feedback page lists ids and dates. It shows neither the words nor a picture, and it has no order.
- The story map counts judgements per capability, in its list. Forest, Garden, Peaks and the hub show nothing.
- A report has no story, no priority and no picture. A closed GitHub issue is not told apart from an open one.

## Main idea: a report holds problems

Real reports often hold several problems: in a sample of four open ones, three did. So a **report** stays exactly as it was written, and it
is sorted into one or more **problems**. A problem is what has a place, a priority and a state, and what every view shows and counts.

| A problem has | Values | Who sets it |
|---|---|---|
| Words | one neutral sentence | an agent proposes, the owner can change it |
| Place | a story, else an epic, else a capability, else "no place yet" | the same |
| Priority | Now, Soon, Later, or not set | the same |
| State | open, done, or declined | the same; "done" is offered when the GitHub issue is closed |
| From | owner or user | worked out from who wrote the report |
| Reported in | the build, if the report names one | read from the report |

What an agent proposed is marked as proposed until the owner changes or accepts it. A report nobody has sorted yet counts as one open problem
without place and priority, so that nothing new gets lost.

## Approaches considered

| | Gives | Costs |
|---|---|---|
| **Problems in the project's feedback record (recommended)** | One report can hold several problems; works for every source; priority and place without touching a story | One more kind of record |
| Turn each problem into a bug story at once | The views already draw stories | Fills the specification with unjudged reports; every report needs a full story |
| Labels on GitHub issues | Nothing new to store | Only for GitHub; needs the network; one issue, one priority |

## What the owner sees

### The feedback page

```
Feedback                                    12 open problems, 3 not sorted yet

  Show  [ Open v ]  [ Everyone v ]  [ Every place v ]     Sort  [ Priority v ]

  Not sorted (3)
    "Brush stops after a few strokes ..."        user    build 410    [ Sort it ]
  Now (2)
    The tip is drawn beside the pointer          owner   build 433    Draw a line
    A large picture closes the app               user    build 410    Painting
  Soon (4) ...
  Later (3) ...
```

(Made-up examples.)

- A problem opens to the full report: words, pictures, build, and the other problems from the same report.
- Priority, place and state change right there, one press each, and can be taken back.
- Sorting: priority (default), newest, place, or how many reports name the same problem.

### In the views

One colour means feedback everywhere and is used for nothing else. The shape belongs to the view, so that it does not depend on colour alone.

| View | Mark at a story | Epic | Capability |
|---|---|---|---|
| Story map | a small speech bubble at the story's dot | the same at its ring | the same at its name |
| Forest | small birds beside the leaf | on top of the tree | beside the grove's number |
| Garden | fallen blossoms at the stone's lower right | on the sand at the formation's edge | beside the island's number |
| Peaks | a thin cane with pennants, stuck at the stone | in the top of the cairn | beside the peak's number, taller |
| Lists and the story's own page | the speech bubble with the number | the same | the same |

**Three, two, one:** three birds, blossoms, pennants or strokes in the bubble mean Now, two mean Soon, one means Later. That reads the same in
every view and without colour. A problem without priority shows one mark as an outline.

- The mark shows the highest priority among the story's problems. How many there are is said in words, when the story is pointed at or chosen.
- Zoomed out, a mark keeps a smallest size of about 9 pixels. Where marks would overlap, one stands for the group and shows its highest
  priority. A large project shows one per cairn, tree or formation, never one per story, so that turning stays smooth.
- Marks stand still. They lie on their own sheet over the land, so that a press does not draw the land again.
- The colour is a new value of every theme, `--feedback`, in a light and a dark version. It keeps well away from the colour for selection and
  questions; leaves and water keep away from it.
- Feedback for an epic or a capability stands at that epic's or capability's name.
- Pressing a mark opens the problems in the details pane, with a way back.
- One switch "Feedback" shows or hides all marks, in every view, and is remembered. Without open feedback there is no switch.
- The key of each view explains the mark as soon as one is visible.

### On the hub

A project's sidebar says "5 open feedback, 2 for now". The card shows the number only when something is set to Now, because the card already
has questions and checks that wait.

## Privacy

- The words, pictures and names of a report stay on this computer, outside git, as today. The page asks the running Vizzer for them; they are
  never written into a page or a tracked file.
- The tracked record holds the neutral sentence, place, priority, state, build, and the one word owner or user.
- To know "owner" from "user", the owner's account name is set on this computer, not in the project.

## Order of building

Each step is merged and usable before the next.

1. Problems: the record, sorting a report, closed issues, owner or user, and the new feedback page.
2. Pictures, for reports entered by hand and from GitHub.
3. The marks in the story map and the lists, the switch, and the details pane.
4. The marks in Forest, Garden and Peaks, each by the session that draws that view.
5. The number on the hub.

## Not included

Answering the person who wrote a report, changing GitHub issues from Vizzer, and joining similar reports automatically.

## What would make this a failure

- The marks make a view restless, so the owner switches them off for good. Sign: the switch stays off.
- Sorting takes longer than it helps. Sign: "not sorted" keeps growing.
- A report's words end up in a tracked file. A test guards against it.
- Every problem is "Now". Sign: more than a third is.
- Three pennants are read as three reports. Sign: the owner asks about it. The key says what they mean.

## Checks

- Every step names its tests in its Story. The views keep their limits: a press within 60 ms, and turning stays smooth with 1,500 stories.
- Trial on one real project with seven reports before the marks are built.

## My calls, for the owner to correct

- Three priorities, not five. "Not set" comes first in the list.
- An agent may propose everything; only the owner's own change or yes counts as decided.
- The existing judgement against the vision stays as it is, and is not needed for place or priority.
