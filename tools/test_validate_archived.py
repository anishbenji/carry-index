"""An archived copy pasted with its fragment: tools/validate.py accepts a `#...` fragment at the end of a source's
`archived` snapshot address, as the export drops it (the exported address itself never carries one).

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_archived.py
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SOURCES = os.path.join('data', 'sources.yaml')
ARCHIVED = re.compile(r'^(  archived: https://web\.archive\.org/web/\d{14}/\S+)$', flags=re.M)

class ValidatorArchivedTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='cj-archived-')
        shutil.copytree(os.path.join(REPO, 'data'), os.path.join(self.root, 'data'),
                        ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(self.root, 'schema'))
        os.makedirs(os.path.join(self.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(self.root, 'tools'))

    def tearDown(self):
        shutil.rmtree(self.root)

    def run_validator(self):
        return subprocess.run([sys.executable, os.path.join(self.root, 'tools', 'validate.py'),
                               '--report', os.path.join(self.root, 'report.md')], capture_output=True, text=True)

    def edit_archived(self, suffix):
        path = os.path.join(self.root, SOURCES)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n = ARCHIVED.subn(r'\g<1>' + suffix, text, count=1)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)

    def test_snapshot_with_a_fragment_is_accepted(self):
        self.edit_archived('#reviews')
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_snapshot_with_white_space_in_its_fragment_is_rejected(self):
        self.edit_archived('#a b')
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('archived', result.stdout)

    def quote_archived(self, page_suffix):
        path = os.path.join(self.root, SOURCES)
        with open(path, encoding='utf-8') as f:
            original = f.read()
        text, n = ARCHIVED.subn(lambda m: '  archived: "' + m.group(1).split(': ', 1)[1] + page_suffix + '"',
                                original, count=1)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        return original

    def restore(self, original):
        with open(os.path.join(self.root, SOURCES), 'w', encoding='utf-8') as f:
            f.write(original)

    def test_snapshot_with_a_control_character_after_a_parent_segment_is_rejected(self):
        for escape in ('\\0', '\\x01', '\\x1f', '\\x7f', '\\t', '\\n', '\\r'):
            with self.subTest(escape=escape):
                original = self.quote_archived('/a/..' + escape)
                try:
                    result = self.run_validator()
                    self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                    self.assertIn('archived', result.stdout)
                finally:
                    self.restore(original)

    def test_snapshot_with_a_line_feed_at_its_end_is_rejected(self):
        self.quote_archived('\\n')
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('archived', result.stdout)

    def test_source_address_with_a_control_character_is_rejected(self):
        path = os.path.join(self.root, SOURCES)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n = re.subn(r'^  url: (https://\S+)$', r'  url: "\g<1>\\x01"', text, count=1, flags=re.M)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('url', result.stdout)

if __name__ == '__main__':
    unittest.main()
