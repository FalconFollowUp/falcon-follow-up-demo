"""Fixes from the code audit (AUDIT.md): page security policy and invite-code guessing limit."""
import json

import pytest
from django.core.cache import cache
from django.test import Client, override_settings


def test_app_page_sends_a_strict_security_policy(tmp_path):
    (tmp_path / 'index.html').write_text('<!doctype html><title>x</title>', encoding='utf-8')
    with override_settings(FRONTEND_DIST=tmp_path):
        r = Client().get('/workspace')
    csp = r.headers['Content-Security-Policy']
    assert r.status_code == 200
    assert "script-src 'self';" in csp and 'unsafe-inline' not in csp.split('script-src')[1].split(';')[0]  # no inline scripts or handlers
    assert "object-src 'none'" in csp and "frame-ancestors 'none'" in csp


def test_coach_and_player_addresses_serve_the_page_and_unknown_ones_do_not(tmp_path):
    (tmp_path / 'index.html').write_text('<!doctype html><title>x</title>', encoding='utf-8')
    with override_settings(FRONTEND_DIST=tmp_path):
        assert [Client().get(p).status_code for p in ('/coach', '/coach/', '/player', '/player/calendar', '/coaches', '/player/a/b', '/players')] \
            == [200, 200, 200, 200, 404, 404, 404]


@pytest.mark.django_db
def test_wrong_invite_codes_are_limited_per_address():
    cache.clear()
    c = Client()
    body = json.dumps({'code': 'FALCON-WRONG1', 'email': 'new@example.com', 'password': 'a-long-password'})
    codes = [c.post('/api/auth/join', body, content_type='application/json').status_code for _ in range(11)]
    assert codes[:10] == [404] * 10 and codes[10] == 429
    cache.clear()


def test_ask_never_reads_records_with_a_sensitive_topic_even_without_the_flag():
    from backend import assistant_brain
    meetings = [{'id': 'm1', 'date': '2026-11-20', 'approved': True, 'title': 'Check-in', 'attendees': ['p02'], 'items': [
        {'id': 'a', 'player_id': 'p02', 'kind': 'observation', 'topic': 'Health & Injury Follow-up', 'text': 'Ankle sore', 'quote': 'Ankle sore'},
        {'id': 'b', 'player_id': 'p02', 'kind': 'praise', 'topic': 'Practice', 'text': 'Good routes', 'quote': 'Good routes'}]}]
    from datetime import date
    players = [{'id': 'p02', 'name': 'Jordan Ellis', 'number': 2, 'position': 'WR'}]
    texts = str(assistant_brain.gather(meetings, [], [], players, ['p02'], date(2026, 11, 21)))
    assert 'Good routes' in texts and 'Ankle sore' not in texts
