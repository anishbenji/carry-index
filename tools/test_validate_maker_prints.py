"""The note of what the maker prints beside our own figure: tools/validate.py holds it to the export's limits.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_maker_prints.py
"""

import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from validate import check_maker_prints  # noqa: E402
from validator_fixture import ValidatorCase, catalogue  # noqa: E402

FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'packages', 'pipeline', 'test', 'fixtures',
                       'maker-prints.json')
PAGE = {'source': 'sample-page'}


def read(*sources):
    return [{'source': source, 'basis': 'page', 'fields': ['weight_g', 'dims_cm']} for source in sources]


ABSENT = "sample: maker_prints: the {} is not in the text read from its page"


def weight(text, grams=1000, note=None, metric='maker', imperial='converted'):
    figures = {'metric': {'g': grams, 'from': metric}, 'imperial': {'lb': 0, 'from': imperial}}
    return {'weight_g': grams, 'as_written': {'weight': text}, 'checks': read('sample-page'),
            'units': {'weight': {**figures, **({'maker_prints': {'figure': note, **PAGE}} if note else {})}}}


def size(text, cm, inches, ours, note=None):
    figures = {'metric': {'cm': cm, 'from': 'converted' if ours == 'cm' else 'maker'},
               'imperial': {'in': inches, 'from': 'converted' if ours == 'in' else 'maker'}}
    return {'weight_g': 1000, 'as_written': {'dims': text}, 'checks': read('sample-page'),
            'units': {'weight': weight('')['units']['weight'],
                      'dims': {**figures, **({'maker_prints': {ours: note, **PAGE}} if note else {})}}}


def check(variant):
    errors, warnings = [], []
    check_maker_prints(variant, 'sample', errors, warnings)
    return errors, warnings


class MakerPrintsTest(unittest.TestCase):
    def setUp(self):
        with open(FIXTURE, encoding='utf-8') as f:
            self.cases = json.load(f)

    def test_a_weight_note_has_the_exports_limit(self):
        for case in self.cases['weights']:
            with self.subTest(case['case']):
                close = [] if case['far'] else ["sample: maker_prints: the weight is close to the figure shown"]
                self.assertEqual(check(weight(case['figure'], case['grams'], case['figure'])), (close, []))

    def test_a_size_note_has_the_exports_limit_in_either_system(self):
        for case in self.cases['sizes']:
            for ours in ('in', 'cm'):
                with self.subTest(case['case'], ours=ours):
                    text = ' x '.join(str(n) for n in case[ours]) + f' {ours}'
                    close = [] if case['far'] else ["sample: maker_prints: the size is close to the figure shown"]
                    self.assertEqual(check(size(text, case['cm'], case['in'], ours, case[ours])), (close, []))

    def test_a_noted_figure_must_be_in_the_makers_text(self):
        self.assertEqual(check(weight('250g (0.6lbs)', 250, '0.7 lb'))[0], [ABSENT.format('weight')])
        ours = ([24, 53, 36], [9.4, 20.9, 14.2], 'in')
        for text, note in (('21 × 14 × 9 IN.', [9, 21, 41]), ('21 × 14 × 9 IN.', [9, 14, 14]),
                           ('21 × 14 IN. | 9 IN.', [9, 21, 14]), ('53 × 36 × 24 cm', [9, 21, 14])):
            with self.subTest(text, note=note):
                self.assertIn(ABSENT.format('size'), check(size(text, *ours, note))[0])
        for text in ('250g', ''):
            with self.subTest(text):
                self.assertEqual(check(weight(text, 250, '0.7 lb'))[0], [ABSENT.format('weight')])

    def test_a_noted_figure_must_be_in_the_text_of_the_page_it_links_to(self):
        record = weight('1,240 g / 2.47 lb (sample-page); 1.24 kg / 2.73 lb (home-page)', 1240, '2.47 lb')
        record['checks'] = read('home-page', 'sample-page')
        self.assertEqual(check(record), ([], []))
        record['units']['weight']['maker_prints']['source'] = 'home-page'
        self.assertEqual(check(record)[0], [ABSENT.format('weight')])
        record['units']['weight']['maker_prints']['source'] = 'another-page'
        self.assertEqual(check(record)[0], [ABSENT.format('weight')])

    def test_a_text_read_from_several_pages_must_say_which(self):
        for text in ('1,240 g / 2.47 lb (US page); 1.24 kg / 2.73 lb (home page)',
                     # Only one part says which, by a comma or a semicolon.
                     '1,240 g / 2.47 lb (Ctactical), 1.24 kg / 2.73 lb (sample-page)',
                     '1,240 g / 2.47 lb (Ctactical); 1.24 kg / 2.73 lb (sample-page)',
                     '1,240 g / 2.47 lb (sample-page); 1.24 kg / 2.73 lb'):
            record = weight(text, 1240, '2.47 lb')
            record['checks'] = read('home-page', 'sample-page')
            with self.subTest(text):
                self.assertEqual(check(record)[0], [ABSENT.format('weight')])

    def test_a_size_note_has_our_order_of_sides(self):
        text, ours = '20H X 13W X 9D IN. | 50 × 33 × 24 cm', ([24, 50, 33], [9.4, 19.7, 13])
        self.assertEqual(check(size(text, *ours, 'in', [9, 20, 13])), ([], []))
        self.assertEqual(check(size(text, *ours, 'in', [20, 13, 9]))[0],
                         ['sample: maker_prints: the size is not height, width, depth'])

    def test_a_missing_note_is_reported(self):
        due = "sample: the maker prints a {} too far from the one shown, with no maker_prints"
        for text, grams, imperial in (
                ('250g (0.6lbs)', 250, 'converted'),
                ('8 OZ, .25 KG', 250, 'converted'),
                # Our pounds are the maker's own here, from its other page.
                ('1,240 g / 2.47 lb (US page), 1.24 kg / 2.73 lb (home page)', 1240, 'maker')):
            with self.subTest(text):
                self.assertEqual(check(weight(text, grams, imperial=imperial)), ([], [due.format('weight')]))
        self.assertEqual(check(size('20H X 13W X 9D IN. | 50 × 33 × 24 cm', [24, 50, 33], [9.4, 19.7, 13], 'in')),
                         ([], [due.format('size')]))
        self.assertEqual(check(size('9.5"W x 6.5"D x 20"H | 24W x 15.2D x 51H cm', [50.8, 24.1, 16.5], [20, 9.5, 6.5], 'cm')),
                         ([], [due.format('size')]))

    def test_no_note_is_due_for_other_versions_figures_or_a_rounding(self):
        for text, grams in (('21L 2.8 lbs / 26L 3.1 lbs', 1270), ('1.55kgs (3.42 lbs); 1.8kgs (3.97 lbs)', 1550),
                            ('1000 g / 2.2 lb', 1000), ('1000 g', 1000)):
            with self.subTest(text):
                self.assertEqual(check(weight(text, grams)), ([], []))
        self.assertEqual(check(weight('0.6 lb', 250, metric='other-source', imperial='converted')), ([], []))
        self.assertEqual(check(size('25 x 14 x 7 cm, 10 x 5.5 x 2.5 in', [25, 14, 7], [9.8, 5.5, 2.8], 'in')), ([], []))


class MakerPrintsRecordTest(ValidatorCase):
    def test_a_record_takes_a_note_with_its_source(self):
        data = catalogue()
        units = data['bag']['variants'][0]['units']
        units['weight']['maker_prints'] = {'figure': '2.4 lb', 'us_page': True, **PAGE}
        units['dims']['maker_prints'] = {'in': [21, 11.8, 7.9], **PAGE}
        data['bag']['variants'][0]['as_written'] = {'weight': '1000 g / 2.4 lb', 'dims': '21 x 11.8 x 7.9 in'}
        self.assert_accepted(data)
        del units['weight']['maker_prints']['source']
        self.assert_refused(data, 'source')

    def test_a_note_is_a_plain_figure(self):
        data = catalogue()
        units = data['bag']['variants'][0]['units']
        for note in ({'figure': 'about 2.4 lb'}, {'figure': '1100 g'}, {'figure': '2.4 lb', 'us_page': False}):
            with self.subTest(note):
                units['weight']['maker_prints'] = {**note, **PAGE}
                self.assert_refused(data, 'maker_prints')
        del units['weight']['maker_prints']
        for note in ({}, {'in': [21, 11.8]}, {'in': [21, 11.8, 7.9], 'cm': [53, 30, 20]}):
            with self.subTest(note):
                units['dims']['maker_prints'] = {**note, **PAGE}
                self.assert_refused(data, 'maker_prints')


if __name__ == '__main__':
    unittest.main()
