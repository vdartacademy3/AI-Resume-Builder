"""Candidate portal: own resume, application status, job matching and job search."""

import json

from django.http import StreamingHttpResponse
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsCandidate
from parsing.scoring import build_job_profile, score_resume
from parsing.skills import normalize_skill_list

from ..models import CandidateResume
from ..serializers import (
    AssistantSerializer,
    CandidatePortalSerializer,
    JobSearchSerializer,
    MatchSerializer,
)
from ..services import assistant, jobs
from ..services.ingest import RESUME_EXTENSIONS, UploadItem, ingest_item, max_upload_bytes
from .common import create_builder_resume, resume_file_response

CANDIDATE = [permissions.IsAuthenticated, IsCandidate]


def _own_resume(user):
    return CandidateResume.objects.filter(owner=user).first()


def _score(resume, job):
    return score_resume(
        text=resume.text,
        skills=resume.skills,
        experience_months=resume.experience_months,
        location=resume.location,
        projects=resume.projects,
        job=job,
    )


class MyResumeView(APIView):
    permission_classes = CANDIDATE
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_scope = "recruiting_upload"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        resume = _own_resume(request.user)
        return Response({"resume": CandidatePortalSerializer(resume).data if resume else None})

    def post(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            return Response(
                {"error": "Choose a resume file to upload."}, status=status.HTTP_400_BAD_REQUEST
            )
        if upload.size > max_upload_bytes():
            return Response(
                {"error": f"Files must be {max_upload_bytes() // (1024 * 1024)} MB or smaller."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not upload.name.lower().endswith(RESUME_EXTENSIONS):
            return Response(
                {"error": "Unsupported file type. Upload a PDF, DOCX or TXT file."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        outcome = ingest_item(
            UploadItem(upload.name, content=upload.read()),
            uploaded_by=request.user,
            owner=request.user,
            source="Candidate portal",
        )
        if outcome.status == "error":
            return Response({"error": outcome.error}, status=status.HTTP_400_BAD_REQUEST)
        resume = _own_resume(request.user)
        return Response(
            {"resume": CandidatePortalSerializer(resume).data, "outcome": outcome.status},
            status=status.HTTP_201_CREATED if outcome.status == "created" else status.HTTP_200_OK,
        )

    def delete(self, request):
        resume = _own_resume(request.user)
        if resume is None:
            return Response(
                {"error": "You have not uploaded a resume."}, status=status.HTTP_404_NOT_FOUND
            )
        resume.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyResumeFileView(APIView):
    permission_classes = CANDIDATE

    def get(self, request):
        resume = _own_resume(request.user)
        if resume is None:
            return Response(
                {"error": "You have not uploaded a resume."}, status=status.HTTP_404_NOT_FOUND
            )
        return resume_file_response(resume)


class MyResumeToBuilderView(APIView):
    permission_classes = CANDIDATE

    def post(self, request):
        resume = _own_resume(request.user)
        if resume is None:
            return Response({"error": "Upload a resume first."}, status=status.HTTP_404_NOT_FOUND)
        created, error = create_builder_resume(
            resume, request, fallback_name=request.user.username, fallback_email=request.user.email
        )
        if error:
            return Response({"error": error}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"resume_id": created.pk}, status=status.HTTP_201_CREATED)


class MyMatchView(APIView):
    """Score the candidate's resume against a pasted job description."""

    permission_classes = CANDIDATE

    def post(self, request):
        resume = _own_resume(request.user)
        if resume is None:
            return Response(
                {"error": "Upload your resume first to compare it with a job description."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        serializer = MatchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job = build_job_profile(
            serializer.validated_data["job_description"],
            title=serializer.validated_data.get("job_title", ""),
        )
        result = _score(resume, job)
        result["job"] = {
            "title": job.title,
            "location": job.location,
            "skills": job.skills,
            "required_years": job.required_years,
        }
        return Response(result)


class JobSearchView(APIView):
    permission_classes = CANDIDATE
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "job_search"

    def post(self, request):
        serializer = JobSearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        query = " ".join(
            part for part in (data.get("title", ""), data.get("skills", "")) if part
        ).strip()
        try:
            found = jobs.search_jobs(query, data.get("location", "").strip())
        except jobs.JobSearchUnavailable as error:
            return Response(
                {"error": "Job search is not configured", "detail": str(error)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except jobs.JobSearchError as error:
            return Response({"error": str(error)}, status=status.HTTP_502_BAD_GATEWAY)

        resume = _own_resume(request.user)
        searched_skills = normalize_skill_list((data.get("skills") or "").split(","))
        for job in found:
            if resume is None:
                job["match"] = None
                continue
            profile = build_job_profile(
                job["description"],
                title=job["title"],
                location=job["location"],
                skills=searched_skills,
            )
            result = _score(resume, profile)
            job["match"] = {
                "score": result["score"],
                "matched_skills": result["matched_skills"],
                "missing_skills": result["missing_skills"],
            }
        return Response({"results": found, "has_resume": resume is not None})


class AssistantView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    throttle_scope = "assistant"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        return Response(assistant.greeting(request.user))

    def _parse(self, request):
        serializer = AssistantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        history = [
            {"role": str(item.get("role", ""))[:20], "content": str(item.get("content", ""))[:2000]}
            for item in serializer.validated_data.get("history", [])
        ]
        return serializer.validated_data["message"], history

    def post(self, request):
        message, history = self._parse(request)
        return Response(assistant.answer(request.user, message, history))


class AssistantStreamView(AssistantView):
    """Streams the reply as newline-delimited JSON events while the model writes it."""

    def get(self, request):
        return Response(status=status.HTTP_405_METHOD_NOT_ALLOWED)

    def post(self, request):
        message, history = self._parse(request)
        user = request.user

        def events():
            for event in assistant.stream_answer(user, message, history):
                yield json.dumps(event, ensure_ascii=False) + "\n"

        response = StreamingHttpResponse(events(), content_type="application/x-ndjson")
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response
