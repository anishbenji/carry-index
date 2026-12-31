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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate import today_in_india  # noqa: E402
from validator_fixture import REPO, ValidatorCase, catalogue  # noqa: E402

CANARY = 'CANARY-card-redaction-9a8b7c'


def carded():
    """The made-up catalogue with one version, its card filled in, and a pitch with a source of its own."""
    data = catalogue(listed=1)
    page = {'basis': 'page', 'source': 'sample-page', 'read': '2026-01-01'}
    data['bag']['variants'][0]['card'].update({
        'opens': {**page, 'value': 'clamshell', 'words': 'Full clamshell opening', 'quote': 'Full clamshell opening'},
        'zips': [{**page, 'words': 'Coated zippers', 'quote': 'Coated zippers'}],
        'max_load': {**page, 'value': {'metric': '11 kg', 'imperial': '25 lb'}, 'quote': 'MAX LOAD: 25 LBS | 11 KG'},
    })
    data['sources']['sample-pitch'] = {'kind': 'maker-page', 'publisher': 'Sample Maker', 'url': 'https://example.com/pitch'}
    data['sources']['synthetic-own'] = {'kind': 'own', 'publisher': 'Synthetic'}
    data['bag']['model']['pitch'] = {'text': 'A pack that opens like a suitcase.', 'basis': 'ours', 'decided': '2026-01-01',
                                     'source': 'sample-pitch'}
    return data


def set_unsourced_bottle_pockets(bag, decided, source='sample-page'):
    bag['variants'][0]['card']['bottle_pockets'] = {
        'value': {'count': 2, 'kind': 'stretch'},
        'basis': 'ours',
        'decided': decided,
        'looked_at': [source],
    }


class ValidatorCardTest(ValidatorCase):
    def test_discontinued_offer(self):
        replay = 'https://web.archive.org/web/20230924230000/https://example.com/pack'
        for case, message in [
                ('omitted', None), ('full', None), ('comparison', 'comparison builds cannot be discontinued'),
                ('mixed', None), ('mixed-price', 'no price'), ('live', 'Wayback'), ('review', 'maker-page'),
                ('price', 'no price'), ('link', 'no link'), ('check', 'price check'),
                ('missing-link', 'no link out'), ('missing-price', 'missing launch-critical field price')]:
            with self.subTest(case=case):
                data = carded()
                def change(doc):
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
                change(data['bag'])
                data['sources']['former-offer'] = {
                    'publisher': 'Example', 'kind': {'review': 'review', 'full': 'retailer'}.get(case, 'maker-page'),
                    'url': 'https://example.com/pack' if case == 'live' else replay}
                if message:
                    # A comparison version breaks the other rules for an old offer too, and a link left on names another page.
                    also = {'comparison': ['synthetic-comparison: '], 'link': ['is not the page its link opens']}
                    self.assert_refused(data, message, *also.get(case, []))
                else:
                    self.assert_accepted(data)

    def test_catalogue_as_committed_passes(self):
        with tempfile.TemporaryDirectory(prefix='cj-card-') as root:
            for name in ('data', 'schema'):
                shutil.copytree(os.path.join(REPO, name), os.path.join(root, name),
                                ignore=shutil.ignore_patterns('my-notes.yaml', 'my-bags.yaml'))
            os.makedirs(os.path.join(root, 'tools'))
            shutil.copy(os.path.join(REPO, 'tools', 'validate.py'), os.path.join(root, 'tools'))
            result = subprocess.run([sys.executable, os.path.join(root, 'tools', 'validate.py'),
                                     '--report', os.path.join(root, 'report.md')], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_today_is_indias_date_while_utc_is_still_on_the_day_before(self):
        def utc(day, hour, minute):
            return datetime.datetime(2026, 12, day, hour, minute, tzinfo=datetime.timezone.utc)
        self.assertEqual(today_in_india(utc(14, 18, 29)), datetime.date(2026, 12, 14))
        self.assertEqual(today_in_india(utc(14, 18, 30)), datetime.date(2026, 12, 15))
        self.assertEqual(today_in_india(utc(15, 0, 0)), datetime.date(2026, 12, 15))

    def test_a_record_dated_today_in_india_passes_on_a_machine_on_utc(self):
        today = today_in_india().isoformat()
        data = carded()
        data['bag']['variants'][0]['card']['opens']['read'] = today
        with mock.patch.dict(os.environ, {'TZ': 'UTC'}):
            self.assert_accepted(data)

    def test_missing_card_on_listed_build_is_rejected(self):
        data = carded()
        del data['bag']['variants'][0]['card']
        self.assert_refused(data, 'a listed build needs a card block')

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
                data = carded()
                mutate(data['bag'])
                self.assert_refused(data, expected)

    def test_malformed_values_report_schema_error_and_write_report_without_crashing(self):
        cases = (
            ('numeric max_load', 'bag', lambda d: d['variants'][0]['card']['max_load'].update({'value': {'metric': 11}}), 'max_load'),
            ('unquoted read date', 'bag', lambda d: d['variants'][0]['card']['max_load'].update({'read': datetime.date(2026, 12, 7)}), 'max_load'),
            ('zero-width space in quote', 'bag', lambda d: d['variants'][0]['card']['max_load'].update({'quote': 'MAX LOAD: 25 LBS |\u200b 11 KG'}), 'max_load'),
            ('numeric zip quote', 'bag', lambda d: d['variants'][0]['card']['zips'][0].update({'quote': 12345}), 'zips'),
            ('source without a body', 'sources', lambda d: d.update({'sample-page': None}), 'sample-page'),
            ('pitch source without a body', 'sources', lambda d: d.update({'sample-pitch': None}), 'sample-pitch'),
        )
        for label, part, mutate, field in cases:
            with self.subTest(label):
                data = carded()
                mutate(data[part])
                result = self.assert_refused(data, field)
                self.assertNotIn('Traceback', result.stderr)
                self.assertIsNotNone(result.report)

    def test_impossible_calendar_dates_are_rejected(self):
        cases = (
            ('card read', lambda d: d['variants'][0]['card']['opens'].update({'read': '2026-11-31'})),
            ('card decided', lambda d: set_unsourced_bottle_pockets(d, '2026-02-29')),
            ('card failed', lambda d: d['variants'][0]['card'].__setitem__('opens', {'failed': '2026-11-31', 'source': 'sample-page'})),
            ('zips read', lambda d: d['variants'][0]['card']['zips'][0].update({'read': '2026-11-31'})),
            ('pitch decided', lambda d: d['model']['pitch'].update({'decided': '2026-11-31'})),
        )
        for label, mutate in cases:
            with self.subTest(label):
                data = carded()
                mutate(data['bag'])
                result = self.assert_refused(data, 'not a valid calendar date')
                self.assertNotIn('Traceback', result.stderr)

    def test_future_card_and_pitch_dates_rejected_relative_to_today(self):
        tomorrow = (today_in_india() + datetime.timedelta(days=1)).isoformat()
        cases = (
            ('card read', lambda d: d['variants'][0]['card']['opens'].update({'read': tomorrow})),
            ('card decided', lambda d: set_unsourced_bottle_pockets(d, tomorrow)),
            ('pitch decided', lambda d: d['model']['pitch'].update({'decided': tomorrow})),
        )
        for label, mutate in cases:
            with self.subTest(label):
                data = carded()
                mutate(data['bag'])
                self.assert_refused(data, 'future')

    def test_rejected_card_quote_is_not_echoed(self):
        data = carded()
        data['bag']['variants'][0]['card']['opens']['quote'] = f'<b>{CANARY}</b>'
        result = self.assert_refused(data, 'opens')
        for name, text in (('stdout', result.stdout), ('stderr', result.stderr), ('report', result.report)):
            self.assertNotIn(CANARY, text, name)


if __name__ == '__main__':
    unittest.main()
