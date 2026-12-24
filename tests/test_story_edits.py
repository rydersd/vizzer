import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

import vizzer.story_edits as edits

class StoryEditTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name);self.source=self.root/'prod_spec/stories/example.md'
        self.source.parent.mkdir(parents=True);self.source.write_text('# Example\n\nOriginal.\n')
        self.story='story:example'
    def request(self):
        state=edits.read_edit(self.root,self.story,self.source)
        return dict(storyId=self.story,expectedSourceHash=state['sourceHash'],expectedRevision=state['revision'],text='# Example\n\n**Owner edit**.\n')
    def test_a_save_changes_the_story_file_and_keeps_the_text_it_replaced(self):
        original=self.source.read_text();self.source.chmod(0o640);request=self.request()
        result=edits.save_edit(self.root,self.story,self.source,request)
        self.assertEqual(self.source.read_text(),request['text'])
        self.assertEqual(self.source.stat().st_mode&0o777,0o640)
        self.assertEqual([path.name for path in self.source.parent.iterdir()],['example.md'])
        ledger=json.loads((self.root/result['path']).read_text());entry=ledger['revisions'][0]
        self.assertEqual(entry['original'],original);self.assertIn('+**Owner edit**.',entry['diff'])
        self.assertEqual((entry['status'],result['sourcePath']),('saved','prod_spec/stories/example.md'))
        request=self.request();request['text']='# Example\n\nAgain.\n'
        self.assertEqual(edits.save_edit(self.root,self.story,self.source,request)['revision'],2)
        self.assertEqual(self.source.read_text(),'# Example\n\nAgain.\n')
    def test_windows_line_endings_are_kept(self):
        self.source.write_bytes(b'# Example\r\n\r\nOriginal.\r\n')
        edits.save_edit(self.root,self.story,self.source,self.request())
        self.assertEqual(self.source.read_bytes(),b'# Example\r\n\r\n**Owner edit**.\r\n')
    def test_a_failed_save_leaves_story_and_history_as_they_were(self):
        original=self.source.read_bytes();real=edits._replace
        def refuse(path,content):
            if path==self.source:raise OSError('disk full')
            real(path,content)
        edits._replace=refuse;self.addCleanup(setattr,edits,'_replace',real)
        with self.assertRaises(OSError):edits.save_edit(self.root,self.story,self.source,self.request())
        self.assertEqual(self.source.read_bytes(),original)
        self.assertEqual(edits.read_edit(self.root,self.story,self.source)['revision'],0)
    def test_concurrent_editor_conflict_keeps_first(self):
        request=self.request();edits.save_edit(self.root,self.story,self.source,request)
        request['text']='Another edit'
        with self.assertRaises(edits.StoryEditConflict):edits.save_edit(self.root,self.story,self.source,request)
        self.assertEqual(edits.read_edit(self.root,self.story,self.source)['revision'],1)
    def test_changed_source_conflict(self):
        request=self.request();self.source.write_text('Changed outside browser')
        with self.assertRaises(edits.StoryEditConflict):edits.save_edit(self.root,self.story,self.source,request)
    def test_path_and_symlink_rejection(self):
        other=tempfile.TemporaryDirectory();self.addCleanup(other.cleanup)
        outside=Path(other.name)/'outside.md';outside.write_text('outside')
        with self.assertRaises(ValueError):edits.read_edit(self.root,self.story,outside)
        (self.root/'vizzer').mkdir();(self.root/'vizzer/story-edits').symlink_to(self.source.parent,target_is_directory=True)
        with self.assertRaises(ValueError):edits.save_edit(self.root,self.story,self.source,self.request())
    def test_empty_and_oversized_rejected(self):
        for text in ('  ','x'*200001):
            request=self.request();request['text']=text
            with self.assertRaises(ValueError):edits.save_edit(self.root,self.story,self.source,request)
