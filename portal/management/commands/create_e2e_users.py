from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

from accounts.roles import get_profile


class Command(BaseCommand):
    help = (
        "Create (or reset) the e2e_admin and e2e_rec accounts used by scripts/e2e-portals.mjs. "
        "For local testing only."
    )

    def add_arguments(self, parser):
        parser.add_argument("--password", default="Str0ng-Passw0rd!")

    def handle(self, *args, **options):
        User = get_user_model()
        for name, role, staff in (
            ("e2e_admin", "candidate", True),
            ("e2e_rec", "recruiter", False),
        ):
            user, _ = User.objects.get_or_create(
                username=name, defaults={"email": f"{name}@example.com"}
            )
            user.set_password(options["password"])
            user.is_staff = staff
            user.is_active = True
            user.save()
            profile = get_profile(user)
            profile.role = role
            profile.approved = True
            profile.save()
        self.stdout.write(self.style.SUCCESS("Created e2e_admin and e2e_rec."))
