"""Put existing recruiters and their data into organisation workspaces.

Recruiters with a company address join the organisation of their email domain; recruiters with a
personal address (Gmail and similar) get a personal workspace. Job posts, uploaded resumes,
screenings and pool emails follow the recruiter who created them. Pool statuses that were set on
resumes candidates uploaded themselves are copied to every organisation that screened them.
"""

from django.db import migrations

FREE = {
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.in", "yahoo.co.uk", "ymail.com",
    "rocketmail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "live.in",
    "msn.com", "aol.com", "icloud.com", "me.com", "mac.com", "protonmail.com", "proton.me",
    "pm.me", "gmx.com", "gmx.de", "mail.com", "zoho.com", "zohomail.com", "yandex.com",
    "yandex.ru", "rediffmail.com", "tutanota.com", "fastmail.com", "hey.com", "qq.com", "163.com",
    "126.com", "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
}  # fmt: skip


def assign(apps, schema_editor):
    Profile = apps.get_model("accounts", "Profile")
    Organization = apps.get_model("accounts", "Organization")
    JobPost = apps.get_model("portal", "JobPost")
    CandidateResume = apps.get_model("recruiting", "CandidateResume")
    ScreeningRun = apps.get_model("recruiting", "ScreeningRun")
    ScreeningResult = apps.get_model("recruiting", "ScreeningResult")
    EmailLog = apps.get_model("recruiting", "EmailLog")
    PoolStatus = apps.get_model("recruiting", "PoolStatus")

    org_by_user = {}
    for profile in Profile.objects.filter(role="recruiter").select_related("user"):
        user = profile.user
        if user.is_staff:
            continue
        email = (user.email or "").lower()
        domain = email.rsplit("@", 1)[-1] if "@" in email else ""
        if domain and "." in domain and domain not in FREE:
            label = domain.split(".")[0]
            organization, _ = Organization.objects.get_or_create(
                domain=domain, defaults={"name": label.replace("-", " ").title()}
            )
        else:
            organization = Organization.objects.create(
                name=f"{user.username}'s workspace", domain=""
            )
        profile.organization = organization
        profile.save(update_fields=["organization"])
        org_by_user[user.pk] = organization

    for job in JobPost.objects.filter(organization__isnull=True):
        if job.recruiter_id in org_by_user:
            job.organization = org_by_user[job.recruiter_id]
            job.save(update_fields=["organization"])
    for resume in CandidateResume.objects.filter(owner__isnull=True, organization__isnull=True):
        if resume.uploaded_by_id in org_by_user:
            resume.organization = org_by_user[resume.uploaded_by_id]
            resume.save(update_fields=["organization"])
    for run in ScreeningRun.objects.filter(organization__isnull=True):
        if run.created_by_id in org_by_user:
            run.organization = org_by_user[run.created_by_id]
            run.save(update_fields=["organization"])
    for log in EmailLog.objects.filter(organization__isnull=True):
        if log.sent_by_id in org_by_user:
            log.organization = org_by_user[log.sent_by_id]
            log.save(update_fields=["organization"])

    for resume in CandidateResume.objects.filter(owner__isnull=False).exclude(status="new"):
        org_ids = set(
            ScreeningResult.objects.filter(resume=resume, run__organization__isnull=False)
            .values_list("run__organization", flat=True)
            .distinct()
        )
        for org_id in org_ids:
            PoolStatus.objects.get_or_create(
                organization_id=org_id, resume=resume, defaults={"status": resume.status}
            )


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0004_organization_profile_organization"),
        ("portal", "0004_jobpost_organization"),
        ("recruiting", "0002_candidateresume_organization_emaillog_organization_and_more"),
    ]

    operations = [migrations.RunPython(assign, migrations.RunPython.noop)]
