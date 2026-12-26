"""Recap regression tests (2026-12-15): instructions to one player and to the whole team, in the code-only recap
(public demo, no AI call) and in the Aivana recap (model answer faked, so no request leaves the computer)."""
import json
import unittest
from unittest.mock import patch

from backend import aivana_notes
from backend import coach_logic as logic
from backend.core import DEMO

PLAYERS = DEMO['players']
MEETING = 'Since we are going to have a meeting tomorrow, I want everyone, all players, to attend the meeting.'
EXAMPLE = {'title': 'Voice note', 'note_date': '2026-12-15', 'body': f'Hi everyone, this is Coach Taylor. {MEETING}'}


def note(body, day='2026-12-15'):
    return {'title': 'Note', 'note_date': day, 'body': body}


class DemoRecapTests(unittest.TestCase):
    def test_salmas_example_team_meeting_tomorrow_with_no_time(self):
        recap = logic.demo_recap(EXAMPLE, PLAYERS)
        self.assertEqual(recap['summary'], MEETING)                       # the instruction, not the greeting
        self.assertNotIn('Hi everyone, this is Coach Taylor.', recap['key_points'])
        self.assertEqual(recap['players_mentioned'], [])                  # "Coach Taylor" is not player Taylor Hayes
        self.assertEqual(recap['to_dos'], [])                             # attending a meeting is not homework
        self.assertEqual(recap['decisions'], ['Team meeting tomorrow (Wed, Dec 16): all players are expected to attend.'])
        follow = recap['questions_to_follow_up']
        self.assertTrue(any(q.startswith('What time is the team meeting?') for q in follow))   # asked, never invented
        self.assertTrue(any('Tell all players' in q and 'nothing is sent automatically' in q for q in follow))
        for item in recap['decisions'] + follow:
            self.assertEqual(recap['sources'][item], MEETING)              # each item is linked to its sentence
        self.assertNotIn(' at ', recap['decisions'][0])                    # no time was made up

    def test_team_meeting_with_a_time_asks_nothing_about_time(self):
        recap = logic.demo_recap(note('We have a team meeting Thursday at 3:30, everyone be there.'), PLAYERS)
        self.assertEqual(recap['decisions'], ['Team meeting Thursday (Thu, Dec 17) at 3:30 PM: all players are expected to attend.'])
        self.assertFalse(any('What time' in q for q in recap['questions_to_follow_up']))

    def test_team_homework_gets_a_whole_team_to_do_with_a_date_from_the_note(self):
        recap = logic.demo_recap(note('Good morning. Everyone must watch the red zone film by next Friday.'), PLAYERS)
        (todo,) = recap['to_dos']
        self.assertEqual((todo['player'], todo['player_id'], todo['audience'], todo['unknown_name']), ('Whole team', None, 'team', False))
        self.assertEqual((todo['due_phrase'], todo['due_date']), ('by next Friday', '2026-12-18'))
        self.assertEqual(todo['source_text'], 'Everyone must watch the red zone film by next Friday.')
        self.assertEqual(recap['decisions'], [])                           # homework, not an event

    def test_individual_homework_is_unchanged(self):
        recap = logic.demo_recap(note('Hello. Taylor Hayes needs to fix his stance by tomorrow.'), PLAYERS)
        (todo,) = recap['to_dos']
        self.assertEqual((todo['player_id'], todo['audience'], todo['due_date']), ('p06', 'player', '2026-12-16'))
        self.assertEqual(recap['summary'], 'Taylor Hayes needs to fix his stance by tomorrow.')

    def test_team_and_individual_in_one_note(self):
        body = 'Hi all. Everyone has to bring cleats tomorrow. Morgan should review the install by Friday.'
        recap = logic.demo_recap(note(body), PLAYERS)
        self.assertEqual(sorted((t['player'], t['due_date']) for t in recap['to_dos']),
                         [('Morgan Reed', '2026-12-18'), ('Whole team', '2026-12-16')])

    def test_relative_dates_use_the_note_date(self):
        recap = logic.demo_recap(note('The whole team needs to finish the playbook quiz next Friday.', day='2026-11-02'), PLAYERS)
        self.assertEqual(recap['to_dos'][0]['due_date'], '2026-11-06')

    def test_a_note_that_is_only_a_greeting_keeps_its_text(self):
        recap = logic.demo_recap(note('Hi everyone, this is Coach Lee.'), PLAYERS)
        self.assertEqual(recap['summary'], 'Hi everyone, this is Coach Lee.')
        self.assertEqual((recap['to_dos'], recap['decisions']), ([], []))


class AivanaRecapTests(unittest.TestCase):
    def test_team_to_do_from_the_model_is_not_an_unknown_name(self):
        payload = {'summary': 'Film is due.', 'key_points': [], 'players_mentioned': [], 'decisions': [], 'questions_to_follow_up': [],
                   'to_dos': [{'player': 'Whole team', 'task': 'Watch red zone film', 'due_phrase': 'by Friday',
                               'source_text': 'Everyone must watch the red zone film by Friday.'}]}
        recap = logic.finalize_recap(payload, note('Everyone must watch the red zone film by Friday.'), PLAYERS)
        (todo,) = recap['to_dos']                                          # no duplicate from the code check
        self.assertEqual((todo['player'], todo['unknown_name'], todo['audience'], todo['due_date']), ('Whole team', False, 'team', '2026-12-18'))

    def test_salmas_example_when_the_model_leaves_decisions_and_follow_up_empty(self):
        payload = {'summary': 'Coach Taylor introduced himself.', 'key_points': ['Introduction'], 'players_mentioned': [],
                   'to_dos': [], 'decisions': [], 'questions_to_follow_up': []}
        recap = logic.finalize_recap(payload, EXAMPLE, PLAYERS)
        self.assertEqual(recap['decisions'], ['Team meeting tomorrow (Wed, Dec 16): all players are expected to attend.'])
        self.assertTrue(any(q.startswith('What time is the team meeting?') for q in recap['questions_to_follow_up']))
        self.assertTrue(all(recap['sources'][x] == MEETING for x in recap['decisions'] + recap['questions_to_follow_up']))

    def test_model_decisions_are_not_duplicated(self):
        payload = {'summary': 's', 'key_points': [], 'players_mentioned': [], 'to_dos': [],
                   'decisions': ['Team meeting tomorrow: all players attend.'],
                   'questions_to_follow_up': ['What time is the meeting?', 'Tell all players once the time is set.']}
        recap = logic.finalize_recap(payload, EXAMPLE, PLAYERS)
        self.assertEqual(recap['decisions'], ['Team meeting tomorrow: all players attend.'])
        self.assertEqual(len(recap['questions_to_follow_up']), 2)

    def test_the_request_asks_for_instructions_team_homework_and_missing_details(self):
        sent = {}
        with patch.object(aivana_notes, '_structured', lambda body, message: sent.update(body) or {}):
            aivana_notes.summarize({**EXAMPLE, 'title': 'Voice'}, PLAYERS)
        system = sent['system']
        for phrase in ('leave out greetings', '"Whole team"', 'is not homework', 'never guess', 'Never compute dates'):
            self.assertIn(phrase, system)
        self.assertEqual(json.loads(sent['prompt'])['note_date'], '2026-12-15')


if __name__ == '__main__':
    unittest.main()


class TranscriptRecapTests(unittest.TestCase):
    """Regression (2026-12-15, second report): a Voice transcript keeps "[mm:ss] Speaker:" at the start of each line."""
    SAID = ['Hello, is everything going well?', 'Tomorrow we have a meeting.', 'Be sure you all attend that.']

    def transcript(self, times, labels=('Coach', 'Coach', 'Coach')):
        return '\n'.join(f'[{t}] {who}: {text}' for t, who, text in zip(times, labels, self.SAID))

    def check_meeting(self, body):
        recap = logic.demo_recap(note(body), PLAYERS)
        self.assertEqual(recap['decisions'], ['Team meeting tomorrow (Wed, Dec 16): all players are expected to attend.'])
        self.assertEqual(recap['to_dos'], [])                                          # attending is not homework
        follow = recap['questions_to_follow_up']
        self.assertTrue(any(q.startswith('What time is the team meeting?') for q in follow))
        self.assertFalse(any('everything going well' in q for q in follow))            # a greeting is not a follow-up
        self.assertNotIn('Hello', recap['summary'])
        self.assertEqual(recap['sources'][recap['decisions'][0]], 'Tomorrow we have a meeting. Be sure you all attend that.')
        for event in logic.detect_events(body, '2026-12-15', PLAYERS):
            self.assertIsNone(event['draft'])                                          # no time was invented
            self.assertEqual(event['missing'], ['time'])
        return recap

    def test_salmas_transcript_with_different_recording_times(self):
        for times in (('00:00', '00:03', '00:05'), ('00:58', '01:02', '01:04'), ('12:30', '12:33', '12:36'), ('1:05:10', '1:05:14', '1:05:16')):
            with self.subTest(times=times):
                self.check_meeting(self.transcript(times, ('Speaker A', 'Speaker A', 'Speaker B')))

    def test_past_practices_and_the_quick_game_are_not_offered_as_events(self):
        found = lambda text: logic.detect_events(text, '2026-12-17', PLAYERS)
        for text in ('Met with Jordan Ellis after practice.', 'Good energy at practice today.', 'Decided to open Saturday with the quick game.'):
            self.assertEqual(found(text), [], text)
        for text in ('Meeting after practice today.', 'Meet me after practice tomorrow.', 'Film session on Saturday, time still to be set.', 'Tomorrow we have a meeting.'):
            self.assertIsNone(found(text)[0]['draft'], text)                           # still asked about, no time invented
        self.assertIsNotNone(found('We have a game Saturday at 2 PM.')[0]['draft'])

    def test_the_same_words_without_times(self):
        self.check_meeting(' '.join(self.SAID))

    def test_recording_times_are_never_read_as_times_of_day(self):
        for line in ('[00:03] Coach: Meeting tomorrow.', '[02:30] Speaker A: Practice on Friday.', '[10:15] Coach: Film is Thursday'):
            self.assertIsNone(logic.parse_time(line), line)
        self.assertEqual(logic.parse_time('[00:03] Coach: Meeting tomorrow at 2:30 PM.'), (14, 30))   # a time that was said still counts
        self.assertEqual(logic.sentences('[00:03] Speaker A: Hi there. We lift at 6.\n[00:09] Coach: Be on time.'),
                         ['Hi there.', 'We lift at 6.', 'Be on time.'])

    def test_variations_of_team_wide_attendance(self):
        cases = {
            'We have a team meeting tomorrow. Everyone needs to be there.': 'Team meeting tomorrow (Wed, Dec 16)',
            'Practice is moved to Thursday at 3:30. All players must attend.': 'Practice Thursday (Thu, Dec 17) at 3:30 PM',
            "There's a walkthrough on Friday at 4 PM. Make sure the whole team shows up.": 'Walk-through Friday (Fri, Dec 18) at 4:00 PM',
            '[00:10] Speaker A: Film session next Monday.\n[00:14] Speaker A: Everybody come to that.': 'Film next Monday (Mon, Dec 21)',
        }
        for body, start in cases.items():
            with self.subTest(body=body):
                recap = logic.demo_recap(note(body), PLAYERS)
                self.assertEqual(len(recap['decisions']), 1)
                self.assertTrue(recap['decisions'][0].startswith(start), recap['decisions'][0])
                self.assertEqual(recap['to_dos'], [])

    def test_attendance_with_no_event_asks_which_event(self):
        recap = logic.demo_recap(note('Good morning, how is everyone? Make sure everyone shows up.'), PLAYERS)
        self.assertEqual((recap['to_dos'], recap['decisions']), ([], []))
        self.assertIn('Which event should all players attend, and when? The note does not say.', recap['questions_to_follow_up'])
        self.assertFalse(any('how is everyone' in q for q in recap['questions_to_follow_up']))

    def test_team_homework_after_a_transcript_time_is_still_homework(self):
        recap = logic.demo_recap(note('[00:20] Coach: Everyone has to watch the red zone film by Friday.'), PLAYERS)
        (todo,) = recap['to_dos']
        self.assertEqual((todo['player'], todo['due_date'], todo['source_text']), ('Whole team', '2026-12-18', 'Everyone has to watch the red zone film by Friday.'))

    def test_greetings_from_the_model_are_dropped(self):
        payload = {'summary': 's', 'key_points': ['Hello, is everything going well?', 'Meeting tomorrow'], 'players_mentioned': [], 'to_dos': [],
                   'decisions': [], 'questions_to_follow_up': ['Hello, is everything going well?']}
        recap = logic.finalize_recap(payload, note(' '.join(self.SAID)), PLAYERS)
        self.assertEqual(recap['key_points'], ['Meeting tomorrow'])
        self.assertFalse(any('Hello' in q for q in recap['questions_to_follow_up']))
        self.assertEqual(len(recap['decisions']), 1)
