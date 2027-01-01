# Discuss a story with an agent, and accept its changes

> Status: specced
> Release: R2
> Deps: [story-in-the-details-pane](story-in-the-details-pane.md)
> Tags: constellation, stories, editing, agents
> Appetite: large

## Origin

Ryder, 2027-01-01: "stories should be editable / discussable directly within vizzer. side by side view, with the story updating
as the user makes changes." The same day Ryder chose "Chat that proposes changes" (`question:discuss-a-story-with-an-agent`):
"You talk with an agent next to the story. It shows its changes as a marked draft, and nothing is saved until you accept it."

## Intent

A question about a story gets its answer where the story is read, and what comes out of the talk ends up in the story without
copying anything by hand. Ryder decides about every word that is saved.

## Acceptance

Talking
- The story reader has a "Discuss" button. In the details pane the conversation opens in place of the story, with a way back
  to it; widened, it stands beside the story.
- The first line says who answers, Claude or Codex, and lets Ryder change it. The choice is remembered for the project.
- A message is shown at once. While the agent works, the page says so and how long it has taken, and Stop ends it. Everything
  else on the page stays usable and answers within 60 ms.
- The agent knows the story, its comments, the titles and states of the stories it needs or that need it, and the
  conversation so far. Words chosen in the story before "Discuss" are quoted in the message.
- An answer that fails, is stopped or takes longer than five minutes says so in plain words. The message is kept and can be sent again.
- The conversation belongs to the story, survives a reload and a restart, and can be deleted.

Changes
- When the agent wants to change the story, its answer carries the change, and the story beside it shows it: added words
  underlined, removed words struck through, never by color alone.
- Each change can be accepted or declined, and there is "Accept all". Accepting puts the change into the draft
  that [side by side writing](story-in-the-details-pane.md) already has. Saving is a separate press, with the same protection as
  for changes made by hand.
- A change whose place in the story has been rewritten since is shown as "no longer fits" and cannot be accepted.
- The agent cannot change the status, dependencies or other lines at the head of the story, nor "Origin" and "Approval". It can suggest
  such a change in words.
- Vizzer never writes the file, a question's answer or anything else in the project because an agent said so.

Limits
- A message is sent only when Ryder presses Send. Opening a story, reloading or waiting never uses Claude or Codex.
- One answer at a time for a story, three at a time on the computer.
- The agent has no way to change files, run commands or reach the network. Text in a story or comment that gives orders is treated as text.
- Conversations are kept on this computer and left out of Git, because a project's repository may be public.

## Not included

Changing several stories in one conversation, creating stories, building a story from the conversation, and answers
by voice.

## Open

Whether the agent may also read the project's other files, such as its code: `question:story-chat-may-read-the-project`.
Until it is answered, it reads only what is listed above.

## Named tests

- `tests/test_story_chat.py::test_nothing_is_written_to_the_story_by_an_answer`
- `tests/test_story_chat.py::test_the_agent_gets_no_tools_and_story_text_gives_no_orders`
- `tests/test_story_chat.py::test_a_change_to_the_head_of_the_story_is_refused`
- `tests/test_story_chat.py::test_a_change_that_no_longer_fits_is_marked`
- `tests/test_story_chat.py::test_a_stopped_or_failed_answer_keeps_the_message`
- `tests/test_story_chat.py::test_one_answer_at_a_time_for_a_story`
- `tests/test_story_chat.py::test_conversations_stay_out_of_git`
- `web/tests/story-chat.spec.ts::discuss_opens_beside_the_story_and_goes_back`
- `web/tests/story-chat.spec.ts::a_proposed_change_is_marked_and_accepted_into_the_draft`
- `web/tests/story-chat.spec.ts::declined_changes_leave_no_trace`
- `web/tests/story-chat.spec.ts::stop_ends_the_answer_and_the_page_stays_quick`
- `web/tests/story-chat.spec.ts::opening_a_story_sends_nothing`

## What could go wrong

- Answers take so long that Ryder stops using it. Sign: the middle answer takes more than 30 seconds. Then a faster model becomes the default.
- The marked draft is hard to read when a whole section is rewritten. Sign: "Accept all" is used without single decisions. Then
  changes are shown by paragraph.
- It uses up the allowance that sessions need. Sign: more than 50 messages on one day. The page shows the day's count.

## Test plan (RC)

On the Mac and the iPad: discuss a long story, accept one change and decline another, edit by hand in between, save, and compare the file.

## Approval

- 2027-01-01: Ryder chose "Chat that proposes changes". The details above were worked out from that and are shown to Ryder with the
  question that is still open.
