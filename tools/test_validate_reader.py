"""Behaviour of the YAML readers in tools/validate.py: the fast reader gives the data PyYAML's own reader gives, a tab is
refused, a bag file that repeats a key is refused wherever the key is, and a PyYAML without the fast reader stops the run.

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_reader.py
"""

import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest

import yaml

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'validate.py')
spec = importlib.util.spec_from_file_location('validate_reader_under_test', SCRIPT)
validate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validate)


class ReaderTest(unittest.TestCase):
    def read(self, function, text):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'file.yaml')
            with open(path, 'w', encoding='utf-8', newline='') as f:
                f.write(text)
            return function(path)

    def test_same_data_as_the_plain_reader(self):
        cases = {
            'scalar types': 'a: 1\nb: 1.5\nc: 1e3\nd: yes\ne: ~\nf:\ng: 010\nh: 0x1F\ni: 1_000\nj: 12:30\n'
                            'k: 2026-12-25\nl: 2026-12-25T10:00:00Z\nm: "1"\nn: .inf\no: on\n',
            'alias': 'a: &x {b: 1}\nc: *x\nd: [*x, *x]\n',
            'merge': 'a: &x {b: 1, c: 2}\nd:\n  <<: *x\n  c: 3\n',
            'merge a list': 'a: &x {b: 1}\nb: &y {b: 2, z: 3}\nd: {<<: [*x, *y]}\n',
            'text blocks': 'a: |\n  one\n   two\nb: >-\n  one\n  two\n\n  three\nc: "é \\u00e9 🎒"\n',
            'nothing': '# only a comment\n',
        }
        for name, text in cases.items():
            for function in (validate.load, validate.load_bag):
                with self.subTest(name, function=function.__name__):
                    # repr also tells 1 from 1.0 and True, and shows the order of the keys
                    self.assertEqual(repr(self.read(function, text)), repr(yaml.safe_load(text)))

    def test_malformed_text_is_refused(self):
        cases = {'open list': 'a: [1, 2\n', 'open quote': 'a: "x\n', 'bad indent': 'a: 1\n  b: 2\n',
                 'colon in text': 'a: b: c\n', 'unknown alias': 'a: *nope\n',
                 'unknown tag': 'a: !thing 1\n', 'two documents': 'a: 1\n---\nb: 2\n', 'control character': 'a: \x07\n'}
        for name, text in cases.items():
            for function in (validate.load, validate.load_bag):
                with self.subTest(name, function=function.__name__), self.assertRaises(yaml.YAMLError):
                    self.read(function, text)

    def test_a_tab_is_refused_with_its_line(self):
        cases = {
            # The fast reader takes this one; the plain reader and the site's reader do not.
            'inside a list over two lines': ('model:\n  sub_styles: [daypack\t# note\n  ,travel-pack]\n', 2),
            'indent': ('a:\n\tb: 1\n', 2),
            'after a colon': ('a:\t1\n', 1),
            'in a comment': ('a: 1\nb: 2 #\tnote\n', 2),
        }
        for name, (text, line) in cases.items():
            for function in (validate.load, validate.load_bag):
                with self.subTest(name, function=function.__name__), self.assertRaises(SystemExit) as caught:
                    self.read(function, text)
                self.assertIn(f'file.yaml: line {line} has a tab character; use spaces', str(caught.exception))

    def test_a_repeated_key_is_refused_with_its_place(self):
        cases = {
            'top level': ('a: 1\nb: 2\na: 3\n', (2, 0)),
            'nested': ('a:\n  b: 1\n  b: 2\n', (2, 2)),
            'in a list': ('- c: 1\n- {a: 1, a: 2}\n', (1, 9)),
            'quoted once': ('a: 1\n"a": 2\n', (1, 0)),
            'inside a key': ('{a: 1, a: 2}: 3\n', (0, 7)),
            'inside an anchor': ('a: &x {b: 1, b: 2}\nc: *x\n', (0, 13)),
            'two merges': ('a: &x {b: 1}\nd:\n  <<: *x\n  <<: *x\n', (3, 2)),
            'the inner one first': ('a: 1\na: {b: 1, b: 2}\n', (1, 10)),
        }
        for name, (text, place) in cases.items():
            with self.subTest(name), self.assertRaises(validate.RepeatedKey) as caught:
                self.read(validate.load_bag, text)
            mark = caught.exception.problem_mark
            self.assertEqual((mark.line, mark.column), place, name)

    def test_the_same_key_in_two_mappings_or_types_is_fine(self):
        text = 'a: {b: 1}\nc: {b: 1}\n1: x\n"1": y\nd: &x {b: 1}\ne: [*x, *x]\n'
        self.assertEqual(self.read(validate.load_bag, text), yaml.safe_load(text))

    def test_a_missing_fast_reader_stops_the_run(self):
        code = 'import runpy, sys, yaml; del yaml.CSafeLoader; runpy.run_path(sys.argv[1], run_name="__main__")'
        ran = subprocess.run([sys.executable, '-c', code, SCRIPT], capture_output=True, text=True, check=False)
        self.assertEqual(ran.returncode, 1)
        self.assertIn('no fast reader', ran.stderr)
        self.assertEqual(ran.stdout, '')


if __name__ == '__main__':
    unittest.main()
