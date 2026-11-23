import imaplib

from django.core.management.base import BaseCommand, CommandError

from portal.services.imap_replies import ImapNotConfigured, fetch


class Command(BaseCommand):
    help = (
        "Import candidates' email replies from the IMAP mailbox in .env into their "
        "conversations (run it every few minutes with Task Scheduler or cron)."
    )

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=200, help="Most messages to read.")

    def handle(self, *args, limit, **options):
        try:
            counts = fetch(limit)
        except ImapNotConfigured as error:
            raise CommandError(str(error)) from error
        except imaplib.IMAP4.error as error:
            raise CommandError(f"The mailbox refused the request: {error}") from error
        except OSError as error:
            raise CommandError(f"Could not reach the mailbox: {type(error).__name__}") from error
        summary = ", ".join(f"{count} {name}" for name, count in sorted(counts.items()))
        self.stdout.write(self.style.SUCCESS(summary or "No new messages."))
