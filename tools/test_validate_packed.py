"""Optional figures on a synthetic version, checked before publication."""

import json
import sys
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator

sys.path.insert(0, str(Path(__file__).parent))
import validate  # noqa: E402

DEFS = json.loads((Path(validate.ROOT) / 'schema/carry-journal.schema.json').read_text())['$defs']
VARIANT = Draft202012Validator({'$defs': DEFS, '$ref': '#/$defs/variant'})
SIZE = {'dims_cm': {'h': 16.5, 'w': 22.5, 'd': 6.5}, 'dims_in': {'h': 6.5, 'w': 8.9, 'd': 2.6}}
STRAP = {'cm': [74, 140], 'in': [29.1, 55.1]}
WAIST = {'cm': [68, 105], 'in': [27, 41.5]}
CHECK = {'date': '2026-12-15', 'source': 'example-campaign', 'basis': 'page',
         'fields': ['packed.dims_cm', 'shoulder_strap', 'waist_fit']}
BUILD = {'id': 'example-pack', 'name': 'Example pack', 'page': 'example-campaign',
         'fabric': {'shell': ['example-nylon']}, 'checks': [CHECK]}


class PackedFiguresTest(unittest.TestCase):
    def test_independent_checks(self):
        build = dict(BUILD, packed=dict(SIZE, weight_with_cord_g=470), shoulder_strap=STRAP, waist_fit=WAIST)
        VARIANT.validate(build)
        self.assertEqual(validate.resolve(build), {'name': None, 'fabric.shell': None, 'packed.dims_cm': CHECK,
                                                   'packed.weight_with_cord_g': None, 'shoulder_strap': CHECK,
                                                   'waist_fit': CHECK})
        errors = []
        validate.check_lengths(build, 'example-pack', errors)
        self.assertEqual(errors, [])

    def test_private_reading_does_not_verify_a_packed_weight(self):
        check = dict(CHECK, fields=['packed.weight_with_cord_g'], source='sample-own', basis='own')
        build = dict(BUILD, packed={'weight_with_cord_g': 470}, checks=[check])
        VARIANT.validate(build)
        self.assertIsNone(validate.resolve(build)['packed.weight_with_cord_g'])

    def test_expanded_volume_is_larger_and_has_its_own_check(self):
        check = dict(CHECK, fields=['volume_l'])
        for litres, larger, refused in [(45, 65, 0), (45, 45, 1), (45, 40, 1), (None, 65, 1)]:
            with self.subTest(litres=litres, larger=larger):
                build = dict(BUILD, expands_to_l=larger, checks=[check], **({'volume_l': litres} if litres else {}))
                VARIANT.validate(build)
                self.assertIsNone(validate.resolve(build)['expands_to_l'])
                errors = []
                validate.check_expansion(build, 'example-pack', errors)
                self.assertEqual(len(errors), refused)
        self.assertFalse(VARIANT.is_valid(dict(BUILD, expands_to_l=0)))

    def test_compressed_volume_is_smaller_and_has_its_own_check(self):
        check = dict(CHECK, fields=['volume_l'])
        for litres, smaller, refused in [(35, 30, 0), (35, 35, 1), (35, 40, 1), (None, 30, 1)]:
            with self.subTest(litres=litres, smaller=smaller):
                build = dict(BUILD, compresses_to_l=smaller, checks=[check], **({'volume_l': litres} if litres else {}))
                VARIANT.validate(build)
                self.assertIsNone(validate.resolve(build)['compresses_to_l'])
                errors = []
                validate.check_expansion(build, 'example-pack', errors)
                self.assertEqual(len(errors), refused)
        self.assertFalse(VARIANT.is_valid(dict(BUILD, compresses_to_l=0)))

    def test_expanded_size_needs_its_volume_and_a_public_check(self):
        size = {'h': 62, 'w': 31, 'd': 21}
        whole = dict(BUILD, volume_l=18, expands_to_l=40, dims_cm={'h': 44, 'w': 31, 'd': 13}, expands_to_dims_cm=size,
                     checks=[dict(CHECK, fields=['expands_to_dims_cm'])])
        VARIANT.validate(whole)
        without = {k: v for k, v in whole.items() if k != 'expands_to_l'}
        own = dict(whole, checks=[dict(CHECK, fields=['expands_to_dims_cm'], basis='own')])
        for build, refused in [(whole, 0), (without, 1), (own, 1), (dict(whole, checks=[]), 1)]:
            errors = []
            validate.check_expansion(build, 'example-pack', errors)
            self.assertEqual(len(errors), refused)
        for height, refused in [(24.4, 0), (30, 1)]:
            errors = []
            validate.check_lengths(dict(whole, expands_to_dims_in={'h': height, 'w': 12.2, 'd': 8.3}), 'x', errors)
            self.assertEqual(len(errors), refused)

    def test_drawing_sets(self):
        media = Draft202012Validator({'$defs': DEFS, '$ref': '#/$defs/media'})
        ids = [{'id': 'a'}, {'id': 'b'}, {'id': 'old', 'record': 'comparison'}]
        grown = [{'id': 'a', 'expands_to_dims_cm': {'h': 62, 'w': 31, 'd': 21}}]

        every = 'front side back three-quarter open'

        def rows(views='front side', **mark):
            out = [dict(file='x-sketch-open.svg', kind='drawing', view=v, credit='own', permission='own', **mark,
                        **({'label': 'Inside'} if v == 'open' else {})) for v in views.split()]
            for row in out:
                media.validate(row)
            return out

        for drawings, variants, refused in [
                (rows(), ids, 0), ([], ids, 0), (rows() + rows(version='b'), ids, 0),
                (rows(every) + rows(every, expanded=True), grown, 0),
                (rows(version='b'), ids, 1), (rows() + rows(version='a') + rows(version='b'), ids, 1),
                (rows() + rows(version='old'), ids, 1),
                (rows(), grown, 1), (rows() + rows(expanded=True), ids, 1),
                (rows(every) + rows('front', expanded=True), grown, 1), (rows() + rows(expanded=True), grown, 1),
                *[(rows(v) + rows(v, expanded=True), grown, 1) for v in (every.replace(lost, '') for lost in every.split())],
                (rows(every) + rows(every, expanded=True), grown + ids[1:], 1),
                (rows() + rows('three-quarter', state='46 L') + rows(state='Backpack'), ids[:1], 0),
                (rows(state='Backpack'), ids[:1], 1), (rows() + rows(state='Backpack'), ids, 1),
                (rows() + rows(state='Backpack') * 2, ids[:1], 1),
                (rows() + rows('front', state='Backpack', version='a'), ids[:1], 1)]:
            errors = []
            validate.check_drawings({'drawings': drawings}, 'x', errors, variants)
            self.assertEqual(len(errors), refused, errors)
        for caption in ['Backpack', '46 L', '4.5 L']:
            self.assertTrue(media.is_valid(dict(rows('front')[0], state=caption)), caption)
        for caption in ['', 'expanded', 'BACKPACK', 'Backpack ', 'Backpack\n', 'Order EX-1042', 'Example Person', '46',
                        '046 L', '0 L', '1042 L', '46L']:
            row = dict(rows('front')[0], state=caption)
            self.assertFalse(media.is_valid(row), caption)
            errors = []
            validate.check_drawings({'drawings': rows() + [row, row]}, 'x', errors, ids[:1])
            self.assertTrue(errors)
            if caption:
                self.assertNotIn(caption, ' '.join(errors))

    def test_incomplete_or_nonpositive(self):
        for fields in [{'packed': {'dims_in': SIZE['dims_in']}}, {'packed': {'weight_with_cord_g': 0}},
                       {'packed': dict(SIZE, dims_cm={'h': 15, 'w': 0, 'd': 6})},
                       {'shoulder_strap': {'cm': [74, 140]}}, {'shoulder_strap': dict(STRAP, cm=[0, 140])},
                       {'waist_fit': {'cm': [68, 105]}}]:
            with self.subTest(fields=fields):
                self.assertFalse(VARIANT.is_valid(dict(BUILD, **fields)))

    def test_empty_made_in_is_refused(self):
        self.assertTrue(VARIANT.is_valid(dict(BUILD, made_in='Vietnam')))
        self.assertFalse(VARIANT.is_valid(dict(BUILD, made_in='')))

    def test_inches_rounded_to_a_quarter(self):
        size = {'dims_cm': {'h': 22, 'w': 30, 'd': 10}, 'dims_in': {'h': 8.75, 'w': 11.75, 'd': 4}}
        errors = []
        validate.check_lengths(dict(BUILD, packed=size), 'example-pack', errors)
        self.assertEqual(errors, [])

    def test_listed_size_printed_in_both_systems(self):
        for cm, inches, agree in [(7, 2.5, True), (7, 2.366, True), (7, 2.358, False), (12, 5, True),
                                  (6.9, 2.5, False), (7.5, 2.8, False), (7.5, 3, True), (50.5, 19.2, True)]:
            with self.subTest(cm=cm, inches=inches):
                self.assertEqual(validate.sides_agree(cm, inches), agree)

    def test_disagreement_and_reversed_range(self):
        for fields in [{'packed': dict(SIZE, dims_in={'h': 6.5, 'w': 8.9, 'd': 2.8})},
                       {'shoulder_strap': {'cm': [74, 140], 'in': [29.1, 52.1]}},
                       {'shoulder_strap': {'cm': [140, 74], 'in': [55.1, 29.1]}},
                       {'waist_fit': {'cm': [68, 105], 'in': [27, 45.5]}},
                       {'waist_fit': {'cm': [105, 68], 'in': [41.5, 27]}}]:
            with self.subTest(fields=fields):
                errors = []
                validate.check_lengths(dict(BUILD, **fields), 'example-pack', errors)
                self.assertTrue(errors)


class DrawingTest(unittest.TestCase):
    def test_open_and_packed_are_mutually_exclusive(self):
        errors = []
        validate.check_drawings({'drawings': [{'view': 'open'}, {'view': 'packed'}]}, 'sample', errors)
        self.assertEqual(errors, ['sample: only one unscaled drawing allowed'])

    def test_numbered_open_drawings(self):
        rows = [dict(view='open', label=f'Pocket {i}', file=f'sample-sketch-open{suffix}.svg')
                for i, suffix in enumerate(['', '-2', '-3'])]
        def problems(items):
            errors = []
            validate.check_drawings({'drawings': items}, 'sample', errors)
            return errors
        self.assertEqual(problems(rows[::-1]), [])
        self.assertTrue(problems(rows[1:]))
        self.assertTrue(problems(rows + [rows[0]]))
        self.assertTrue(problems([rows[0], dict(rows[1], label=rows[0]['label'])]))

    def test_open_label_belongs_only_to_drawings(self):
        rows = DEFS['bagFile']['properties']['model']['properties']['drawings']
        drawings = Draft202012Validator({'$defs': DEFS, **rows})
        row = dict(kind='drawing', view='open', label='Tech compartment', permission='own',
                   file='drawings/sample/sketch/sample-sketch-open.svg', credit='Example')
        drawings.validate([row])
        for bad in [dict(row, kind='photo'), dict(row, permission='none'), dict(row, view='packed'),
                    {k: v for k, v in row.items() if k != 'label'}, dict(row, label='x' * 25),
                    dict(row, label=' '), dict(row, label='<text>')]:
            with self.subTest(bad=bad):
                self.assertFalse(drawings.is_valid([bad]))
        photo = dict(kind='photo', view='front', permission='none', file='sample', credit='Example')
        VARIANT.validate(dict(BUILD, media=[photo]))
        for bad in [dict(photo, view='open'), dict(photo, label='Pocket')]:
            self.assertFalse(VARIANT.is_valid(dict(BUILD, media=[bad])))
