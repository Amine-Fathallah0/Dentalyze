"""Small builders shared by the tests. Users get no password: the tests sign
in with force_authenticate, which keeps them fast."""
from dentapp.models import Dentist, DentistPatientLink, Patient, User


def make_user(username, full_name=None, **extra):
    return User.objects.create_user(
        username=username,
        email=f'{username}@example.com',
        full_name=full_name or username.replace('_', ' ').title(),
        **extra,
    )


def make_dentist(username='dentist', **extra):
    return Dentist.objects.create(
        dentist=make_user(username), location='Tunis', contact_number='0600000000', **extra,
    )


def make_patient(username='patient'):
    return Patient.objects.create(
        patient=make_user(username), date_of_birth='1990-01-01',
        contact_number='0600000001', address='1 Test Street',
    )


def make_link(dentist, patient, is_active=True):
    return DentistPatientLink.objects.create(dentist=dentist, patient=patient, is_active=is_active)
