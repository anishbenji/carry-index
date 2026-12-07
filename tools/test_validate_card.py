"""Card facts and pitch validation: tools/validate.py enforces card presence, sources, dates, precision and pitch maker.

Run: uv run --no-project --with pyyaml --with jsonschema python -m unittest tools/test_validate_card.py
"""

import datetime
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import yaml

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
EVERGOODS = os.path.join('data', 'bags', 'evergoods', 'evergoods-civic-travel-bag-26l.yaml')
ULA = os.path.join('data', 'bags', 'ula-equipment', 'ula-cicada-22l.yaml')
SOURCES = os.path.join('data', 'sources.yaml')
CANARY = 'CANARY-card-redaction-9a8b7c'


class ValidatorCardTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='cj-card-')
        shutil.copytree(os.path.join(REPO, 'data'), os.path.join(self.root, 'data'),
                        ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
        shutil.copytree(os.path.join(REPO, 'schema'), os.path.join(self.root, 'schema'))
        os.makedirs(os.path.join(self.root, 'tools'))
        shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(self.root, 'tools'))
        self.report = os.path.join(self.root, 'report.md')

    def tearDown(self):
        shutil.rmtree(self.root)

    def reset(self):
        self.tearDown()
        self.setUp()

    def run_validator(self, today='2026-12-07'):
        return subprocess.run(
            [sys.executable, os.path.join(self.root, 'tools', 'validate.py'),
             '--today', today, '--report', self.report],
            capture_output=True, text=True,
        )

    def edit_yaml(self, relpath, mutate):
        path = os.path.join(self.root, relpath)
        with open(path, encoding='utf-8') as f:
            doc = yaml.safe_load(f)
        mutate(doc)
        with open(path, 'w', encoding='utf-8') as f:
            yaml.safe_dump(doc, f, sort_keys=False, allow_unicode=True)

    def add_own_source(self):
        def add(doc):
            doc['synthetic-own'] = {'kind': 'own', 'publisher': 'Synthetic'}
        self.edit_yaml(SOURCES, add)

    def test_catalogue_as_committed_passes(self):
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_missing_card_on_listed_build_is_rejected(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0].pop('card'))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('a listed build needs a card block', result.stdout)

    def test_own_source_rejected_on_page_ours_and_failed(self):
        self.add_own_source()
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['opens'].update({'source': 'synthetic-own'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('kind "own"', result.stdout)

        self.reset()
        self.add_own_source()
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['bottle_pockets'].update({'looked_at': ['synthetic-own']}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('kind "own"', result.stdout)

        self.reset()
        self.add_own_source()
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card'].__setitem__('opens', {'failed': '2026-12-07', 'source': 'synthetic-own'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('kind "own"', result.stdout)

    def test_cross_version_page_source_rejected_for_basis_page(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['frame_sheet'].update({'source': 'evergoods-civic-travel-bag-26l'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('another version', result.stdout)

    def test_another_models_page_rejected_for_basis_page(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['frame_sheet'].update({'source': 'ula-ultra-cicada'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('card.frame_sheet: source "ula-ultra-cicada" is another version', result.stdout)

    def test_max_load_needs_its_unit_in_the_quote(self):
        for value in ({'metric': '25 kg'}, {'imperial': '11 lb'}):
            with self.subTest(value):
                self.reset()
                self.edit_yaml(ULA, lambda d: d['variants'][0]['card']['max_load'].update({'value': value}))
                result = self.run_validator()
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn('is not in the quote with its unit', result.stdout)

    def test_malformed_values_report_the_schema_error_instead_of_crashing(self):
        cases = (
            lambda d: d['variants'][0]['card']['max_load'].update({'value': {'metric': 11}}),
            lambda d: d['variants'][0]['card']['max_load'].update({'read': datetime.date(2026, 12, 7)}),
            lambda d: d['variants'][0]['card']['max_load'].update({'quote': 'MAX LOAD: 25 LBS |\u200b 11 KG'}),
        )
        for i, case in enumerate(cases):
            with self.subTest(i):
                self.reset()
                self.edit_yaml(ULA, case)
                result = self.run_validator()
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertNotIn('Traceback', result.stderr)
                self.assertIn('max_load', result.stdout)

    def test_bottle_count_kind_mismatch_and_no_with_words_rejected(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['bottle_pockets']['value'].update({'count': 0}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('count and kind disagree', result.stdout)

        self.reset()
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['hip_belt'].update({'words': 'no belt'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('no words', result.stdout)

    def test_max_load_printed_precision_enforced(self):
        def set_bad_load(doc):
            doc['variants'][0]['card']['max_load']['value'] = {'metric': '11.000 kg', 'imperial': '25 lb'}
            doc['variants'][0]['card']['max_load']['quote'] = 'MAX LOAD: 25 LBS | 11.000 KG'
        self.edit_yaml(ULA, set_bad_load)
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('disagree', result.stdout)

    def test_pitch_wrong_maker_and_failed_pitch_checked(self):
        self.edit_yaml(EVERGOODS, lambda d: d['model']['pitch'].update({'source': 'ula-ultra-cicada'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('model.pitch', result.stdout)

        self.reset()
        self.add_own_source()
        self.edit_yaml(EVERGOODS, lambda d: d['model'].__setitem__('pitch', {'failed': '2026-12-07', 'source': 'synthetic-own'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('model.pitch', result.stdout)

    def test_future_card_date_rejected(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['opens'].update({'read': '2026-12-08'}))
        result = self.run_validator(today='2026-12-07')
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('future', result.stdout)

    def test_rejected_card_quote_is_not_echoed(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['opens'].update({'quote': f'<b>{CANARY}</b>'}))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        with open(self.report, encoding='utf-8') as f:
            report = f.read()
        for name, text in (('stdout', result.stdout), ('stderr', result.stderr), ('report', report)):
            self.assertNotIn(CANARY, text, name)


if __name__ == '__main__':
    unittest.main()
