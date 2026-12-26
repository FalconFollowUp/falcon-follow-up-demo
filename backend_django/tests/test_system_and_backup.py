"""Backups can really be read back, and the System check tells the truth without giving anything away."""
import json
import sqlite3
from contextlib import closing
from io import StringIO
from pathlib import Path
from unittest.mock import patch

import pytest
from cryptography.fernet import Fernet
from django.core.management import CommandError, call_command

from falcon import backup
from tests.test_security_suite import client_for, send, set_private

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture
def here(settings, tmp_path):
    settings.BACKUP_DIR, settings.NOTE_FILES_DIR, settings.FILM_DIR = tmp_path / 'backups', tmp_path / 'notes', tmp_path / 'film'
    for folder in (settings.NOTE_FILES_DIR, settings.FILM_DIR):
        folder.mkdir()
        (folder / 'one.bin').write_bytes(b'x')
    return tmp_path


def line(coach, which):
    return next(c for c in coach.get('/api/system-check').json()['checks'] if c['id'] == which)


def test_a_backup_holds_the_notes_and_files_and_opens_with_the_same_key(here, monkeypatch):
    from backend import security
    key = Fernet.generate_key().decode()
    monkeypatch.setenv('DATA_ENCRYPTION_KEY', key)
    coach = client_for('coach')
    send(coach, 'post', '/api/notes', {'title': 'Zqxback title', 'body': 'Zqxback body', 'notebook': 'personal'})
    out = StringIO()
    call_command('backup', stdout=out)
    made = next(Path(here / 'backups').iterdir())
    assert 'Backup made and checked' in out.getvalue() and key not in out.getvalue()
    assert (made / 'note-files' / 'one.bin').is_file() and (made / 'film' / 'one.bin').is_file()
    assert all(b'Zqxback' not in f.read_bytes() and key.encode() not in f.read_bytes() for f in made.rglob('*') if f.is_file())
    with closing(sqlite3.connect(made / 'database.sqlite3')) as db:
        title, body = db.execute('SELECT title, body FROM notes_note ORDER BY id DESC LIMIT 1').fetchone()
    assert (security.unseal(title), security.unseal(body)) == ('Zqxback title', 'Zqxback body')


def test_a_damaged_or_incomplete_backup_is_noticed_and_a_failed_one_leaves_nothing(here):
    made, _ = backup.make()
    (made / 'film' / 'one.bin').unlink()
    with pytest.raises(ValueError, match='missing'):
        backup.check(made)
    with patch('falcon.backup.check', side_effect=ValueError('The copied database is damaged.')), pytest.raises(CommandError, match='No backup was made'):
        call_command('backup', to=str(here / 'usb'))
    assert list((here / 'usb').iterdir()) == []


def test_system_check_reports_backups_by_age(here):
    coach = client_for('coach')
    assert line(coach, 'backup')['state'] == 'todo'
    made, _ = backup.make(film=False)
    assert not (made / 'film').exists() and line(coach, 'backup')['state'] == 'ok'
    info = json.loads((made / 'backup.json').read_text('utf-8'))
    (made / 'backup.json').write_text(json.dumps({**info, 'made_at': '2026-01-01T08:00:00'}), 'utf-8')
    assert line(coach, 'backup')['state'] == 'todo' and 'days old' in line(coach, 'backup')['text']


def test_system_check_is_honest_about_ai_makes_no_call_and_shows_no_secret(here, monkeypatch):
    from ai.models import AiUsage
    from backend import aivana
    coach = client_for('coach')
    aivana._mark(None)   # forget problems other tests left behind
    monkeypatch.delenv('AIVANA_API_KEY', raising=False)
    assert 'No Aivana key' in line(coach, 'ai')['text']
    monkeypatch.setenv('AIVANA_API_KEY', 'zqx-secret-value')
    with patch('urllib.request.urlopen') as network:
        assert 'Private mode is on' in line(coach, 'ai')['text']
        set_private(coach, False)
        AiUsage.objects.all().delete()
        assert line(coach, 'ai')['state'] == 'info' and 'not proven' in line(coach, 'ai')['text']
        AiUsage.objects.create(feature='Recap', endpoint='generate')
        assert line(coach, 'ai')['state'] == 'ok'
        aivana._mark('key')
        assert line(coach, 'ai')['state'] == 'todo'
        aivana._mark(None)
        whole = coach.get('/api/system-check').content.decode()
    set_private(coach, True)
    assert not network.called and 'zqx-secret-value' not in whole and str(here) not in whole
    assert client_for('jordan').get('/api/system-check').status_code == 403


def test_the_online_demo_asks_for_nothing(settings, monkeypatch):
    from accounts.models import User
    from falcon.system import checks
    monkeypatch.delenv('DATA_ENCRYPTION_KEY', raising=False)
    client_for('coach')
    settings.DEMO_MODE, settings.DEMO_AI_ALLOWED = True, False
    assert [c['id'] for c in checks(User.objects.filter(role='coach').first()) if c['state'] == 'todo'] == []


# ---------- daily backups ----------
def test_daily_backup_runs_once_a_day_keeps_the_newest_and_never_deletes_one_made_by_hand(here, settings):
    from datetime import datetime, timedelta
    from falcon import daily
    settings.BACKUP_KEEP, settings.BACKUP_FILM = 2, False
    by_hand, _ = backup.make()
    start = datetime.now()
    assert daily.run_if_due() is None   # there is one from today
    made = []
    for day in range(1, 5):
        later = start + timedelta(days=day, minutes=1)
        with patch('falcon.backup.datetime', wraps=datetime) as clock:
            clock.now.return_value = later
            made.append(daily.run_if_due(later))
            assert daily.run_if_due(later + timedelta(hours=3)) is None
    left = {p.name for p in Path(settings.BACKUP_DIR).iterdir()}
    assert left == {by_hand.name, made[2].name, made[3].name} and not (made[3] / 'film').exists()


def test_daily_backup_is_off_unless_asked_for_and_never_runs_in_the_demo(settings):
    from falcon import daily
    settings.BACKUP_DAILY, settings.DEMO_MODE = False, False
    assert not daily.wanted()
    settings.BACKUP_DAILY = True
    assert daily.wanted()
    settings.DEMO_MODE = True
    assert not daily.wanted()


# ---------- activity log ----------
def entries(coach):
    return [(e['role'], e['what']) for e in coach.get('/api/team/activity').json()['entries']]


def test_activity_log_shows_who_did_what_without_any_text():
    from accounts.models import Activity
    coach = client_for('coach')
    made = send(coach, 'post', '/api/notes', {'title': 'Zqxlog title', 'body': 'Zqxlog body', 'notebook': 'personal'}).json()
    for _ in range(3):
        coach.get(f"/api/notes/{made['id']}")
    coach.get('/api/players/p02/development')
    send(coach, 'delete', f"/api/notes/{made['id']}")
    coach.get('/api/notes/999999')   # did not work, so it is not listed
    seen = entries(coach)
    assert seen[:5] == [('coach', f"Deleted note {made['id']}"), ('coach', 'Opened Jordan Ellis'), ('coach', f"Opened note {made['id']}"),
                        ('coach', f"Added note {made['id']}"), ('coach', 'Signed in')]
    assert not any('999999' in what for _, what in seen)
    assert not [a for a in Activity.objects.all() if 'Zqxlog' in a.item + a.action or 'Jordan' in a.item]


def test_activity_log_leaves_out_what_players_write_and_is_for_coaches_only():
    coach, jordan = client_for('coach'), client_for('jordan')
    send(jordan, 'post', '/api/me/notes', {'body': 'just for me'})
    jordan.get('/api/me/homework')
    people = jordan.get('/api/chat/people').json()
    send(jordan, 'post', '/api/chat/direct', {'user_id': next(p['id'] for p in people if p.get('id'))})
    assert jordan.get('/api/notes/1').status_code == 403
    assert [what for role, what in entries(coach) if role == 'player'] == ['Signed in']
    assert jordan.get('/api/team/activity').status_code == 403
    send(jordan, 'post', '/api/auth/logout')
    assert ('player', 'Signed out') in entries(coach)


def test_activity_log_forgets_old_lines_and_never_stops_the_work():
    from datetime import timedelta
    from django.utils import timezone
    from accounts.models import Activity
    coach = client_for('coach')
    Activity.objects.create(action='Old line', at=timezone.now() - timedelta(days=181))
    assert all('Old line' not in what for _, what in entries(coach))
    with patch('accounts.activity.note', side_effect=RuntimeError('log broken')):
        assert send(coach, 'post', '/api/notes', {'title': 'Still saved', 'body': 'x', 'notebook': 'personal'}).status_code == 201
