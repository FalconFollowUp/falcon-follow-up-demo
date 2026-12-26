"""Health and insurance sentences are held back before extraction; unapproved drafts can be deleted after a set time."""
import json
from datetime import datetime, timedelta
from unittest.mock import patch

import pytest

from backend.health_filter import hold_back
from meetings import store
from meetings.models import ExtractionRun
from notes import service as notes_service
from tests.test_security_suite import client_for, send

pytestmark = pytest.mark.django_db

NOTE = ('Jordan Ellis needs to watch the slant film by Friday. Jordan Ellis should see the trainer about his ankle.\n'
        'His insurance form is missing. Great hands at practice today.')


def test_hold_back_removes_only_health_and_insurance_sentences():
    text, held = hold_back(NOTE)
    assert held == ['Jordan Ellis should see the trainer about his ankle.', 'His insurance form is missing.']
    assert 'trainer' not in text and 'insurance' not in text
    assert 'Jordan Ellis needs to watch the slant film by Friday.' in text and 'Great hands at practice today.' in text
    assert hold_back('Run the drill twice.') == ('Run the drill twice.', [])


def _extract(coach):
    return send(coach, 'post', '/api/extract', {'mode': 'live', 'meeting_type': 'individual', 'date': '2026-11-17',
                                               'attendees': ['p02'], 'note': NOTE, 'title': 'Check-in'})


def _capture():
    sent = []

    class Done:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def close(self):
            pass

        def read(self, *a):
            return json.dumps({'structured': {'records': []}, 'finish_reason': 'stop'}).encode()

    def fake(req, timeout=None):
        sent.append(json.loads(req.data))
        return Done()
    return sent, fake


def test_extraction_never_sends_health_sentences_when_on(monkeypatch):
    monkeypatch.setenv('AIVANA_API_KEY', 'test-only-not-secret')
    coach = client_for('coach')
    assert send(coach, 'patch', '/api/settings', {'privacy': {'private_mode': False}}).status_code == 200
    assert notes_service.settings()['privacy']['hold_back_health'] is True   # on by default
    sent, fake = _capture()
    with patch('urllib.request.urlopen', fake):
        r = _extract(coach)
    assert r.status_code == 200, r.content
    body = json.dumps([b['prompt'] for b in sent])   # the note goes in the prompt (the fixed instructions mention the words)
    assert sent and 'trainer' not in body and 'ankle' not in body and 'insurance' not in body and 'slant' in body
    assert any('2 sentences about health or insurance' in w for w in r.json()['warnings'])
    # turned off by the coach: the whole note is sent (names still replaced by codes)
    send(coach, 'patch', '/api/settings', {'privacy': {'hold_back_health': False}})
    sent.clear()
    with patch('urllib.request.urlopen', fake):
        _extract(coach)
    assert 'trainer' in json.dumps([b['prompt'] for b in sent])


def test_old_unapproved_drafts_are_deleted_only_when_the_coach_sets_days():
    old = (datetime.now() - timedelta(days=40)).isoformat()
    ExtractionRun.objects.create(id='old-draft', body={'created_at': old})
    ExtractionRun.objects.create(id='old-saved', body={'created_at': old}, saved_meeting_id='m1')
    ExtractionRun.objects.create(id='new-draft', body={'created_at': datetime.now().isoformat()})
    assert store.delete_old_drafts(None) == 0                       # off by default: nothing is deleted
    assert store.delete_old_drafts(30) == 1
    assert set(ExtractionRun.objects.values_list('id', flat=True)) == {'old-saved', 'new-draft'}


def test_retention_setting_is_checked():
    coach = client_for('coach')
    assert send(coach, 'patch', '/api/settings', {'privacy': {'keep_drafts_days': 0}}).status_code in (400, 422)
    assert send(coach, 'patch', '/api/settings', {'privacy': {'keep_drafts_days': 'x'}}).status_code in (400, 422)
    r = send(coach, 'patch', '/api/settings', {'privacy': {'keep_drafts_days': 30}})
    assert r.status_code == 200 and r.json()['privacy']['keep_drafts_days'] == 30


# ---------- the same promise for every AI feature, not only "Find homework" ----------
HEALTH = ('Jordan Ellis has a concussion zqxhealth.', 'His insurance zqxhealth form is missing.')


def _ai_calls_with_health_text(coach):
    """Health sentences in every place a coach can write, then every AI feature that sends text, in live mode."""
    text = f'Jordan Ellis needs to run the slant by Friday. {HEALTH[0]} {HEALTH[1]} Great hands today.'
    note = send(coach, 'post', '/api/notes', {'title': 'Slant injury zqxhealth', 'body': text, 'notebook': 'player_meetings'}).json()
    send(coach, 'post', '/api/events', {'title': 'Slant walkthrough', 'type': 'practice', 'start_at': f"{datetime.now():%Y-%m-%d}T15:00", 'duration_min': 60, 'note': HEALTH[0]})
    film = send(coach, 'post', '/api/films', {'title': 'Slant film', 'source_type': 'link', 'url': 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
                                              'kind': 'game', 'film_date': '2026-12-01'}).json()
    for at, words in ((12, 'Jordan Ellis ran a sharp slant.'), (30, HEALTH[0])):
        assert send(coach, 'post', f"/api/films/{film['id']}/notes", {'t_seconds': at, 'text': words, 'player_ids': ['p02']}).status_code == 201
    said = 'Jordan Ellis needs to run the slant by Friday. The extra work hurt zqxhealth.'
    store.save({'id': 'zq1', 'title': 'Ankle injury zqxhealth', 'date': '2026-11-18', 'meeting_type': 'individual', 'attendees': ['p02'], 'note': said,
                'approved': True, 'origin': 'demo', 'items': [{'id': 'zq1-1', 'player_id': 'p02', 'kind': 'action', 'text': said, 'skill': 'Other',
                'quote': said, 'due_date': '2026-11-20', 'completed': False, 'sensitive': False}]})
    asked = [{'role': 'user', 'text': 'Who ran the slant?'}, {'role': 'assistant', 'text': HEALTH[0]}]

    def ask(message, **more):
        return ('post', '/api/assistant/message', {'message': message, 'mode': 'live', 'history': asked, **more})
    return [
        ('post', '/api/extract', {'mode': 'live', 'meeting_type': 'individual', 'date': '2026-11-17', 'attendees': ['p02'], 'note': text, 'title': 'Slant talk, injury zqxhealth'}),
        ('post', '/api/notes/clean-transcript', {'text': text, 'mode': 'live'}),
        ('post', f"/api/notes/{note['id']}/summarize", {'mode': 'live'}),
        ask('fix spelling', page='note', selected_id=note['id']),
        ask('where did I write about the slant'),
        ask('What should Jordan Ellis work on next and why?'),
        ('post', '/api/assistant', {'player_id': 'p02', 'question': 'What did I tell Jordan Ellis?', 'mode': 'live'}),
        ('post', '/api/players/p02/prep', {'mode': 'live'}),
        ('post', f"/api/films/{film['id']}/recap", {'mode': 'live'}),
        ask('recap this film', page='film', selected_id=film['id']),
    ]


def _sent_by(coach, calls):
    """{the call: what it tried to send}. Every request is stopped here; nothing leaves the computer."""
    import urllib.error
    out = {}
    for n, (method, url, data) in enumerate(calls):
        sent = []

        def stop(req, *a, **k):
            body = json.loads(req.data)
            sent.append(json.dumps([body.get('prompt'), body.get('messages')]))
            raise urllib.error.HTTPError(req.full_url, 500, 'test stop', {}, None)
        with patch('urllib.request.urlopen', stop):
            r = send(coach, method, url, data)
            if getattr(r, 'streaming', False):
                b''.join(r.streaming_content)
        out[f"{n} {url} {data.get('message', '')}"] = ' '.join(sent)
    return out


def test_no_ai_feature_sends_health_sentences_when_the_setting_is_on(monkeypatch):
    monkeypatch.setenv('AIVANA_API_KEY', 'test-only-not-secret')
    coach = client_for('coach')
    send(coach, 'patch', '/api/settings', {'privacy': {'private_mode': False, 'hold_back_health': True}})
    calls = _ai_calls_with_health_text(coach)
    sent = _sent_by(coach, calls)
    assert [name for name, body in sent.items() if not body] == []          # each of them really tried to send something
    assert [name for name, body in sent.items() if 'zqxhealth' in body] == []
    assert sum('slant' in body.lower() for body in sent.values()) >= 7      # the football part still goes
    # the coach can turn it off; then the notes go as written
    send(coach, 'patch', '/api/settings', {'privacy': {'hold_back_health': False}})
    assert sum('zqxhealth' in body for body in _sent_by(coach, calls).values()) >= 6


def test_voice_clean_up_keeps_the_held_back_words_in_the_coachs_text(monkeypatch):
    monkeypatch.setenv('AIVANA_API_KEY', 'test-only-not-secret')
    coach = client_for('coach')
    send(coach, 'patch', '/api/settings', {'privacy': {'private_mode': False, 'hold_back_health': True}})
    said = 'watch the slant film. His ankle is hurt. see the trainer'
    answer = {'text': 'Watch the slant film.', 'changes': [{'before': 'watch the slant', 'after': 'Watch the slant', 'reason': 'capital'}]}
    with patch('backend.aivana_notes._structured', return_value=answer) as sent:
        done = send(coach, 'post', '/api/notes/clean-transcript', {'text': said, 'mode': 'live'}).json()
        assert 'hurt' not in sent.call_args.args[0]['prompt'] and 'trainer' not in sent.call_args.args[0]['prompt']
    assert done['text'] == 'Watch the slant film. His ankle is hurt. see the trainer' and done['held_back'] == 2
    with patch('backend.aivana_notes._structured') as sent:   # nothing but health words: no call at all
        only = send(coach, 'post', '/api/notes/clean-transcript', {'text': 'see the trainer', 'mode': 'live'}).json()
    assert not sent.called and only['text'] == 'see the trainer' and only['changes'] == []
