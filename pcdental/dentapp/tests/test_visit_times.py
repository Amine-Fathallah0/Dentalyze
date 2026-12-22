"""Visit times are the clock on the clinic's wall, in Tunisia (UTC+1).

The browser sends and shows them without an offset, so these tests do the same,
and set `now` to a real moment read off a clock in Tunis.
"""
from datetime import datetime, timezone as dt_timezone
from importlib import import_module
from unittest import mock
from zoneinfo import ZoneInfo

from django.apps import apps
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

    def act(self, visit, action, at, **payload):
        with clinic_clock(at):
            return self.client.post(f'/appointments/{visit}/{action}/', payload, format='json')


class CloseVisitTests(VisitTimeTestCase):
    """Mark complete and No-show open when the visit starts, not an hour later."""

    def setUp(self):
        super().setUp()
        self.visit = self.booked_visit('2026-12-22T16:00:00', at='2026-12-21T10:00')

    def assert_opens_when_the_visit_starts(self, action, new_status):
        early = self.act(self.visit, action, at='2026-12-22T15:59')
        self.assertEqual(early.status_code, 400)
        self.assertIn('future appointment', early.data['detail'])

        started = self.act(self.visit, action, at='2026-12-22T16:01')
        self.assertEqual(started.status_code, 200, started.data)
        self.assertEqual(started.data['status'], new_status)

    def test_complete_opens_when_the_visit_starts(self):
        self.assert_opens_when_the_visit_starts('complete', 'completed')

    def test_no_show_opens_when_the_visit_starts(self):
        self.assert_opens_when_the_visit_starts('mark-no-show', 'no_show')

    def assert_correction_closes_after_seven_days(self, first, correction):
        self.act(self.visit, first, at='2026-12-22T18:00')

        late = self.act(self.visit, correction, at='2026-12-29T16:01')
        self.assertEqual(late.status_code, 400)
        self.assertIn('7-day', late.data['detail'])

        in_time = self.act(self.visit, correction, at='2026-12-29T15:59')
        self.assertEqual(in_time.status_code, 200, in_time.data)

    def test_no_show_can_become_completed_for_seven_days(self):
        self.assert_correction_closes_after_seven_days('mark-no-show', 'complete')

    def test_completed_can_become_no_show_for_seven_days(self):
        self.assert_correction_closes_after_seven_days('complete', 'mark-no-show')


class BookingNoticeTests(VisitTimeTestCase):
    """A visit needs two hours' notice by the clinic's clock."""

    def test_booking_needs_two_hours_notice(self):
        too_soon = self.book('2026-12-22T11:59:00', at='2026-12-22T10:00')
        self.assertEqual(too_soon.status_code, 400)
        self.assertIn('at least 2 hours', str(too_soon.data))

        self.assertEqual(self.book('2026-12-22T12:00:00', at='2026-12-22T10:00').status_code, 201)

    def test_a_new_proposal_needs_two_hours_notice(self):
        visit = self.booked_visit('2026-12-23T09:00:00', at='2026-12-21T10:00', by=self.patient)
        self.sign_in(self.dentist)

        too_soon = self.act(visit, 'counter-propose', at='2026-12-22T10:00', appointment_date='2026-12-22T11:59:00')
        self.assertEqual(too_soon.status_code, 400)
        self.assertIn('at least 2 hours', too_soon.data['detail'])

        in_time = self.act(visit, 'counter-propose', at='2026-12-22T10:00', appointment_date='2026-12-22T12:00:00')
        self.assertEqual(in_time.status_code, 200, in_time.data)

    def test_free_slots_start_after_two_hours_notice(self):
        self.sign_in(self.patient)
        with clinic_clock('2026-12-22T10:00'):
            response = self.client.get(
                f'/dentists/{self.dentist.pk}/available-slots/',
                {'start_date': '2026-12-22', 'end_date': '2026-12-22', 'duration': 30},
            )

        slots = response.data['slots']['2026-12-22']
        self.assertEqual(slots[0], '12:00')
        self.assertEqual(slots[-1], '16:30')

    def test_a_visit_cannot_be_moved_into_the_past(self):
        visit = self.booked_visit('2026-12-22T16:00:00', at='2026-12-21T10:00')

        with clinic_clock('2026-12-22T10:00'):
            response = self.client.patch(
                f'/appointments/{visit}/', {'appointment_date': '2026-12-22T09:59:00'}, format='json',
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn('past', str(response.data['appointment_date']))


class ShownTimeTests(VisitTimeTestCase):
    """The clock time that was booked is the one everyone reads back."""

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


class StoredVisitMigrationTests(VisitTimeTestCase):
    """Visits booked while the server ran on UTC hold 16:00 as 16:00 UTC."""

    migration = import_module('dentapp.migrations.0025_visit_times_in_clinic_time')

    def store_old_visit(self, **extra):
        return Appointment.objects.create(
            dentist_patient_link=self.link, status='confirmed',
            appointment_date=datetime(2026, 12, 22, 16, 0, tzinfo=dt_timezone.utc), **extra,
        )

    def test_a_stored_visit_keeps_its_clock_time(self):
        visit = self.store_old_visit()

        self.migration.forward(apps, None)

        self.sign_in(self.patient)
        shown = self.client.get(f'/appointments/{visit.pk}/').data['appointment_date']
        self.assertEqual(shown[:19], '2026-12-22T16:00:00')
        self.sign_in(self.dentist)
        self.assertEqual(self.act(visit.pk, 'complete', at='2026-12-22T15:59').status_code, 400)
        self.assertEqual(self.act(visit.pk, 'complete', at='2026-12-22T16:01').status_code, 200)

    def test_only_the_visit_time_changes_and_deleted_visits_are_included(self):
        deleted_at = datetime(2026, 12, 20, 9, 0, tzinfo=dt_timezone.utc)
        visit = self.store_old_visit(deleted_at=deleted_at)
        before = Appointment.objects.filter(pk=visit.pk).values().get()

        self.migration.forward(apps, None)

        after = Appointment.objects.filter(pk=visit.pk).values().get()
        self.assertEqual(after.pop('appointment_date'), datetime(2026, 12, 22, 16, 0, tzinfo=CLINIC))
        before.pop('appointment_date')
        self.assertEqual(after, before)

    def test_it_can_be_undone(self):
        visit = self.store_old_visit()

        self.migration.forward(apps, None)
        self.migration.reverse(apps, None)

        visit.refresh_from_db()
        self.assertEqual(visit.appointment_date, datetime(2026, 12, 22, 16, 0, tzinfo=dt_timezone.utc))
