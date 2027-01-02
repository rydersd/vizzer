# Ask the owner a question

How any project, and any person or AI agent working in it, gets a decision from the
owner. Every question goes to one place, the Vizzer hub: `http://127.0.0.1:8470`.

**A question exists only when the hub shows it.** You can ask in chat as well; name
the question's id there. A question that lives only in a chat, a pull request or a
handoff note hasn't been asked.

`VIZZER` below is the folder that holds this repository.

## Before you ask

Decide it yourself if it is easy to undo, already settled by the code, the spec or an
earlier answer, or has an obvious default. Look for the same question in the project's
questions and answers files first.

## Ask

1. Print an example and save it to a file:

   ```sh
   python3 VIZZER/vizzer/engine ask --example
   ```

2. Fill it in. Name one concrete decision, in plain words that make sense to someone who
   hasn't read the chat. Give two or three options with what each gives and costs, your
   recommendation, what happens if nobody answers (`default`), what would prove the
   recommendation wrong (`falsifier`), and a list of evidence. `storyId` must be a story
   in the project's main folder.
3. File it. Give the project's name or folder, and the file's full path:

   ```sh
   python3 VIZZER/vizzer/engine ask --project my-project /full/path/question.json
   ```

   The command refuses anything that would hide the question and says what to fix. It
   always files in the project's main folder, even when you work in a worktree. The hub
   shows the question within a few seconds; nothing needs a refresh.
4. Check that no question is hidden, in any project:

   ```sh
   python3 VIZZER/vizzer/engine ask --check
   ```

   It names each hidden question and the reason: an unknown story, the wrong number of
   options, a repeated id, one set aside as historical, or one that exists only in a
   side checkout. Fix yours before you finish.

If the project isn't in the hub yet, add it once:
`python3 VIZZER/vizzer/engine hub add /path/to/project`.

## After you ask

- Go on with any work that doesn't depend on the answer.
- Read the project's answers file at the start of each session. The default is
  `vizzer/question-answers.json`. The owner may type an answer instead of picking an option.
- Never write the answers file by hand, and never mark a question answered, historical
  or closed for the owner. If a question no longer applies, tell the owner why, then
  remove it.

## Set up another computer

1. Get this repository onto the computer. It needs Python and Git, on macOS or Linux.
2. Add each project there with `hub add`, as above. The list is kept per computer, in
   `~/.vizzer/hub.json`.
3. Start the hub: `python3 VIZZER/vizzer/engine hub serve --open`.
   To include its project and question lists on another owner's computer, run
   `python3 VIZZER/vizzer/engine hub share main` on this computer (for a main
   computer named `main`), and `python3 VIZZER/vizzer/engine hub gather studio`
   on the main computer (for this computer named `studio`). Both hubs use the
   same owner's Tailscale login and network. The commands remember each
   computer's stable node ID, so a renamed computer keeps its identity.
   Rerun the commands if you configured them in the earlier name-only version.
   The gathered questions are readable on the
   main hub, and answers are given on their home computer. `hub list` shows
   the current state and any list or save errors. Questions from offline
   computers are dated and excluded from the open-question counts.
   `hub share --off` stops sharing, and `hub gather studio --off` removes
   the remote list from the main hub using the configured name.
4. Tell the agents. Add these lines to the instructions they load in every project, such
   as `~/.claude/CLAUDE.md` for Claude Code or `~/.codex/AGENTS.md` for Codex, with the
   real path in place of `VIZZER`:

   ```text
   Every question for the owner goes to the Vizzer hub, in every project. A question
   exists only when the hub shows it. Before asking one, read and follow
   VIZZER/wiki/guides/owner-questions.md
   ```
