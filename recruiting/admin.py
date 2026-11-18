from django.contrib import admin

from .models import CandidateResume, EmailLog, ScreeningResult, ScreeningRun


@admin.register(CandidateResume)
class CandidateResumeAdmin(admin.ModelAdmin):
    list_display = ("name", "email", "qualification", "status", "source", "created_at")
    list_filter = ("status", "source", "qualification", "created_at")
    search_fields = ("name", "email", "phone", "original_filename")
    readonly_fields = ("checksum", "created_at", "updated_at", "status_updated_at")


class ScreeningResultInline(admin.TabularInline):
    model = ScreeningResult
    extra = 0
    fields = ("rank", "resume", "score", "shortlisted")
    readonly_fields = ("rank", "resume", "score")


@admin.register(ScreeningRun)
class ScreeningRunAdmin(admin.ModelAdmin):
    list_display = ("job_title", "job_location", "created_by", "created_at")
    search_fields = ("job_title", "job_description")
    inlines = [ScreeningResultInline]


@admin.register(EmailLog)
class EmailLogAdmin(admin.ModelAdmin):
    list_display = ("recipient", "kind", "delivery", "success", "sent_by", "created_at")
    list_filter = ("kind", "delivery", "success")
    readonly_fields = [field.name for field in EmailLog._meta.fields]
