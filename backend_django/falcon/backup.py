"""One-folder backups of everything the team saved: the database and the note, pen and film files.

Used by `python manage.py backup` and by the System check in Settings. The encryption key is never copied: a backup
without its key can't be read, which protects it if the folder is lost, and also means the key must be kept safe separately.
"""
import json
import shutil
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

from django.conf import settings
from django.db import connection

PART = '.part'   # a folder with this ending is an unfinished backup


def folder():
    return Path(settings.BACKUP_DIR)


def _counts(db):
    tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {t: db.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0] for t in tables}


def check(path):
    """Opens the copied database read-only and returns its row counts; raises when it is damaged or incomplete."""
    path = Path(path)
    saved = json.loads((path / 'backup.json').read_text('utf-8')) if (path / 'backup.json').is_file() else None
    with closing(sqlite3.connect(f"{(path / 'database.sqlite3').resolve().as_uri()}?mode=ro", uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise ValueError('The copied database is damaged.')
        counts = _counts(db)
    if saved and saved['rows'] != sum(counts.values()):
        raise ValueError('The copied database does not match what was saved.')
    if saved and saved['files'] != _files(path):
        raise ValueError('Some files are missing from this backup.')
    return counts


def _files(path):
    return sum(1 for part in ('note-files', 'film') for f in (path / part).rglob('*') if f.is_file())


def make(target=None, film=True, auto=False):
    """Makes and checks one new dated backup folder. Never overwrites an older one."""
    from backend import security
    if connection.vendor != 'sqlite':
        raise ValueError('This command copies the SQLite database. For PostgreSQL use pg_dump or the host\'s own backups.')
    base = Path(target) if target else folder()
    now = datetime.now().replace(microsecond=0)
    done = base / f"falcon-backup-{now:%Y-%m-%d-%H%M%S}"
    work = done.with_name(done.name + PART)
    if done.exists() or work.exists():
        raise ValueError('A backup with this name exists already. Wait a second and try again.')
    work.mkdir(parents=True)
    try:
        connection.ensure_connection()
        with closing(sqlite3.connect(work / 'database.sqlite3')) as copy:
            connection.connection.backup(copy)   # SQLite's own copy: safe while the app is running
        sources = [('note-files', settings.NOTE_FILES_DIR)] + ([('film', settings.FILM_DIR)] if film else [])
        for name, source in sources:
            if Path(source).is_dir():
                shutil.copytree(source, work / name)
        rows = sum(check(work).values())
        info = {'made_at': now.isoformat(), 'rows': rows, 'files': _files(work), 'film': film, 'auto': auto, 'encrypted': security.encryption_enabled()}
        (work / 'backup.json').write_text(json.dumps(info, indent=2), 'utf-8')
        check(work)
        work.rename(done)
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)   # only the unfinished folder made above
        raise
    return done, info


def _info(path):
    try:
        info = json.loads((path / 'backup.json').read_text('utf-8'))
        return {**info, 'made_at': datetime.fromisoformat(info['made_at'])}
    except (ValueError, KeyError, TypeError, OSError):
        return None


def drop_old(keep):
    """Deletes the oldest automatic backups beyond the newest `keep`. Backups a person made are never touched."""
    mine = [p for p in sorted(folder().glob('falcon-backup-*'), reverse=True) if not p.name.endswith(PART) and (_info(p) or {}).get('auto') is True]
    for path in mine[max(1, keep):]:
        shutil.rmtree(path)


def latest():
    """When the newest finished backup in the usual folder was made, or None."""
    for path in sorted(folder().glob('falcon-backup-*'), reverse=True):
        info = None if path.name.endswith(PART) else _info(path)
        if info:
            return info['made_at']
    return None
