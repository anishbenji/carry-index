"""A bag's photos: tools/validate.py accepts one only with its hashes and text, from the owner or a maker that granted permission.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_photos.py
"""

import os
import json
import jsonschema
import shutil
import subprocess
import sys
import tempfile
import unittest

import yaml

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BAG = os.path.join('data', 'bags', 'matador', 'matador-edx.yaml')
PHOTO = {
    'file': 'matador/synthetic-front',
    'alt': 'A synthetic bag from the front',
    'credit_text': 'Synthetic credit',
    'source_page': 'https://example.com/synthetic',
    'caption': 'Synthetic pack',
    'versions': ['matador-x-carryology-edx-ultra-backpack'],
    'widths': [640, 1000],
    'trim': {'left': 0, 'right': 0},
    'sha256': {'avif': 'a1b2c3d4' * 8, 'webp': '0f9e8d7c' * 8, 'avif_large': 'c' * 64, 'webp_large': 'd' * 64},
}

class ValidatorPhotosTest(unittest.TestCase):
    def copy_repo(self):
        root = tempfile.mkdtemp(prefix='cj-photos-')
        self.addCleanup(shutil.rmtree, root)
        shutil.copytree(os.path.join(REPO, 'data'), os.path.join(root, 'data'),
                        ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(root, 'schema'))
        os.makedirs(os.path.join(root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(root, 'tools'))
        return root

    def edit(self, path, change):
        with open(path, encoding='utf-8') as f:
            data = yaml.safe_load(f)
        change(data)
        with open(path, 'w', encoding='utf-8') as f:
            yaml.safe_dump(data, f, allow_unicode=True, sort_keys=False)

    def validate(self, photo, permissions, bag_change=None):
        root = self.copy_repo()

        def grant(brands):
            for maker, status in permissions.items():
                brands[maker]['image_permission'] = {'status': status}

        def add(bag):
            bag['model']['photos'] = (bag['model'].get('photos') or []) + [photo]
            if bag_change:
                bag_change(bag)

        self.edit(os.path.join(root, 'data', 'brands.yaml'), grant)
        self.edit(os.path.join(root, BAG), add)
        return self.run_validator(root)

    def run_validator(self, root):
        return subprocess.run([sys.executable, os.path.join(root, 'tools', 'validate.py'),
                               '--report', os.path.join(root, 'report.md')], capture_output=True, text=True)

    def assert_refused(self, result, text):
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(text, result.stdout + result.stderr)

    def test_own_photos(self):
        own = {**PHOTO, 'file': 'carry-journal/sample', 'credit_text': 'Carry Journal'}
        del own['source_page']
        permissions = {'matador': 'refused'}
        for patch in ({}, {'edits': 'Cropped', 'credit_text': 'Carry Journal, edited'}):
            with self.subTest(patch):
                result = self.validate({**own, **patch}, permissions)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        links = [{key: url} for key in ('source_page', 'credit_url') for url in (None, '', 'https://example.org/photo')]
        for patch in links + [{'credit_text': 'Example Maker'}, {'credit_text': 'Carry Journal, edited'}, {'edits': 'Cropped'}]:
            with self.subTest(patch):
                self.assert_refused(self.validate({**own, **patch}, permissions), 'schema: model/photos/')
        self.assert_refused(self.validate({**own, 'versions': ['other']}, permissions), 'versions must belong')

    def test_reserved_brand_id(self):
        root = self.copy_repo()
        self.edit(os.path.join(root, 'data', 'brands.yaml'), lambda brands: brands.update({
            'carry-journal': {'name': 'Sample', 'site': 'https://example.org'}}))
        self.assert_refused(self.run_validator(root), 'brands.yaml: schema:')

    def test_carryology_needs_a_backlink_even_with_permission(self):
        self.assert_refused(self.validate({**PHOTO, 'file': 'carryology/sample'}, {'carryology': 'granted'}),
                            'Carryology credit_url backlink required')

    def test_trim_field_bounds_in_the_json_schema(self):
        with open(os.path.join(REPO, 'schema', 'carry-journal.schema.json'), encoding='utf-8') as f:
            schema = json.load(f)
        validator = jsonschema.Draft202012Validator({'$ref': '#/$defs/photo', '$defs': schema['$defs']})
        validator.validate({**PHOTO, 'trim': {'left': 450, 'right': 249}})
        for trim in ({'left': 451, 'right': 0}, {'left': -1, 'right': 0}, {'left': 0.5, 'right': 0}):
            with self.subTest(trim):
                self.assertTrue(list(validator.iter_errors({**PHOTO, 'trim': trim})))

    def test_validator_accepts_the_combined_trim_boundary(self):
        result = self.validate({**PHOTO, 'trim': {'left': 450, 'right': 249}}, {'matador': 'granted'})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_photo_of_a_maker_that_granted_permission_passes(self):
        result = self.validate(PHOTO, {'matador': 'granted'})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_a_photo_in_the_collaborators_folder_needs_the_collaborators_permission(self):
        photo = {**PHOTO, 'file': 'carryology/synthetic-front'}
        self.assert_refused(self.validate(photo, {'matador': 'granted', 'carryology': 'asked'}),
                            'the image_permission of "carryology" is not granted')

    def test_comparison_photo_versions_are_refused(self):
        def add_comparison(bag):
            comparison = {**bag['variants'][0], 'id': 'synthetic-comparison', 'name': 'Synthetic comparison', 'record': 'comparison'}
            comparison.pop('weight_g', None)
            bag['variants'].append(comparison)
        self.assert_refused(self.validate({**PHOTO, 'versions': ['synthetic-comparison']}, {'matador': 'granted'}, add_comparison), 'versions must belong')

    def test_a_photo_without_permission_is_refused(self):
        for status in ('not_asked', 'asked', 'refused'):
            with self.subTest(status):
                self.assert_refused(self.validate(PHOTO, {'matador': status}),
                                    'the image_permission of "matador" is not granted')

    def test_a_photo_in_another_makers_folder_is_refused(self):
        photo = {**PHOTO, 'file': 'tortuga/synthetic-front'}
        self.assert_refused(self.validate(photo, {'matador': 'granted', 'tortuga': 'granted'}),
                            "not in the folder of the model's brand or collab")

    def test_a_photo_in_the_old_pages_folder_is_refused(self):
        self.assert_refused(self.validate({**PHOTO, 'file': 'img/synthetic'}, {'matador': 'granted'}),
                            "not in the folder of the model's brand or collab")

    def test_a_malformed_photo_is_refused(self):
        def without(key):
            return {k: v for k, v in PHOTO.items() if k != key}

        cases = {
            'no alt': without('alt'),
            'no credit': without('credit_text'),
            'no source': without('source_page'),
            'null source': {**PHOTO, 'source_page': None},
            'null credit link': {**PHOTO, 'credit_url': None},
            'no hashes': without('sha256'),
            'one hash': {**PHOTO, 'sha256': {'avif': 'a1b2c3d4' * 8}},
            'upper-case hash': {**PHOTO, 'sha256': {**PHOTO['sha256'], 'avif': 'A' * 64}},
            'unknown key': {**PHOTO, 'unexpected': 'x'},
            'bad query': {**PHOTO, 'source_page': 'https://example.com/pack?preview=synthetic'},
            'bad domain': {**PHOTO, 'source_page': 'https://-bad.example.com/pack'},
            'trailing dot': {**PHOTO, 'source_page': 'https://example.com./pack'},
            'large width': {**PHOTO, 'widths': [640, 1601]},
            'trim total': {**PHOTO, 'trim': {'left': 350, 'right': 350}},
            'trim total at asymmetric boundary': {**PHOTO, 'trim': {'left': 450, 'right': 250}},
            'trim bound': {**PHOTO, 'trim': {'left': 451, 'right': 0}},
            'long caption': {**PHOTO, 'caption': 'x' * 241},
            'file type in the name': {**PHOTO, 'file': 'matador/synthetic.avif'},
        }
        for name, photo in cases.items():
            with self.subTest(name):
                self.assert_refused(self.validate(photo, {'matador': 'granted'}), 'matador-edx.yaml: schema: model/photos/')

if __name__ == '__main__':
    unittest.main()
