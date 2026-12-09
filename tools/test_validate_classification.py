"""A bag's classification (ADR-0055, ADR-0057): tools/validate.py gives each input in
packages/pipeline/test/fixtures/classification/cases.json the answer written there. packages/pipeline runs the same
inputs, from the same synthetic record, through the export.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_classification.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
FIXTURES = os.path.join(REPO, 'packages', 'pipeline', 'test', 'fixtures', 'classification')


def fixture(name):
    with open(os.path.join(FIXTURES, name), encoding='utf-8') as f:
        return f.read()


CASES = json.loads(fixture('cases.json'))


class ValidatorClassificationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        """One run over one bag file per case. Each has its own ids and names, so the passing ones pass together."""
        cls.root = tempfile.mkdtemp(prefix='cj-classification-')
        cls.addClassCleanup(shutil.rmtree, cls.root)
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(cls.root, 'schema'))
        os.makedirs(os.path.join(cls.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(cls.root, 'tools'))
        bags = os.path.join('data', 'bags', 'example')
        os.makedirs(os.path.join(cls.root, bags))
        os.makedirs(os.path.join(cls.root, 'data', 'sections'))
        files = {os.path.join('data', name): fixture(name) for name in ('brands.yaml', 'materials.yaml', 'sources.yaml')}
        files[os.path.join('data', 'sections', 'section.yaml')] = fixture('section.yaml')
        bag = fixture('bag.yaml')
        for case in CASES:
            lines = '\n'.join(f'  {line}' for line in case['yaml'])
            files[os.path.join(bags, f'{case["id"]}.yaml')] = (
                bag.replace('Example example-bag', case.get('maker', f'Example {case["id"]}'))
                .replace('example-bag', case['id']).replace('  classification: here', lines))
        for path, text in files.items():
            with open(os.path.join(cls.root, path), 'w', encoding='utf-8') as f:
                f.write(text)
        cls.report = os.path.join(cls.root, 'report.md')
        cls.result = subprocess.run(
            [sys.executable, os.path.join(cls.root, 'tools', 'validate.py'), '--today', '2026-12-08', '--report', cls.report],
            capture_output=True, text=True)
        cls.errors = {}
        for path, text in re.findall(r'^ERROR (\S+?): (.*)$', cls.result.stdout, flags=re.M):
            cls.errors.setdefault(path, []).append(text)

    def test_each_input_gets_its_answer(self):
        for case in CASES:
            with self.subTest(case['row'], id=case['id']):
                self.assertNotIn('Traceback', self.result.stderr)
                path = f'data/bags/example/{case["id"]}.yaml'
                # A YAML error also gives its line and column.
                found = [re.sub(r' at line \d+, column \d+$', '', e) for e in self.errors.get(path, [])]
                self.assertEqual(found, case['python'])

    def test_the_run_finishes_and_reports_only_the_rejected_files(self):
        self.assertEqual(self.result.returncode, 1, self.result.stdout + self.result.stderr)
        self.assertTrue(os.path.exists(self.report))
        rejected = {f'data/bags/example/{case["id"]}.yaml' for case in CASES if case['python']}
        self.assertEqual(set(self.errors), rejected)
        passed = len(CASES) - len(rejected)
        self.assertGreater(passed, 0)
        self.assertIn(f'{passed} models, ', self.result.stdout)


if __name__ == '__main__':
    unittest.main()
