"""Which talent-pool resumes and screenings a user may see, and each organisation's pool status.

* Resumes a recruiter uploads belong to that recruiter's organisation (``organization``).
* Resumes candidates upload themselves (``owner`` set) are visible to every organisation, but each
  organisation keeps its own new / screened / shortlisted / not selected status for them
  (``PoolStatus``), so one company's decisions never show up for another.
* Administrators (staff) see everything; their status changes act on the resume itself.
"""

from __future__ import annotations

from django.db.models import Case, CharField, F, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from accounts.orgs import org_id_of

from ..models import CandidateResume, EmailLog, PoolStatus, ScreeningRun

NEW = CandidateResume.Status.NEW


def pool_for(user):
    """Resumes the user may see, each annotated with ``org_status`` for the user's organisation."""
    queryset = CandidateResume.objects.all()
    org_id = None if user.is_staff else org_id_of(user)
    if not user.is_staff:
        queryset = queryset.filter(Q(organization_id=org_id or -1) | Q(owner__isnull=False))
    return with_status(queryset, org_id)


def with_status(queryset, org_id: int | None):
    """Annotate ``org_status``: the row's status for uploads, the organisation's own otherwise."""
    if org_id is None:
        return queryset.annotate(org_status=F("status"))
    own = PoolStatus.objects.filter(organization_id=org_id, resume=OuterRef("pk")).values("status")[
        :1
    ]
    return queryset.annotate(
        org_status=Case(
            When(owner__isnull=True, then=F("status")),
            default=Coalesce(Subquery(own, output_field=CharField()), Value(NEW)),
            output_field=CharField(),
        )
    )


def status_of(resume, org_id: int | None) -> str:
    annotated = getattr(resume, "org_status", None)
    if annotated:
        return annotated
    if org_id is None or resume.owner_id is None:
        return resume.status
    row = PoolStatus.objects.filter(organization_id=org_id, resume=resume).first()
    return row.status if row else NEW


def update_status(ids, org_id: int | None, new_status: str, *, only_from=None, unless=None) -> int:
    """Set the status of resumes for an organisation.

    ``only_from``: change only resumes currently in one of these statuses.
    ``unless``: leave resumes already in one of these statuses alone.
    """
    ids = list(ids)
    now = timezone.now()
    shared = CandidateResume.objects.filter(pk__in=ids)
    if org_id is not None:
        shared = shared.filter(owner__isnull=True)
    if only_from:
        shared = shared.filter(status__in=only_from)
    if unless:
        shared = shared.exclude(status__in=unless)
    changed = shared.update(status=new_status, status_updated_at=now)
    if org_id is None:
        return changed
    owned = list(
        CandidateResume.objects.filter(pk__in=ids, owner__isnull=False).values_list("pk", flat=True)
    )
    if not owned:
        return changed
    # Two queries whatever the number of resumes: create missing rows, then update in bulk.
    PoolStatus.objects.bulk_create(
        [PoolStatus(organization_id=org_id, resume_id=resume_id) for resume_id in owned],
        ignore_conflicts=True,
    )
    rows = PoolStatus.objects.filter(organization_id=org_id, resume_id__in=owned).exclude(
        status=new_status
    )
    if only_from:
        rows = rows.filter(status__in=only_from)
    if unless:
        rows = rows.exclude(status__in=unless)
    return changed + rows.update(status=new_status, updated_at=now)


def statuses_for(org_id: int | None, resume_ids) -> dict | None:
    """The organisation's status for each candidate-owned resume (None for administrators)."""
    if org_id is None:
        return None
    return dict(
        PoolStatus.objects.filter(
            organization_id=org_id, resume_id__in=list(resume_ids)
        ).values_list("resume_id", "status")
    )


def runs_for(user):
    if user.is_staff:
        return ScreeningRun.objects.all()
    return ScreeningRun.objects.filter(organization_id=org_id_of(user) or -1)


def emails_for(user):
    if user.is_staff:
        return EmailLog.objects.all()
    return EmailLog.objects.filter(organization_id=org_id_of(user) or -1)
