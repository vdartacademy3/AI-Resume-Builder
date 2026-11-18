import logging

from django.db.models.signals import post_delete, pre_save
from django.dispatch import receiver

from .models import CandidateResume

logger = logging.getLogger(__name__)


def _remove(storage, name):
    try:
        storage.delete(name)
    except OSError as error:
        # e.g. the file is open in another process on Windows; the record is still removed.
        logger.warning("Could not delete stored resume file %s: %s", name, error)


@receiver(post_delete, sender=CandidateResume)
def delete_resume_file(sender, instance, **kwargs):
    if instance.file:
        _remove(instance.file.storage, instance.file.name)


@receiver(pre_save, sender=CandidateResume)
def delete_replaced_file(sender, instance, **kwargs):
    """Remove the old file from storage when a resume record gets a new file."""
    if not instance.pk:
        return
    previous = sender.objects.filter(pk=instance.pk).values_list("file", flat=True).first()
    if previous and previous != (instance.file.name if instance.file else ""):
        _remove(instance.file.storage, previous)
