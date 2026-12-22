"""A second listed fabric beside the shell: its ids must be in materials.yaml, and a check may cite it. The fabrics a
build is listed under (`listed_as`).

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/test_validate_secondary_fabric.py
"""

import unittest

from validator_fixture import ValidatorCase, catalogue

RIPSTOP = {
    'name': 'Sample Ripstop', 'maker': 'Sample Mill', 'family': 'nylon', 'uhmwpe_role': 'none',
    'uhmwpe_content': {'published': False}, 'in_uhmwpe_section': {'decision': 'out'},
}


def with_secondary(ids):
    data = catalogue()
    data['materials']['sample-ripstop'] = RIPSTOP
    version = data['bag']['variants'][-1]
    version['fabric']['secondary'] = ids
    version['checks'].append({'date': '2026-01-01', 'source': 'sample-page', 'basis': 'page',
                              'fields': ['fabric.secondary']})
    return data


class ValidatorSecondaryFabricTest(ValidatorCase):
    def test_accepts_a_listed_material_with_its_check(self):
        self.assert_accepted(with_secondary(['sample-ripstop']))

    def test_refuses_a_material_not_in_materials_yaml(self):
        self.assert_refused(with_secondary(['sample-missing']), 'material "sample-missing" is not in materials.yaml')

    def test_refuses_an_empty_or_repeated_list(self):
        self.assert_refused(with_secondary([]), 'fabric/secondary: fails the "minItems" rule')
        self.assert_refused(with_secondary(['sample-ripstop', 'sample-ripstop']),
                            'fabric/secondary: fails the "uniqueItems" rule')

    def test_refuses_more_than_ten(self):
        data = with_secondary([f'sample-ripstop-{n}' for n in range(11)])
        for n in range(11):
            data['materials'][f'sample-ripstop-{n}'] = RIPSTOP
        self.assert_refused(data, 'fabric/secondary: fails the "maxItems" rule')
        data['bag']['variants'][-1]['fabric']['secondary'].pop()
        self.assert_accepted(data)


class ValidatorListedAsTest(ValidatorCase):
    def listed_as(self, fabrics):
        data = catalogue()
        data['bag']['variants'][-1]['fabric']['listed_as'] = fabrics
        return data

    def test_takes_two_listed_fabrics_and_refuses_one_a_repeat_or_an_unlisted_one(self):
        self.assert_accepted(self.listed_as(['polyester', 'nylon']))
        self.assert_refused(self.listed_as(['nylon']), 'fabric/listed_as: fails the "minItems" rule')
        self.assert_refused(self.listed_as(['nylon', 'nylon']), 'fabric/listed_as: fails the "uniqueItems" rule')
        self.assert_refused(self.listed_as(['nylon', 'wool']), 'fabric/listed_as/1: fails the "enum" rule')


if __name__ == '__main__':
    unittest.main()
