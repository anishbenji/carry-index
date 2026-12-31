"""An archived copy pasted with its fragment: tools/validate.py accepts a `#...` fragment at the end of a source's
`archived` snapshot address, as the export drops it (the exported address itself never carries one).

Run: uv run --no-project --python 3.12 --with-requirements tools/validate-requirements.txt python -m unittest tools/test_validate_archived.py
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validator_fixture import ValidatorCase, catalogue  # noqa: E402

SNAPSHOT = 'https://web.archive.org/web/20260101000000/https://example.com/sample-pack'


def archived(suffix):
    """The made-up catalogue, with a snapshot address on the source of the bag's own page."""
    data = catalogue()
    data['sources']['sample-page']['archived'] = SNAPSHOT + suffix
    return data


class ValidatorArchivedTest(ValidatorCase):
    def test_snapshot_with_a_fragment_is_accepted(self):
        self.assert_accepted(archived('#reviews'))

    def test_snapshot_with_white_space_in_its_fragment_is_rejected(self):
        self.assert_refused(archived('#a b'), 'archived')

    def test_snapshot_with_a_control_character_after_a_parent_segment_is_rejected(self):
        for character in ('\0', '\x01', '\x1f', '\x7f', '\t', '\n', '\r'):
            with self.subTest(character=repr(character)):
                self.assert_refused(archived('/a/..' + character), 'archived')

    def test_snapshot_with_a_line_feed_at_its_end_is_rejected(self):
        self.assert_refused(archived('\n'), 'archived')

    def test_source_address_with_a_control_character_is_rejected(self):
        data = catalogue()
        data['sources']['sample-review']['url'] += '\x01'
        self.assert_refused(data, 'url')


if __name__ == '__main__':
    unittest.main()
