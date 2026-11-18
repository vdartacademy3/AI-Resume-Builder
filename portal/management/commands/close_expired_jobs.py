from django.core.management.base import BaseCommand

from portal.services.lifecycle import close_expired_jobs


class Command(BaseCommand):
    help = "Close job posts whose closing date has passed (also done automatically on read)."

    def handle(self, *args, **options):
        closed = close_expired_jobs()
        self.stdout.write(self.style.SUCCESS(f"Closed {closed} expired job posts."))
