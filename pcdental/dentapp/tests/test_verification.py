from rest_framework.test import APITestCase

from dentapp.models import DentistPatientLink

from .factories import make_dentist, make_link, make_patient, make_user


class AdminVerificationTests(APITestCase):
    def setUp(self):
        self.client.force_authenticate(make_user('boss', is_admin=True))

    def _decide(self, dentist, action):
        response = self.client.post(f'/platform-admin/dentists/{dentist.pk}/{action}/')
        dentist.refresh_from_db()
        return response

    def test_new_dentist_waits_for_verification(self):
        self.assertEqual(make_dentist().verification_status, 'pending')

    def test_admin_verifies_a_waiting_dentist(self):
        dentist = make_dentist()
        response = self._decide(dentist, 'verify')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(dentist.verification_status, 'verified')

    def test_rejected_dentist_leaves_the_waiting_count(self):
        dentist = make_dentist()
        response = self._decide(dentist, 'reject')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(dentist.verification_status, 'rejected')
        self.assertEqual(self.client.get('/platform-admin/stats/').data['pending_dentists'], 0)

    def test_admin_suspends_a_verified_dentist(self):
        dentist = make_dentist(verification_status='verified')
        response = self._decide(dentist, 'suspend')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(dentist.verification_status, 'suspended')

    def test_suspended_and_rejected_dentists_can_be_verified_again(self):
        for status in ('suspended', 'rejected'):
            with self.subTest(status=status):
                dentist = make_dentist(f'dentist_{status}', verification_status=status)
                self._decide(dentist, 'verify')
                self.assertEqual(dentist.verification_status, 'verified')

    def test_verified_dentist_cannot_be_rejected(self):
        dentist = make_dentist(verification_status='verified')
        self.assertEqual(self._decide(dentist, 'reject').status_code, 400)
        self.assertEqual(dentist.verification_status, 'verified')

    def test_waiting_dentist_cannot_be_suspended(self):
        dentist = make_dentist()
        self.assertEqual(self._decide(dentist, 'suspend').status_code, 400)
        self.assertEqual(dentist.verification_status, 'pending')

    def test_dentist_list_reports_the_status(self):
        make_dentist(verification_status='suspended')
        self.assertEqual(
            self.client.get('/platform-admin/dentists/').data[0]['verification_status'], 'suspended',
        )

    def test_patient_count_leaves_out_waiting_requests(self):
        dentist = make_dentist()
        make_link(dentist, make_patient('connected'))
        make_link(dentist, make_patient('waiting'), is_active=False)
        self.assertEqual(self.client.get('/platform-admin/dentists/').data[0]['patient_count'], 1)

    def test_only_admins_can_decide(self):
        dentist = make_dentist()
        self.client.force_authenticate(dentist.dentist)
        for action in ('verify', 'reject', 'suspend'):
            with self.subTest(action=action):
                self.assertEqual(self._decide(dentist, action).status_code, 403)
        self.assertEqual(dentist.verification_status, 'pending')


class UnverifiedDentistTests(APITestCase):
    BLOCKED = ('pending', 'rejected', 'suspended')

    def test_patient_cannot_connect_to_an_unverified_dentist(self):
        self.client.force_authenticate(make_patient().patient)
        for status in self.BLOCKED:
            with self.subTest(status=status):
                dentist = make_dentist(f'dentist_{status}', verification_status=status)
                response = self.client.post(
                    '/links/request/', {'dentist_code': dentist.dentist_code}, format='json',
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn('not accepting new patients', response.data['detail'])
        self.assertFalse(DentistPatientLink.objects.exists())

    def test_patient_connects_to_a_verified_dentist(self):
        dentist = make_dentist(verification_status='verified')
        self.client.force_authenticate(make_patient().patient)
        response = self.client.post(
            '/links/request/', {'dentist_code': dentist.dentist_code}, format='json',
        )
        self.assertEqual(response.status_code, 201)

    def test_unverified_dentist_cannot_accept_a_request(self):
        for status in self.BLOCKED:
            with self.subTest(status=status):
                dentist = make_dentist(f'dentist_{status}', verification_status=status)
                link = make_link(dentist, make_patient(f'patient_{status}'), is_active=False)
                self.client.force_authenticate(dentist.dentist)
                response = self.client.post(f'/links/{link.pk}/approve/')
                link.refresh_from_db()
                self.assertEqual(response.status_code, 403)
                self.assertFalse(link.is_active)

    def test_verified_dentist_accepts_a_request(self):
        dentist = make_dentist(verification_status='verified')
        link = make_link(dentist, make_patient(), is_active=False)
        self.client.force_authenticate(dentist.dentist)
        self.assertEqual(self.client.post(f'/links/{link.pk}/approve/').status_code, 200)

    def test_suspended_dentist_keeps_existing_patients(self):
        dentist = make_dentist(verification_status='suspended')
        make_link(dentist, make_patient())
        self.client.force_authenticate(dentist.dentist)
        self.assertEqual(len(self.client.get('/links/active/').data), 1)

    def test_me_tells_the_dentist_their_status(self):
        dentist = make_dentist()
        self.client.force_authenticate(dentist.dentist)
        self.assertEqual(self.client.get('/me/').data['verification_status'], 'pending')

    def test_me_has_no_status_for_a_patient(self):
        self.client.force_authenticate(make_patient().patient)
        self.assertIsNone(self.client.get('/me/').data['verification_status'])
