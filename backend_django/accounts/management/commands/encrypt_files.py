"""Encrypt note photos, pen drawings, play pictures and film videos saved before file encryption (or without a key).
Files that are already encrypted are left alone, so it is safe to run more than once."""
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from falcon import filecrypt


class Command(BaseCommand):
    help = 'Encrypt uploaded files that are still stored as plain files.'

    def handle(self, *args, **opts):
        total = 0
        for name, folder in (('note files', settings.NOTE_FILES_DIR), ('film', settings.FILM_DIR)):
            try:
                done = filecrypt.encrypt_folder(folder)
            except RuntimeError as error:
                raise CommandError(str(error)) from None
            total += done
            self.stdout.write(f'{name}: {done} file(s) encrypted')
        self.stdout.write(self.style.SUCCESS(f'Done: {total} file(s) encrypted.'))
