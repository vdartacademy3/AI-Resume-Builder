from django.urls import path

from . import views

urlpatterns = [
    path("status/", views.RecruitingStatusView.as_view(), name="recruiting-status"),
    # Recruiter talent pool
    path("resumes/", views.ResumeListView.as_view(), name="recruiting-resumes"),
    path("resumes/upload/", views.ResumeUploadView.as_view(), name="recruiting-upload"),
    path("resumes/import-drive/", views.DriveImportView.as_view(), name="recruiting-import-drive"),
    path("resumes/export/", views.ResumeExportView.as_view(), name="recruiting-resumes-export"),
    path("resumes/<int:pk>/", views.ResumeDetailView.as_view(), name="recruiting-resume"),
    path("resumes/<int:pk>/file/", views.ResumeFileView.as_view(), name="recruiting-resume-file"),
    path(
        "resumes/<int:pk>/to-builder/",
        views.ResumeToBuilderView.as_view(),
        name="recruiting-resume-to-builder",
    ),
    # Screening, shortlist and notifications
    path("screenings/", views.ScreeningRunListView.as_view(), name="recruiting-screenings"),
    path(
        "screenings/<int:pk>/", views.ScreeningRunDetailView.as_view(), name="recruiting-screening"
    ),
    path(
        "screenings/<int:pk>/shortlist/",
        views.ShortlistView.as_view(),
        name="recruiting-screening-shortlist",
    ),
    path(
        "screenings/<int:pk>/export/",
        views.ScreeningExportView.as_view(),
        name="recruiting-screening-export",
    ),
    path(
        "emails/templates/", views.EmailTemplatesView.as_view(), name="recruiting-email-templates"
    ),
    path("emails/send/", views.SendEmailsView.as_view(), name="recruiting-email-send"),
    path("analytics/", views.AnalyticsView.as_view(), name="recruiting-analytics"),
    # Candidate portal
    path("me/resume/", views.MyResumeView.as_view(), name="candidate-resume"),
    path("me/resume/file/", views.MyResumeFileView.as_view(), name="candidate-resume-file"),
    path(
        "me/resume/to-builder/",
        views.MyResumeToBuilderView.as_view(),
        name="candidate-resume-to-builder",
    ),
    path("me/match/", views.MyMatchView.as_view(), name="candidate-match"),
    path("me/jobs/", views.JobSearchView.as_view(), name="candidate-job-search"),
    # Assistant (all signed-in users)
    path("assistant/", views.AssistantView.as_view(), name="recruiting-assistant"),
    path(
        "assistant/stream/",
        views.AssistantStreamView.as_view(),
        name="recruiting-assistant-stream",
    ),
]
