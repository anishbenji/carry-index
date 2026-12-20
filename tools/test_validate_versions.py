"""Version labels and countries of manufacture follow the public export's rules."""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BAG = os.path.join('data', 'bags', 'ctactical', 'ctactical-ct21-lite.yaml')


class ValidatorVersionsTest(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory(prefix='cj-versions-')
        self.addCleanup(root.cleanup)
        self.root = root.name
        shutil.copytree(os.path.join(REPO, 'data'), os.path.join(self.root, 'data'),
                        ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(self.root, 'schema'))
        os.makedirs(os.path.join(self.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(self.root, 'tools'))
        self.path = os.path.join(self.root, BAG)
        with open(self.path, encoding='utf-8') as f:
            self.bag = f.read()

    def validate(self, bag):
        with open(self.path, 'w', encoding='utf-8') as f:
            f.write(bag)
        return subprocess.run([sys.executable, os.path.join(self.root, 'tools', 'validate.py'),
                               '--report', os.path.join(self.root, 'report.md')], capture_output=True, text=True)

    def test_rejects_padded_null_missing_and_repeated_short_names(self):
        for value in ('" ULTRA 200X"', '"ULTRA 200X "', '"ULTRA 200X\\n"', 'null', None, 'ultra 400x'):
            with self.subTest(value=value):
                line = '' if value is None else f'  short_name: {value}\n'
                bag, count = re.subn(r'^  short_name: .*\n', lambda _: line, self.bag, count=1, flags=re.M)
                self.assertEqual(count, 1)
                result = self.validate(bag)
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn('short_name', result.stdout)

    def test_rejects_different_known_countries(self):
        bag, count = re.subn(r'^  made_in: .*$', '  made_in: Testland', self.bag, count=1, flags=re.M)
        self.assertEqual(count, 1)
        result = self.validate(bag)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('made_in differs between listed versions', result.stdout)

    def test_accepts_an_unknown_country_beside_a_known_one(self):
        for value in ('null', None):
            with self.subTest(value=value):
                line = '' if value is None else f'  made_in: {value}\n'
                bag, count = re.subn(r'^  made_in: .*\n', lambda _: line, self.bag, count=1, flags=re.M)
                self.assertEqual(count, 1)
                result = self.validate(bag)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_accepts_missing_and_null_when_all_countries_are_unknown(self):
        bag, count = re.subn(r'^  made_in: .*\n', '', self.bag, count=1, flags=re.M)
        self.assertEqual(count, 1)
        bag, count = re.subn(r'^  made_in: .*$', '  made_in: null', bag, count=1, flags=re.M)
        self.assertEqual(count, 1)
        result = self.validate(bag)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_claim_versions(self):
        variants = re.search(r'^variants:\n(.*?)^[a-z]', self.bag, flags=re.M | re.S).group(1)
        every_version = re.findall(r'^- id: (\S+)$', variants, flags=re.M)
        self.assertGreater(len(every_version), 1)
        for ids in ('ct21-lite-ultra200x', '', 'missing', 'ct21-lite-ultra200x, ct21-lite-ultra200x',
                    ', '.join(every_version)):
            with self.subTest(ids=ids):
                result = self.validate(self.bag.replace('  kind: pro\n', f'  kind: pro\n  applies_to: [{ids}]\n', 1))
                self.assertEqual(result.returncode, 0 if ids == 'ct21-lite-ultra200x' else 1,
                                 result.stdout + result.stderr)


if __name__ == '__main__':
    unittest.main()
