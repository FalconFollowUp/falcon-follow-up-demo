"""Personal details (phone numbers, student IDs, addresses, birth dates) never reach the AI, and roster names that are
everyday words ("lane", "drew") are not hidden when they are used as words."""
import json
import unittest
from unittest.mock import patch

from backend import aivana
from backend.core import DEMO
from backend.security import Pseudonymizer

SECRETS = {
    'PHONE': ['(419) 555-0134', '419.555.0199', '419-555-0177', '+1 419 555 0166', '4195550155', '555-0144'],
    'STUDENTID': ['912345678', 'A01234567', '87654321'],
    'ADDRESS': ['1234 North Main Street, Apt 5, Bowling Green, OH 43402', '77 E. Wooster St', 'PO Box 77', '45 Oak Hollow'],
    'BIRTHDATE': ['March 3, 2008', '04/12/2007', '6/14', '2008-03-03', '3rd of May 2007'],
}
NOTE = ('Jordan Ellis must call his mom at (419) 555-0134, 419.555.0199, 419-555-0177, +1 419 555 0166, 4195550155 or 555-0144. '
        'Student ID 912345678; his ID is A01234567; 87654321 on the form. '
        'Taylor lives at 1234 North Main Street, Apt 5, Bowling Green, OH 43402. Ship to 77 E. Wooster St or PO Box 77. '
        'Address: 45 Oak Hollow. '
        'Casey was born on March 3, 2008. DOB: 04/12/2007. Birthday is 6/14. Date of birth 2008-03-03. Born 3rd of May 2007.')
FOOTBALL = ('Practice 3:30-5:00 on Dec 19 and 12/19, score 21-14, ball on the 35, 2 Minute Drive, 40-yard dash 4.62, '
            '100 reps, $12,000,000 budget, meeting 2026-12-19 at 6 pm, run 3 times, film from 10/31.')


class PersonalDetails(unittest.TestCase):
    def setUp(self):
        self.p = Pseudonymizer(DEMO['players'])

    def test_every_kind_is_replaced_with_its_code(self):
        masked = self.p.mask_text(NOTE)
        for kind, values in SECRETS.items():
            for value in values:
                self.assertNotIn(value, masked, f'{kind} {value} leaked')
            self.assertIn(f'{kind}1', masked)

    def test_codes_map_back_to_the_coach_s_exact_words(self):
        self.assertEqual(self.p.unmask_text(self.p.mask_text(NOTE)), NOTE)

    def test_times_scores_yard_lines_and_meeting_dates_stay(self):
        self.assertEqual(self.p.mask_text(FOOTBALL), FOOTBALL)

    def test_nothing_personal_reaches_aivana_inside_a_json_prompt(self):
        sent = {}

        class Reply:
            def read(self, n=-1): return b'{"text": "Call PHONE1 for P02a."}'
            def __enter__(self): return self
            def __exit__(self, *a): return False
            def close(self): pass
        with patch.object(aivana, 'private_mode', return_value=False), patch.object(aivana, '_send', side_effect=lambda e, body: sent.update(body) or Reply()):
            with aivana.open_request('/x', {'system': 'Tidy this.', 'messages': [{'role': 'user', 'content': json.dumps({'note': NOTE})}]}) as r:
                answer = r.read().decode()
        wire = json.dumps(sent, ensure_ascii=False)
        for values in SECRETS.values():
            for value in values:
                self.assertNotIn(value, wire)
        self.assertIn('PHONE1', wire); self.assertIn('never guess the real value', wire)
        self.assertEqual(answer, '{"text": "Call (419) 555-0134 for Jordan Ellis."}')


class EverydayWords(unittest.TestCase):
    def setUp(self):
        self.p = Pseudonymizer(DEMO['players'])

    def test_words_that_happen_to_be_names_stay_readable(self):
        text = 'er, um, he drew a flag in the running lane; the cam angle from the west sideline, by the lake, ash and moss on the field.'
        self.assertEqual(self.p.mask_text(text), text)

    def test_the_same_names_with_a_capital_and_initials_in_capitals_are_still_masked(self):
        masked = self.p.mask_text('Lane, Drew, Cam, Sage, West and ER were late. Casey Lane and drew parker too.')
        for name in ('Lane', 'Drew', 'Cam', 'Sage', 'West', 'ER', 'Casey', 'drew parker'):
            self.assertNotIn(name, masked)

    def test_ordinary_names_are_still_masked_in_any_case(self):
        masked = self.p.mask_text('jordan and ELLIS and avery brooks')
        for name in ('jordan', 'ELLIS', 'avery brooks'):
            self.assertNotIn(name, masked)


if __name__ == '__main__':
    unittest.main()
