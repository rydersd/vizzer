"""Owner comments on options and the question (owner 2026-12-04)."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from vizzer import cli
from vizzer.config import Config
from vizzer.decision_journal import render_evolution_event
from vizzer.model import Graph, owner_question_fingerprint
from vizzer.question_answers import QuestionAnswerError, prepare_answers, read_answers

from test_hidden_questions import TOML, question


class OwnerCommentTests(unittest.TestCase):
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
        (root / 'vizzer/owner-questions.json').write_text(json.dumps({
            'schema': 1, 'work': [],
            'questions': [question('question:ok', 'story:a')],
        }), encoding='utf-8')
        with contextlib.redirect_stdout(io.StringIO()):
            assert cli.main(['refresh', '--root', str(root)]) == 0
        cls.graph = Graph.from_dict(json.loads(
            (root / 'vizzer/vizzer-graph.json').read_text(encoding='utf-8')))
        cls.q = cls.graph.owner_questions[0]

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def prepare(self, **answer):
        return prepare_answers(self.graph, Config.load(self.root), self.root, [{
            'questionId': self.q.id,
            'expectedFingerprint': owner_question_fingerprint(self.q),
            **answer,
        }], expected_revision=0)

    def test_option_answer_carries_option_and_question_comments(self):
        ledger, [decision] = self.prepare(
            kind='option', optionId='a', comment='  Tighten the wording.  ',
            optionComments={'a': 'Yes, but paths only for now.', 'b': '  '})
        entry = ledger['answers'][-1]
        self.assertEqual(entry['comment'], 'Tighten the wording.')
        self.assertEqual(entry['optionComments'],
                         {'a': 'Yes, but paths only for now.'})
        event = render_evolution_event(decision)
        self.assertIn('### Owner comments', event)
        self.assertIn('- **On the question:** Tighten the wording.', event)
        self.assertIn('- **On A** (`a`): Yes, but paths only for now.', event)

    def test_answer_without_comments_is_byte_compatible(self):
        ledger, [decision] = self.prepare(kind='option', optionId='a')
        entry = ledger['answers'][-1]
        self.assertNotIn('comment', entry)
        self.assertNotIn('optionComments', entry)
        self.assertNotIn('Owner comments', render_evolution_event(decision))

    def test_comments_only_answer_is_freeform(self):
        ledger, _ = self.prepare(
            kind='freeform',
            text='No option chosen. See my comments on the options.',
            optionComments={'b': 'Subdomains, but only for illmater.'})
        self.assertEqual(ledger['answers'][-1]['optionComments'],
                         {'b': 'Subdomains, but only for illmater.'})

    def test_invalid_comments_are_refused(self):
        with self.assertRaises(QuestionAnswerError):
            self.prepare(kind='option', optionId='a',
                         optionComments={'zzz': 'x'})
        with self.assertRaises(QuestionAnswerError):
            self.prepare(kind='option', optionId='a', comment='x' * 2001)

    def test_ledger_round_trips_comments(self):
        ledger, _ = self.prepare(kind='option', optionId='b',
                                 optionComments={'b': 'keep it'})
        cfg = Config.load(self.root)
        path = self.root / 'vizzer/question-answers.json'
        path.write_text(json.dumps(ledger), encoding='utf-8')
        try:
            reread, problems = read_answers(cfg, self.root)
            self.assertEqual(problems, [])
            self.assertEqual(reread['answers'][-1]['optionComments'], {'b': 'keep it'})
        finally:
            path.unlink()


if __name__ == '__main__':
    unittest.main()
