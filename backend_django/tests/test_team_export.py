"""A coach can download all team data as one ZIP: readable, decrypted, complete, and without what the coach can't see in
the app (players' private notes, chats the coach is not in) or anything that works like a key."""
import base64
import io
import json
import zipfile

import pytest
from cryptography.fernet import Fernet
from django.apps import apps
from django.conf import settings
from django.test import Client

from accounts.models import Activity, User
from falcon import export

pytestmark = pytest.mark.django_db(transaction=True)
PNG = b'\x89PNG\r\n\x1a\n' + b'ZQXPHOTO' * 40
VIDEO = b'\x00\x00\x00\x18ftypmp42' + b'ZQXFILM' * 300


def signed_in(who):
    c = Client()
    assert c.post('/api/auth/login', json.dumps({'email': f'{who}.demo@example.edu', 'password': settings.DEMO_PASSWORD}), content_type='application/json').status_code == 200
    return c


def post(c, url, body):
    return c.post(url, json.dumps(body), content_type='application/json')


@pytest.fixture
def team(monkeypatch, tmp_path, settings):
    monkeypatch.setenv('DATA_ENCRYPTION_KEY', Fernet.generate_key().decode())
    settings.NOTE_FILES_DIR, settings.FILM_DIR = str(tmp_path / 'notes'), str(tmp_path / 'film')
    apps.get_model('chat', 'Chat').objects.all().delete()
    coach, jordan, taylor = signed_in('coach'), signed_in('jordan'), signed_in('taylor')
    ids = {u.email.split('.')[0]: u.id for u in User.objects.all()}
    note = post(coach, '/api/notes', {'notebook': 'personal', 'title': 'ZQX title', 'body': 'ZQX coach note body',
                                      'attachments': [{'kind': 'photo', 'data_url': 'data:image/png;base64,' + base64.b64encode(PNG).decode()}]}).json()
    post(coach, '/api/events', {'type': 'practice', 'title': 'ZQX walkthrough', 'start_at': '2026-12-28T15:30'})
    assert post(jordan, '/api/me/notes', {'body': 'ZQXPRIVATE player diary'}).status_code == 201
    players_only = post(jordan, '/api/chat/groups', {'name': 'Players only', 'member_ids': [ids['taylor']]}).json()
    post(jordan, f"/api/chat/chats/{players_only['id']}/messages", {'text': 'ZQXPLAYERSONLY plan'})
    with_coach = post(coach, '/api/chat/groups', {'name': 'WR room', 'member_ids': [ids['jordan']]}).json()
    post(coach, f"/api/chat/chats/{with_coach['id']}/messages", {'text': 'ZQXCOACHCHAT see film'})
    film = post(coach, '/api/films', {'title': 'Scrimmage', 'source_type': 'upload', 'film_date': '2026-11-20', 'kind': 'practice'}).json()
    coach.post(f"/api/films/{film['id']}/upload", VIDEO, content_type='application/octet-stream', HTTP_X_FILENAME='s.mp4')
    clip = post(coach, f"/api/films/{film['id']}/clips", {'start_s': 1, 'end_s': 3, 'label': 'Slant'}).json()
    assert post(coach, '/api/film-packs', {'title': 'Pack', 'audience_kind': 'player', 'audience_ref': 'p01', 'clip_ids': [clip['id']]}).status_code == 201
    post(coach, '/api/team/invites', {})
    return coach, jordan, note


def unzip(response):
    z = zipfile.ZipFile(io.BytesIO(b''.join(response.streaming_content)))
    return z, {n: z.read(n) for n in z.namelist()}


def test_the_coach_gets_everything_readable_and_decrypted(team):
    coach, _, note = team
    r = coach.get('/api/team/export')
    assert r.status_code == 200 and r['Content-Type'] == 'application/zip' and 'falcon-team-data-' in r['Content-Disposition']
    z, files = unzip(r)
    everything = b''.join(files.values())
    for area in list(export.AREAS) + ['accounts', 'chats']:
        assert f'data/{area}.json' in files, area
        json.loads(files[f'data/{area}.json'])
    assert b'ZQX coach note body' in files['data/notes.json'] and b'ZQX walkthrough' in files['data/schedule.json']
    assert b'ZQXCOACHCHAT see film' in files['data/chats.json']
    photo = [n for n in files if n.startswith(f"files/notes/{note['id']}/photo-")]
    assert len(photo) == 1 and files[photo[0]] == PNG
    assert files['players.csv'].decode('utf-8-sig').startswith('id,name,number')
    assert 'player_name,player_id,text,due_date' in files['homework.csv'].decode('utf-8-sig')
    assert b'keep it somewhere safe' in files['README.txt'].lower() and not any(n.startswith('film/') for n in files)
    assert b'enc:v1:' not in everything and filecrypt_magic() not in everything   # nothing is left encrypted


def filecrypt_magic():
    from falcon.filecrypt import MAGIC
    return MAGIC


def test_what_the_coach_cannot_see_and_anything_like_a_key_is_left_out(team):
    coach, _, _ = team
    _, files = unzip(coach.get('/api/team/export'))
    everything = b''.join(files.values())
    assert b'ZQXPRIVATE' not in everything and b'ZQXPLAYERSONLY' not in everything
    assert b'argon2' not in everything and b'pbkdf2' not in everything and b'"password"' not in everything
    from accounts.models import Invite
    from film.models import FilmPack
    assert Invite.objects.exists() and FilmPack.objects.exists()
    assert all(i.code.encode() not in everything for i in Invite.objects.all())
    assert all(p.token.encode() not in everything for p in FilmPack.objects.all())


def test_film_videos_only_when_asked(team):
    coach, _, _ = team
    _, files = unzip(coach.get('/api/team/export', {'film': '1'}))
    videos = [n for n in files if n.startswith('film/')]
    assert len(videos) == 1 and files[videos[0]] == VIDEO


def test_every_model_is_either_exported_or_left_out_on_purpose():
    listed = {(label, n) for label, names in export.AREAS.values() for n in names} | set(export.LEFT_OUT)
    for label in ('accounts', 'features', 'chat', 'roster', 'schedule', 'meetings', 'notes', 'film', 'boards', 'ai'):
        for model in apps.get_app_config(label).get_models():
            assert (label, model.__name__) in listed, f'{label}.{model.__name__}: add it to AREAS or LEFT_OUT in falcon/export.py'


def test_only_coaches_and_the_download_is_in_the_activity_log(team):
    coach, jordan, _ = team
    assert Client().get('/api/team/export').status_code == 401
    assert jordan.get('/api/team/export').status_code == 403
    coach.get('/api/team/export')
    assert Activity.objects.filter(action='Downloaded all team data').exists()
