"""A bag file that gives one key twice: tools/validate.py refuses it and names the second one's place.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python tools/test_validate_repeated_keys.py
"""

import os
import tempfile
import unittest

from validate import RepeatedKey, load_bag


class RepeatedKeysTest(unittest.TestCase):
    def load(self, text):
        with tempfile.TemporaryDirectory(prefix='cj-repeated-') as root:
            path = os.path.join(root, 'bag.yaml')
            with open(path, 'w', encoding='utf-8') as f:
                f.write(text)
            return load_bag(path)

    def test_a_repeated_key_is_refused_at_its_place(self):
        cases = {
            'top level': ('model: 1\nclaims: 2\nmodel: 3\n', (2, 0)),
            'nested': ('model:\n  id: a\n  label: b\n  id: c\n', (3, 2)),
            'in a list, after a non-ASCII value': ('variants:\n- name: "3⁄4 é"\n  name: b\n', (2, 2)),
            'quoted the second time': ('model: 1\n"model": 2\n', (1, 0)),
        }
        for name, (text, place) in cases.items():
            with self.subTest(name):
                with self.assertRaises(RepeatedKey) as raised:
                    self.load(text)
                mark = raised.exception.problem_mark
                self.assertEqual((mark.line, mark.column), place)

    def test_one_key_in_two_mappings_is_read(self):
        self.assertEqual(self.load('a: {id: 1}\nb:\n- id: 2\n- id: 3\n'), {'a': {'id': 1}, 'b': [{'id': 2}, {'id': 3}]})


if __name__ == '__main__':
    unittest.main()
