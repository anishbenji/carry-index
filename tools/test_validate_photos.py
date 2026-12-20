"""A bag's photos: tools/validate.py accepts one only with its hashes and text, from the owner or a maker that granted permission.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/test_validate_photos.py
"""

import json
import os
import unittest

import jsonschema

from validator_fixture import COMPARISON, REPO, ValidatorCase, catalogue

PHOTO = {
    'file': 'sample-maker/synthetic-front',
    'alt': 'A synthetic bag from the front',
    'credit_text': 'Synthetic credit',
    'source_page': 'https://example.com/synthetic',
    'caption': 'Synthetic pack',
    'versions': ['sample-pack-1'],
    'widths': [640, 1000],
    'trim': {'left': 0, 'right': 0},
    'sha256': {'avif': 'a1b2c3d4' * 8, 'webp': '0f9e8d7c' * 8, 'avif_large': 'c' * 64, 'webp_large': 'd' * 64},
}
OWN = {**{key: value for key, value in PHOTO.items() if key != 'source_page'},
       'file': 'carry-journal/sample', 'credit_text': 'Carry Journal'}
GRANTED = {'sample-maker': 'granted'}


def with_photo(photo, permissions, comparison=False):
    data = catalogue(comparison=comparison)
    for maker, status in permissions.items():
        brand = data['brands'].setdefault(maker, {'name': 'Another Maker', 'site': 'https://example.com/another'})
        brand['image_permission'] = {'status': status}
    # The photo under test comes second, so a rule that looked only at the first one would fail these tests.
    data['bag']['model']['photos'] = [{**OWN, 'file': 'carry-journal/first'}, photo]
    return data


class ValidatorPhotosTest(ValidatorCase):
    def test_the_untouched_catalogue_passes(self):
        for comparison in (False, True):
            with self.subTest(comparison=comparison):
                self.assert_accepted(catalogue(comparison=comparison))

    def test_own_photos(self):
        permissions = {'sample-maker': 'refused'}
        for patch in ({}, {'edits': 'Cropped', 'credit_text': 'Carry Journal, edited'}):
            with self.subTest(patch):
                self.assert_accepted(with_photo({**OWN, **patch}, permissions))
        # The schema forbids both links on the owner's photos and reports that on the photo, with no rule name.
        forbidden = 'schema: model/photos/1: fails the "None" rule'
        for key in ('source_page', 'credit_url'):
            link = f'schema: model/photos/1/{key}: fails the'
            for url, texts in ((None, [f'{link} "type" rule']), ('', [f'{link} "pattern" rule']),
                               ('https://example.org/photo', [])):
                with self.subTest(key, url=url):
                    self.assert_refused(with_photo({**OWN, key: url}, permissions), forbidden, *texts)
        for patch in ({'credit_text': 'Example Maker'}, {'credit_text': 'Carry Journal, edited'}, {'edits': 'Cropped'}):
            with self.subTest(patch):
                self.assert_refused(with_photo({**OWN, **patch}, permissions),
                                    'schema: model/photos/1/credit_text: fails the "const" rule')
        self.assert_refused(with_photo({**OWN, 'versions': ['other']}, permissions), 'versions must belong to this bag')

    def test_reserved_brand_id(self):
        data = catalogue()
        data['brands']['carry-journal'] = {'name': 'Sample', 'site': 'https://example.org'}
        self.assert_refused(data, 'brands.yaml: schema: (root): fails the "None" rule')

    def test_carryology_needs_a_backlink_even_with_permission(self):
        # The rule is written for this one brand id, so the made-up partner takes it here.
        data = with_photo({**PHOTO, 'file': 'carryology/sample'}, {'carryology': 'granted'})
        data['bag']['model']['collab'] = 'carryology'
        self.assert_refused(data, 'Carryology credit_url backlink required')

    def test_trim_field_bounds_in_the_json_schema(self):
        with open(os.path.join(REPO, 'schema', 'carry-journal.schema.json'), encoding='utf-8') as f:
            schema = json.load(f)
        validator = jsonschema.Draft202012Validator({'$ref': '#/$defs/photo', '$defs': schema['$defs']})
        validator.validate({**PHOTO, 'trim': {'left': 450, 'right': 249}})
        for trim in ({'left': 451, 'right': 0}, {'left': -1, 'right': 0}, {'left': 0.5, 'right': 0}):
            with self.subTest(trim):
                self.assertTrue(list(validator.iter_errors({**PHOTO, 'trim': trim})))

    def test_validator_accepts_the_combined_trim_boundary(self):
        self.assert_accepted(with_photo({**PHOTO, 'trim': {'left': 450, 'right': 249}}, GRANTED))

    def test_a_photo_of_a_maker_that_granted_permission_passes(self):
        self.assert_accepted(with_photo(PHOTO, GRANTED))

    def test_a_photo_in_the_collaborators_folder_needs_the_collaborators_permission(self):
        photo = {**PHOTO, 'file': 'sample-partner/synthetic-front'}
        self.assert_refused(with_photo(photo, {**GRANTED, 'sample-partner': 'asked'}),
                            'the image_permission of "sample-partner" is not granted')

    def test_comparison_photo_versions_are_refused(self):
        photo = {**PHOTO, 'versions': [COMPARISON]}
        self.assert_refused(with_photo(photo, GRANTED, comparison=True), 'versions must belong to this bag')

    def test_a_photo_without_permission_is_refused(self):
        for status in ('not_asked', 'asked', 'refused'):
            with self.subTest(status):
                self.assert_refused(with_photo(PHOTO, {'sample-maker': status}),
                                    'the image_permission of "sample-maker" is not granted')

    def test_a_photo_in_another_makers_folder_is_refused(self):
        photo = {**PHOTO, 'file': 'another-maker/synthetic-front'}
        self.assert_refused(with_photo(photo, {**GRANTED, 'another-maker': 'granted'}),
                            "not in the folder of the model's brand or collab")

    def test_a_photo_in_the_old_pages_folder_is_refused(self):
        self.assert_refused(with_photo({**PHOTO, 'file': 'img/synthetic'}, GRANTED),
                            "not in the folder of the model's brand or collab")

    def test_a_malformed_photo_is_refused(self):
        def without(key):
            return {k: v for k, v in PHOTO.items() if k != key}

        cases = {
            'no alt': (without('alt'), ': fails the "required" rule (missing alt)'),
            'no credit': (without('credit_text'), ': fails the "required" rule (missing credit_text)'),
            'no source': (without('source_page'), ': fails the "required" rule (missing source_page)'),
            'null source': ({**PHOTO, 'source_page': None}, '/source_page: fails the "type" rule'),
            'null credit link': ({**PHOTO, 'credit_url': None}, '/credit_url: fails the "type" rule'),
            'no hashes': (without('sha256'), ': fails the "required" rule (missing sha256)'),
            'one hash': ({**PHOTO, 'sha256': {'avif': 'a1b2c3d4' * 8}}, '/sha256: fails the "required" rule'),
            'upper-case hash': ({**PHOTO, 'sha256': {**PHOTO['sha256'], 'avif': 'A' * 64}},
                                '/sha256/avif: fails the "pattern" rule'),
            'unknown key': ({**PHOTO, 'unexpected': 'x'}, ': fails the "additionalProperties" rule'),
            'bad query': ({**PHOTO, 'source_page': 'https://example.com/pack?preview=synthetic'},
                          '/source_page: fails the "pattern" rule'),
            'bad domain': ({**PHOTO, 'source_page': 'https://-bad.example.com/pack'},
                           '/source_page: fails the "pattern" rule'),
            'trailing dot': ({**PHOTO, 'source_page': 'https://example.com./pack'},
                             '/source_page: fails the "pattern" rule'),
            'large width': ({**PHOTO, 'widths': [640, 1601]}, '/widths/1: fails the "maximum" rule'),
            'trim total': ({**PHOTO, 'trim': {'left': 350, 'right': 350}}, '/trim: left + right must be under 700'),
            'trim total at asymmetric boundary': ({**PHOTO, 'trim': {'left': 450, 'right': 250}},
                                                  '/trim: left + right must be under 700'),
            'trim bound': ({**PHOTO, 'trim': {'left': 451, 'right': 0}}, '/trim/left: fails the "maximum" rule'),
            'long caption': ({**PHOTO, 'caption': 'x' * 241}, '/caption: fails the "maxLength" rule'),
            'file type in the name': ({**PHOTO, 'file': 'sample-maker/synthetic.avif'}, '/file: fails the "pattern" rule'),
        }
        for name, (photo, text) in cases.items():
            with self.subTest(name):
                self.assert_refused(with_photo(photo, GRANTED), f'sample-pack.yaml: schema: model/photos/1{text}')


if __name__ == '__main__':
    unittest.main()
