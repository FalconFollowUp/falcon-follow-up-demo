"""Uploaded files encrypted at rest: note photos, pen drawings, play pictures and film videos.

With DATA_ENCRYPTION_KEY set, each file is stored as AES-256-GCM in 1 MiB pieces, so a video can still jump to any point
(only the pieces asked for are decrypted). The file key is derived from DATA_ENCRYPTION_KEY, so the same key that opens
the database opens the files, and a backup needs nothing else. Files saved before this, or without a key, are plain and
stay readable; `manage.py encrypt_files` encrypts them.

Layout: MAGIC (8) | file id (16) | plain size (8) | pieces: nonce (12) + ciphertext + tag (16). Each piece is bound to the
file id, its number and whether it is the last one, so pieces cannot be swapped, reordered or cut off unnoticed."""
import os
import shutil
import struct
from pathlib import Path

from backend import security

MAGIC = b'FALCONF1'
PIECE = 1 << 20
HEADER = len(MAGIC) + 16 + 8
OVERHEAD = 12 + 16
_keys = {}


def _aead():
    cipher = security._cipher()
    if cipher is None:
        return None
    raw = os.environ.get('DATA_ENCRYPTION_KEY', '').strip()
    if raw not in _keys:
        from cryptography.hazmat.primitives import hashes
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        from cryptography.hazmat.primitives.kdf.hkdf import HKDF
        key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b'falcon file encryption v1').derive(raw.encode())
        _keys.clear(); _keys[raw] = AESGCM(key)
    return _keys[raw]


def _aad(file_id, index, last):
    return file_id + struct.pack('>QB', index, 1 if last else 0)


def is_sealed(path):
    with open(path, 'rb') as handle:
        return handle.read(len(MAGIC)) == MAGIC


def _need_key():
    aead = _aead()
    if aead is None:
        raise RuntimeError('This file is encrypted. Set DATA_ENCRYPTION_KEY to open it.')
    return aead


def _write_sealed(chunks, target):
    """chunks: iterable of bytes of any size. Writes the encrypted file; returns the plain size."""
    aead = _aead()
    file_id = os.urandom(16)
    size, index, pending = 0, 0, b''
    with open(target, 'wb') as out:
        out.write(MAGIC + file_id + b'\0' * 8)
        def put(piece, last):
            nonce = os.urandom(12)
            out.write(nonce + aead.encrypt(nonce, piece, _aad(file_id, index, last)))
        for chunk in chunks:
            pending += chunk
            size += len(chunk)
            while len(pending) > PIECE:
                put(pending[:PIECE], False); pending = pending[PIECE:]; index += 1
        if pending or size == 0:
            put(pending, True)
        out.seek(len(MAGIC) + 16)
        out.write(struct.pack('>Q', size))
    return size


def _file_chunks(path):
    with open(path, 'rb') as handle:
        while block := handle.read(PIECE):
            yield block


def write_bytes(path, data):
    """Save bytes, encrypted when a key is set."""
    path = Path(path)
    if _aead() is None:
        path.write_bytes(data)
    else:
        _write_sealed([data], path)


def store(source, target):
    """Move a plain file (an upload streamed to a temp file) into place, encrypting it when a key is set."""
    source, target = Path(source), Path(target)
    if _aead() is None:
        source.replace(target)
        return
    part = target.with_name(target.name + '.sealing')
    try:
        _write_sealed(_file_chunks(source), part)
        part.replace(target)
    finally:
        part.unlink(missing_ok=True)
    source.unlink(missing_ok=True)


def plain_size(path):
    if not is_sealed(path):
        return Path(path).stat().st_size
    with open(path, 'rb') as handle:
        handle.seek(len(MAGIC) + 16)
        return struct.unpack('>Q', handle.read(8))[0]


def read_range(path, start=0, end=None):
    """Yield the plain bytes start..end (inclusive), decrypting only the pieces needed."""
    size = plain_size(path)
    end = size - 1 if end is None else min(end, size - 1)
    if start > end:
        return
    if not is_sealed(path):
        with open(path, 'rb') as handle:
            handle.seek(start); left = end - start + 1
            while left > 0 and (block := handle.read(min(PIECE, left))):
                left -= len(block); yield block
        return
    aead = _need_key()
    from cryptography.exceptions import InvalidTag
    pieces = max(1, -(-size // PIECE))
    with open(path, 'rb') as handle:
        file_id = handle.read(HEADER)[len(MAGIC):len(MAGIC) + 16]
        for index in range(start // PIECE, end // PIECE + 1):
            last = index == pieces - 1
            handle.seek(HEADER + index * (PIECE + OVERHEAD))
            want = (size - index * PIECE if last else PIECE) + OVERHEAD
            stored = handle.read(want)
            if len(stored) != want:
                raise RuntimeError('This file could not be decrypted: it is incomplete.')
            try:
                piece = aead.decrypt(stored[:12], stored[12:], _aad(file_id, index, last))
            except InvalidTag:
                raise RuntimeError('This file could not be decrypted: the key is different or the file was changed.') from None
            lo = start - index * PIECE if index == start // PIECE else 0
            hi = end - index * PIECE + 1 if index == end // PIECE else len(piece)
            yield piece[lo:hi]


def read_bytes(path):
    return b''.join(read_range(path))


def decrypt_to(path, target):
    """A plain copy for tools that need a real file (ffmpeg)."""
    with open(target, 'wb') as out:
        for block in read_range(path):
            out.write(block)


def encrypt_folder(folder):
    """Encrypt every plain file in a folder (and below). Returns how many were encrypted."""
    if _aead() is None:
        raise RuntimeError('Set DATA_ENCRYPTION_KEY first.')
    done = 0
    for path in sorted(Path(folder).rglob('*')):
        if path.is_file() and not path.name.startswith('.incoming') and not any(t in path.name for t in ('.part', '.sealing', '.plain')) and not is_sealed(path):
            copy = path.with_name(path.name + '.plain')
            shutil.copy2(path, copy)
            store(copy, path)
            done += 1
    return done
