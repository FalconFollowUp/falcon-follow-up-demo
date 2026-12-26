"""Privacy protections for player data.

1. Encryption at rest: player names, notes, quotes and meeting records are stored encrypted
   (Fernet = AES-128-CBC + HMAC-SHA256) when DATA_ENCRYPTION_KEY is set in backend/.env.
   Values are marked "enc:v1:", so older plain rows stay readable until they are migrated
   (scripts/encrypt_existing_data.py).
2. Pseudonymization: before anything is sent to Aivana, player names, nicknames and jersey
   numbers are replaced with codes (P02a, P02b …); the answer is mapped back in code.
3. Private mode: when on (the default), the backend makes no Aivana calls at all.
"""
import json
import os
import re

PREFIX = 'enc:v1:'
_fernet = None
_fernet_key = None


def _cipher():
    """The Fernet cipher for DATA_ENCRYPTION_KEY, or None when no key is configured."""
    global _fernet, _fernet_key
    key = os.environ.get('DATA_ENCRYPTION_KEY', '').strip()
    if not key:
        return None
    if key != _fernet_key:
        from cryptography.fernet import Fernet
        _fernet, _fernet_key = Fernet(key.encode()), key
    return _fernet


def encryption_enabled():
    return _cipher() is not None


def seal(text):
    """Encrypt a text value for storage. None stays None. Without a key, text is stored as is."""
    if text is None:
        return None
    cipher = _cipher()
    if cipher is None or (isinstance(text, str) and text.startswith(PREFIX)):
        return text
    return PREFIX + cipher.encrypt(str(text).encode('utf-8')).decode('ascii')


def unseal(value):
    """Decrypt a stored value. Plain (older) values are returned unchanged."""
    if not isinstance(value, str) or not value.startswith(PREFIX):
        return value
    cipher = _cipher()
    if cipher is None:
        raise RuntimeError('This data is encrypted. Set DATA_ENCRYPTION_KEY in backend/.env to read it.')
    from cryptography.fernet import InvalidToken
    try:
        return cipher.decrypt(value[len(PREFIX):].encode('ascii')).decode('utf-8')
    except InvalidToken:
        raise RuntimeError('DATA_ENCRYPTION_KEY does not match the stored data.') from None


def dump(obj):
    """json.dumps + encryption, for JSON columns."""
    return seal(json.dumps(obj))


def load(value):
    """Decryption + json.loads, for JSON columns."""
    return json.loads(unseal(value))


# ---------------- Private mode ----------------
_private = {'on': True}


def set_private_mode(on):
    _private['on'] = bool(on)


def private_mode():
    return _private['on']


_hold_back = {'on': True}


def set_hold_back_health(on):
    _hold_back['on'] = bool(on)


def hold_back_health():
    """Health and insurance sentences stay here when AI is used (the coach's setting; on by default)."""
    return _hold_back['on']


# ---------------- Personal details before AI ----------------
# Phone numbers, student IDs, home addresses and birth dates are replaced with codes (PHONE1, STUDENTID1, ADDRESS1,
# BIRTHDATE1) before any text goes to the AI, and put back in the answer. Practice times, scores, yard lines, jersey
# numbers and meeting dates are left alone: a date only counts as a birth date when the words around it say so.
_MONTH = r'(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?'
_DATE = (r'(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|' + _MONTH + r'\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|'
         r'\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?' + _MONTH + r'(?:,?\s+\d{4})?|\d{1,2}[/.]\d{1,2})')
_STREET = r'(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl|Parkway|Pkwy|Highway|Hwy|Circle|Cir|Terrace|Ter|Trail|Trl)'
_PERSONAL = [
    ('BIRTHDATE', re.compile(r'(?:\b(?:born(?:\s+on)?|birthday(?:\s+is)?|b-?day(?:\s+is)?|birth\s*date(?:\s+is)?|date\s+of\s+birth(?:\s+is)?)|\bD\.?O\.?B\.?)\s*[:\-]?\s*(?:on\s+|is\s+)?(' + _DATE + r')', re.IGNORECASE)),
    ('ADDRESS', re.compile(r'\b(\d{1,6}\s+(?:[NSEW]\.?\s+)?(?!(?:Minute|Yard|Play|Point|Hour|Second|Rep)s?\b)(?:[A-Z][a-z]+\.?\s+){1,3}' + _STREET + r'\b\.?'
                           r'(?:,?\s*(?:Apt|Apartment|Unit|Suite|Ste|#)\.?\s*\w+)?(?:,\s*[A-Z][a-z]+(?:\s[A-Z][a-z]+)?)?(?:,?\s+[A-Z]{2}\b)?(?:\s+\d{5}(?:-\d{4})?)?)')),
    ('ADDRESS', re.compile(r'\b(P\.?\s?O\.?\s+Box\s+\d+)', re.IGNORECASE)),
    ('ADDRESS', re.compile(r'\b(?:lives\s+at|home\s+address(?:\s+is)?|address(?:\s+is)?)\s*:?\s+(\d{1,6}\s+[^.;\n]{2,60}?)(?=[.;\n]|$)', re.IGNORECASE)),
    ('STUDENTID', re.compile(r'(?:\b(?:student|school|BGSU|falcon)\s*(?:id|number|no\.?|#)|\bID\b|\bid\s*(?:number|no\.?|#))\s*(?:is\s+)?[:#]?\s*([A-Za-z]?\d[\d-]{4,11}\d)\b', re.IGNORECASE)),
    ('PHONE', re.compile(r'(?<![\w/])((?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4})(?![\w/])')),
    ('PHONE', re.compile(r'(?<![\w./-])(\+?1?\d{10})(?![\w/-]|\.\d)')),
    ('PHONE', re.compile(r'(?<![\w./:-])(\d{3}-\d{4})(?![\w/:-]|\.\d)')),
    ('STUDENTID', re.compile(r'(?<![\w.,$/-])(\d{8,9})(?![\w/-]|[.,]\d)')),
]


def mask_personal(text, code):
    """Replace phone numbers, student IDs, addresses and birth dates. code(kind, surface) returns the stand-in."""
    if not isinstance(text, str) or not text:
        return text
    for kind, pattern in _PERSONAL:
        text = pattern.sub(lambda m: m.group(0)[:m.start(1) - m.start(0)] + code(kind, m.group(1)) + m.group(0)[m.end(1) - m.start(0):], text)
    return text


# Roster names that are also everyday words count as names only when written with a capital ("Lane", not "running lane").
COMMON_WORDS = frozenset("""lane drew sky sage lake west ash frost moss birch cove wren reed brooks vale hart cam mo will mark
chase grant hunter bell young may rich guy art bill frank jay king rose ray joy faith hope wade page price miles brown green
white black long little cook baker best love hill wood stone rush robin finch alder rowan emery park field ward gray grey
penn marshall summer autumn river storm reign dash flash tank bear rocky sunny duke ace hunt bishop knight cross north south
east banks fox wolf lee case""".split())


# ---------------- Pseudonymization before AI ----------------
class Pseudonymizer:
    """Replaces every player name, first/last name, nickname and jersey reference with a code,
    and maps codes back afterwards. Each exact spelling gets its own code, so mapping back
    restores the coach's original words (and quotes still match the note)."""

    def __init__(self, players):
        self.players = [p for p in players if p.get('name')]
        self.to_code, self.to_text, self.counter = {}, {}, {}
        terms = []
        for p in self.players:
            parts = p['name'].split()
            names = {p['name'], *parts}
            if p.get('nickname'):
                names.add(p['nickname'])
            for n in names:
                if len(n) >= 2:
                    terms.append((n, p))
        terms.sort(key=lambda t: -len(t[0]))  # longest first: "Jordan Ellis" before "Jordan"
        self.name_re = re.compile(r'\b(' + '|'.join(re.escape(t[0]) for t in terms) + r')\b', re.IGNORECASE) if terms else None
        # Initials kept as nicknames ("ER", "TH") count only in capitals; "er" in a voice note is not a player.
        self.initials = {n.casefold() for n, p in terms if n == p.get('nickname') and n.isupper() and len(n) <= 3}
        owners = {}
        for n, p in terms:
            owners.setdefault(n.casefold(), {})[p['id']] = p
        # A name shared by two players (e.g. two "Jordan"s) gets a neutral code, so the model cannot pick one.
        self.owner = {k: (next(iter(v.values())) if len(v) == 1 else None) for k, v in owners.items()}
        self.by_number = {str(p['number']): p for p in self.players if p.get('number') is not None}
        self.jersey_re = re.compile(r'(#\s?|\bnumber\s|\bno\.\s?)(\d{1,2})\b', re.IGNORECASE)

    def _code(self, surface, player):
        if surface not in self.to_code:
            pid = player['id'].upper() if player else 'NAME'
            n = self.counter.get(pid, 0)
            self.counter[pid] = n + 1
            code = f'{pid}{chr(ord("a") + n % 26)}{"" if n < 26 else n // 26}'
            self.to_code[surface], self.to_text[code] = code, surface
        return self.to_code[surface]

    def mask_text(self, text):
        if not isinstance(text, str) or not text:
            return text
        text = mask_personal(text, self._personal_code)
        if self.name_re:
            text = self.name_re.sub(self._name, text)

        def jersey(m):
            p = self.by_number.get(m.group(2))
            return self._code(m.group(0), p) if p else m.group(0)
        return self.jersey_re.sub(jersey, text)

    def _name(self, m):
        word = m.group(0); key = word.casefold()
        if key in self.initials and word != word.upper():
            return word
        if key in COMMON_WORDS and not word[:1].isupper():
            return word  # "running lane", "drew a flag", "the cam angle" stay; "Lane", "Drew" and "Cam" are still masked
        return self._code(word, self.owner[key])

    def _personal_code(self, kind, surface):
        if surface not in self.to_code:
            n = self.counter.get(kind, 0) + 1
            self.counter[kind] = n
            self.to_code[surface], self.to_text[f'{kind}{n}'] = f'{kind}{n}', surface
        return self.to_code[surface]

    def mask(self, obj):
        """Mask a request body. Roster entries lose their name, nickname and number."""
        if isinstance(obj, dict):
            out = {}
            for k, v in obj.items():
                if k in ('nickname', 'number') and ('position' in obj or 'player_id' in obj or 'id' in obj):
                    continue  # identifying roster fields are not needed by the model
                out[k] = self.mask(v)
            return out
        if isinstance(obj, list):
            return [self.mask(v) for v in obj]
        if isinstance(obj, str):
            # Prompts are JSON text. Masking that text directly misses names after a line break (written "\n", so
            # "\nMarcus" has no word boundary) and accented names (written as "é" escapes), so the JSON is
            # decoded, masked value by value, and written again.
            if obj[:1] in '{[' and obj:
                try:
                    decoded = json.loads(obj)
                except ValueError:
                    decoded = None
                if isinstance(decoded, (dict, list)):
                    return json.dumps(self.mask(decoded), ensure_ascii=False)
            return self.mask_text(obj)
        return obj

    def unmask_text(self, text):
        if not self.to_text or not isinstance(text, str):
            return text
        pattern = re.compile(r'\b(' + '|'.join(re.escape(c) for c in sorted(self.to_text, key=len, reverse=True)) + r')\b')
        return pattern.sub(lambda m: self.to_text[m.group(0)], text)

    def unmask_json_text(self, text):
        """Map codes back inside raw JSON text (values are JSON-escaped)."""
        if not self.to_text:
            return text
        pattern = re.compile(r'\b(' + '|'.join(re.escape(c) for c in sorted(self.to_text, key=len, reverse=True)) + r')\b')
        return pattern.sub(lambda m: json.dumps(self.to_text[m.group(0)], ensure_ascii=False)[1:-1], text)

    def guidance(self):
        return ('Player names are replaced by codes such as P02a; treat each code as that player\'s name and copy codes exactly. '
                'The roster lists each player_id with its codes. Phone numbers, student IDs, addresses and birth dates are '
                'replaced by codes such as PHONE1, STUDENTID1, ADDRESS1 and BIRTHDATE1; copy them exactly and never guess the real value.')

    def roster_codes(self):
        codes = {}
        for surface, code in self.to_code.items():
            if re.match(r'P\d\d', code):
                codes.setdefault(code[:3].lower(), []).append(code)
        return codes
