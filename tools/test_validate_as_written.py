"""Our figures against the maker's text: tools/validate.py refuses a figure the text does not give.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_as_written.py
"""

import unittest

from validator_fixture import ValidatorCase, catalogue


def sample(text, *, grams=1000, pounds=None, volume=20, inches=None):
    """One version (1000 g, 20 L, 50 x 30 x 20 cm) with the maker's text; pounds or inches given are the maker's own."""
    data = catalogue(listed=1)
    version = data['bag']['variants'][0]
    version.update(as_written=text, weight_g=grams, volume_l=volume)
    weight = version['units']['weight']
    weight['metric']['g'] = grams
    weight['imperial'] = {'lb': pounds, 'from': 'maker'} if pounds else {
        'lb': round(grams / 453.59237, 2), 'from': 'converted'}
    if inches:
        version['units']['dims']['imperial'] = {'in': inches, 'from': 'maker'}
    return data


class AsWrittenTest(ValidatorCase):
    def assert_counts(self, data, compared, not_compared):
        self.assert_accepted(data)
        self.assertIn(f"{compared} figures compared with the maker's text, {not_compared} not compared",
                      self.validate(data).stdout)

    def test_figures_that_agree_pass(self):
        for text, figures in (
            ({'weight': '1,000 g'}, {}),
            ({'weight': '2.2 lb (US), 1 kg (UK)'}, {}),
            ({'weight': '999.6 GM'}, {}),
            ({'volume': '1,220 cu in | 20 L'}, {}),
            ({'volume': 'Capacity 20 liters, 25 liters expanded'}, {}),
            ({'dims': '30W x 20D x 50H cm'}, {}),
            ({'dims': '500 x 300 x 200mm'}, {}),
            ({'dims': 'Height: 50cm (19.7”); Width: 30cm (11.8”); Depth: 20cm (7.9”)'}, {}),
        ):
            with self.subTest(text=text):
                self.assert_counts(sample(text, **figures), 1, 0)

    def test_both_systems_are_compared_when_the_maker_prints_both(self):
        self.assert_counts(sample({'weight': '2lbs 3.3oz | 1000g', 'dims': '11.8"W x 7.9"D x 19.7"H | 30W x 20D x 50H cm'},
                                  pounds=2.21, inches=[19.7, 11.8, 7.9]), 4, 0)

    def test_a_slip_is_refused(self):
        for text, figures, error in (
            ({'weight': '1000 g'}, {'grams': 1010}, 'metric weight'),
            ({'weight': '1.01 kg'}, {}, 'metric weight'),
            ({'weight': '2lbs 3oz'}, {'pounds': 2.21}, 'imperial weight'),
            ({'volume': '22L'}, {}, 'metric volume'),
            ({'dims': '50 x 30 x 21 cm'}, {}, 'metric dims'),
            ({'dims': 'Height: 50cm; Width: 31cm; Depth: 20cm'}, {}, 'metric dims'),
            ({'dims': '19.7 x 11.8 x 8.1in'}, {'inches': [19.7, 11.8, 7.9]}, 'imperial dims'),
        ):
            with self.subTest(text=text):
                self.assert_refused(sample(text, **figures), error)

    def test_text_without_a_clear_figure_is_counted_not_refused(self):
        self.assert_counts(sample({'weight': 'about a kilo', 'volume': '1,220 cu in', 'dims': '50 cm tall, 30 cm wide'}),
                           0, 3)


if __name__ == '__main__':
    unittest.main()
