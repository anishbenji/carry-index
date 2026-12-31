"""A made-up catalogue for the tests of tools/validate.py, so a change to a real bag never fails a test of a rule."""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

import yaml

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BAG = os.path.join('data', 'bags', 'sample-maker', 'sample-pack.yaml')
COMPARISON = 'sample-pack-comparison'


def version(number):
    """One listed version. The units agree with each other because the validator compares them."""
    return {
        'id': f'sample-pack-{number}',
        'name': f'Sample Pack {number}',
        'short_name': f'Fabric {number}',
        'page': 'sample-page',
        'link': {'url': 'https://example.com/sample-pack', 'kind': 'product-page'},
        'fabric': {'shell': ['sample-fabric']},
        'price': {'amount': 100, 'currency': 'USD', 'seller': 'sample-maker'},
        'volume_l': 20,
        'weight_g': 1000,
        'dims_cm': {'h': 50, 'w': 30, 'd': 20},
        'made_in': 'Sampleland',
        'units': {
            'weight': {'metric': {'g': 1000, 'from': 'maker'}, 'imperial': {'lb': 2.2, 'from': 'converted'}},
            'dims': {'metric': {'cm': [50, 30, 20], 'from': 'maker'},
                     'imperial': {'in': [19.7, 11.8, 7.9], 'from': 'converted'}},
        },
        'checks': [{'date': '2026-01-01', 'source': 'sample-page', 'basis': 'page',
                    'fields': ['name', 'price', 'volume_l', 'weight_g', 'dims_cm']}],
        'card': {
            'opens': None, 'laptop_access': None, 'laptop_fits': None, 'zips': [], 'max_load': None, 'hip_belt': None,
            'load_lifters': None, 'frame_sheet': None, 'bottle_pockets': None, 'hidden_pocket': None,
            'luggage_pass_through': None,
        },
    }


def catalogue(listed=2, comparison=False):
    versions = [version(number) for number in range(1, listed + 1)]
    if comparison:
        extra = {**version(listed + 1), 'id': COMPARISON, 'record': 'comparison'}
        # A comparison version is never sold from the site, so it carries no card and no link.
        del extra['card'], extra['link']
        versions.append(extra)
    return {
        'brands': {
            'sample-maker': {'name': 'Sample Maker', 'site': 'https://example.com'},
            'sample-partner': {'name': 'Sample Partner', 'site': 'https://example.com/partner'},
        },
        'materials': {
            'sample-fabric': {
                'name': 'Sample Fabric', 'maker': 'Sample Mill', 'family': 'Sample', 'uhmwpe_role': 'none',
                'uhmwpe_content': {'published': False},
            },
        },
        'sources': {
            'sample-page': {'kind': 'maker-page', 'publisher': 'Sample Maker', 'url': 'https://example.com/sample-pack'},
            'sample-review': {'kind': 'review', 'publisher': 'Sample Reviewer', 'url': 'https://example.com/review'},
        },
        'bag': {
            'model': {
                'id': 'sample-pack', 'brand': 'sample-maker', 'collab': 'sample-partner', 'label': 'Sample Pack',
                'category': 'backpack', 'carry_modes': ['backpack_straps'], 'use': ['edc'], 'build_class': 'structured',
            },
            'variants': versions,
            'claims': [{'id': 'sample-claim', 'kind': 'pro', 'text': 'The pocket is easy to reach.', 'scope': 'design',
                        'basis': 'review', 'sources': ['sample-review']}],
        },
    }


class ValidatorCase(unittest.TestCase):
    def validate(self, data):
        with tempfile.TemporaryDirectory(prefix='cj-validator-') as root:
            # The validator finds its data and schema beside itself, so it runs as an unmodified copy.
            for name in ('tools/validate.py', 'schema/carry-journal.schema.json'):
                os.makedirs(os.path.dirname(os.path.join(root, name)))
                shutil.copy(os.path.join(REPO, name), os.path.join(root, name))
            os.makedirs(os.path.dirname(os.path.join(root, BAG)))
            paths = {name: os.path.join('data', f'{name}.yaml') for name in ('brands', 'materials', 'sources')}
            for name, path in {**paths, 'bag': BAG}.items():
                with open(os.path.join(root, path), 'w', encoding='utf-8') as f:
                    yaml.safe_dump(data[name], f, allow_unicode=True, sort_keys=False)
            report = os.path.join(root, 'report.md')
            result = subprocess.run([sys.executable, os.path.join(root, 'tools', 'validate.py'),
                                     '--report', report], capture_output=True, text=True)
            result.report = None
            if os.path.exists(report):
                with open(report, encoding='utf-8') as f:
                    result.report = f.read()
            return result

    def assert_accepted(self, data):
        result = self.validate(data)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def assert_refused(self, data, *texts):
        result = self.validate(data)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        errors = [line for line in result.stdout.splitlines() if line.startswith('ERROR ')]
        for text in texts:
            self.assertTrue(any(text in error for error in errors), f'{text!r} not in {result.stdout}{result.stderr}')
        # An error nobody expected could be the only reason for the refusal.
        self.assertEqual([error for error in errors if not any(text in error for text in texts)], [])
        return result
