"""BACKUP_DAILY=1: a checked backup every day while the app runs, keeping the newest BACKUP_KEEP of them.

No scheduler to install: a small background thread, like the demo's nightly reset. Off by default, and never in the
online demo. Only backups this thread made are ever deleted; the ones a person made with manage.py backup stay.
"""
import logging
import threading
import time
from datetime import datetime, timedelta

from django.conf import settings

from . import backup

log = logging.getLogger('django.request')
CHECK_EVERY = 3600
_started = False


def wanted():
    return settings.BACKUP_DAILY and not settings.DEMO_MODE and settings.DATABASES['default']['ENGINE'].endswith('sqlite3')


def run_if_due(now=None):
    """Makes today's backup when the newest one (made by hand or not) is a day old. Returns its folder or None."""
    last = backup.latest()
    if last and (now or datetime.now()) - last < timedelta(days=1):
        return None
    path, _ = backup.make(film=settings.BACKUP_FILM, auto=True)
    backup.drop_old(settings.BACKUP_KEEP)
    return path


def _loop():
    from django.db import close_old_connections, connection
    time.sleep(30)   # let the app start first
    while True:
        try:
            close_old_connections()
            run_if_due()
        except Exception:  # keep serving; Settings shows that the last backup is getting old
            log.exception('The daily backup failed')
        finally:
            connection.close()
        time.sleep(CHECK_EVERY)


def start_daily_backup():
    global _started
    if wanted() and not _started:
        _started = True
        threading.Thread(target=_loop, name='daily-backup', daemon=True).start()
