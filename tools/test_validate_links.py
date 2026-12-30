"""The data schema's link rules take and refuse the addresses the export and the fabric notes do.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_links.py
"""

import json
import os
import unittest

import jsonschema

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')


def read(*path):
    with open(os.path.join(REPO, *path), encoding='utf-8') as f:
        return json.load(f)


class LinkAddressesTest(unittest.TestCase):
    def test_a_photo_page_and_a_saved_copy_follow_the_link_settings_rule(self):
        schema = read('schema', 'carry-journal.schema.json')
        addresses = read('packages', 'schema', 'test', 'fixtures', 'link-addresses.json')
        photo = jsonschema.Draft202012Validator(schema['$defs']['photoUrl'])
        copy = jsonschema.Draft202012Validator(schema['$defs']['sourcesFile']['additionalProperties']['properties']['archived'])
        for verdict, urls in addresses.items():
            for url in urls:
                with self.subTest(url):
                    self.assertEqual(photo.is_valid(url), verdict == 'accepted')
                    self.assertEqual(copy.is_valid(f'https://web.archive.org/web/20261201093000/{url}'), verdict == 'accepted')


if __name__ == '__main__':
    unittest.main()
