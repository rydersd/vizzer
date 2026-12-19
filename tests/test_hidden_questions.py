"""Owner questions are never silently hidden (owner 2026-11-28)."""
import contextlib
import io
import json
from pathlib import Path
import re
import tempfile
import unittest
from unittest.mock import patch

from vizzer import cli
from vizzer.config import Config
from vizzer.decision_journal import render_evolution_event
from vizzer.model import (
    Graph, owner_question_fingerprint, owner_question_from_dict,
    owner_question_to_dict,
)
from vizzer.question_answers import prepare_answers, reconcile_answers


TOML = '''[project]
name = "fixture"
[sources.spec_tree]
enabled = true
glob = "prod_spec/*/capabilities/*/epics/*/stories/*.md"
levels = ["platform", "capability", "epic"]
item_kind = "story"
[[source_area]]
id = "spec"
title = "spec"
role = "delivery"
adapter = "spec_tree"
path = "prod_spec"
item_role = "deliverable"
[render]
output_dir = "vizzer/views"
[perspectives]
enabled = true
[activity]
path = "vizzer/owner-questions.json"
'''

OPTIONS = [
    {'id': 'a', 'label': 'A', 'tradeoff': 'ta'},
    {'id': 'b', 'label': 'B', 'tradeoff': 'tb'},
]


def question(qid, story, **overrides):
    base = {
        'id': qid, 'storyId': story, 'owner': 'Ryder',
        'prompt': f'Prompt for {qid}?', 'options': OPTIONS,
        'recommendation': {'optionId': 'a', 'rationale': 'because'},
        'falsifier': 'if x', 'evidence': ['e1'],
    }
    base.update(overrides)
    return {key: value for key, value in base.items() if value is not None}


# Computed before the extension: well-formed fingerprints must not move.
OK_FINGERPRINT = '17d1c355ddc9546c91ede090ece70de7c7af034eedb72798ad756f34ab5cf458'


class HiddenQuestionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        root = cls.root = Path(cls._tmp.name).resolve()
        stories = root / 'prod_spec/shared/capabilities/c/epics/e/stories'
        stories.mkdir(parents=True)
        (stories / 'a.md').write_text(
            '---\nstatus: proposed\nsummary: A story.\n---\n# Story A\n\n'
            '## Acceptance criteria\n- one\n', encoding='utf-8')
        (root / 'vizzer').mkdir()
        (root / 'vizzer/vizzer.toml').write_text(TOML, encoding='utf-8')
        feed = [
            question('question:ok', 'story:a', prompt='Pick one?', evidence=['e1']),
            question('question:no-falsifier', 'story:a', falsifier=None),
            question('question:no-recommendation', 'story:a', recommendation=None,
                     falsifier=None),
            question('question:no-rationale', 'story:a',
                     recommendation={'optionId': 'a'}),
            question('question:unknown-story', 'story:not-in-this-checkout'),
            question('question:one-option', 'story:a', options=OPTIONS[:1]),
        ]
        (root / 'vizzer/owner-questions.json').write_text(
            json.dumps({'schema': 1, 'work': [], 'questions': feed}), encoding='utf-8')
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            cls.status = cli.main(['refresh', '--root', str(root)])
        cls.stdout = out.getvalue()
        cls.views = root / 'vizzer/views'
        cls.graph_data = json.loads((root / 'vizzer/vizzer-graph.json').read_text())
        cls.html = (cls.views / 'constellation.html').read_text()
        cls.awaiting = (cls.views / 'awaiting-owner.md').read_text()
        cls.dashboard = (cls.views / 'dashboard.md').read_text()

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def data(self):
        match = re.search(r'const DATA=(\{.*?\});\n', self.html, re.S)
        self.assertIsNotNone(match, 'constellation DATA payload not found')
        return json.loads(match.group(1))

    def open_questions(self):
        return {q['id']: q for q in self.graph_data.get('owner_questions', [])}

    def test_refresh_succeeds_and_graph_stays_valid(self):
        self.assertEqual(self.status, 0, self.stdout)
        Graph.from_dict(self.graph_data)

    def test_well_formed_question_fingerprint_is_unchanged(self):
        ok = self.open_questions()['question:ok']
        self.assertNotIn('problems', ok)
        self.assertEqual(owner_question_fingerprint(owner_question_from_dict(ok)),
                         OK_FINGERPRINT)
        payload = {q['id']: q for q in self.data()['questions']}
        self.assertEqual(payload['question:ok']['fingerprint'], OK_FINGERPRINT)

    def test_well_formed_answer_snapshot_has_no_problems_field(self):
        graph = Graph.from_dict(self.graph_data)
        ok = next(value for value in graph.owner_questions if value.id == 'question:ok')
        ledger, _ = prepare_answers(graph, Config.load(self.root), self.root, [{
            'questionId': ok.id, 'expectedFingerprint': OK_FINGERPRINT,
            'kind': 'option', 'optionId': 'a',
        }], expected_revision=0)
        self.assertNotIn('problems', ledger['answers'][-1]['question'])

    def test_unlisted_question_leaves_once_exact_wording_is_answered(self):
        graph = Graph.from_dict(self.graph_data)
        entry = next(value for value in graph.activity['unlisted_questions']
                     if value['id'] == 'question:unknown-story')
        snapshot = owner_question_from_dict({
            'id': entry['id'], 'story_id': entry['storyId'], 'owner': 'Ryder',
            'prompt': entry['prompt'], 'options': OPTIONS,
            'recommendation': {'option_id': 'a', 'rationale': 'because'},
            'falsifier': 'if x', 'evidence': ['e1'],
        })
        answer = {
            'revision': 1, 'questionId': entry['id'],
            'question': owner_question_to_dict(snapshot),
            'fingerprint': entry['fingerprint'], 'answeredAt': '2026-01-01T00:00:00Z',
            'answeredBy': 'owner', 'kind': 'option', 'optionId': 'a', 'text': None,
        }
        ledger = {'schema': 1, 'revision': 1, 'answers': [answer]}
        with patch('vizzer.question_answers.read_answers', return_value=(ledger, [])), \
                patch('vizzer.question_answers.unrecorded_story_notes', return_value=[]):
            reconcile_answers(graph, Config.load(self.root), self.root)
        remaining = [value['id'] for value in graph.activity.get('unlisted_questions', [])]
        self.assertNotIn('question:unknown-story', remaining)
        self.assertIn('question:one-option', remaining)

    def test_missing_fields_are_shown_marked_and_answerable(self):
        repaired = self.open_questions()['question:no-recommendation']
        self.assertIn('missing recommendation', repaired['problems'])
        self.assertEqual(repaired['falsifier'], '(not provided)')
        graph = Graph.from_dict(self.graph_data)
        live = next(value for value in graph.owner_questions
                    if value.id == 'question:no-recommendation')
        _, decisions = prepare_answers(graph, Config.load(self.root), self.root, [{
            'questionId': live.id,
            'expectedFingerprint': owner_question_fingerprint(live),
            'kind': 'option', 'optionId': 'b',
        }], expected_revision=0)
        self.assertEqual(decisions[0].option_id, 'b')
        self.assertIn('missing recommendation', self.awaiting)

    def test_missing_rationale_is_repaired_not_unlisted(self):
        # A recommendation that names its option but omits the rationale keeps the question listed (and its
        # answers reconciling): the rationale is supporting text, not the choice.
        repaired = self.open_questions()['question:no-rationale']
        self.assertIn('missing recommendation rationale', repaired['problems'])
        self.assertEqual(repaired['recommendation']['option_id'], 'a')
        self.assertEqual(repaired['recommendation']['rationale'], '(not provided)')

    def test_unlisted_questions_and_attention_count_are_visible(self):
        unlisted = {value.get('id'): value
                    for value in self.data().get('unlistedQuestions', [])}
        self.assertIn('story not found in this checkout',
                      unlisted['question:unknown-story']['reason'])
        self.assertIn('2 or 3 options', unlisted['question:one-option']['reason'])
        for output in (self.stdout, self.awaiting, self.dashboard):
            self.assertIn('5 owner questions need attention', output)
        self.assertIn('id="questionattention"', self.html)

    def test_ported_extensions_end_to_end(self):
        """One bounded integration case covers both owner extensions."""
        self.assertEqual(self.status, 0, self.stdout)
        graph = Graph.from_dict(self.graph_data)
        repaired = next(value for value in graph.owner_questions
                        if value.id == 'question:no-recommendation')
        self.assertIn('missing recommendation', repaired.problems)
        self.assertIn('5 owner questions need attention', self.stdout)
        self.assertEqual(len(graph.activity['unlisted_questions']), 2)

        well_formed = next(value for value in graph.owner_questions
                           if value.id == 'question:ok')
        self.assertEqual(owner_question_fingerprint(well_formed), OK_FINGERPRINT)
        ledger, [decision] = prepare_answers(
            graph, Config.load(self.root), self.root, [{
                'questionId': well_formed.id,
                'expectedFingerprint': OK_FINGERPRINT,
                'kind': 'option', 'optionId': 'a',
                'comment': 'Tighten the wording.',
                'optionComments': {'a': 'Paths only for now.'},
            }], expected_revision=0)
        self.assertEqual(ledger['answers'][-1]['comment'], 'Tighten the wording.')
        self.assertEqual(ledger['answers'][-1]['optionComments'],
                         {'a': 'Paths only for now.'})
        self.assertIn('### Owner comments', render_evolution_event(decision))

        clean_ledger, _ = prepare_answers(
            graph, Config.load(self.root), self.root, [{
                'questionId': well_formed.id,
                'expectedFingerprint': OK_FINGERPRINT,
                'kind': 'option', 'optionId': 'a',
            }], expected_revision=0)
        self.assertNotIn('problems', clean_ledger['answers'][-1]['question'])
        self.assertNotIn('comment', clean_ledger['answers'][-1])
        self.assertNotIn('optionComments', clean_ledger['answers'][-1])


if __name__ == '__main__':
    unittest.main()
