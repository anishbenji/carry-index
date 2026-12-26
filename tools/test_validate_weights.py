"""Whole grams: tools/validate.py rejects a fractional weight_g or metric display weight.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_weights.py
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BAG = os.path.join('data', 'bags', 'ula-equipment', 'ula-cicada-22l.yaml')

class ValidatorWholeGramsTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='cj-weights-')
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

    def test_catalogue_as_committed_passes(self):
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_fractional_weight_is_rejected(self):
        path = os.path.join(self.root, BAG)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n1 = re.subn(r'^(  weight_g: )\d+$', r'\g<1>799.5', text, count=1, flags=re.M)
        text, n2 = re.subn(r'^(        g: )\d+$', r'\g<1>798.5', text, count=1, flags=re.M)
        self.assertEqual((n1, n2), (1, 1))
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('799.5', result.stdout)
        self.assertIn('798.5', result.stdout)

    def with_weight_from(self, metric, imperial, dims='maker'):
        path = os.path.join(self.root, BAG)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        block = re.compile(r'^(      metric:\n        g: .*\n        from: )\w+(\n      imperial:\n(?:        (?:lb|shown): .*\n)+'
                           r'        from: )\w+(\n    dims:\n(?:.*\n)*?      imperial:\n(?:.*\n)*?        from: )maker$', re.M)
        text, n = block.subn(rf'\g<1>{metric}\g<2>{imperial}\g<3>{dims}', text, count=1)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        return self.run_validator()

    def test_a_weight_checked_on_the_makers_page_is_not_from_another_source(self):
        result = self.with_weight_from('other-source', 'other-source')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("weight is from another source, so it needs a check of that source and none of the maker's", result.stdout)

    def test_one_weight_has_one_source(self):
        result = self.with_weight_from('maker', 'other-source')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("weight mixes the maker's figure with another source's", result.stdout)

    def test_a_size_is_never_from_another_source(self):
        result = self.with_weight_from('maker', 'maker', dims='other-source')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('fails the "enum" rule', result.stdout)

    def with_thin_depth(self, inches_from):
        path = os.path.join(self.root, BAG)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n1 = re.subn(r'^(    d: )12\.7$', r'\g<1>1.1', text, count=1, flags=re.M)
        text, n2 = re.subn(r'^(        - )12\.7\n(        from: )converted\n(      imperial:\n        in:\n        - 18\n        - 11\n'
                           r'        - )5\n(        from: )maker$',
                           rf'\g<1>1.1\n\g<2>maker\n\g<3>0.4\n\g<4>{inches_from}', text, count=1, flags=re.M)
        self.assertEqual((n1, n2), (1, 1))
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        return self.run_validator()

    def test_converted_inches_are_held_to_the_conversion_only(self):
        result = self.with_thin_depth('converted')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_printed_inches_are_held_to_the_limit(self):
        result = self.with_thin_depth('maker')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('0.4 in and 1.1 cm are too far apart', result.stdout)

    def with_converted_grams(self, grams):
        path = os.path.join(self.root, BAG)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        text, n1 = re.subn(r'^(  weight_g: )800$', rf'\g<1>{grams}', text, count=1, flags=re.M)
        text, n2 = re.subn(r'^(        g: )800\n(        from: )maker$', rf'\g<1>{grams}\n\g<2>converted', text,
                           count=1, flags=re.M)
        self.assertEqual((n1, n2), (1, 1))
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        return self.run_validator()

    def test_grams_converted_from_ounces_come_from_the_ounces(self):
        result = self.with_converted_grams(799)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_grams_converted_from_pounds_rounded_off_the_ounces_are_rejected(self):
        result = self.with_converted_grams(798)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn("converted grams are not the maker's ounces to the whole gram", result.stdout)

if __name__ == '__main__':
    unittest.main()
