"""GET /api/system-check (coach only): is this installation connected, protected and backed up?

Facts only, read from this server. It makes no AI call and never returns a key, an address, a path or an error text.
Each line is ok, todo (the coach or whoever runs the server should act) or info.
"""
import os
from datetime import datetime

from django.conf import settings
from django.db import connection
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from accounts.permissions import IsCoach
from ai.status import FRIENDLY, current
from backend import security

from . import backup

BACKUP_DAYS = 7


def _ai(user):
    from ai.models import AiUsage
    if settings.DEMO_MODE and not settings.DEMO_AI_ALLOWED:
        return 'info', 'The online demo makes no AI calls.'
    if not os.environ.get('AIVANA_API_KEY'):
        return 'info', 'No Aivana key is set on the server. Everything else works without it.'
    now = current(user)
    if now['private_mode']:
        return 'info', 'A key is set. Private mode is on, so nothing is sent.'
    if now['ai_off']:
        return 'todo', now['message'] or FRIENDLY['unavailable']
    last = AiUsage.objects.order_by('-created_at').values_list('created_at', flat=True).first()
    return ('ok', f"Connected. Last answer: {timezone.localtime(last):%Y-%m-%d}.") if last else ('info', 'A key is set. No AI call has been made yet, so the connection is not proven.')


def _backup():
    if settings.DEMO_MODE:
        return 'info', 'Not needed: the online demo holds only made-up data and starts fresh every night.'
    if connection.vendor != 'sqlite':
        return 'info', 'This server uses its own database service. Ask whoever runs it about backups.'
    last = backup.latest()
    how = 'Whoever runs the server can make one with: python manage.py backup' + ('' if settings.BACKUP_DAILY else ', or set BACKUP_DAILY=1 for one every day.')
    if last is None:
        return 'todo', f'No backup found. {how}'
    days = (datetime.now() - last).days
    return ('ok', f"Last backup: {last:%Y-%m-%d}.{' One is made every day.' if settings.BACKUP_DAILY else ''} Keep a copy on another device.") if days < BACKUP_DAYS else ('todo', f'The last backup is {days} days old. {how}')


def checks(user):
    privacy = current(user)['private_mode']
    secure = settings.SESSION_COOKIE_SECURE
    with connection.cursor() as cur:
        cur.execute('SELECT 1')
    rows = [
        ('database', 'Database', 'ok', 'Connected.'),
        ('encryption', 'Encrypted storage', *(('ok', 'Names, notes, records, chats, the schedule and uploaded files are stored encrypted.') if security.encryption_enabled()
                                                else ('info', 'Not set up in the online demo: it holds only made-up data.') if settings.DEMO_MODE
                                                else ('todo', 'Off. Set DATA_ENCRYPTION_KEY on the server before saving real notes.'))),
        ('https', 'Secure connection', *(('ok', 'HTTPS is required.') if secure else ('info', 'Off. Fine on this computer; turn it on (COOKIE_SECURE=1) before putting the app online.'))),
        ('ai', 'Aivana (AI)', *_ai(user)),
        ('private', 'Private mode', 'ok' if privacy else 'info', 'On: no AI calls.' if privacy else
         'Off: text can go to Aivana with player names as codes' + (', without health and insurance sentences.' if security.hold_back_health() else '. Health and insurance sentences are sent too.')),
        ('backup', 'Backup', *_backup()),
    ]
    return [dict(zip(('id', 'label', 'state', 'text'), r)) for r in rows]


@api_view(['GET'])
@permission_classes([IsCoach])
def system_check(request):
    return Response({'checks': checks(request.user)})
