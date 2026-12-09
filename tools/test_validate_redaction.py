"""A rejected address never reaches tools/validate.py's output: a schema error names the field and the failed rule,
not the rejected text, which may carry a signed query or a token (75 security-sol r2, P2).

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_redaction.py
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
CANARY = 'CANARY-synthetic-0f9e8d7c'


class ValidatorRedactionTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='cj-redaction-')
        shutil.copytree(os.path.join(REPO, 'data'), os.path.join(self.root, 'data'),
                        ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(self.root, 'schema'))
        os.makedirs(os.path.join(self.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(self.root, 'tools'))
        self.report = os.path.join(self.root, 'report.md')

    def tearDown(self):
        shutil.rmtree(self.root)

    def edit_sources(self, pattern, replacement):
        path = os.path.join(self.root, SOURCES)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n = re.subn(pattern, replacement, text, count=1, flags=re.M)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)

    def assert_rejected_without_canary(self, field):
        result = subprocess.run([sys.executable, os.path.join(self.root, 'tools', 'validate.py'),
                                 '--report', self.report], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        with open(self.report, encoding='utf-8') as f:
            report = f.read()
        for name, text in (('stdout', result.stdout), ('stderr', result.stderr), ('report', report)):
            self.assertNotIn(CANARY, text, name)
        error_lines = [line for line in result.stdout.splitlines() if line.startswith('ERROR') and 'schema' in line]
        self.assertTrue(any(f'/{field}:' in line and '"pattern"' in line for line in error_lines), result.stdout)

    def test_rejected_archived_address_is_not_echoed(self):
        # White space in the fragment fails the archived pattern, with a signed query ahead of it.
        self.edit_sources(r'^(  archived: https://web\.archive\.org/web/\d{14}/\S+)$',
                          r'\g<1>?X-Amz-Signature=' + CANARY + '#a b')
        self.assert_rejected_without_canary('archived')

    def test_rejected_source_address_is_not_echoed(self):
        self.edit_sources(r'^  url: (https://\S+)$', r'  url: "\g<1>?token=' + CANARY + r'\\x01"')
        self.assert_rejected_without_canary('url')

    def test_rejected_number_is_still_quoted(self):
        # A number cannot carry a token, and the fractional-weight message is more useful with the value in it.
        bag = sorted(p for p in os.listdir(os.path.join(self.root, 'data', 'bags', 'matador')))[0]
        path = os.path.join(self.root, 'data', 'bags', 'matador', bag)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n = re.subn(r'^(  weight_g: )\d+$', r'\g<1>799.5', text, count=1, flags=re.M)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        result = subprocess.run([sys.executable, os.path.join(self.root, 'tools', 'validate.py'),
                                 '--report', self.report], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertRegex(result.stdout, r'weight_g: .*"type".*799\.5')


if __name__ == '__main__':
    unittest.main()
