"""Schedule text and uploaded files (note photos, pen drawings, play pictures, film videos) are stored encrypted when
DATA_ENCRYPTION_KEY is set, read back exactly, still stream in ranges, refuse a wrong key or a changed file, and older
plain files stay readable until `manage.py encrypt_files` encrypts them."""
import base64
import json
from io import StringIO
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from django.apps import apps
from django.conf import settings
from django.core.management import call_command
from django.db import connection
from django.test import Client

from falcon import filecrypt

pytestmark = pytest.mark.django_db(transaction=True)
PNG_BYTES = b'\x89PNG\r\n\x1a\n' + b'SECRET-PHOTO' * 50
PNG = 'data:image/png;base64,' + base64.b64encode(PNG_BYTES).decode()
VIDEO = b'\x00\x00\x00\x18ftypmp42' + b'SECRET-FILM-' + bytes(range(256)) * 20


@pytest.fixture
def key(monkeypatch):
    monkeypatch.setenv('DATA_ENCRYPTION_KEY', Fernet.generate_key().decode())
    monkeypatch.setattr(filecrypt, 'PIECE', 1000)   # several pieces even for small test files


def coach():
    c = Client()
    assert c.post('/api/auth/login', json.dumps({'email': 'coach.demo@example.edu', 'password': settings.DEMO_PASSWORD}), content_type='application/json').status_code == 200
    return c


def send(c, method, url, body):
    return getattr(c, method)(url, json.dumps(body), content_type='application/json')


def test_schedule_text_is_encrypted_and_reads_back(key):
    c = coach()
    made = send(c, 'post', '/api/events', {'type': 'game', 'title': 'SECRET vs Toledo', 'start_at': '2026-12-26T13:00', 'duration_min': 180,
                                            'note': 'SECRET bus at 9', 'location': 'SECRET field', 'focus': 'SECRET red zone'})
    assert made.status_code == 201, made.content
    event = made.json()
    with connection.cursor() as cur:
        cur.execute('SELECT title, note, opponent, location, focus, start_at FROM schedule_event WHERE id = %s', [event['id']])
        row = cur.fetchone()
    assert all(v.startswith('enc:v1:') and 'SECRET' not in v and 'Toledo' not in v for v in row[:5])
    assert row[5] == '2026-12-26T13:00'   # times stay plain so the calendar can sort
    back = c.get(f"/api/events/{event['id']}").json()
    assert (back['title'], back['note'], back['opponent'], back['location']) == ('SECRET vs Toledo', 'SECRET bus at 9', 'Toledo', 'SECRET field')
    send(c, 'patch', f"/api/events/{event['id']}", {'note': 'SECRET moved'})
    with connection.cursor() as cur:
        cur.execute('SELECT note FROM schedule_event WHERE id = %s', [event['id']])
        assert 'SECRET' not in cur.fetchone()[0]


def test_the_migration_encrypts_rows_saved_before(key):
    with connection.cursor() as cur:
        cur.execute("INSERT INTO schedule_event (type, title, start_at, duration_min, note, repeat_weekly, todo) VALUES ('practice', 'OLD plain', '2026-12-27T15:00', 60, 'OLD note', 0, 0)")
    seal = __import__('importlib').import_module('schedule.migrations.0003_encrypt_event_text').seal_existing
    seal(apps, None)
    with connection.cursor() as cur:
        cur.execute("SELECT title, note FROM schedule_event WHERE start_at = '2026-12-27T15:00'")
        assert all('OLD' not in v for v in cur.fetchone())


def test_note_photos_and_pen_drawings_are_encrypted_on_disk(key, tmp_path, settings):
    settings.NOTE_FILES_DIR = str(tmp_path)
    c = coach()
    note = send(c, 'post', '/api/notes', {'notebook': 'personal', 'body': 'x', 'attachments': [{'kind': 'photo', 'data_url': PNG}, {'kind': 'ink', 'data_url': PNG}]}).json()
    files = [p for p in tmp_path.rglob('*') if p.is_file()]
    assert len(files) == 2 and all(b'SECRET' not in p.read_bytes() and p.read_bytes()[:8] == filecrypt.MAGIC for p in files)
    for a in note['attachments']:
        r = c.get(f"/api/notes/{note['id']}/attachments/{a['id']}")
        assert r.status_code == 200 and r.content == PNG_BYTES


def test_film_is_encrypted_and_still_streams_any_range(key, tmp_path, settings):
    settings.FILM_DIR = str(tmp_path)
    c = coach()
    film = send(c, 'post', '/api/films', {'title': 'Scrimmage', 'source_type': 'upload', 'film_date': '2026-11-20', 'kind': 'practice'}).json()
    up = c.post(f"/api/films/{film['id']}/upload", VIDEO, content_type='application/octet-stream', HTTP_X_FILENAME='s.mp4')
    assert up.status_code == 200 and up.json()['size_bytes'] == len(VIDEO)
    stored = [p for p in tmp_path.iterdir() if p.is_file()]
    assert len(stored) == 1 and b'SECRET' not in stored[0].read_bytes()
    for start, end in [(0, 99), (995, 2010), (999, 1000), (len(VIDEO) - 50, len(VIDEO) - 1), (3000, 3000)]:
        part = c.get(f"/api/films/{film['id']}/stream", HTTP_RANGE=f'bytes={start}-{end}')
        assert part.status_code == 206 and part['Content-Range'] == f'bytes {start}-{end}/{len(VIDEO)}'
        assert b''.join(part.streaming_content) == VIDEO[start:end + 1]
    tail = c.get(f"/api/films/{film['id']}/stream", HTTP_RANGE='bytes=-10')
    assert b''.join(tail.streaming_content) == VIDEO[-10:]
    whole = c.get(f"/api/films/{film['id']}/stream")
    assert whole['Content-Length'] == str(len(VIDEO)) and b''.join(whole.streaming_content) == VIDEO


def test_play_pictures_are_encrypted(key, tmp_path, settings):
    settings.FILM_DIR = str(tmp_path)
    from film.views import room
    name = room()._save_png(PNG, 'diagrams')
    assert b'SECRET' not in (tmp_path / name).read_bytes()
    assert filecrypt.read_bytes(tmp_path / name) == PNG_BYTES


def test_a_wrong_key_or_a_changed_file_is_refused(key, tmp_path, monkeypatch):
    path = tmp_path / 'f.bin'
    filecrypt.write_bytes(path, VIDEO)
    data = bytearray(path.read_bytes()); data[filecrypt.HEADER + 40] ^= 1
    changed = tmp_path / 'changed.bin'; changed.write_bytes(bytes(data))
    with pytest.raises(RuntimeError, match='could not be decrypted'):
        filecrypt.read_bytes(changed)
    cut = tmp_path / 'cut.bin'; cut.write_bytes(path.read_bytes()[:filecrypt.HEADER + 1028])   # only the first piece is left
    with pytest.raises(RuntimeError):
        filecrypt.read_bytes(cut)
    monkeypatch.setenv('DATA_ENCRYPTION_KEY', Fernet.generate_key().decode())
    with pytest.raises(RuntimeError, match='could not be decrypted'):
        filecrypt.read_bytes(path)
    monkeypatch.delenv('DATA_ENCRYPTION_KEY')
    with pytest.raises(RuntimeError, match='Set DATA_ENCRYPTION_KEY'):
        filecrypt.read_bytes(path)


def test_old_plain_files_stay_readable_and_the_command_encrypts_them(key, tmp_path, settings):
    settings.NOTE_FILES_DIR, settings.FILM_DIR = str(tmp_path / 'notes'), str(tmp_path / 'film')
    old = Path(settings.NOTE_FILES_DIR) / '7' / 'old.png'; old.parent.mkdir(parents=True); old.write_bytes(PNG_BYTES)
    film = Path(settings.FILM_DIR) / 'old.mp4'; film.parent.mkdir(parents=True); film.write_bytes(VIDEO)
    assert filecrypt.read_bytes(old) == PNG_BYTES and filecrypt.plain_size(film) == len(VIDEO)
    out = StringIO(); call_command('encrypt_files', stdout=out)
    assert 'Done: 2 file(s) encrypted.' in out.getvalue()
    assert b'SECRET' not in old.read_bytes() and b'SECRET' not in film.read_bytes()
    assert filecrypt.read_bytes(old) == PNG_BYTES and b''.join(filecrypt.read_range(film, 990, 1010)) == VIDEO[990:1011]
    assert sorted(p.name for p in tmp_path.rglob('*') if p.is_file()) == ['old.mp4', 'old.png']   # no copies left behind
    out = StringIO(); call_command('encrypt_files', stdout=out)
    assert 'Done: 0 file(s) encrypted.' in out.getvalue()


def test_without_a_key_files_are_saved_as_before(tmp_path, monkeypatch):
    monkeypatch.delenv('DATA_ENCRYPTION_KEY', raising=False)
    filecrypt.write_bytes(tmp_path / 'a.png', PNG_BYTES)
    assert (tmp_path / 'a.png').read_bytes() == PNG_BYTES


def test_calendar_export_reads_the_encrypted_schedule_and_is_valid_icalendar(key):
    c = coach()
    long_title = 'SECRET film review, then walkthrough; bring notes \\ playbook ' + 'x' * 80
    for body in ({'type': 'practice', 'title': long_title, 'start_at': '2026-12-28T15:30', 'duration_min': 90, 'location': 'Field 2, north end'},
                 {'type': 'game', 'title': 'vs Toledo', 'start_at': '2026-12-29T23:30', 'duration_min': 180},
                 {'type': 'other', 'title': 'PRIVATE to-do', 'start_at': '2026-12-28T07:00', 'todo': True}):
        assert send(c, 'post', '/api/events', body).status_code == 201
    raw = c.get('/api/events/export.ics', {'from': '2026-12-27', 'to': '2026-12-31'}).content
    text = raw.decode('utf-8')
    lines = text.split('\r\n')
    assert raw.endswith(b'\r\n') and '\n' not in text.replace('\r\n', '')                    # CRLF only
    assert all(len(line.encode('utf-8')) <= 75 for line in lines)                              # folded at 75 octets
    unfolded = text.replace('\r\n ', '')
    assert unfolded.startswith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:') and unfolded.rstrip().endswith('END:VCALENDAR')
    events = unfolded.split('BEGIN:VEVENT')[1:]
    assert len(events) == 2 and 'PRIVATE' not in unfolded                                      # coach to-dos stay in the app
    for event in events:
        for field in ('UID:', 'DTSTAMP:', 'DTSTART:', 'DTEND:', 'SUMMARY:'):
            assert f'\r\n{field}' in event, field
    assert 'SUMMARY:SECRET film review\\, then walkthrough\\; bring notes \\\\ playbook' in unfolded   # decrypted and escaped
    assert 'LOCATION:Field 2\\, north end' in unfolded
    assert all(line.endswith('Z') for line in unfolded.split('\r\n') if line.startswith(('DTSTART:', 'DTEND:')))   # UTC times
