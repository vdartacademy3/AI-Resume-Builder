"""Recruiter talent pool: upload, browse, review, export and delete resumes."""

from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsRecruiter

from ..serializers import (
    CandidateResumeDetailSerializer,
    CandidateResumeListSerializer,
    DriveImportSerializer,
    ResumeStatusSerializer,
)
from ..services import drive
from ..services.excel import pool_workbook
from ..serializers import scope_context
from ..services.ingest import ingest_item, ingest_uploads, summarize
from ..services.scope import pool_for, update_status
from .common import StandardPagination, create_builder_resume, resume_file_response, xlsx_response

RECRUITER = [permissions.IsAuthenticated, IsRecruiter]
ORDERING = {
    "newest": "-created_at",
    "oldest": "created_at",
    "name": "name",
    "experience": "-experience_months",
}


def _number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def filtered_resumes(params, user):
    queryset = pool_for(user).select_related("owner__candidate_profile")
    search = params.get("search", "").strip()
    if search:
        queryset = queryset.filter(
            Q(name__icontains=search)
            | Q(email__icontains=search)
            | Q(phone__icontains=search)
            | Q(location__icontains=search)
            | Q(original_filename__icontains=search)
            | Q(skills__icontains=search)
            | Q(predicted_category__icontains=search)
        )
    if params.get("location"):
        queryset = queryset.filter(location__icontains=params["location"].strip())
    if params.get("certification"):
        queryset = queryset.filter(certifications__icontains=params["certification"].strip())
    if params.get("category"):
        queryset = queryset.filter(predicted_category__iexact=params["category"].strip())
    if params.get("education"):
        term = params["education"].strip()
        queryset = queryset.filter(
            Q(highest_education__icontains=term)
            | Q(qualification__icontains=term)
            | Q(education__icontains=term)
        )
    min_years = _number(params.get("min_experience"))
    if min_years:
        queryset = queryset.filter(experience_months__gte=round(min_years * 12))
    max_years = _number(params.get("max_experience"))
    if max_years is not None and params.get("max_experience") != "":
        queryset = queryset.filter(experience_months__lte=round(max_years * 12))
    if params.get("origin") == "portal":
        queryset = queryset.filter(owner__isnull=False)
    elif params.get("origin") == "uploaded":
        queryset = queryset.filter(owner__isnull=True)
    if params.get("status"):
        queryset = queryset.filter(org_status=params["status"])
    if params.get("qualification"):
        queryset = queryset.filter(qualification=params["qualification"])
    if params.get("source"):
        queryset = queryset.filter(source=params["source"])
    if params.get("skill"):
        queryset = queryset.filter(skills__icontains=f'"{params["skill"].strip()}"')
    ids = params.get("ids", "")
    if ids:
        id_list = [int(value) for value in ids.split(",") if value.strip().isdigit()]
        queryset = queryset.filter(pk__in=id_list)
    return queryset.order_by(ORDERING.get(params.get("ordering", ""), "-created_at"))


class ResumeListView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        queryset = filtered_resumes(request.query_params, request.user)
        paginator = StandardPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(
            CandidateResumeListSerializer(page, many=True, context=scope_context(request.user)).data
        )


class ResumeUploadView(APIView):
    permission_classes = RECRUITER
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "recruiting_upload"

    def post(self, request):
        files = request.FILES.getlist("files")
        if not files:
            return Response(
                {"error": "Choose at least one file to upload."}, status=status.HTTP_400_BAD_REQUEST
            )
        limit = settings.RESUME_MAX_FILES_PER_UPLOAD
        if len(files) > limit:
            return Response(
                {"error": f"Upload at most {limit} files at a time (use a ZIP for more)."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        source = (request.data.get("source") or "Upload").strip() or "Upload"
        outcomes = ingest_uploads(files, uploaded_by=request.user, source=source)
        result = summarize(outcomes)
        succeeded = (
            result["counts"]["created"]
            + result["counts"]["updated"]
            + result["counts"]["duplicate"]
        )
        code = status.HTTP_201_CREATED if succeeded else status.HTTP_400_BAD_REQUEST
        return Response(result, status=code)


class DriveImportView(APIView):
    permission_classes = RECRUITER
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "recruiting_upload"

    def post(self, request):
        if not settings.GOOGLE_DRIVE_IMPORT_ENABLED:
            return Response(
                {"error": "Google Drive import is disabled on this server."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        serializer = DriveImportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            items = drive.download_items(serializer.validated_data["url"])
        except drive.DriveImportError as error:
            return Response({"error": str(error)}, status=status.HTTP_400_BAD_REQUEST)
        source = (serializer.validated_data.get("source") or "Google Drive").strip()
        outcomes = [ingest_item(item, uploaded_by=request.user, source=source) for item in items]
        return Response(summarize(outcomes), status=status.HTTP_201_CREATED)


class ResumeDetailView(APIView):
    permission_classes = RECRUITER

    def get_object(self, pk):
        return pool_for(self.request.user).filter(pk=pk).first()

    def get(self, request, pk):
        resume = self.get_object(pk)
        if resume is None:
            return Response({"error": "Resume not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(
            CandidateResumeDetailSerializer(resume, context=scope_context(request.user)).data
        )

    def patch(self, request, pk):
        resume = self.get_object(pk)
        if resume is None:
            return Response({"error": "Resume not found."}, status=status.HTTP_404_NOT_FOUND)
        serializer = ResumeStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        context = scope_context(request.user)
        update_status([resume.pk], context["org_id"], serializer.validated_data["status"])
        resume = self.get_object(pk)
        return Response(CandidateResumeDetailSerializer(resume, context=context).data)

    def delete(self, request, pk):
        resume = self.get_object(pk)
        if resume is None:
            return Response({"error": "Resume not found."}, status=status.HTTP_404_NOT_FOUND)
        if resume.owner_id and not request.user.is_staff:
            # A candidate's own upload is not this organisation's to delete.
            return Response(
                {"error": "This resume belongs to a registered candidate and cannot be deleted."},
                status=status.HTTP_403_FORBIDDEN,
            )
        resume.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ResumeFileView(APIView):
    permission_classes = RECRUITER

    def get(self, request, pk):
        resume = pool_for(request.user).filter(pk=pk).first()
        if resume is None:
            return Response({"error": "Resume not found."}, status=status.HTTP_404_NOT_FOUND)
        return resume_file_response(resume)


class ResumeExportView(APIView):
    permission_classes = RECRUITER

    def get(self, request):
        resumes = list(filtered_resumes(request.query_params, request.user)[:5000])
        if not resumes:
            return Response(
                {"error": "There are no resumes to export."}, status=status.HTTP_400_BAD_REQUEST
            )
        stamp = timezone.now().strftime("%Y%m%d_%H%M")
        return xlsx_response(pool_workbook(resumes), f"candidates_{stamp}.xlsx")


class ResumeToBuilderView(APIView):
    permission_classes = RECRUITER
    parser_classes = [JSONParser]

    def post(self, request, pk):
        resume = pool_for(request.user).filter(pk=pk).first()
        if resume is None:
            return Response({"error": "Resume not found."}, status=status.HTTP_404_NOT_FOUND)
        created, error = create_builder_resume(resume, request)
        if error:
            return Response({"error": error}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"resume_id": created.pk}, status=status.HTTP_201_CREATED)
