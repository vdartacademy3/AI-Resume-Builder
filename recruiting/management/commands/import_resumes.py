"""Bulk-import a folder of resumes into the talent pool.

Replaces the original parser's hard-coded ``folder_path`` bulk loader. Usage::

    python manage.py import_resumes path/to/folder --source "Campus drive" --recursive
"""

from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from recruiting.services.ingest import BULK_EXTENSIONS, expand_upload, ingest_item, summarize


class Command(BaseCommand):
    help = "Parse every PDF, DOCX, TXT, ZIP or CSV file in a folder into the talent pool."

    def add_arguments(self, parser):
        parser.add_argument("folder", help="Folder containing resume files")
        parser.add_argument("--source", default="Bulk import", help="Source label for the records")
        parser.add_argument("--recursive", action="store_true", help="Include sub-folders")

    def handle(self, *args, **options):
        folder = Path(options["folder"]).expanduser()
        if not folder.is_dir():
            raise CommandError(f"Folder not found: {folder}")
        pattern = "**/*" if options["recursive"] else "*"
        paths = sorted(
            path
            for path in folder.glob(pattern)
            if path.is_file() and path.suffix.lower() in BULK_EXTENSIONS
        )
        if not paths:
            raise CommandError("No PDF, DOCX, TXT, ZIP or CSV files were found.")

        outcomes = []
        for path in paths:
            for item in expand_upload(path.name, path.read_bytes()):
                outcome = ingest_item(item, source=options["source"])
                outcomes.append(outcome)
                label = outcome.name or outcome.error or ""
                style = self.style.ERROR if outcome.status == "error" else self.style.SUCCESS
                self.stdout.write(style(f"{outcome.status:9} {outcome.filename}  {label}"))
        counts = summarize(outcomes)["counts"]
        self.stdout.write(
            f"\nCreated {counts['created']}, updated {counts['updated']}, "
            f"duplicates {counts['duplicate']}, errors {counts['error']}."
        )
