"""Typing slips in the maker's figures: tools/validate.py refuses a figure that is not in the maker's text.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/test_validate_as_written.py
"""

import unittest

from validate import check_as_written, check_expansion
from validator_fixture import ValidatorCase, catalogue

PASS, SLIP, UNREAD = ([1, 0], 0), ([1, 0], 1), ([0, 1], 0)


def volume(litres):
    return {'volume_l': litres}


def expanding(litres, larger):
    return {'volume_l': litres, 'expands_to_l': larger}


def grams(figure):
    return {'units': {'weight': {'metric': {'g': figure, 'from': 'maker'}}}}


def pounds(figure, **shown):
    return {'units': {'weight': {'imperial': {'lb': figure, 'from': 'maker', **shown}}}}


def other_source(system, **figure):
    return {'units': {'weight': {system: {**figure, 'from': 'other-source'}}}}


def cm(*sides):
    return {'units': {'dims': {'metric': {'cm': list(sides), 'from': 'maker'}}}}


def inches(*sides):
    return {'units': {'dims': {'imperial': {'in': list(sides), 'from': 'maker'}}}}


CASES = [
    # Any figure in the text passes; which one applies is the reviewer's call.
    ('volume', '25–30 L', volume(25), PASS),
    ('volume', '25L + 5L', volume(25), PASS),
    ('volume', '25L, expandable to 30L', volume(52), SLIP),
    ('volume', '25L, expandable to 30L', expanding(25, 30), PASS),
    ('volume', '25L, expandable to 30L', expanding(25, 33), SLIP),
    ('volume', '25L, expandable to 30L', expanding(24, 30), SLIP),
    ('volume', '30L expanded, 25L standard', expanding(25, 30), PASS),
    ('volume', '30L expanded, 25L standard', expanding(24, 30), SLIP),
    ('volume', '30L expanded, 25L standard', expanding(25, 33), SLIP),
    ('volume', '45 L / 2,746 cu in, expands to 65 L / 3,967 cu in', expanding(45, 65), PASS),
    ('volume', '45 L / 2,746 cu in, expands to 65 L / 3,967 cu in', expanding(44, 65), SLIP),
    # One figure printed: the volume is still compared, and the larger figure counts as not compared.
    ('volume', '45 L', expanding(45, 65), ([1, 1], 0)),
    ('volume', '44 L', expanding(45, 65), ([1, 1], 1)),
    ('volume', '65 L', expanding(45, 65), ([1, 1], 1)),
    ('volume', '45 L / 2,746 cu in', expanding(45, 65), ([1, 1], 0)),
    ('volume', '2,746 cu in / 44 L', expanding(45, 65), ([1, 1], 1)),
    ('volume', '2,746 cu in', expanding(45, 65), ([0, 2], 0)),
    ('volume', '45L, expands to 65L', {'expands_to_l': 65}, SLIP),
    ('volume', '1,857 cu in (30 L)', volume(30), PASS),
    ('volume', '1,857 cu in', volume(30), UNREAD),
    ('weight', '950–1,000 g', grams(950), PASS),
    ('weight', '2.45 lb (US), 1.1 kg (UK)', grams(1100), PASS),
    ('weight', '2.45 lb (US), 1.1 kg (UK)', grams(1110), SLIP),
    ('weight', '28.2 oz | 799.5 g', grams(800), PASS),
    ('weight', '28.2 oz | 799.5 g', grams(799), SLIP),
    ('weight', '12.7oz', grams(360), UNREAD),
    ('weight', '27.4 oz (777 g)', pounds(1.71, shown='27.4 oz'), PASS),
    ('weight', '27.4 oz (777 g)', pounds(1.71, shown='27.3 oz'), SLIP),
    ('weight', '27.4 oz (777 g)', pounds(1.71, shown='27.4 ozz'), SLIP),
    ('weight', '2lbs 8oz | 1134g', pounds(2.5, shown='2 lb 8 oz'), PASS),
    ('weight', '2 lbs. 8 oz.', pounds(2.5), PASS),
    ('weight', '2 lbs, 8 oz', pounds(2.5), PASS),
    ('weight', '2 lbs, 8 oz', pounds(2), SLIP),
    ('weight', '2 1/2 lbs', pounds(2.5), UNREAD),
    # Pounds are stored to two decimals, so a maker's third is rounded, halves up; any other second decimal is a slip.
    ('weight', '2.326 LBS.', pounds(2.33), PASS),
    ('weight', '2.326 LBS.', pounds(2.32), SLIP),
    ('weight', '2.326 LBS.', pounds(2.34), SLIP),
    ('weight', '2.325 lb', pounds(2.33), PASS),
    ('weight', '2.33 lb', pounds(2.32), SLIP),
    ('weight', '2.3264 lb', pounds(2.33), SLIP),
    ('weight', '2.3260 lb', pounds(2.33), SLIP),
    # Ounces are not rounded to pounds: they are stored as printed, in `shown`.
    ('weight', '27.4 oz', pounds(1.71), SLIP),
    ('weight', '27.41 oz', pounds(1.71, shown='27.4 oz'), SLIP),
    # A figure from a review or a shop is held to that source's words too.
    ('weight', '194 g', other_source('metric', g=194), PASS),
    ('weight', '194 g', other_source('metric', g=149), SLIP),
    ('weight', '4.06 oz (115.1 g)', other_source('imperial', lb=0.25, shown='4.06 oz'), PASS),
    ('weight', '4.06 oz (115.1 g)', other_source('imperial', lb=0.25, shown='4.6 oz'), SLIP),
    ('dims', '43cm x 33cm x 18-23cm', cm(43, 33, 18), PASS),
    ('dims', '52 x 31 x 22.5 cm (H x W x D)', cm(52, 31, 22.5), PASS),
    ('dims', '52 x 31 x 22.5 cm (H x W x D)', cm(52, 31, 25.2), SLIP),
    ('dims', '15.25 x 28 x 9.5 cm', cm(15.3, 28, 9.5), PASS),
    ('dims', '15.25 x 28 x 9.5 cm', cm(15.2, 28, 9.5), SLIP),
    ('dims', '200 x 300 x 100mm', cm(20, 30, 10), PASS),
    ('dims', '17" x 13" x 7-9"', inches(17, 13, 7), PASS),
    ('dims', '13W x 20.5H x 7.9D" / 33W x 52H x 20D cm', inches(20.5, 13, 7.9), PASS),
    ('dims', 'Height 19.25" (49 cm), Width 12.75" (32 cm), Depth 8" (20 cm)', inches(19.25, 12.75, 8), PASS),
    ('dims', 'Height 19.25" (49 cm), Width 12.75" (32 cm), Depth 8" (20 cm)', inches(19.2, 12.75, 8), SLIP),
    # Fewer figures read than we store: the text says it another way, so it is not compared.
    ('dims', 'H: 50 x W: 30 x D: 20 cm', cm(50, 30, 20), UNREAD),
    ('dims', '45cm x 27.5cm x 16cm (fits 16" laptop)', inches(17.7, 10.8, 6.3), UNREAD),
    ('dims', '30 x 30 x 15 cm', cm(30, 30, 15), PASS),
    ('dims', '18 1/2" x 11" x 7"', inches(18.5, 11, 7), UNREAD),
    ('dims', '52 x 31 x 22.5 in the UK specs', inches(20.5, 12.2, 8.9), UNREAD),
    ('dims', '"50 x 30 x 20" cm', inches(19.7, 11.8, 7.9), UNREAD),
]


class AsWrittenTest(ValidatorCase):
    def test_each_figure_against_the_text(self):
        for field, text, figure, (counts, refused) in CASES:
            with self.subTest(text=text, figure=figure):
                errors = []
                self.assertEqual(check_as_written({**figure, 'as_written': {field: text}}, 'sample', errors), counts)
                self.assertEqual(len(errors), refused, errors)

    def test_the_validator_refuses_a_slip_and_counts_the_rest(self):
        data = catalogue(listed=1)
        version = data['bag']['variants'][0]
        version['as_written'] = {'volume': '20 L', 'weight': 'about a kilo'}
        self.assertIn("1 figures compared with the maker's text, 1 not compared", self.validate(data).stdout)
        self.assert_accepted(data)
        version['volume_l'] = 21
        self.assert_refused(data, "metric volume [21] is not in the maker's text")

    def test_an_estimated_volume_is_never_the_makers(self):
        data = catalogue(listed=1)
        version = data['bag']['variants'][0]
        version['volume_l'] = {'estimate': 1.7}
        self.assert_accepted(data)
        version['as_written'] = {'volume': '1.7 L'}
        self.assert_refused(data, "metric volume ['estimate'] is not in the maker's text")
        del version['as_written']
        version['expands_to_l'] = 30
        self.assert_refused(data, 'variants/0: fails the "not" rule')
        del version['expands_to_l']
        version['volume_l'] = {'estimate': 0}
        self.assert_refused(data, 'variants/0/volume_l: fails the "anyOf" rule')

    def test_a_larger_volume_needs_a_volume_in_litres(self):
        for litres, refused in ((25, 0), (30, 1), ('not_stated', 1), ({'estimate': 25}, 1), (None, 1)):
            with self.subTest(litres=litres):
                errors = []
                check_expansion(expanding(litres, 30), 'sample', errors)
                self.assertEqual(errors, ['sample: expands_to_l must be larger than volume_l'] * refused)
                errors = []
                check_as_written({**expanding(litres, 30), 'as_written': {'volume': '25 L, expands to 30 L'}}, 'sample', errors)
                self.assertEqual(len(errors), litres not in (25, 30), errors)

    def test_a_volume_the_maker_does_not_state_is_said_and_checked(self):
        data = catalogue(listed=1)
        version = data['bag']['variants'][0]
        version['volume_l'] = 'not_stated'
        self.assert_accepted(data)
        version['as_written'] = {'volume': '20 L'}
        self.assert_refused(data, "metric volume ['not_stated'] is not in the maker's text")
        del version['as_written']
        version['expands_to_l'] = 30
        self.assert_refused(data, 'variants/0: fails the "not" rule (volume_l with expands_to_l is not allowed here)')
        del version['expands_to_l']
        version['compresses_to_l'] = 10
        self.assert_refused(data, 'variants/0: fails the "not" rule (volume_l with compresses_to_l is not allowed here)')
        del version['compresses_to_l']
        version['checks'][0]['fields'].remove('volume_l')
        self.assert_refused(data, 'launch-critical field volume_l has no check')
        del version['volume_l']
        self.assert_refused(data, 'missing launch-critical field volume_l')
        version['volume_l'] = 'unknown'
        self.assert_refused(data, 'variants/0/volume_l: fails the "anyOf" rule')


if __name__ == '__main__':
    unittest.main()
