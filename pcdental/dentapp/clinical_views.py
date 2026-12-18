"""Treatment plans (the dentist proposes, the patient accepts, the dentist
marks each procedure done) and the dentist's tooth chart."""
from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import FDI_TEETH, DentistPatientLink, ToothRecord, TreatmentPlan
from .serializers import ToothRecordSerializer, TreatmentPlanSerializer
from .views import _get_role_profiles


def _plans_for(request):
    """Every plan the signed-in dentist or patient takes part in."""
    dentist, patient = _get_role_profiles(request)
    plans = TreatmentPlan.objects.select_related(
        'dentist_patient_link__dentist__dentist',
        'dentist_patient_link__patient__patient',
    ).prefetch_related('procedures')
    if dentist:
        return plans.filter(dentist_patient_link__dentist=dentist)
    if patient:
        return plans.filter(dentist_patient_link__patient=patient)
    return plans.none()


class TreatmentPlanListCreateView(generics.ListCreateAPIView):
    serializer_class = TreatmentPlanSerializer

    def get_queryset(self):
        return _plans_for(self.request)

    def perform_create(self, serializer):
        dentist, _ = _get_role_profiles(self.request)
        link = serializer.validated_data['dentist_patient_link']
        if not dentist or link.dentist_id != dentist.pk or not link.is_active:
            raise PermissionDenied('You can only plan treatment for your own connected patients.')
        serializer.save()


class _PlanActionView(APIView):
    """One change to one plan, made by the role allowed to make it.

    The row is locked so two requests (say accept and cancel) cannot both pass
    the checks and leave the plan half in each state.
    """
    role = ''

    def apply(self, plan, **kwargs):
        """Make the change and return None, or return why it is not allowed."""
        raise NotImplementedError

    def post(self, request, pk, **kwargs):
        dentist, patient = _get_role_profiles(request)
        with transaction.atomic():
            plan = generics.get_object_or_404(_plans_for(request).select_for_update(of=('self',)), pk=pk)
            if not {'dentist': dentist, 'patient': patient}[self.role]:
                raise PermissionDenied(f'Only the {self.role} can do this.')
            problem = self.apply(plan, **kwargs)
        if problem:
            return Response({'detail': problem}, status=status.HTTP_400_BAD_REQUEST)
        return Response(TreatmentPlanSerializer(_plans_for(request).get(pk=pk)).data)


class TreatmentPlanAcceptView(_PlanActionView):
    role = 'patient'

    def apply(self, plan):
        if plan.status != 'proposed':
            return 'This plan is no longer waiting for your answer.'
        plan.accepted_at = timezone.now()
        plan.save(update_fields=['accepted_at'])


class TreatmentPlanCancelView(_PlanActionView):
    role = 'dentist'

    def apply(self, plan):
        if plan.status in ('completed', 'cancelled'):
            return f'This plan is already {plan.status}.'
        plan.cancelled_at = timezone.now()
        plan.save(update_fields=['cancelled_at'])


class TreatmentProcedureCompleteView(_PlanActionView):
    role = 'dentist'

    def apply(self, plan, procedure_id):
        procedure = generics.get_object_or_404(plan.procedures.all(), pk=procedure_id)
        if procedure.completed_at:
            return None
        if plan.status not in ('accepted', 'in_progress'):
            return 'The patient has to accept the plan first.'
        procedure.completed_at = timezone.now()
        procedure.save(update_fields=['completed_at'])


def _own_active_link(request, link_id):
    """The signed-in dentist's link to a connected patient, or 404."""
    dentist, _ = _get_role_profiles(request)
    if not dentist:
        raise Http404
    return generics.get_object_or_404(DentistPatientLink, pk=link_id, dentist=dentist, is_active=True)


class ToothChartView(APIView):
    """Every tooth the dentist has charted for one patient."""

    def get(self, request, link_id):
        link = _own_active_link(request, link_id)
        return Response(ToothRecordSerializer(link.tooth_records.all(), many=True).data)


class ToothRecordView(APIView):
    """Replace what is charted on one tooth. An empty record is removed."""

    def put(self, request, link_id, tooth):
        link = _own_active_link(request, link_id)
        if tooth not in FDI_TEETH:
            raise Http404
        serializer = ToothRecordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        record = {
            'status': serializer.validated_data.get('status', ''),
            'surfaces': serializer.validated_data.get('surfaces', {}),
            'notes': serializer.validated_data.get('notes', ''),
        }
        if any(record.values()):
            ToothRecord.objects.update_or_create(dentist_patient_link=link, tooth=tooth, defaults=record)
        else:
            link.tooth_records.filter(tooth=tooth).delete()
        return Response({'tooth': tooth, **record})
