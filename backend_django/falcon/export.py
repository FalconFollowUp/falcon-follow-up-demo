"""Download all team data: GET /api/team/export (coaches only) gives one ZIP with readable JSON for every area, CSV files
for players and homework, and the note photos, pen drawings and play pictures (decrypted). Film videos are added only
with ?film=1, because they can be very large.

Left out on purpose: players' private notes (the coach can't read them in the app either), chats the coach is not in,
password hashes, open invite codes and film-pack link tokens (they work like keys), and sign-in records."""
import csv
import io
import json
import tempfile
import zipfile
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.http import FileResponse
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes

from accounts.permissions import IsCoach
from backend import coach_logic as logic
from backend.core import DEMO

from . import filecrypt

# area file -> (app label, model names); every model of these apps must be listed here or in LEFT_OUT (a test checks).
AREAS = {
    'roster': ('roster', ['Player']),
    'notes': ('notes', ['Folder', 'Note', 'NoteVersion', 'NoteAttachment', 'InkStroke', 'Notification']),
    'settings': ('notes', ['Setting']),
    'meetings': ('meetings', ['Meeting', 'ExtractionRun', 'RecordEdit']),
    'schedule': ('schedule', ['Event', 'GameList', 'GamePlayer']),
    'film': ('film', ['Film', 'FilmPlayer', 'Clip', 'Playlist', 'PlaylistClip', 'FilmNote', 'FilmNotePlayer', 'QuickGrade', 'FilmSummary',
                      'PlayDiagram', 'DiagramPlayer', 'PositionSkill', 'SkillCheck', 'FilmPack']),
    'strategy-boards': ('boards', ['Board']),
    'shared-with-players': ('features', ['Share']),
    'ai-usage': ('ai', ['AiUsage']),
    'activity-log': ('accounts', ['Activity']),
}
LEFT_OUT = {('features', 'PlayerNote'): "players' private notes", ('chat', 'Block'): 'who blocked whom', ('chat', 'Report'): 'chat reports',
            ('accounts', 'Invite'): 'invite codes', ('accounts', 'Team'): 'nothing but the team name',
            ('accounts', 'User'): 'exported without password hashes, as accounts.json',
            ('chat', 'Chat'): "exported as chats.json, only the coach's own chats", ('chat', 'Member'): 'see chats.json',
            ('chat', 'Message'): 'see chats.json'}
HIDDEN_FIELDS = {('film', 'FilmPack'): {'token'}}


def _value(v):
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (bytes, memoryview)):
        return None
    return v


def _rows(model, hidden=()):
    fields = [f for f in model._meta.concrete_fields if f.name not in hidden]
    return [{f.attname: _value(f.value_from_object(obj)) for f in fields} for obj in model.objects.all().order_by('pk').iterator()]


def _chats(user):
    Chat, Member, Message = (apps.get_model('chat', n) for n in ('Chat', 'Member', 'Message'))
    out = []
    for chat in Chat.objects.filter(id__in=Member.objects.filter(user=user).values('chat_id')).order_by('id'):
        out.append({'id': chat.id, 'kind': chat.kind, 'name': chat.name, 'created_at': _value(chat.created_at),
                    'members': list(Member.objects.filter(chat=chat).values_list('user_id', flat=True)),
                    'messages': [{'id': m.id, 'from_user_id': m.user_id, 'text': None if m.deleted else m.body, 'deleted': m.deleted,
                                  'system': m.system, 'at': _value(m.created_at)} for m in Message.objects.filter(chat=chat).order_by('id')]})
    return out


def _csv(rows, columns):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=columns, extrasaction='ignore')
    writer.writeheader()
    writer.writerows(rows)
    return '\ufeff' + buffer.getvalue()   # the mark makes Excel read accents correctly


def _readme(stamp, film, counts):
    lines = [f'Falcon Follow-up: all team data, downloaded {stamp}.', '',
             'This file holds private information about your players, without encryption. Keep it somewhere safe',
             'and delete copies you no longer need.', '',
             'What is inside:',
             '- data/*.json: every area of the app, one file each, readable in any text editor.',
             '- players.csv and homework.csv: open in Excel or Google Sheets.',
             '- files/: note photos, pen drawings and play pictures.',
             f"- film/: {'uploaded game film.' if film else 'not included (tick Include film videos to add it).'}", '',
             'Left out on purpose:', *[f'- {why}' for (_, _), why in LEFT_OUT.items() if not why.startswith(('exported', 'see'))],
             '- chats you are not in, password hashes and film-pack link codes.', '',
             'Counts:', *[f'- {name}: {n}' for name, n in counts.items()]]
    return '\n'.join(lines) + '\n'


def build(user, film=False, target=None):
    """Write the ZIP to target (a binary file); returns the counts per area."""
    counts = {}
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, allowZip64=True) as z:
        def put_json(name, data):
            z.writestr(f'data/{name}.json', json.dumps(data, ensure_ascii=False, indent=1, default=str))
        for area, (label, names) in AREAS.items():
            data = {n: _rows(apps.get_model(label, n), HIDDEN_FIELDS.get((label, n), ())) for n in names}
            counts[area] = sum(len(v) for v in data.values())
            put_json(area, data)
        User = apps.get_model('accounts', 'User')
        accounts = [{'id': u.id, 'email': u.email, 'name': u.name, 'role': u.role, 'player_id': u.player_id, 'is_active': u.is_active}
                    for u in User.objects.order_by('id')]
        put_json('accounts', accounts); counts['accounts'] = len(accounts)
        chats = _chats(user)
        put_json('chats', chats); counts['chats'] = len(chats)
        players = DEMO['players']
        z.writestr('players.csv', _csv(players, ['id', 'name', 'number', 'position', 'position_group', 'nickname', 'season']))
        from meetings import store
        homework = logic.homework(store.all_meetings(), players, include_sensitive=True)
        z.writestr('homework.csv', _csv(homework, ['player_name', 'player_id', 'text', 'due_date', 'completed', 'meeting_id', 'status']))
        counts['homework'] = len(homework)
        Attachment, Diagram = apps.get_model('notes', 'NoteAttachment'), apps.get_model('film', 'PlayDiagram')
        saved = 0
        for a in Attachment.objects.all():
            path = Path(a.path)
            if path.is_file():
                z.writestr(f'files/notes/{a.note_id}/{a.kind}-{a.id}{path.suffix}', filecrypt.read_bytes(path)); saved += 1
        film_dir = Path(settings.FILM_DIR)
        for d in Diagram.objects.all():
            for kind, name in (('preview', d.preview_png_path), ('background', d.background_path)):
                if name and (film_dir / name).is_file():
                    z.writestr(f'files/plays/{d.id}-{kind}{Path(name).suffix}', filecrypt.read_bytes(film_dir / name)); saved += 1
        counts['files'] = saved
        if film:
            Film, videos = apps.get_model('film', 'Film'), 0
            for f in Film.objects.filter(source_type='upload').exclude(source_ref__isnull=True).exclude(source_ref=''):
                path = film_dir / f.source_ref
                if path.is_file():
                    with z.open(f'film/{f.id}-{Path(f.source_ref).name}', 'w', force_zip64=True) as out:
                        for block in filecrypt.read_range(path):
                            out.write(block)
                    videos += 1
            counts['film videos'] = videos
        stamp = timezone.localtime().strftime('%Y-%m-%d %H:%M')
        z.writestr('README.txt', _readme(stamp, film, counts))
    return counts


@api_view(['GET'])
@permission_classes([IsCoach])
def export(request):
    """Download all team data as one ZIP (add ?film=1 to include film videos)."""
    film = request.GET.get('film') in ('1', 'true', 'yes')
    spool = tempfile.SpooledTemporaryFile(max_size=64 * 1024 * 1024)
    build(request.user, film=film, target=spool)
    spool.seek(0)
    name = f"falcon-team-data-{timezone.localdate().isoformat()}.zip"
    response = FileResponse(spool, content_type='application/zip', as_attachment=True, filename=name)
    response['Cache-Control'] = 'no-store'
    return response
