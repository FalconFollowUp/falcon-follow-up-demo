"""The public online demo (DEMO_MODE=1).

- Only made-up data: a fresh synthetic team, seeded at every start and every night (manage.py reset_demo).
- "View as coach" / "View as player" buttons sign in to the demo accounts without a password.
- Private mode is forced on and no Aivana key is set on the server, so no AI call can be made.
- Uploads, deleting, invites, sign-ups and account changes are refused, so visitors can look around and try
  things that are undone at the next reset, but cannot put files or real data on the server.
- Each visitor works on a private copy of the made-up team (sandbox.py), with "Reset my demo".
- Voice and video calls are off: across the internet they need a TURN relay server, which the free demo does not have.
"""
import json
import re

from django.conf import settings
from django.http import JsonResponse

DEMO_TEAM_NAME = 'Demo Hawks (made-up team)'
# Demo accounts use example.com addresses (a domain reserved for examples), with no school or real person.
DEMO_EMAILS = {'coach': 'coach@demo.example.com', 'player': 'jordan@demo.example.com', 'taylor': 'taylor@demo.example.com'}
CALLS_OFF = 'Calls are off in the online demo: calls across the internet need a TURN relay server, which this free demo does not have.'

# Each message says why that one action is off, and what works instead.
NO_FILES = 'the public demo does not store files from visitors.'
READING_OFF = 'Turning handwriting or photos into text uses live AI, which is off in the online demo. Type the note instead to try Recap.'
FILM_OFF = f'Uploading video is off in the online demo: {NO_FILES} You can paste a video link instead.'
RECORDING_OFF = f'Uploading recordings is off in the online demo: {NO_FILES}'
NOTE_PHOTO_OFF = f'Saving photos is off in the online demo: {NO_FILES} Remove the photo to save the rest of your note.'
PROFILE_PHOTO_OFF = f'Profile photos are off in the online demo: {NO_FILES}'
PLAYER_PHOTO_OFF = f'Player photos are off in the online demo: {NO_FILES} Remove the photo to save the other changes.'
DELETE_OFF = 'Deleting is off in the online demo. To undo your changes, open the Demo label and choose Reset my demo.'
MEMBERS_OFF = 'Leaving a group or removing people is off in the online demo. To undo your changes, open the Demo label and choose Reset my demo.'
INVITES_OFF = 'Invite codes are off in the online demo, because new accounts cannot be created here.'
LINKS_OFF = 'Changing which player an account belongs to is off in the online demo, because the demo accounts are fixed.'
SIGNUP_OFF = 'Creating an account is off in the online demo. Use View as coach or View as player instead.'

VIDEO_UPLOAD = re.compile(r'^/api/films/\d+/upload$')
GROUP_MEMBER = re.compile(r'^/api/chat/chats/\d+/members/\d+$')
INVITES = re.compile(r'^/api/team/invites(/.*)?$')
ACCOUNT_LINKS = re.compile(r'^/api/team/accounts(/.*)?$')
PLAYERS = re.compile(r'^/api/players(/p\d+)?$')


def on():
    return bool(getattr(settings, 'DEMO_MODE', False))


def refuse(message):
    return JsonResponse({'detail': message, 'demo': True}, status=403)


def _json(request):
    try:
        data = json.loads(request.body or b'{}')
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _has_photo(data):
    return any(isinstance(a, dict) and a.get('kind') == 'photo' for a in data.get('attachments') or [])


def check(request):
    """None when the request is fine in the demo, otherwise the 403 to send."""
    path, method = request.path, request.method
    if path.startswith('/admin'):
        return JsonResponse({'detail': 'Not found.'}, status=404)
    if not path.startswith('/api/') or method in ('GET', 'HEAD', 'OPTIONS'):
        return None
    if method == 'DELETE':
        return refuse(MEMBERS_OFF if GROUP_MEMBER.match(path) else DELETE_OFF)
    if path == '/api/notes/transcribe':
        return refuse(READING_OFF)
    if path == '/api/voice/separate':
        return refuse(RECORDING_OFF)
    # Adding a film with a file is refused before the film is made, so no empty film is left in the library.
    if VIDEO_UPLOAD.match(path) or (path == '/api/films' and _json(request).get('source_type') == 'upload'):
        return refuse(FILM_OFF)
    if path == '/api/auth/join':
        return refuse(SIGNUP_OFF)
    if INVITES.match(path):
        return refuse(INVITES_OFF)
    if ACCOUNT_LINKS.match(path):
        return refuse(LINKS_OFF)
    if PLAYERS.match(path) and _json(request).get('photo'):
        return refuse(PLAYER_PHOTO_OFF)
    if path == '/api/me/profile' or path.startswith('/api/auth/password'):
        return refuse('Account changes are off in the online demo.')
    if path.startswith('/api/notes') and _has_photo(_json(request)):
        return refuse(NOTE_PHOTO_OFF)
    if path == '/api/settings':
        data = _json(request)
        if (data.get('privacy') or {}).get('private_mode') is False:
            return refuse('Private mode stays on in the online demo, because the demo makes no AI calls.')
        if (data.get('profile') or {}).get('photo'):
            return refuse(PROFILE_PHOTO_OFF)
    return None


class DemoGuardMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if on():
            refused = check(request)
            if refused is not None:
                return refused
        return self.get_response(request)
