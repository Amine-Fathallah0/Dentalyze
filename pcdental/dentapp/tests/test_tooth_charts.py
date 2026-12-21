from rest_framework.test import APITestCase

from dentapp.models import ToothRecord

from .factories import make_dentist, make_link, make_patient


class ToothChartTests(APITestCase):
    def setUp(self):
        self.dentist = make_dentist(verification_status='verified')
        self.patient = make_patient()
        self.link = make_link(self.dentist, self.patient)
        self.client.force_authenticate(self.dentist.dentist)

    def chart(self, link=None):
        return self.client.get(f'/links/{(link or self.link).pk}/chart/')

    def save(self, tooth=36, link=None, **record):
        return self.client.put(f'/links/{(link or self.link).pk}/chart/{tooth}/', record, format='json')

    def test_new_chart_is_empty(self):
        response = self.chart()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_saved_tooth_comes_back_in_the_chart(self):
        response = self.save(surfaces={'O': 'finding', 'M': 'planned'}, notes='Sensitive to cold')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.chart().data, [
            {'tooth': 36, 'status': '', 'surfaces': {'O': 'finding', 'M': 'planned'}, 'notes': 'Sensitive to cold'},
        ])

    def test_saving_again_replaces_the_record(self):
        self.save(surfaces={'O': 'finding'}, notes='Old')
        self.save(status='missing')
        self.assertEqual(self.chart().data, [{'tooth': 36, 'status': 'missing', 'surfaces': {}, 'notes': ''}])

    def test_clearing_a_tooth_removes_its_record(self):
        self.save(notes='Something')
        self.assertEqual(self.save(notes='  ').status_code, 200)
        self.assertFalse(ToothRecord.objects.exists())

    def test_missing_tooth_has_no_surfaces(self):
        self.assertEqual(self.save(status='missing', surfaces={'O': 'finding'}).status_code, 400)

    def test_unknown_values_are_refused(self):
        for record in ({'status': 'gold'}, {'surfaces': {'X': 'finding'}}, {'surfaces': {'O': 'weird'}}, {'surfaces': ['O']}):
            with self.subTest(record=record):
                self.assertEqual(self.save(**record).status_code, 400)

    def test_unknown_tooth_is_not_found(self):
        self.assertEqual(self.save(tooth=99, notes='x').status_code, 404)

    def test_each_patient_has_their_own_chart(self):
        other = make_link(self.dentist, make_patient('other'))
        self.save(notes='Mine')
        self.assertEqual(self.chart(other).data, [])

    def test_only_the_patients_own_dentist_reaches_the_chart(self):
        waiting = make_link(self.dentist, make_patient('waiting'), is_active=False)
        self.assertEqual(self.chart(waiting).status_code, 404)
        for user in (make_dentist('stranger').dentist, self.patient.patient):
            with self.subTest(user=user.username):
                self.client.force_authenticate(user)
                self.assertEqual(self.chart().status_code, 404)
                self.assertEqual(self.save(notes='x').status_code, 404)
        self.assertFalse(ToothRecord.objects.exists())
