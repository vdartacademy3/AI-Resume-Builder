from django.urls import path

from .views import admin, applications, discovery, external, jobs, me

urlpatterns = [
    path("dashboard/", me.DashboardView.as_view(), name="portal-dashboard"),
    # Jobs
    path("jobs/", jobs.JobListView.as_view(), name="portal-jobs"),
    path("jobs/<int:pk>/", jobs.JobDetailView.as_view(), name="portal-job"),
    path("jobs/<int:pk>/apply/", jobs.ApplyView.as_view(), name="portal-job-apply"),
    path("jobs/<int:pk>/report/", jobs.ReportJobView.as_view(), name="portal-job-report"),
    path("jobs/<int:pk>/save/", jobs.SaveJobView.as_view(), name="portal-job-save"),
    # Live job boards
    path("live-jobs/", discovery.LiveJobsView.as_view(), name="portal-live-jobs"),
    path("live-jobs/saved/", discovery.SavedLiveJobsView.as_view(), name="portal-live-jobs-saved"),
    # Candidates registered on the platform (recruiters)
    path("candidates/", discovery.CandidateDirectoryView.as_view(), name="portal-candidates"),
    path(
        "candidates/<int:pk>/",
        discovery.CandidateDirectoryDetailView.as_view(),
        name="portal-candidate",
    ),
    # Applications and interviews
    path("applications/", applications.ApplicationListView.as_view(), name="portal-applications"),
    path(
        "applications/bulk/",
        applications.ApplicationBulkView.as_view(),
        name="portal-applications-bulk",
    ),
    path(
        "applications/export/",
        applications.ApplicationExportView.as_view(),
        name="portal-applications-export",
    ),
    path(
        "applications/<int:pk>/",
        applications.ApplicationDetailView.as_view(),
        name="portal-application",
    ),
    path(
        "applications/<int:pk>/resume/",
        applications.ApplicationResumeView.as_view(),
        name="portal-application-resume",
    ),
    path("interviews/", applications.InterviewListView.as_view(), name="portal-interviews"),
    path(
        "interviews/<int:pk>/", applications.InterviewDetailView.as_view(), name="portal-interview"
    ),
    path(
        "interviews/<int:pk>/calendar/",
        applications.InterviewCalendarView.as_view(),
        name="portal-interview-calendar",
    ),
    # Candidate
    path("me/profile/", me.ProfileView.as_view(), name="portal-profile"),
    path("me/resumes/", me.MyResumeListView.as_view(), name="portal-my-resumes"),
    path("me/resumes/<int:pk>/", me.MyResumeDetailView.as_view(), name="portal-my-resume"),
    path("notifications/", me.NotificationListView.as_view(), name="portal-notifications"),
    path(
        "notifications/<int:pk>/",
        me.NotificationDetailView.as_view(),
        name="portal-notification",
    ),
    # External candidate search
    path(
        "external/providers/",
        external.ExternalProvidersView.as_view(),
        name="portal-external-providers",
    ),
    path("external/search/", external.ExternalSearchView.as_view(), name="portal-external-search"),
    # Administration
    path("admin/users/", admin.AdminUserListView.as_view(), name="portal-admin-users"),
    path(
        "admin/users/export/", admin.AdminUserExportView.as_view(), name="portal-admin-users-export"
    ),
    path("admin/users/<int:pk>/", admin.AdminUserDetailView.as_view(), name="portal-admin-user"),
    path(
        "admin/users/<int:pk>/details/",
        admin.AdminUserDetailInfoView.as_view(),
        name="portal-admin-user-details",
    ),
    path("admin/reports/", admin.AdminReportListView.as_view(), name="portal-admin-reports"),
    path(
        "admin/reports/<int:pk>/", admin.AdminReportDetailView.as_view(), name="portal-admin-report"
    ),
    path(
        "admin/integrations/",
        admin.AdminIntegrationsView.as_view(),
        name="portal-admin-integrations",
    ),
    path(
        "admin/integrations/<str:key>/test/",
        admin.AdminIntegrationTestView.as_view(),
        name="portal-admin-integration-test",
    ),
    path("admin/activity/", admin.AdminActivityView.as_view(), name="portal-admin-activity"),
    path(
        "admin/activity/export/",
        admin.AdminActivityExportView.as_view(),
        name="portal-admin-activity-export",
    ),
    path("admin/settings/", admin.AdminSettingsView.as_view(), name="portal-admin-settings"),
    path("admin/analytics/", admin.AdminAnalyticsView.as_view(), name="portal-admin-analytics"),
]
