"""Card facts and pitch validation: tools/validate.py enforces schema-first parsing, card presence,
public sources, valid non-future calendar dates, and no-echo redaction.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_card.py
"""

import copy
import datetime
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import yaml

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate import today_in_india  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
EVERGOODS = os.path.join('data', 'bags', 'evergoods', 'evergoods-civic-travel-bag-26l.yaml')
ULA = os.path.join('data', 'bags', 'ula-equipment', 'ula-cicada-22l.yaml')
SOURCES = os.path.join('data', 'sources.yaml')
CANARY = 'CANARY-card-redaction-9a8b7c'


def set_unsourced_bottle_pockets(doc, decided, source='evergoods-civic-travel-bag-ultra'):
    doc['variants'][0]['card']['bottle_pockets'] = {
        'value': {'count': 2, 'kind': 'stretch'},
        'basis': 'ours',
        'decided': decided,
        'looked_at': [source],
    }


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

    def run_validator(self, today=None):
        cmd = [sys.executable, os.path.join(self.root, 'tools', 'validate.py'), '--report', self.report]
        if today is not None:
            cmd.extend(['--today', today])
        return subprocess.run(cmd, capture_output=True, text=True)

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

    def test_discontinued_offer(self):
        replay = 'https://web.archive.org/web/20230924230000/https://example.com/pack'
        for case, message in [
                ('omitted', None), ('full', None), ('comparison', 'comparison builds cannot be discontinued'),
                ('mixed', None), ('mixed-price', 'no price'), ('live', 'Wayback'), ('review', 'maker-page'),
                ('price', 'no price'), ('link', 'no link'), ('check', 'price check'),
                ('missing-link', 'no link out'), ('missing-price', 'missing launch-critical field price')]:
            with self.subTest(case=case):
                self.reset()
                def change(doc):
                    # Built here, so the cases hold however many versions the bag itself gains.
                    v = doc['variants'][0]
                    other = {**copy.deepcopy(v), 'id': 'synthetic-comparison', 'short_name': 'synthetic', 'record': 'comparison'}
                    doc['variants'] = [v, other]
                    if case.startswith('missing-'):
                        del v[case[8:]]
                        return
                    v.update(discontinued=True, page='former-offer')
                    if case == 'full':
                        v['record'] = 'full'
                    if case == 'comparison':
                        other['discontinued'] = True
                    if case.startswith('mixed'):
                        other['record'] = 'full'
                    if case != 'link':
                        del v['link']
                    if case not in ('price', 'mixed-price'):
                        del v['price']
                    if case != 'check':
                        v['checks'] = [{**c, 'fields': rest} for c in v['checks']
                                       if (rest := [f for f in c['fields'] if f != 'price'])]
                self.edit_yaml(EVERGOODS, change)
                source = {'publisher': 'Example', 'kind': {'review': 'review', 'full': 'retailer'}.get(case, 'maker-page'),
                          'url': 'https://example.com/pack' if case == 'live' else replay}
                self.edit_yaml(SOURCES, lambda doc: doc.update({'former-offer': source}))
                result = self.run_validator()
                self.assertEqual(result.returncode, int(message is not None), result.stdout + result.stderr)
                if message:
                    self.assertIn(message, result.stdout + result.stderr)

    def test_catalogue_as_committed_passes(self):
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_today_is_indias_date_while_utc_is_still_on_the_day_before(self):
        def utc(day, hour, minute):
            return datetime.datetime(2026, 12, day, hour, minute, tzinfo=datetime.timezone.utc)
        self.assertEqual(today_in_india(utc(14, 18, 29)), datetime.date(2026, 12, 14))
        self.assertEqual(today_in_india(utc(14, 18, 30)), datetime.date(2026, 12, 15))
        self.assertEqual(today_in_india(utc(15, 0, 0)), datetime.date(2026, 12, 15))

    def test_a_record_dated_today_in_india_passes_on_a_machine_on_utc(self):
        today = today_in_india().isoformat()
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0]['card']['opens'].update({'read': today}))
        with mock.patch.dict(os.environ, {'TZ': 'UTC'}):
            result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_missing_card_on_listed_build_is_rejected(self):
        self.edit_yaml(EVERGOODS, lambda d: d['variants'][0].pop('card'))
        result = self.run_validator()
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('a listed build needs a card block', result.stdout)

    def test_own_and_unknown_sources_rejected_on_card_zips_and_pitch(self):
        today = today_in_india().isoformat()
        cases = (
            ('page own', lambda d: d['variants'][0]['card']['opens'].update({'source': 'synthetic-own'}), 'kind "own"'),
            ('ours own', lambda d: set_unsourced_bottle_pockets(d, today, 'synthetic-own'), 'kind "own"'),
            ('failed own', lambda d: d['variants'][0]['card'].__setitem__('opens', {'failed': today, 'source': 'synthetic-own'}), 'kind "own"'),
            ('zips own', lambda d: d['variants'][0]['card']['zips'][0].update({'source': 'synthetic-own'}), 'kind "own"'),
            ('pitch own', lambda d: d['model'].__setitem__('pitch', {'failed': today, 'source': 'synthetic-own'}), 'kind "own"'),
            ('unknown source', lambda d: d['variants'][0]['card']['opens'].update({'source': 'no-such-source'}), 'not in sources.yaml'),
        )
        for label, mutate, expected in cases:
            with self.subTest(label):
                self.reset()
                self.add_own_source()
                self.edit_yaml(EVERGOODS, mutate)
                result = self.run_validator()
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertIn(expected, result.stdout)

    def test_malformed_values_report_schema_error_and_write_report_without_crashing(self):
        cases = (
            ('numeric max_load', ULA, lambda d: d['variants'][0]['card']['max_load'].update({'value': {'metric': 11}}), 'max_load'),
            ('unquoted read date', ULA, lambda d: d['variants'][0]['card']['max_load'].update({'read': datetime.date(2026, 12, 7)}), 'max_load'),
            ('zero-width space in quote', ULA, lambda d: d['variants'][0]['card']['max_load'].update({'quote': 'MAX LOAD: 25 LBS |\u200b 11 KG'}), 'max_load'),
            ('numeric zip quote', EVERGOODS, lambda d: d['variants'][0]['card']['zips'][0].update({'quote': 12345}), 'zips'),
            ('source without a body', SOURCES, lambda d: d.update({'ula-ultra-cicada': None}), 'ula-ultra-cicada'),
            ('pitch source without a body', SOURCES, lambda d: d.update({'evergoods-civic-travel-bag-ultra': None}), 'evergoods-civic-travel-bag-ultra'),
        )
        for label, bag, mutate, field in cases:
            with self.subTest(label):
                self.reset()
                self.edit_yaml(bag, mutate)
                result = self.run_validator()
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertNotIn('Traceback', result.stderr)
                self.assertIn(field, result.stdout)
                self.assertTrue(os.path.exists(self.report))

    def test_impossible_calendar_dates_are_rejected(self):
        cases = (
            ('card read', lambda d: d['variants'][0]['card']['opens'].update({'read': '2026-11-31'})),
            ('card decided', lambda d: set_unsourced_bottle_pockets(d, '2026-02-29')),
            ('card failed', lambda d: d['variants'][0]['card'].__setitem__('opens', {'failed': '2026-11-31', 'source': 'evergoods-civic-travel-bag-ultra'})),
            ('zips read', lambda d: d['variants'][0]['card']['zips'][0].update({'read': '2026-11-31'})),
            ('pitch decided', lambda d: d['model']['pitch'].update({'decided': '2026-11-31'})),
        )
        for label, mutate in cases:
            with self.subTest(label):
                self.reset()
                self.edit_yaml(EVERGOODS, mutate)
                result = self.run_validator()
                self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
                self.assertNotIn('Traceback', result.stderr)
                self.assertIn('not a valid calendar date', result.stdout)

    def test_future_card_and_pitch_dates_rejected_relative_to_today(self):
        tomorrow = (today_in_india() + datetime.timedelta(days=1)).isoformat()
        cases = (
            ('card read', lambda d: d['variants'][0]['card']['opens'].update({'read': tomorrow})),
            ('card decided', lambda d: set_unsourced_bottle_pockets(d, tomorrow)),
            ('pitch decided', lambda d: d['model']['pitch'].update({'decided': tomorrow})),
        )
        for label, mutate in cases:
            with self.subTest(label):
                self.reset()
                self.edit_yaml(EVERGOODS, mutate)
                result = self.run_validator()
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
