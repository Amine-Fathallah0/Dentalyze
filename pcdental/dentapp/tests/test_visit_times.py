"""Visit times are the clock on the clinic's wall, in Tunisia (UTC+1).

The browser sends and shows them without an offset, so these tests do the same,
and set `now` to a real moment read off a clock in Tunis.
"""
from datetime import datetime
from unittest import mock
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework.test import APITestCase

from dentapp.models import Appointment

from .factories import make_dentist, make_link, make_patient

CLINIC = ZoneInfo('Africa/Tunis')


def clinic_clock(wall_time):
    """Run the block at this clock time in Tunis, e.g. '2026-12-22T16:57'."""
    moment = datetime.fromisoformat(wall_time).replace(tzinfo=CLINIC)
    return mock.patch('django.utils.timezone.now', return_value=moment)


class VisitTimeTestCase(APITestCase):
    def setUp(self):
        self.dentist = make_dentist(verification_status='verified')
        self.patient = make_patient()
        self.link = make_link(self.dentist, self.patient)

    def sign_in(self, profile):
        self.client.force_authenticate(getattr(profile, 'dentist', None) or profile.patient)

    def book(self, wall_time, at, by=None):
        self.sign_in(by or self.dentist)
        with clinic_clock(at):
            return self.client.post('/appointments/', {
                'dentist_patient_link': self.link.pk,
                'appointment_date': wall_time,
                'duration': 30,
            }, format='json')

    def booked_visit(self, wall_time, at, by=None):
        response = self.book(wall_time, at, by)
        self.assertEqual(response.status_code, 201, response.data)
        return response.data['id']


class ShownTimeTests(VisitTimeTestCase):
    """The clock time that was booked is the one everyone reads back."""

    def setUp(self):
        super().setUp()
        self.enterContext(timezone.override(CLINIC))

    def test_the_visit_keeps_its_clock_time(self):
        booked = self.book('2026-12-22T16:00:00', at='2026-12-21T10:00')

        self.assertEqual(booked.data['appointment_date'][:19], '2026-12-22T16:00:00')
        for profile in (self.dentist, self.patient):
            self.sign_in(profile)
            listed = self.client.get('/appointments/').data[0]
            self.assertEqual(listed['appointment_date'][:19], '2026-12-22T16:00:00')

    def test_the_notification_keeps_the_clock_time(self):
        self.booked_visit('2026-12-22T16:00:00', at='2026-12-21T10:00')

        self.sign_in(self.patient)
        summary = self.client.get('/notifications/').data[0]['appointment_summary']

        self.assertEqual(summary['appointment_date'][:19], '2026-12-22T16:00:00')

    def test_the_admin_name_of_a_visit_keeps_the_clock_time(self):
        visit = self.booked_visit('2026-12-22T16:00:00', at='2026-12-21T10:00')

        self.assertTrue(str(Appointment.objects.get(pk=visit)).endswith('on 2026-12-22 16:00'))
