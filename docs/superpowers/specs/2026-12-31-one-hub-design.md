# One hub for all the owner's computers (design)

Status: approved by the owner on 2026-12-31. Nothing is built yet.
Created: 2026-12-31

## Intent

The owner, 2026-12-30: "shouldn't the hub be running on [the always-on Mac] probably? and
serving all the machines?" On 2026-12-31 the owner chose **one hub that gathers from every
computer** (`question:one-hub-for-all-computers`).

One address shows every project, wherever its working copy lives, and opens it from any of the
owner's computers. Each project has one home, and answers given through the hub are saved only
there. That removes the cause of one project holding two sets of answers on two computers.

## Goals

- The same list on every computer, with the same figures the home computer shows.
- A project opens with one click, also when its server is not running yet.
- One home for each project.
- Nothing is reachable from the internet, or by anyone but the owner.

## Not goals

- Moving projects or work to the always-on Mac.
- Copying project files between computers.
- Answering while a project's home computer is off.
- Projects whose home is a Windows computer. Such a computer can open the hub in a browser.
- Showing each computer's load. That is [cluster-load-strip](../../../product-spec/stories/cluster-load-strip.md).

## Approaches considered

| | Gives | Costs |
|---|---|---|
| **A hub on each computer, gathered by the main one (recommended)** | Each project is read and written where it lives. Today's hub already does that part. Works with every project's own Vizzer as it is | A small hub runs on every computer that holds projects. A computer that is off shows its last known figures |
| The main Mac copies the projects | Works while the other computers are off | Second copies of every project, which is how records split in the first place |
| The main Mac reads the others over SSH | No hub on the others | Remote login on every computer, and the main Mac could then do anything there |

## What the owner sees

```
Projects                       9 questions   3 tests   2 in review

  Project A      64 of 90   4 questions    on the laptop        Open
  Project B      12 of 30   5 questions    on this Mac          Open
  Project C      40 of 41   as of 14:05    laptop 2 is off      -
  Project D      two copies: laptop, desktop                    Choose its home
```

(Made-up projects and figures.)

- Each project names its home computer. The rest of the hub page stays as it is.
- When a home computer is off or asleep, its projects stay in the list, dimmed, with the time of
  the last figures. They cannot be opened or answered. Their questions stay readable.
- Figures from a computer that is off are not added to the totals. The summary says how many
  projects it covers, as it does today.
- A project page looks and works as it does now. Only its address differs.

## How it works

1. **Every computer with projects runs the hub it has today**, for its own projects only. One of
   them is named the main hub. The main hub is told once, by command, which computers to gather
   from; it never searches for them.
2. **The main hub asks each computer for its list** about every 10 seconds, all at once, and
   gives up on one after 4 seconds. That limit is for lists only: a project page may take as long
   as it does today. The page is always drawn from the last lists, so a slow
   computer never delays it (60 ms rule).
3. **Opening a project** asks its home computer to start it if needed, then goes straight to that
   computer. Project data does not pass through the main hub.
4. **On the project's own home computer** the link uses that computer's local address, as today.
   Unsent drafts and the microphone keep working there. The hub knows which computer is asking from
   the sender's Tailscale address.
5. **The link back to the hub** in a project page leads to the main hub, not to the hub of whichever
   computer is asking. The forwarder below answers that one question for the project. An older copy
   of Vizzer that accepts only a local address gets the link when it is updated.

### Reaching the pages safely

- Hubs and project servers keep listening on `127.0.0.1` only.
- Each hub publishes its own page and its running projects with **Tailscale Serve**, which is
  private to the owner's Tailscale network. It runs only as long as the hub does, so nothing
  stays published after the hub stops. Tailscale Funnel, which reaches the internet, is never used.
- Between Tailscale and a project's server sits a small forwarder in the hub. It passes a request
  on only if all of these hold:
  - Tailscale names the owner's own login as the sender (it removes such a name if the sender
    made it up), and the request did not come through Funnel;
  - the address asked for is exactly the published one;
  - for a change, the page that sent it has that same address. The project's own secret for changes
    is passed through untouched, and its server still checks it;
  - the server behind it still belongs to that project's folder. If not, or if the hub is unsure,
    the request is refused.
- A program already running on the same computer could pretend to be Tailscale. It can reach the
  project servers directly today, so this opens nothing new.
- Project servers therefore need no change, including projects that still have their own copy of
  Vizzer. Their own checks stay in force behind the forwarder.
- Each project keeps a separate address, so one project's drafts and write permission are never
  available to another.
- One hub may ask another for its list, to open a project, and to set a project's home. Nothing
  else, and only computers the owner has named may ask. A web page cannot make those requests, and adding a folder stays a command on that computer.
- From another computer the owner can read everything, answer, comment, plan, edit a story and
  record a verdict. Everything else is refused with a sentence that says why: opening a file or an
  app, starting a review or other agent work, and restarting a service. A request the forwarder does
  not know is refused too.
- Published addresses stay the same between restarts, so drafts written from another computer are
  still there.
- The pages use plain `http`. Tailscale already encrypts the traffic between the computers.
  Browsers allow the microphone only on a local or `https` page, so voice answers would work on the
  home computer only. `https` would put the computers' names in a public register, so it is left
  out and can be decided with voice answers.

### One home for each project

- Folders on two computers are taken for the same project when their Git history starts at the same
  commit. The owner can say "these are different projects", for a fork. A project without Git is
  matched by nothing and simply appears. Two folders on one computer stay two rows, as today.
- A project found on one computer has its home there.
- A project found on two is shown once, with both copies named, and the owner chooses. The hub
  suggests the copy with the newest commit. Until then both can be read and neither answered
  through the main hub.
- The other copy is then marked "home is elsewhere" on its own computer. Its hub does not start it.
  A server that uses the shared Vizzer refuses answers and links to the home. A copy with an older
  Vizzer of its own cannot refuse until it is updated. The main hub shows a warning while such a
  server runs, so until then the one-home rule holds for the hub but not for that server's own address.
- Before a copy is set aside, the hub lists the answers that only that copy holds. It deletes and
  merges nothing.
- Changing the home later is the same choice again.

## Order of work

Each step is one Story and one pull request, and is useful by itself.

1. **Read only.** The main hub gathers and shows every computer's projects, with homes and
   last known figures.
2. **Open from anywhere.** Publishing, the forwarder and its checks.
3. **One home.** Matching copies, choosing, setting aside, and the list of answers only one copy
   holds.
4. **Install.** Current Vizzer on the always-on Mac in place of its older hub, and on each computer
   with projects. The older hub's project list and answers are kept and compared first.

Before step 2 is built, a trial on two real computers checks that Tailscale Serve passes on the
address asked for, the sender's login and the sender's computer as described here, and that
publishing ends when the hub is stopped or killed. If it does not, this part comes back to the owner.

### Result of the trial (2027-01-01)

Two Macs, Tailscale 1.104.1, a throwaway page published for a few minutes.

- The sender's login and the sender's computer arrive as described. Made-up values for both, sent from the
  other computer, were thrown away and replaced by the true ones.
- The address asked for arrives unchanged, in its short or its full form. A wrong name and the bare IP number got 404.
- From the home network, outside Tailscale, nothing answered.
- Publishing ended within two seconds after the publishing program was interrupted, ended or killed.
- That program is a process of its own. Killing its parent leaves it running, and the page stays published. The hub
  must therefore tie it to itself: a small helper holds the program and stops it as soon as its pipe from the hub closes.
  On some Macs the `tailscale` command is a shell script around the real program; stopping the script is not enough.

## What approval includes

- Tailscale Serve is used on each computer that holds projects.
- The hub starts at login on those computers. Without that, a restart makes their projects
  disappear from the list until someone starts it.
- The older hub on the always-on Mac is replaced in step 4.
- [project-hub](../../../product-spec/stories/project-hub.md) gets an added section for this. It
  now says that projects on other machines are not included and that only local addresses are
  accepted.

## How it is proved

Machine tests, with two hubs on one computer standing in for two computers:

- the main list equals what each hub reports, and a hub that hangs or stops never delays the page;
- figures from a computer that is off are dated, dimmed and left out of the totals;
- a request with no sender, another person's login, an unknown action, a Funnel mark, a wrong address or a change from
  another page is refused, for the hub and for a project;
- a project with its own older Vizzer opens and saves an answer through the forwarder;
- an answer reaches the home copy only, and a set-aside copy refuses;
- the same history on two computers gives one row, and no answer is deleted.

The owner: open the hub on a second computer, open a project whose home is a third, answer a
question, and see the answer at its home. Then put the third computer to sleep and look at the list.

It has failed if the hub often shows old or missing projects while the computers are on.

## Left to the builder

An "off" state for figures, separate from today's "older than 7 days". Names of commands, the published port numbers (each project keeps its local number where it is
free), the wording of messages, and how last known lists are stored between restarts.
