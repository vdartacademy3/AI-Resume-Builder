from django.contrib import admin

from .models import (
    ActivityLog,
    Application,
    CandidateProfile,
    ExternalSearchLog,
    Interview,
    JobPost,
    JobReport,
    Notification,
    PlatformSetting,
)


@admin.register(JobPost)
class JobPostAdmin(admin.ModelAdmin):
    list_display = ("title", "company", "recruiter", "status", "hidden_by_admin", "created_at")
    list_filter = ("status", "hidden_by_admin", "employment_type")
    search_fields = ("title", "company", "recruiter__username")


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ("candidate", "job", "status", "match_score", "eligible", "created_at")
    list_filter = ("status", "eligible")
    search_fields = ("candidate__username", "job__title")


admin.site.register(CandidateProfile)
admin.site.register(Interview)
admin.site.register(Notification)
admin.site.register(JobReport)
admin.site.register(ExternalSearchLog)
admin.site.register(PlatformSetting)


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "description")
    list_filter = ("action",)
    search_fields = ("description", "actor__username")
