from datetime import timezone
from zoneinfo import ZoneInfo

from django.db import migrations

# Written out rather than read from settings, so this always means the same thing.
CLINIC = ZoneInfo('Africa/Tunis')


def _keep_clock_time(apps, old_zone, new_zone):
    """Give every visit the moment its old clock time stands for in new_zone.

    Goes through update() so updated_at stays as it was.
    """
    Appointment = apps.get_model('dentapp', 'Appointment')
    for pk, stored in list(Appointment.objects.values_list('pk', 'appointment_date')):
        clock_time = stored.astimezone(old_zone)
        Appointment.objects.filter(pk=pk).update(appointment_date=clock_time.replace(tzinfo=new_zone))


def forward(apps, schema_editor):
    """The server ran on UTC, so a visit booked for 16:00 was saved as 16:00 UTC,
    which is 17:00 in Tunis. Save it as 16:00 in Tunis, now that TIME_ZONE says so."""
    _keep_clock_time(apps, timezone.utc, CLINIC)


def reverse(apps, schema_editor):
    _keep_clock_time(apps, CLINIC, timezone.utc)


class Migration(migrations.Migration):
    dependencies = [
        ('dentapp', '0024_tooth_records'),
    ]

    operations = [
        migrations.RunPython(forward, reverse),
    ]
