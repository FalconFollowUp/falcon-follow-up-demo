"""Holds back health and insurance sentences before any text is sent to Aivana.

Code, not AI, decides: any sentence with a word such as injury, medical, trainer or insurance stays on this
computer. The coach still sees the whole note and can add a record for those sentences by hand."""
import re

from . import security
from .vocabulary import SENSITIVE_TAGS

# More ways to say it. Used only to decide what is sent, not how a saved record is marked.
_ALSO = re.compile(r"\b(hurt|sprain\w*|fractur\w*|concuss\w*|surger\w*|illnesses|doctors|doctor's|trainers|trainer's|medic(?:al|ally|ine|ines|ation|ations)|"
                   r"hospital\w*|diagnos\w*|prescri\w*|physical therap\w*|physio\w*|x-?rays?|mri|acl)\b", re.I)

_SENTENCE = re.compile(r'[^.!?\n]+(?:[.!?]+|$)', re.M)


def hold_back(text):
    """Return (text without health/insurance sentences, the sentences held back). Other sentences keep their exact words,
    so quotes from the AI still match the coach's original note."""
    kept, held = [], []
    for match in _SENTENCE.finditer(text or ''):
        sentence = match.group(0).strip()
        if not sentence:
            continue
        (held if is_health_or_insurance(sentence) else kept).append(sentence)
    if not held:
        return text, []
    return '\n'.join(kept), held


def is_health_or_insurance(sentence):
    return bool(SENSITIVE_TAGS.search(sentence) or _ALSO.search(sentence))


def held_count(text):
    """How many sentences of this text stay here when AI is used."""
    return len(hold_back(text)[1]) if security.hold_back_health() else 0


def sendable_all(value):
    """The same for every piece of text inside lists and dictionaries (titles, records, notes)."""
    if isinstance(value, dict):
        return {k: sendable_all(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [sendable_all(v) for v in value]
    return sendable(value) if isinstance(value, str) else value


def sendable(text):
    """The text as it may be sent to Aivana: without health and insurance sentences when the coach's setting is on."""
    return hold_back(text)[0] if security.hold_back_health() else text
