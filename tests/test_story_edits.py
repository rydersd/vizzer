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
    def test_mixed_line_endings_stay_on_the_lines_left_alone(self):
        self.source.write_bytes(b'# Example\r\n\r\nKept.\nOriginal.\r\nOld.\rLast')
        request=self.request();request['text']='# Example\n\nNew.\nKept.\nChanged.\nOld.\nLast'
        edits.save_edit(self.root,self.story,self.source,request)
        self.assertEqual(self.source.read_bytes(),b'# Example\r\n\r\nNew.\r\nKept.\nChanged.\r\nOld.\rLast')
    def test_a_failed_save_leaves_story_and_history_as_they_were(self):
        real=edits._rename
        def refuse(folder,name,target):
            if target=='example.md':
                # Nothing after this may need disk space, the way back included.
                edits.os.open=full;raise OSError('disk full')
            real(folder,name,target)
        opened=edits.os.open
        def full(path,flags,*rest,**named):
            if flags&edits.os.O_CREAT:raise OSError('disk full')
            return opened(path,flags,*rest,**named)
        self.addCleanup(setattr,edits.os,'open',opened);self.addCleanup(setattr,edits,'_rename',real)
        for revision in (0,1):
            original=self.source.read_bytes();request=self.request();request['text']+=str(revision)
            edits._rename=refuse
            with self.assertRaises(OSError):edits.save_edit(self.root,self.story,self.source,request)
            edits._rename,edits.os.open=real,opened
            self.assertEqual(self.source.read_bytes(),original)
            self.assertEqual(edits.read_edit(self.root,self.story,self.source)['revision'],revision)
            self.assertEqual([path.name for path in self.source.parent.iterdir()],['example.md'])
            self.assertEqual(len(list((self.root/'vizzer/story-edits').iterdir())),revision)
            edits.save_edit(self.root,self.story,self.source,request)
    def test_a_change_made_while_saving_is_not_overwritten(self):
        real=edits._rename
        for revision in (0,1):
            request=self.request();request['text']+=str(revision)
            def meanwhile(folder,name,target):
                real(folder,name,target)
                if target!='example.md' and self.source.read_text()!='Written by another program\n':
                    self.source.write_text('Written by another program\n')
            edits._rename=meanwhile;self.addCleanup(setattr,edits,'_rename',real)
            with self.assertRaises(edits.StoryEditConflict):edits.save_edit(self.root,self.story,self.source,request)
            edits._rename=real
            self.assertEqual(self.source.read_text(),'Written by another program\n')
            self.assertEqual(edits.read_edit(self.root,self.story,self.source)['revision'],revision)
            edits.save_edit(self.root,self.story,self.source,self.request())
    def test_a_story_swapped_for_a_link_is_neither_read_nor_written(self):
        other=tempfile.TemporaryDirectory();self.addCleanup(other.cleanup)
        outside=Path(other.name)/'private.md';outside.write_text('private')
        def swap(path):
            path.unlink();path.symlink_to(outside)
        self.addCleanup(setattr,edits,'_before_open',edits._before_open)
        request=self.request();edits._before_open=swap
        with self.assertRaises(OSError):edits.read_edit(self.root,self.story,self.source)
        self.source.unlink();self.source.write_text('# Example\n\nOriginal.\n')
        with self.assertRaises(OSError):edits.save_edit(self.root,self.story,self.source,request)
        self.assertEqual(outside.read_text(),'private')
    def test_a_link_to_another_story_is_not_followed(self):
        another=self.source.with_name('another.md');another.write_text('Another story');request=self.request()
        self.source.unlink();self.source.symlink_to(another)
        with self.assertRaises(OSError):edits.read_edit(self.root,self.story,self.source)
        with self.assertRaises(OSError):edits.save_edit(self.root,self.story,self.source,request)
        self.assertEqual(another.read_text(),'Another story')
    def test_the_text_is_compared_right_before_the_story_is_replaced(self):
        calls=[]
        for name in ('_bytes','_same_folder','_rename'):
            real=getattr(edits,name);self.addCleanup(setattr,edits,name,real)
            setattr(edits,name,lambda *given,_name=name,_real=real:(calls.append(_name),_real(*given))[1])
        edits.save_edit(self.root,self.story,self.source,self.request())
        self.assertEqual(calls[-2:],['_bytes','_rename'])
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
