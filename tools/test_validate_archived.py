"""An archived copy pasted with its fragment: tools/validate.py accepts a `#...` fragment at the end of a source's
`archived` snapshot address, as the export drops it (the exported address itself never carries one).

Run: uv run --no-project --with pyyaml --with jsonschema python -m unittest tools/test_validate_archived.py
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
        # The fragment is the address's last part: nothing but non-space characters may follow the `#`.
        self.edit_archived('#a b')
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('archived', result.stdout)


if __name__ == '__main__':
    unittest.main()
