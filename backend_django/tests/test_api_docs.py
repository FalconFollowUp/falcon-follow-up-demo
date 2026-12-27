"""The API documentation is made from the code: every /api/ route is listed with its methods and who may use it, the
labels match what the server really allows, and only coaches can open it."""
import json
import re

import pytest
from django.conf import settings
from django.test import Client

from falcon.apidocs import openapi, routes
from tests.test_security_suite import ROUTES as REAL_ROUTES

pytestmark = pytest.mark.django_db(transaction=True)


def signed_in(email):
    c = Client()
    assert c.post('/api/auth/login', json.dumps({'email': email, 'password': settings.DEMO_PASSWORD}), content_type='application/json').status_code == 200
    return c


def call(c, method, url):
    return c.get(url) if method == 'get' else getattr(c, method)(url, '{}', content_type='application/json')


def sample(path):
    return re.sub(r'{(\w+)}', lambda m: 'p02' if m.group(1) == 'player_id' else ('x' if m.group(1) in ('token', 'code', 'kind') else '1'), path)


def test_every_route_in_the_code_is_documented():
    patterns = [re.compile('^' + re.sub(r'\\{\w+\\}', '[^/]+', re.escape(r['path'])) + '$') for r in routes()]
    assert [u for u in REAL_ROUTES if not any(p.match(u) for p in patterns)] == []          # nothing in the code is missing
    assert [p.pattern for p in patterns if not any(p.match(u) for u in REAL_ROUTES)] == []  # nothing listed that is not in the code
    assert len(routes()) == len(REAL_ROUTES)
    assert all(r['access'] != 'Not listed' and r['summary'] and r['methods'] for r in routes())


def test_the_openapi_description_is_complete():
    spec = openapi()
    assert spec['openapi'] == '3.0.3' and len(spec['paths']) == len(routes())
    for path, ops in spec['paths'].items():
        for op in ops.values():
            assert sorted(p['name'] for p in op['parameters']) == sorted(re.findall(r'{(\w+)}', path))
            assert op['x-access'] and op['summary']


def test_access_labels_match_what_the_server_allows():
    player, anon = signed_in('jordan.demo@example.edu'), Client()
    wrong = []
    for r in routes():
        url, method = sample(r['path']), r['methods'][0].lower()
        if r['access'] == 'Coaches':
            status = call(player, method, url).status_code
            if status != 403:
                wrong.append((r['path'], 'player got', status))
        elif r['access'] in ('Players', 'Signed-in users') or r['access'].startswith('Signed-in users ('):
            status = call(anon, method, url).status_code
            if status not in (401, 403):
                wrong.append((r['path'], 'visitor got', status))
    assert wrong == []
    assert anon.get('/api/health').status_code == 200   # labelled "Anyone"


def test_only_coaches_can_open_the_docs():
    assert Client().get('/api/docs').status_code == 401
    assert signed_in('jordan.demo@example.edu').get('/api/docs.json').status_code == 403
    coach = signed_in('coach.demo@example.edu')
    page = coach.get('/api/docs')
    text = page.content.decode()
    assert page.status_code == 200 and "script-src 'self'" in page['Content-Security-Policy'] and '<script' not in text
    assert '<code>/api/films/{film_id}/stream</code>' in text and 'Anyone with the film-pack link' in text
    assert coach.get('/api/docs.json').json()['info']['title'] == 'Falcon Follow-up API'
