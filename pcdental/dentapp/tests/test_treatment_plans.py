from decimal import Decimal

from rest_framework.test import APITestCase

from dentapp.models import TreatmentPlan

from .factories import make_dentist, make_link, make_patient

FILLING = {'code': 'D2391', 'description': 'Composite filling', 'tooth': 36, 'priority': 'high', 'estimated_cost': '180.00'}
CLEANING = {'code': '', 'description': 'Cleaning', 'tooth': None, 'priority': 'low', 'estimated_cost': '70.00'}


class TreatmentPlanTestCase(APITestCase):
    def setUp(self):
        self.dentist = make_dentist(verification_status='verified')
        self.patient = make_patient()
        self.link = make_link(self.dentist, self.patient)

    def sign_in(self, profile):
        self.client.force_authenticate(getattr(profile, 'dentist', None) or profile.patient)

    def create(self, **changes):
        self.sign_in(self.dentist)
        payload = {
            'dentist_patient_link': self.link.pk,
            'title': 'Lower left molar',
            'insurance_coverage': '50.00',
            'procedures': [FILLING, CLEANING],
            **changes,
        }
        return self.client.post('/treatment-plans/', payload, format='json')

    def make_plan(self, accepted=False):
        plan = TreatmentPlan.objects.get(pk=self.create().data['id'])
        if accepted:
            self.sign_in(self.patient)
            self.client.post(f'/treatment-plans/{plan.pk}/accept/')
        return plan

    def status_of(self, plan):
        return TreatmentPlan.objects.get(pk=plan.pk).status


class CreatePlanTests(TreatmentPlanTestCase):
    def test_dentist_proposes_a_plan(self):
        response = self.create()
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['status'], 'proposed')
        self.assertEqual(response.data['patient_name'], 'Patient')
        self.assertEqual(response.data['dentist_name'], 'Dentist')
        self.assertEqual([p['description'] for p in response.data['procedures']], ['Composite filling', 'Cleaning'])

    def test_total_is_the_sum_of_the_procedures(self):
        data = self.create().data
        self.assertEqual(Decimal(data['total_cost']), Decimal('250.00'))
        self.assertEqual(Decimal(data['patient_cost']), Decimal('200.00'))

    def test_plan_needs_a_procedure(self):
        self.assertEqual(self.create(procedures=[]).status_code, 400)

    def test_insurance_cannot_exceed_the_total(self):
        self.assertEqual(self.create(insurance_coverage='250.01').status_code, 400)

    def test_costs_cannot_be_negative(self):
        self.assertEqual(self.create(insurance_coverage='-1').status_code, 400)
        self.assertEqual(self.create(procedures=[{**FILLING, 'estimated_cost': '-1'}]).status_code, 400)

    def test_tooth_must_exist_in_the_fdi_chart(self):
        for tooth in (0, 19, 49, 56, 90):
            with self.subTest(tooth=tooth):
                self.assertEqual(self.create(procedures=[{**FILLING, 'tooth': tooth}]).status_code, 400)

    def test_dentist_cannot_plan_for_another_dentists_patient(self):
        stranger_link = make_link(make_dentist('other'), self.patient)
        self.assertEqual(self.create(dentist_patient_link=stranger_link.pk).status_code, 403)

    def test_dentist_cannot_plan_for_a_patient_who_is_not_connected_yet(self):
        waiting = make_link(self.dentist, make_patient('waiting'), is_active=False)
        self.assertEqual(self.create(dentist_patient_link=waiting.pk).status_code, 403)

    def test_patient_cannot_create_a_plan(self):
        self.sign_in(self.patient)
        response = self.client.post(
            '/treatment-plans/',
            {'dentist_patient_link': self.link.pk, 'title': 'Mine', 'procedures': [FILLING]},
            format='json',
        )
        self.assertEqual(response.status_code, 403)


class ListPlansTests(TreatmentPlanTestCase):
    def test_both_sides_see_the_plan_and_strangers_do_not(self):
        self.make_plan()
        for profile, expected in (
            (self.dentist, 1), (self.patient, 1), (make_dentist('other'), 0), (make_patient('stranger'), 0),
        ):
            with self.subTest(user=str(profile)):
                self.sign_in(profile)
                self.assertEqual(len(self.client.get('/treatment-plans/').data), expected)


class AcceptPlanTests(TreatmentPlanTestCase):
    def test_patient_accepts(self):
        plan = self.make_plan()
        self.sign_in(self.patient)
        response = self.client.post(f'/treatment-plans/{plan.pk}/accept/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['status'], 'accepted')
        self.assertIsNotNone(response.data['accepted_at'])

    def test_dentist_cannot_accept_for_the_patient(self):
        plan = self.make_plan()
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/accept/').status_code, 403)
        self.assertEqual(self.status_of(plan), 'proposed')

    def test_stranger_cannot_find_the_plan(self):
        plan = self.make_plan()
        self.sign_in(make_patient('stranger'))
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/accept/').status_code, 404)

    def test_cancelled_plan_cannot_be_accepted(self):
        plan = self.make_plan()
        self.client.post(f'/treatment-plans/{plan.pk}/cancel/')
        self.sign_in(self.patient)
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/accept/').status_code, 400)
        self.assertEqual(self.status_of(plan), 'cancelled')


class CompleteProcedureTests(TreatmentPlanTestCase):
    def complete(self, plan, procedure):
        self.sign_in(self.dentist)
        return self.client.post(f'/treatment-plans/{plan.pk}/procedures/{procedure.pk}/complete/')

    def test_plan_moves_through_in_progress_to_completed(self):
        plan = self.make_plan(accepted=True)
        first, second = plan.procedures.all()
        self.assertEqual(self.complete(plan, first).data['status'], 'in_progress')
        self.assertEqual(self.complete(plan, second).data['status'], 'completed')

    def test_procedure_cannot_be_completed_before_the_patient_accepts(self):
        plan = self.make_plan()
        self.assertEqual(self.complete(plan, plan.procedures.first()).status_code, 400)

    def test_completing_twice_keeps_the_first_date(self):
        plan = self.make_plan(accepted=True)
        procedure = plan.procedures.first()
        first = self.complete(plan, procedure).data['procedures'][0]['completed_at']
        self.assertIsNotNone(first)
        self.assertEqual(self.complete(plan, procedure).data['procedures'][0]['completed_at'], first)

    def test_patient_cannot_complete_a_procedure(self):
        plan = self.make_plan(accepted=True)
        self.sign_in(self.patient)
        response = self.client.post(f'/treatment-plans/{plan.pk}/procedures/{plan.procedures.first().pk}/complete/')
        self.assertEqual(response.status_code, 403)

    def test_procedure_must_belong_to_the_plan(self):
        plan, other = self.make_plan(accepted=True), self.make_plan(accepted=True)
        self.assertEqual(self.complete(plan, other.procedures.first()).status_code, 404)


class CancelPlanTests(TreatmentPlanTestCase):
    def test_dentist_cancels(self):
        plan = self.make_plan()
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/cancel/').data['status'], 'cancelled')

    def test_patient_cannot_cancel(self):
        plan = self.make_plan()
        self.sign_in(self.patient)
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/cancel/').status_code, 403)

    def test_completed_plan_cannot_be_cancelled(self):
        plan = self.make_plan(accepted=True)
        self.sign_in(self.dentist)
        for procedure in plan.procedures.all():
            self.client.post(f'/treatment-plans/{plan.pk}/procedures/{procedure.pk}/complete/')
        self.assertEqual(self.client.post(f'/treatment-plans/{plan.pk}/cancel/').status_code, 400)
        self.assertEqual(self.status_of(plan), 'completed')
