"""API documentation made from the code itself: every /api/ route in the URLconf, its methods, who may use it (read from
the view's permission classes) and the first paragraph of its docstring. Nothing is written by hand, so a new route
shows up here as soon as it exists. Coaches only: /api/docs (a page) and /api/docs.json (OpenAPI 3.0)."""
import html
import inspect
import re

from django.http import HttpResponse, JsonResponse
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated

from accounts.permissions import IsCoach, IsLinkedPlayer

METHODS = ('get', 'post', 'put', 'patch', 'delete')
AREAS = {'accounts': 'Accounts and sign-in', 'ai': 'AI (Aivana)', 'boards': 'Strategy boards', 'chat': 'Chat', 'features': 'Team tools',
         'film': 'Film room', 'meetings': 'Meetings and homework', 'notes': 'Notes and settings', 'roster': 'Roster',
         'schedule': 'Schedule', 'falcon': 'System'}


def _path(prefix, pattern):
    route = prefix + str(pattern)
    route = re.sub(r'\(\?P<(\w+)>[^)]*\)', r'{\1}', route)                  # (?P<token>...) -> {token}
    route = re.sub(r'<(?:\w+:)?(\w+)>', r'{\1}', route)                    # <int:film_id> -> {film_id}
    return '/' + route.strip('^$').replace('\\.', '.')


def _view_class(callback):
    return getattr(callback, 'cls', None) or getattr(callback, 'view_class', None)


# The few plain Django views (sign-in and health) carry no permission classes, so who may use them is written here.
# A test fails when a plain view has no entry, so this list cannot fall behind the code.
PLAIN_ACCESS = {'health': 'Anyone (no sign-in)', 'csrf': 'Anyone (no sign-in)', 'login_view': 'Anyone (no sign-in)',
                'demo_view': 'Anyone, online demo only', 'demo_reset_view': 'Online demo visitors', 'join_view': 'Anyone with an invite code',
                'logout_view': 'Anyone (no sign-in)', 'me_view': 'Signed-in users', 'tour_view': 'Signed-in users'}


def _innermost(fn):
    while getattr(fn, '__wrapped__', None):
        fn = fn.__wrapped__
    return fn


def _plain_methods(fn):
    """The methods a plain view allows, read from Django's require_GET / require_POST / require_http_methods."""
    while fn is not None:
        for cell in getattr(fn, '__closure__', None) or ():
            value = cell.cell_contents
            if isinstance(value, (list, tuple)) and value and all(isinstance(v, str) and v.upper() in {m.upper() for m in METHODS} for v in value):
                return [v.upper() for v in value]
        fn = getattr(fn, '__wrapped__', None)
    return ['GET']


def _access(cls, callback=None):
    if cls is None:
        return PLAIN_ACCESS.get(_innermost(callback).__name__, 'Not listed')
    if not getattr(cls, 'authentication_classes', True) or any(p is AllowAny for p in cls.permission_classes):
        return 'Anyone (no sign-in)'
    perms = set(cls.permission_classes)
    if IsCoach in perms:
        return 'Coaches'
    if IsLinkedPlayer in perms:
        return 'Players'
    if perms <= {IsAuthenticated}:
        return 'Signed-in users (each sees only what their role allows)'
    return 'Signed-in users'


def _summary(callback):
    target = getattr(callback, 'cls', None)
    doc = (inspect.getdoc(target) if target else inspect.getdoc(_innermost(callback))) or ''
    doc = doc.split('\n\n')[0].replace('\n', ' ').strip()
    if doc and not doc.startswith(('Django', 'The base', 'Intentionally simple', 'Base class')):
        return doc
    name = getattr(target, '__name__', '') if target else _innermost(callback).__name__
    return name.replace('_', ' ').strip().capitalize()   # no docstring: the view's own name, e.g. "Film clips"


def routes():
    out = []

    def walk(patterns, prefix=''):
        for p in patterns:
            if isinstance(p, URLResolver):
                walk(p.url_patterns, prefix + str(p.pattern))
            elif isinstance(p, URLPattern):
                path = _path(prefix, p.pattern)
                if not path.startswith('/api/'):
                    continue
                cls = _view_class(p.callback)
                methods = [m.upper() for m in METHODS if hasattr(cls, m)] if cls is not None else _plain_methods(p.callback)
                module = (getattr(p.callback, '__module__', '') or '').split('.')[0]
                access = _access(cls, p.callback)
                if access.startswith('Anyone (') and '{token}' in path:
                    access = 'Anyone with the film-pack link'
                out.append({'path': path, 'methods': methods, 'access': access, 'summary': _summary(p.callback),
                            'area': AREAS.get(module, module.title() or 'Other'), 'params': re.findall(r'{(\w+)}', path)})
    walk(get_resolver().url_patterns)
    seen, unique = set(), []
    for r in sorted(out, key=lambda r: (r['area'], r['path'])):
        if r['path'] not in seen:
            seen.add(r['path']); unique.append(r)
    return unique


def openapi():
    paths = {}
    for r in routes():
        params = [{'name': n, 'in': 'path', 'required': True, 'schema': {'type': 'integer' if n.endswith('_id') and n != 'player_id' else 'string'}}
                  for n in r['params']]
        paths[r['path']] = {m.lower(): {'tags': [r['area']], 'summary': r['summary'] or f"{m} {r['path']}", 'parameters': params,
                                        'x-access': r['access'],
                                        'responses': {'200': {'description': 'OK (JSON)'}, '401': {'description': 'Please sign in.'},
                                                      '403': {'description': 'Not allowed for this role.'}}}
                            for m in r['methods']}
    return {'openapi': '3.0.3',
            'info': {'title': 'Falcon Follow-up API', 'version': '1',
                     'description': 'Made automatically from the code. Sign in first; changes need the X-CSRFToken header. '
                                    'Answers are JSON; errors are {"detail": "..."}.'},
            'paths': paths}


@api_view(['GET'])
@permission_classes([IsCoach])
def docs_json(request):
    """The API description in OpenAPI 3.0 format, made from the code."""
    return JsonResponse(openapi(), json_dumps_params={'indent': 1})


@api_view(['GET'])
@permission_classes([IsCoach])
def docs_page(request):
    """A readable page listing every API address, its methods and who may use it."""
    from .urls import CSP
    items = routes()
    areas = {}
    for r in items:
        areas.setdefault(r['area'], []).append(r)
    e = html.escape
    rows = ''.join(
        f'<details open><summary>{e(area)} <small>({len(rs)})</small></summary><table><thead><tr><th>Methods</th><th>Address</th>'
        f'<th>Who</th><th>What it does</th></tr></thead><tbody>'
        + ''.join(f"<tr><td>{''.join(f'<span class=m-{m.lower()}>{m}</span>' for m in r['methods'])}</td><td><code>{e(r['path'])}</code></td>"
                  f"<td>{e(r['access'])}</td><td>{e(r['summary'])}</td></tr>" for r in rs)
        + '</tbody></table></details>' for area, rs in areas.items())
    page = f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Falcon Follow-up API</title><style>
body{{font:15px/1.45 system-ui,sans-serif;margin:0 auto;max-width:1100px;padding:24px;color:#2b211c;background:#fffaf5}}
h1{{margin:0 0 4px}} p{{margin:4px 0 16px;color:#5b4a40}} details{{margin:14px 0;background:#fff;border:1px solid #eadfd6;border-radius:10px;padding:8px 12px}}
summary{{font-weight:600;cursor:pointer}} table{{border-collapse:collapse;width:100%;margin-top:8px}} th,td{{text-align:left;padding:6px 8px;border-top:1px solid #f0e6dd;vertical-align:top}}
th{{font-size:13px;color:#6b5a50}} code{{font-size:13px;word-break:break-all}} td span{{display:inline-block;font:600 11px monospace;padding:2px 6px;border-radius:5px;margin:0 4px 2px 0;background:#eee}}
.m-get{{background:#dcefe2!important}} .m-post{{background:#dfe8f7!important}} .m-put,.m-patch{{background:#f7ecd6!important}} .m-delete{{background:#f6dcdc!important}}
@media (max-width:700px){{th:nth-child(4),td:nth-child(4){{display:none}}}}
</style></head><body><h1>Falcon Follow-up API</h1>
<p>{len(items)} addresses, made automatically from the code, so this page always matches it. Sign in first; changes need the
<code>X-CSRFToken</code> header. Answers are JSON; errors are <code>{{"detail": "..."}}</code>. Machine-readable version:
<a href="/api/docs.json">/api/docs.json</a> (OpenAPI 3.0).</p>{rows}</body></html>'''
    response = HttpResponse(page, content_type='text/html; charset=utf-8')
    response['Content-Security-Policy'] = CSP
    response['Cache-Control'] = 'no-store'
    return response
