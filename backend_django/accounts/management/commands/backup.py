"""Copy everything the team saved into one dated folder: python manage.py backup [--to FOLDER] [--no-film]

Safe while the app is running. The copy is opened and checked before the command says it worked.
"""
from django.core.management.base import BaseCommand, CommandError

from falcon import backup


class Command(BaseCommand):
    help = 'Make and check a backup of the database and files.'

    def add_arguments(self, parser):
        parser.add_argument('--to', help='another folder, for example on a USB drive')
        parser.add_argument('--no-film', action='store_true', help='leave out uploaded film, which can be large')

    def handle(self, *args, to=None, no_film=False, **options):
        try:
            path, info = backup.make(to, film=not no_film)
        except (ValueError, OSError) as error:
            raise CommandError(f'No backup was made. {error}') from None
        self.stdout.write(f"Backup made and checked: {path}\n{info['rows']} rows and {info['files']} files.")
        if info['encrypted']:
            self.stdout.write('Keep DATA_ENCRYPTION_KEY somewhere safe, apart from this folder. Without it the backup cannot be read.')
        else:
            self.stdout.write('WARNING: DATA_ENCRYPTION_KEY is not set, so anyone who opens this folder can read it.')
