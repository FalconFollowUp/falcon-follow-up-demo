"""Online demo with a private copy per visitor: visitors never see each other's changes, "Reset my demo" works,
copies expire and are capped, and the chat socket is refused (the page polls instead)."""
import json
import os
import time

import pytest
from django.core.management import call_command
from django.test import Client

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture(autouse=True)
def demo(monkeypatch, settings, tmp_path):
    monkeypatch.setenv('DEMO_RESET_ALLOWED', '1')
    settings.DEMO_MODE = True
    settings.DEMO_SANDBOXES = True
    settings.DEMO_SANDBOX_DIR = str(tmp_path / 'sandboxes')
    settings.DEMO_SANDBOX_MAX = 3
    settings.DEMO_SANDBOX_IDLE_MINUTES = 120
    call_command('reset_demo')


def post(c, url, body=None):
    return c.post(url, json.dumps(body or {}), content_type='application/json')


def visitor(role='coach'):
    c = Client()
    r = post(c, '/api/auth/demo', {'role': role})
    assert r.status_code == 200, r.content
    assert 'falcon_sandbox' in r.cookies
    return c


def titles(c):
    return {n['title'] for n in c.get('/api/notes').json()}


def test_each_visitor_gets_a_private_copy_and_the_shared_data_is_untouched():
    from notes.models import Note
    shared_before = Note.objects.count()
    a, b = visitor(), visitor()
    assert post(a, '/api/notes', {'notebook': 'personal', 'title': 'Only A sees this', 'body': 'x'}).status_code in (200, 201)
    assert 'Only A sees this' in titles(a)
    assert 'Only A sees this' not in titles(b)          # B has its own copy
    assert Note.objects.count() == shared_before         # the shared demo database is not changed
    from accounts import sandbox
    assert len(list(sandbox.folder().glob('sandbox-*.sqlite3'))) == 2


def test_reset_my_demo_brings_back_the_fresh_team_and_keeps_the_visitor_signed_in():
    a = visitor('player')
    post(a, '/api/me/notes', {'body': 'my own private note'})
    r = post(a, '/api/auth/demo/reset')
    assert r.status_code == 200 and r.json()['user']['role'] == 'player'
    assert a.get('/api/auth/me').json()['user']['player_id'] == 'p02'
    assert 'my own private note' not in json.dumps(a.get('/api/me/notes').json())
    assert post(Client(), '/api/auth/demo/reset').status_code == 401


def test_copies_are_capped_and_idle_ones_expire():
    from accounts import sandbox
    for _ in range(3):
        visitor()
    r = post(Client(), '/api/auth/demo', {'role': 'coach'})
    assert r.status_code == 503 and 'full' in r.json()['detail']
    old = time.time() - 121 * 60
    for path in sandbox.folder().glob('sandbox-*.sqlite3'):
        os.utime(path, (old, old))
    visitor()                                            # idle copies were cleaned up, so there is room again
    assert len(list(sandbox.folder().glob('sandbox-*.sqlite3'))) == 1


def test_a_forged_or_expired_cookie_is_dropped_and_the_visitor_is_signed_out():
    c = visitor()
    from accounts import sandbox
    for path in sandbox.folder().glob('sandbox-*.sqlite3'):
        sandbox._remove(path)                            # e.g. the nightly reset removed it
    r = c.get('/api/auth/me')
    assert r.status_code in (200, 401) and not (r.json().get('user') or {}).get('role')
    c.cookies['falcon_sandbox'] = 'forged'
    assert c.get('/api/auth/me').cookies['falcon_sandbox'].value == ''


def test_reset_demo_removes_every_copy():
    visitor(); visitor()
    call_command('reset_demo')
    from accounts import sandbox
    assert list(sandbox.folder().glob('sandbox-*.sqlite3')) == [] and sandbox.template_path().is_file()


def test_the_chat_socket_is_refused_with_private_copies():
    import asyncio
    from channels.testing import WebsocketCommunicator
    from falcon.asgi import application

    async def go():
        comm = WebsocketCommunicator(application, '/api/chat/ws')
        connected, code = await comm.connect()
        await comm.disconnect()
        return connected, code
    assert asyncio.run(go()) == (False, 4409)


def test_nothing_changes_outside_the_demo(settings):
    settings.DEMO_MODE = False
    from accounts import sandbox
    assert not sandbox.enabled()
    assert post(Client(), '/api/auth/demo/reset').status_code == 404



def copies():
    from accounts import sandbox
    return len(list(sandbox.folder().glob('sandbox-*.sqlite3')))


def test_signing_out_gives_the_place_back_at_once():
    a, b, c = visitor(), visitor(), visitor('player')
    assert copies() == 3 and post(Client(), '/api/auth/demo', {'role': 'coach'}).status_code == 503   # full
    r = post(a, '/api/auth/logout')
    assert r.status_code == 200 and r.cookies['falcon_sandbox'].value == ''
    assert copies() == 2
    assert a.get('/api/notes').status_code == 401                         # signed out, and the copy is gone
    visitor()                                                              # the place is free for the next visitor
    assert 'Only B' not in titles(b) and copies() == 3


def test_signing_in_again_replaces_the_copy_instead_of_taking_a_second_place():
    a = visitor('player')
    assert post(a, '/api/auth/demo', {'role': 'coach'}).status_code == 200
    assert copies() == 1 and a.get('/api/auth/me').json()['user']['role'] == 'coach'


def test_idle_copies_go_after_30_minutes_by_default():
    from falcon import settings as defaults
    assert defaults.DEMO_SANDBOX_IDLE_MINUTES == 30 or os.environ.get('DEMO_SANDBOX_IDLE_MINUTES')


def test_on_https_the_sign_out_cookie_is_secure_so_chrome_accepts_it():
    c = Client()
    assert post_secure(c, '/api/auth/demo', {'role': 'coach'}).status_code == 200
    assert c.cookies['falcon_sandbox']['secure']
    r = post_secure(c, '/api/auth/logout')
    gone = r.cookies['falcon_sandbox']
    assert gone.value == '' and gone['secure'] and gone['max-age'] == 0 and copies() == 0


def post_secure(c, url, body=None):
    return c.post(url, json.dumps(body or {}), content_type='application/json', secure=True)
