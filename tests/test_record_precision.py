"""Fewer wrong record suggestions from an AI answer, without losing real ones: homework repeated as "improvement"
feedback is dropped, "Work on ..." without a task or date is feedback, and encouragement that names no player becomes a
note instead of an unmatched record."""
import unittest

from backend.extraction import normalize_records

AVERY = {'id': 'p01', 'name': 'Avery Brooks', 'number': 4, 'position_group': 'QB', 'nickname': 'AB'}
JORDAN = {'id': 'p02', 'name': 'Jordan Ellis', 'number': 12, 'position_group': 'WR', 'nickname': 'JE'}
NOTE = ('Avery: Complete 20 minutes of footwork by 2026-11-23. Avery: Great job on the deep ball, now run 10 extra routes by 2026-11-24. '
        'Avery, work on reading the coverage before releasing the ball. Avery: Work on 15 drop-backs by 2026-11-25. '
        'To everyone here: I believe in you. Jordan Ellis and his brother: great hustle.')
MEETING = {'title': 'Check-in', 'date': '2026-11-20', 'meeting_type': 'group', 'attendees': ['p01', 'p02'], 'note': NOTE}


def record(quote, task=None, due=None, feedback=None, kind=None, mention='Avery', pid='p01', scope='player', confidence='high'):
    return {'target': {'scope': scope, 'player_id': pid, 'mention': mention, 'match_method': 'full_name', 'group_label': None},
            'topic': 'Football Skills', 'skill': None, 'feedback_type': kind, 'feedback': feedback,
            'action_item': {'task': task, 'deadline_text': f'by {due}' if due else None, 'deadline_date': due},
            'source_text': quote, 'confidence': confidence}


def run(*records):
    items, warnings, _ = normalize_records({'records': list(records), 'warnings': []}, MEETING, [AVERY, JORDAN])
    return [(i['kind'], i['player_id'], i['text']) for i in items], warnings, items


class RepeatedFeedback(unittest.TestCase):
    Q = 'Avery: Complete 20 minutes of footwork by 2026-11-23.'

    def test_homework_repeated_as_improvement_is_kept_once(self):
        both = record(self.Q, task='Complete 20 minutes of footwork', due='2026-11-23', feedback='Complete 20 minutes of footwork', kind='Improvement')
        self.assertEqual(run(both)[0], [('action', 'p01', 'Complete 20 minutes of footwork')])
        apart = [record(self.Q, task='Complete 20 minutes of footwork', due='2026-11-23'), record(self.Q, feedback='Do your footwork', kind='Improvement')]
        self.assertEqual([k for k, _, _ in run(*apart)[0]], ['action'])

    def test_praise_from_the_same_sentence_and_feedback_from_another_sentence_stay(self):
        q = 'Avery: Great job on the deep ball, now run 10 extra routes by 2026-11-24.'
        kinds = [k for k, _, _ in run(record(q, task='Run 10 extra routes', due='2026-11-24', feedback='Great job on the deep ball', kind='Praise'),
                                      record(self.Q, task='Complete 20 minutes of footwork', due='2026-11-23'),
                                      record('Avery, work on reading the coverage before releasing the ball.', feedback='Read the coverage', kind='Improvement'))[0]]
        self.assertEqual(sorted(kinds), ['action', 'action', 'improvement', 'praise'])


class GeneralAdvice(unittest.TestCase):
    def test_work_on_without_a_task_or_date_is_feedback_with_a_note(self):
        kinds, _, items = run(record('Avery, work on reading the coverage before releasing the ball.', task='Work on reading the coverage before releasing the ball'))
        self.assertEqual(kinds, [('improvement', 'p01', 'Work on reading the coverage before releasing the ball')])
        self.assertIn('Saved as feedback, not homework', items[0]['warnings'][-1])

    def test_work_on_with_a_date_or_a_count_stays_homework(self):
        q = 'Avery: Work on 15 drop-backs by 2026-11-25.'
        self.assertEqual(run(record(q, task='Work on 15 drop-backs', due='2026-11-25'))[0][0][0], 'action')
        self.assertEqual(run(record(q, task='Work on 15 drop-backs'))[0][0][0], 'action')


class GeneralComments(unittest.TestCase):
    def test_encouragement_for_everyone_becomes_a_note_not_a_record(self):
        kinds, warnings, _ = run(record('To everyone here: I believe in you.', feedback='I believe in you', kind='Praise', mention='everyone', pid=None, scope='team', confidence='low'))
        self.assertEqual(kinds, [])
        self.assertEqual(warnings, ['Left out a general comment that names no player: "To everyone here: I believe in you.". Add it by hand if it should be saved.'])

    def test_an_unmatched_record_that_names_someone_stays_for_the_coach_to_assign(self):
        kinds, _, _ = run(record('Jordan Ellis and his brother: great hustle.', feedback='Great hustle', kind='Praise', mention='his brother', pid=None, confidence='low'))
        self.assertEqual(kinds, [('praise', None, 'Great hustle')])


if __name__ == '__main__':
    unittest.main()
