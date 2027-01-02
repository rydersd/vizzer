# Answer owner questions by voice

> Status: idea
> Deps: [owner-answer-corrections](owner-answer-corrections.md)
> Release: R1
> Tags: questions, voice, accessibility, privacy

## Origin

Ryder, 2026-12-23: "when answering questions in vizzer support built in voice
input" and "transcription." Asked where speech becomes text, he chose his own
machines over Safari's speech service.

## Intent

The owner answers questions most days, and a useful answer is often a few spoken
sentences. Today that means typing, or macOS Dictation, which Vizzer does not
control. A microphone in the answer box turns speech into text the owner can edit.
Vizzer never answers for the owner: speaking fills the box, and only Submit
records an answer.

## Acceptance

- A microphone button appears beside the text box when suggesting an answer,
  revising an answer or using the full-size answer editor.
- Pressing it starts recording and shows elapsed time, with Stop and Cancel. The
  button responds within 60 ms. The text box stays usable while speech is
  transcribed.
- Stop sends the recording to this project's Vizzer server on 127.0.0.1, which
  runs a transcription program on this Mac. The words are inserted at the caret.
  Existing text is kept, one undo removes the insertion, and the draft is saved
  like typed text.
- Transcription never submits an answer or chooses an option.
- Cancel discards the recording and changes nothing.
- A transcript that would pass the 2,000-character limit is inserted whole. The
  counter shows the excess and Submit stays disabled until it is shortened.
- Changing question or closing the panel while transcribing never puts words into
  another question. The words go to the draft of the question they were spoken for.
- Audio never leaves this Mac. The temporary recording is deleted after success,
  failure, cancellation or timeout, and leftovers are removed at server start.
  Neither audio nor transcript text is written to a log.
- The route uses the same loopback Host, same-origin and CSRF checks as recording
  an answer. It limits recording size and time, and runs one transcription at a time.
- The program and model are named in this computer's settings, not in a project's
  tracked files, so opening a repository cannot choose a program to run. Vizzer
  never downloads a model, and refuses one that does not match its configured
  checksum.
- With no program or model configured, no microphone is shown and the route
  returns 404. Denied microphone access, silence, a failed program and a timeout
  each give a specific message, and typing keeps working.

## Design notes

- The page records 16 kHz mono WAV, so no audio converter is needed. Two minutes
  is about 3.8 MB; two minutes is the proposed limit.
- Ryder, 2026-12-23: use a version of Whisper that is "NOT brand new, and has been
  validated". Pinned: whisper.cpp 1.9.1 (released 2026-06-19) and the `small.en`
  model (published 2023-03-22, Hugging Face revision `80da2d8b`, SHA-256
  `c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d`).
- Both are on Ryder's Mac. The model's checksums match Hugging Face and the
  whisper.cpp repository. One run on an 11-second sample took 3.7 s and gave the
  right words.
- whisper.cpp has open reports of memory errors when loading a crafted model file,
  so the server checks the model against its configured SHA-256 before using it.
  The `whisper-server` program is not used.
- The full-size editor is a Markdown surface over a textarea. Insertion must go
  through that surface, or it and the saved draft can disagree.

## Not included

- Live words while speaking, spoken commands, reading questions aloud.
- Using another LocalCluster machine. It can follow if this Mac is too slow.
- Other text boxes, such as comments, area chat and feedback.
- Vizzer on the iPad. Its server accepts only this Mac.

## Named tests

- (planned) `tests/test_voice_answers.py::test_transcript_is_inserted_at_the_caret_and_never_submitted`
- (planned) `tests/test_voice_answers.py::test_cancel_changes_nothing`
- (planned) `tests/test_voice_answers.py::test_a_late_transcript_goes_to_the_question_it_was_spoken_for`
- (planned) `tests/test_voice_answers.py::test_a_transcript_past_the_limit_is_kept_and_blocks_submit`
- (planned) `tests/test_voice_answers.py::test_audio_is_removed_after_success_failure_cancel_and_timeout`
- (planned) `tests/test_voice_answers.py::test_route_refuses_cross_origin_missing_csrf_and_oversized_audio`
- (planned) `tests/test_voice_answers.py::test_a_project_file_cannot_choose_the_program`
- (planned) `tests/test_voice_answers.py::test_a_model_with_the_wrong_checksum_is_refused`
- (planned) `tests/test_voice_answers.py::test_unconfigured_has_no_button_and_no_route`
- (planned) `tests/test_voice_answers.py::test_each_failure_names_its_cause_and_keeps_the_text`

## Test plan (RC, not automated)

In Safari, answer a real question by voice with project words such as "vizzer"
and "constellation". Deny the microphone once. Time a 30-second answer.

## Check before building

Confirm in Safari that `http://127.0.0.1` may use the microphone and that its
permission is remembered. If it may not, this design needs a new ruling.
