"""The activity log: who signed in, and what a coach opened, changed, shared or exported.

It stores the account, the time, what was done and an id (note 12, player p02), never any text. Players' private notes,
their pages and chats are left out on purpose: a coach must not learn from this list what a player does. Entries go
after KEEP_DAYS. It is a help for the team, not proof: whoever runs the server can change the database.
"""
import logging
import re
from datetime import timedelta

from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from .permissions import IsCoach

KEEP_DAYS = 180
REPEAT_MINUTES = 10   # the same person doing the same thing to the same item again is one line
SHOWN = 100
log = logging.getLogger('django.request')

SIGN = [   # for coaches and players
    ('POST', r'auth/(?:login|demo)', 'Signed in', None),
    ('POST', r'auth/join', 'Joined with an invite code', None),
    ('POST', r'auth/logout', 'Signed out', None),
]
COACH = [
    ('GET', r'notes/(\d+)', 'Opened', 'note'),
    ('POST', r'notes', 'Added', 'note'),
    ('PATCH', r'notes/(\d+)', 'Changed', 'note'),
    ('DELETE', r'notes/(\d+)', 'Deleted', 'note'),
    ('POST', r'notes/(\d+)/versions/\d+/restore', 'Went back to an older version of', 'note'),
    ('GET', r'players/(p\d+)/development', 'Opened', 'player'),
    ('POST', r'players', 'Added', 'player'),
    ('PATCH', r'players/(p\d+)', 'Changed', 'player'),
    ('POST', r'players/(p\d+)/skill-checks', 'Added a skill check for', 'player'),
    ('POST', r'meetings', 'Saved', 'meeting'),
    ('POST', r'meetings/import', 'Imported meetings', None),
    ('PATCH', r'meetings/([\w-]+)/items/[\w-]+', 'Changed a record in', 'meeting'),
    ('POST', r'events', 'Added', 'event'),
    ('PATCH', r'events/(\d+)', 'Changed', 'event'),
    ('DELETE', r'events/(\d+)', 'Deleted', 'event'),
    ('GET', r'events/export\.ics', 'Exported the calendar', None),
    ('GET', r'team/export', 'Downloaded all team data', None),
    ('POST', r'films', 'Added', 'film'),
    ('PATCH', r'films/(\d+)', 'Changed', 'film'),
    ('DELETE', r'films/(\d+)', 'Deleted', 'film'),
    ('POST', r'film-packs', 'Made a film pack link', None),
    ('POST', r'film-packs/(\d+)/revoke', 'Closed', 'film pack'),
    ('PUT', r'team/shares/(\w+/[\w-]+)', 'Changed who can see', 'shared item'),
    ('POST', r'strategy-boards', 'Saved', 'strategy board'),
    ('PUT', r'strategy-boards/([\w-]+)', 'Changed', 'strategy board'),
    ('POST', r'team/invites', 'Made an invite code', None),
    ('POST', r'team/invites/[\w-]+/revoke', 'Cancelled an invite code', None),
    ('PATCH', r'team/accounts/(\d+)', 'Changed', 'account'),
    ('PATCH', r'settings', 'Changed Settings', None),
]
RULES = [(m, re.compile(f'^/api/{p}$'), a, k, who) for who, group in (('any', SIGN), ('coach', COACH)) for m, p, a, k in group]


def match(method, path):
    for verb, pattern, action, kind, who in RULES:
        if verb == method and (hit := pattern.match(path)):
            return action, kind, (hit.group(1) if hit.groups() else None), who
    return None


def note(user, action, kind, item):
    from .models import Activity
    now = timezone.now()
    item = f'{kind} {item}'[:80] if kind and item else (kind or '')
    if Activity.objects.filter(user=user, action=action, item=item, at__gte=now - timedelta(minutes=REPEAT_MINUTES)).exists():
        return
    Activity.objects.create(user=user, action=action, item=item)


def prune():
    from .models import Activity
    return Activity.objects.filter(at__lt=timezone.now() - timedelta(days=KEEP_DAYS)).delete()[0]


class ActivityMiddleware:
    """Writes one line after a request that worked. Trouble with the log never stops the coach's work."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        found = match(request.method, request.path)
        if not found:
            return self.get_response(request)
        action, kind, item, who = found
        before = request.user if request.user.is_authenticated else None   # signing out forgets who it was
        response = self.get_response(request)
        if response.status_code >= 400:
            return response
        try:
            user = request.user if request.user.is_authenticated else before
            if user and (who == 'any' or user.role == 'coach'):
                made = getattr(response, 'data', None)
                note(user, action, kind, item or (made.get('id') if isinstance(made, dict) else None))
        except Exception:  # noqa: BLE001
            log.exception('The activity log could not be written')
        return response


@api_view(['GET'])
@permission_classes([IsCoach])
def activity(request):
    from backend.core import DEMO
    from .models import Activity
    prune()
    players = {p['id']: p['name'] for p in DEMO['players']}

    def what(row):
        kind, _, item = row.item.rpartition(' ')
        return f"{row.action} {players[item] if kind == 'player' and item in players else row.item}".strip()
    rows = Activity.objects.select_related('user').order_by('-at', '-id')[:SHOWN]
    return Response({'keep_days': KEEP_DAYS, 'entries': [
        {'at': r.at.isoformat(), 'who': (r.user.name or r.user.email) if r.user else 'A removed account', 'role': r.user.role if r.user else None, 'what': what(r)} for r in rows]})
