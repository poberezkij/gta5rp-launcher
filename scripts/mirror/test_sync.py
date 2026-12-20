"""Offline file-repair checks. The index fixture represents already verified metadata."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import sync


class MirrorTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.index = self.root / "index.json"
        self.alias = self.root / sync.FILE
        self.old, self.current, self.future = tags = ("v1.0.0", "v1.0.1", "v1.0.2")
        self.content = {tag: tag.encode() for tag in tags}
        self.sizes = {tag: [len(blob), hashlib.sha256(blob).hexdigest()]
                      for tag, blob in self.content.items()}
        self.index.write_bytes(self.manifest(self.current))
        for tag in (self.old, self.current):
            self.exe(tag).parent.mkdir()
            self.exe(tag).write_bytes(self.content[tag])
        self.alias.hardlink_to(self.exe(self.current))
        self.requests = []
        mock = patch.object(sync, "read_index", lambda p: json.loads(p.read_bytes()))
        mock.start()
        self.addCleanup(mock.stop)

    def exe(self, tag):
        return self.root / tag / sync.FILE

    def manifest(self, tag):
        return json.dumps({key: self.sizes[key] for key in sorted(self.sizes, reverse=True)
                           if key <= tag}).encode()

    def download(self, tag, name, path, limit):
        self.requests.append((tag, name))
        data = self.manifest(tag) if name == "index.json" else self.content[tag]
        self.assertLessEqual(len(data), limit)
        path.write_bytes(data)

    def assert_current(self, tag):
        self.assertEqual(self.index.read_bytes(), self.manifest(tag))
        self.assertTrue(self.alias.samefile(self.exe(tag)))
        self.assertEqual(self.alias.read_bytes(), tag.encode())

    def test_no_download_when_healthy(self):
        sync.sync(self.root, self.current, self.download)
        self.assertEqual(self.requests, [])
        self.assert_current(self.current)

    def test_repair_corrupted_hardlink_and_missing_previous(self):
        self.alias.write_bytes(b"X" * len(self.current))
        self.exe(self.old).unlink()
        sync.sync(self.root, self.current, self.download)
        self.assertEqual(self.requests, [(self.current, sync.FILE), (self.old, sync.FILE)])
        self.assert_current(self.current)
        self.assertEqual(self.exe(self.old).read_bytes(), self.content[self.old])

    def test_new_release_replaces_damaged_previous(self):
        self.alias.write_bytes(b"X" * len(self.current))
        sync.sync(self.root, self.future, self.download)
        self.assert_current(self.future)
        self.assertEqual(self.exe(self.current).read_bytes(), self.content[self.current])

    def test_bad_download_preserves_existing_files(self):
        self.exe(self.old).unlink()
        self.content[self.old] = b"X" * len(self.old)
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            sync.sync(self.root, self.future, self.download)
        self.assert_current(self.current)
        self.assertFalse(self.exe(self.future).exists())

    def test_missing_alias_does_not_redownload(self):
        self.alias.unlink()
        sync.sync(self.root, self.current, self.download)
        self.assertEqual(self.requests, [])
        self.assert_current(self.current)

    def test_interruption_after_index_swap_repairs_alias_on_retry(self):
        replace = Path.replace

        def interrupt_alias(source, target):
            if target == self.alias:
                raise InterruptedError("before alias switch")
            return replace(source, target)

        with patch.object(Path, "replace", interrupt_alias):
            with self.assertRaisesRegex(InterruptedError, "before alias switch"):
                sync.sync(self.root, self.future, self.download)
        self.assertEqual(self.index.read_bytes(), self.manifest(self.future))
        self.assertTrue(self.alias.samefile(self.exe(self.current)))
        self.assertEqual(self.exe(self.future).read_bytes(), self.content[self.future])
        self.requests.clear()
        sync.sync(self.root, self.future, self.download)
        self.assert_current(self.future)
        self.assertEqual(self.requests, [])

    def test_interrupted_download_preserves_current(self):
        def interrupted(tag, name, path, limit):
            if name == sync.FILE:
                path.write_bytes(b"partial")
                raise TimeoutError("offline")
            self.download(tag, name, path, limit)

        with self.assertRaises(TimeoutError):
            sync.sync(self.root, self.future, interrupted)
        self.assert_current(self.current)
        self.assertFalse(self.exe(self.future).exists())
        self.assertFalse(any(self.root.glob(".stage-*")))
