# The hub lists the projects of all the owner's computers

> Status: shipped
> Deps: [project-hub](project-hub.md)
> Release: R1
> Tags: hub, distribution, self-hosting

## Origin

Ryder, 2026-12-30: "shouldn't the hub be running on [the always-on Mac] probably? and serving all the machines?" On 2026-12-31
Ryder chose one hub that gathers from every computer (`question:one-hub-for-all-computers`) and approved the
[design](../../docs/superpowers/specs/2026-12-31-one-hub-design.md), with every project listed and hiding and showing done on the page itself.
This Story is its first step: read only.

## Who it is for

The owner, daily: one page that shows every project and every open question, wherever the working copy lives. Today each computer
has its own list, and what waits on another computer is not seen.

## Acceptance: sharing a list

- On a computer with projects, `vizzer hub share <main computer>` lets that one computer read this hub's list. `vizzer hub share --off`
  ends it. Without this command nothing is published. The choice is kept over restarts.
- The list is published with Tailscale Serve only, on one fixed port, and only while the hub runs. It ends within 10 seconds
  after the hub is stopped, ended or killed. Nothing else of the hub or of a project is published.
- A request is answered only if Tailscale names the owner's own login and a sender that is the named computer, the address
  asked for is exactly the published one, and it does not come from a web page or through Funnel. Everything else is refused, and nothing can be changed through this address.
- When Tailscale is missing or signed out, the hub works as before, and `vizzer hub list` says why the list is not shared.

## Acceptance: one list

- On the main hub, `vizzer hub gather <computer>` adds a computer and `vizzer hub gather <computer> --off` removes it. The hub never searches for computers.
- The main hub asks each computer about every 10 seconds, all at once, and gives up on one after 4 seconds. The page is drawn
  from the last lists and never waits: it answers within 60 ms while a computer hangs.
- Every project of every gathered computer has its card, with the figures its own hub shows. Each card names its computer once
  more than one computer has projects.
- A project on another computer cannot be opened, answered or sorted from here yet. Its card says "open it on <computer>", and its open questions can be read.
- When a computer does not answer, its projects stay, dimmed, with "<computer> is off, as of <time>". Its figures are left out of the totals, and the
  summary says how many projects it covers. That also holds after the main hub restarts.
- Projects of other computers can be hidden, shown and moved on the page like local ones. That choice is kept by the main hub and changes nothing on the other computer.
- The same project on two computers has two cards until [one home](../../docs/superpowers/specs/2026-12-31-one-hub-design.md) is built.
- An answer from another computer that is too large, malformed or from a different version is shown as "cannot be read", and never affects the other projects.

## Not included

Opening or answering from another computer, one home for a project, starting the hub at login, and Windows computers as homes. They follow in this order, as the design says.

## Named tests

- `tests/test_hub_computers.py::test_nothing_is_published_without_the_command`
- `tests/test_hub_computers.py::test_only_the_named_computer_of_the_owner_gets_the_list`
- `tests/test_hub_computers.py::test_a_web_page_a_wrong_address_or_funnel_is_refused`
- `tests/test_hub_computers.py::test_publishing_ends_when_the_hub_is_killed`
- `tests/test_hub_computers.py::test_the_list_equals_what_each_hub_reports`
- `tests/test_hub_computers.py::test_a_hanging_computer_never_delays_the_page`
- `tests/test_hub_computers.py::test_a_computer_that_is_off_is_dated_and_left_out_of_the_totals`
- `tests/test_hub_computers.py::test_last_lists_survive_a_restart`
- `tests/test_hub_computers.py::test_hiding_and_moving_another_computers_project_stays_here`
- `tests/test_hub_computers.py::test_a_malformed_list_leaves_the_others_correct`
- `tests/test_hub_computers.py::test_computer_identity_survives_a_rename_and_rejects_a_replacement`
- `tests/test_hub_computers.py::test_computer_preferences_survive_an_older_registry_writer`
- `tests/test_hub_computers.py::test_real_questions_and_next_steps_round_trip`
- `tests/test_hub_computers.py::test_list_limits_and_relationships_refuse_the_whole_answer`
- `tests/test_hub_computers.py::test_page_answers_with_the_largest_allowed_list`
- `tests/test_hub_computers.py::test_publisher_group_ends_when_helper_is_killed_or_hangs`
- `tests/test_hub_computers.py::test_publisher_does_not_signal_a_reused_group`
- `tests/test_hub_computers.py::test_status_timeout_ends_the_whole_process_group`
- `tests/test_hub_computers.py::test_shared_in_and_tagged_computers_are_never_owner_computers`
- `tests/test_hub_computers.py::test_new_list_is_saved_before_display_and_save_failure_is_reported`
- `tests/test_hub_computers.py::test_local_id_wins_even_if_it_looks_gathered`
- `tests/test_hub_computers.py::test_publication_waits_for_the_exact_serve_target_and_times_out`
- `tests/test_hub_computers.py::test_the_sharing_hub_reports_its_own_list_limit`
- `tests/test_hub_computers.py::test_missing_tailscale_keeps_local_hub_available`
- `tests/test_hub.py::test_the_page_forgets_cards_and_sort_choices_when_projects_disappear`
- `tests/test_hub.py::test_offline_questions_are_dated_and_excluded_from_all_page_counts`

## Test plan (owner)

Open the hub on the always-on Mac. See the projects of the laptop beside its own, compare one project's figures with the laptop's own hub, hide one, then close the laptop and look again after a minute.

It has failed if the hub often shows old or missing projects while the computers are on.

## Closed 2027-01-01

Every named test passed in the full check round of 2027-01-01. Two real computers were also tried once with temporary hubs: the list
arrived, other senders were refused, and nothing stayed published after the hub was killed. The owner's test plan above is still open.
