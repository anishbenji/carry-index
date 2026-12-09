"""A collaborator is a second maker: tools/validate.py rejects a model whose collab names its own brand.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_collab.py
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BAG = os.path.join('data', 'bags', 'matador', 'matador-edx.yaml')


class ValidatorCollabTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='cj-collab-')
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

    def test_collab_naming_the_models_own_brand_is_rejected(self):
        path = os.path.join(self.root, BAG)
        with open(path, encoding='utf-8') as f:
            text = f.read()
        brand = re.search(r'^  brand: (\S+)$', text, flags=re.M)
        self.assertIsNotNone(brand)
        text, n = re.subn(r'^(  collab: )\S+$', r'\g<1>' + brand.group(1), text, count=1, flags=re.M)
        self.assertEqual(n, 1)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(text)
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(f'model.collab "{brand.group(1)}" names the model\'s own brand', result.stdout)


if __name__ == '__main__':
    unittest.main()
