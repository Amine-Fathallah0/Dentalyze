from django.db import migrations, models


def copy_flag_to_status(apps, schema_editor):
    Dentist = apps.get_model("dentapp", "Dentist")
    Dentist.objects.filter(is_verified=True).update(verification_status="verified")


def copy_status_to_flag(apps, schema_editor):
    Dentist = apps.get_model("dentapp", "Dentist")
    Dentist.objects.filter(verification_status="verified").update(is_verified=True)


class Migration(migrations.Migration):
    dependencies = [
        ("dentapp", "0021_admin_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="dentist",
            name="verification_status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("verified", "Verified"),
                    ("rejected", "Rejected"),
                    ("suspended", "Suspended"),
                ],
                default="pending",
                max_length=10,
            ),
        ),
        migrations.RunPython(copy_flag_to_status, copy_status_to_flag),
        migrations.RemoveField(model_name="dentist", name="is_verified"),
    ]
