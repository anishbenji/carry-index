"""Version labels, countries of manufacture and version-specific claims follow the public export's rules.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/test_validate_versions.py
"""

import unittest

from validator_fixture import COMPARISON, ValidatorCase, catalogue

COUNTS = (2, 6)
# Both ends, so a rule that stops at the first versions or skips the first one fails.
ENDS = (0, -1)
SUBSET = 'sample-claim: applies_to must name a subset of listed versions, not all'


class ValidatorVersionsTest(ValidatorCase):
    def test_the_untouched_catalogue_passes(self):
        for count in COUNTS:
            for comparison in (False, True):
                with self.subTest(count=count, comparison=comparison):
                    self.assert_accepted(catalogue(count, comparison))

    def test_rejects_padded_null_missing_and_repeated_short_names(self):
        for count in COUNTS:
            for end in ENDS:
                position = end % count
                field = f'schema: variants/{position}/short_name: fails the'
                cases = {
                    'space before': (' Fabric X', f'{field} "pattern" rule'),
                    'space after': ('Fabric X ', f'{field} "pattern" rule'),
                    'line break after': ('Fabric X\n', f'{field} "pattern" rule'),
                    'null': (None, f'{field} "type" rule'),
                }
                for name, (value, text) in cases.items():
                    with self.subTest(name, count=count, position=position):
                        data = catalogue(count)
                        data['bag']['variants'][end]['short_name'] = value
                        self.assert_refused(data, text)
                with self.subTest('missing', count=count, position=position):
                    data = catalogue(count)
                    del data['bag']['variants'][end]['short_name']
                    self.assert_refused(data, f'sample-pack-{position + 1}: short_name is required')
            with self.subTest('repeated in another case', count=count):
                data = catalogue(count)
                versions = data['bag']['variants']
                versions[0]['short_name'] = versions[-1]['short_name'].lower()
                self.assert_refused(data, f'sample-pack-{count}: short_name is repeated')

    def test_a_version_links_to_the_page_its_facts_come_from(self):
        data = catalogue()
        data['sources']['sample-page']['url'] = 'https://example.com/sample-pack?size=20l'
        data['bag']['variants'][0]['link']['url'] = 'https://example.com/sample-pack?size=30l&color=black'
        self.assert_accepted(data)
        data['bag']['variants'][1]['link']['url'] = 'https://example.com/sample-pack-zip?size=20l'
        self.assert_refused(data, 'sample-pack.yaml: sample-pack-2: page "sample-page" is not the page its link opens')

    def test_rejects_different_known_countries(self):
        for count in COUNTS:
            for end in ENDS:
                with self.subTest(count=count, end=end):
                    data = catalogue(count)
                    data['bag']['variants'][end]['made_in'] = 'Testland'
                    self.assert_refused(data, 'made_in differs between listed versions')

    def test_accepts_an_unknown_country_beside_a_known_one(self):
        for count in COUNTS:
            for end in ENDS:
                with self.subTest('null', count=count, end=end):
                    data = catalogue(count)
                    data['bag']['variants'][end]['made_in'] = None
                    self.assert_accepted(data)
                with self.subTest('missing', count=count, end=end):
                    data = catalogue(count)
                    del data['bag']['variants'][end]['made_in']
                    self.assert_accepted(data)

    def test_accepts_a_missing_and_a_null_country_beside_known_ones(self):
        data = catalogue(6)
        del data['bag']['variants'][0]['made_in']
        data['bag']['variants'][1]['made_in'] = None
        self.assert_accepted(data)

    def test_accepts_missing_and_null_when_all_countries_are_unknown(self):
        for count in COUNTS:
            with self.subTest(count=count):
                data = catalogue(count)
                for version in data['bag']['variants']:
                    version['made_in'] = None
                del data['bag']['variants'][0]['made_in']
                self.assert_accepted(data)

    def test_claim_versions(self):
        field = 'schema: claims/0/applies_to: fails the'
        for count in COUNTS:
            ids = [version['id'] for version in catalogue(count)['bag']['variants']]
            cases = {
                'one version': (ids[:1], None),
                'all but one': (ids[1:], None),
                'none': ([], f'{field} "minItems" rule'),
                'unknown': (['missing'], SUBSET),
                'repeated': ([ids[0], ids[0]], f'{field} "uniqueItems" rule'),
                'every version': (ids, SUBSET),
            }
            for name, (applies_to, text) in cases.items():
                with self.subTest(name, count=count):
                    data = catalogue(count)
                    data['bag']['claims'][0]['applies_to'] = applies_to
                    if text is None:
                        self.assert_accepted(data)
                    else:
                        self.assert_refused(data, text)

    def test_a_comparison_version_never_counts_as_listed(self):
        for count in COUNTS:
            listed = [version['id'] for version in catalogue(count)['bag']['variants']]
            for name, applies_to in {'every listed version': listed, 'the comparison version': [COMPARISON]}.items():
                with self.subTest(name, count=count):
                    data = catalogue(count, comparison=True)
                    data['bag']['claims'][0]['applies_to'] = applies_to
                    self.assert_refused(data, SUBSET)
            with self.subTest('made in another country', count=count):
                data = catalogue(count, comparison=True)
                data['bag']['variants'][-1]['made_in'] = 'Testland'
                self.assert_accepted(data)
        with self.subTest('beside one listed version, which needs no short name'):
            data = catalogue(1, comparison=True)
            del data['bag']['variants'][0]['short_name']
            self.assert_accepted(data)


if __name__ == '__main__':
    unittest.main()
