import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import DashboardLayout from '../components/layout/DashboardLayout';
import AppointmentList from '../components/appointments/AppointmentList';
import AppointmentScheduler from '../components/appointments/AppointmentScheduler';
import PendingRequestsWidget from '../components/appointments/PendingRequestsWidget';
import MessagingSystem from '../components/MessagingSystem';
import TreatmentPlanning from '../components/TreatmentPlanning';
import FullReportModal from '../components/FullReportModal';
import PatientCaseDetailView from '../components/PatientCaseDetailView';
import { Icon } from '../components/ui';
import { acceptAppointment, cancelAppointment, counterProposeAppointment, createAppointment, declineAppointment, fetchAppointments, fetchJob, fetchJobs, fetchMyLinks, fetchTreatmentPlans, requestDentistLink, uploadCTScan, type AIJobDto, type AppointmentDto, type NotificationDto, type TreatmentPlanDto } from '../lib/backendApi';
import { parseBackendDateTime } from '../lib/dateTime';
import { getBackendJobStatusLabel, getBackendJobStatusClass } from '../lib/jobUtils';
import {
  database,
  createCase,
  getCasesByPatient,
  getPatientResults,
  addNotification,
  formatDate,
  formatTime,
  getRelativeDate,
  getAppointmentTypeLabel,
  getStatusLabel,
  getStatusClass,
  type Case,
  type Appointment,
} from '../data/database';
import './PatientDashboard.css';
// File validation constants
const VALID_FILE_TYPES = ['image/jpeg', 'image/png', 'image/jpg', 'application/dicom'] as const;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

// File validation helper
const validateFile = (file: File): { valid: boolean; error?: string } => {
  if (!VALID_FILE_TYPES.includes(file.type as typeof VALID_FILE_TYPES[number]) && 
      !file.name.toLowerCase().endsWith('.dcm')) {
    return { valid: false, error: 'Invalid file type. Please upload JPG, PNG, or DICOM files.' };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: 'File too large. Maximum size is 10MB.' };
  }
  return { valid: true };
};

const formatLocalDate = (value: Date): string => {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const formatLocalTime = (value: Date): string => {
  const hours = String(value.getHours()).padStart(2, '0');
  const minutes = String(value.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
};

const mapAppointmentStatus = (status: AppointmentDto['status']): Appointment['status'] => {
  if (status === 'no_show') return 'no-show';
  return status;
};

const mapAppointmentDtoToUi = (appointment: AppointmentDto): Appointment => {
  const dateValue = parseBackendDateTime(appointment.appointment_date);
  return {
    id: String(appointment.id),
    patientId: appointment.patient.user.user_id,
    patientName: appointment.patient.user.full_name,
    patientEmail: appointment.patient.user.email,
    dentistId: appointment.dentist.user.user_id,
    dentistName: appointment.dentist.user.full_name,
    date: formatLocalDate(dateValue),
    time: formatLocalTime(dateValue),
    duration: appointment.duration ?? 30,
    type: appointment.appointment_type || 'consultation',
    status: mapAppointmentStatus(appointment.status),
    notes: appointment.notes || null,
    createdAt: appointment.created_at,
  };
};


const getRecentActivityTone = (label: string): 'success' | 'warning' | 'info' => {
  const value = label.toLowerCase();

  if (value.includes('failed') || value.includes('review')) {
    return 'warning';
  }

  if (value.includes('finalized') || value.includes('reviewed') || value.includes('sent')) {
    return 'success';
  }

  return 'info';
};

const PatientDashboard = () => {
  const { user } = useAuth();
  const CURRENT_PATIENT_ID = user?.id ?? '';
  const CURRENT_PATIENT_NAME = user?.name ?? '';

  const [activeView, setActiveView] = useState('patient-dashboard');
  const [selectedCase, setSelectedCase] = useState<Case | null>(null);
  const [selectedJob, setSelectedJob] = useState<AIJobDto | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showScheduler, setShowScheduler] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [appointmentDtos, setAppointmentDtos] = useState<AppointmentDto[]>([]);
  
  // Upload state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'processing' | 'complete' | 'error'>('idle');
  const [uploadError, setUploadError] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0); // Triggers backend data refresh after local updates
  const [backendJobs, setBackendJobs] = useState<AIJobDto[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appointmentsRequestId = useRef(0);
  const appointmentsRefreshTimer = useRef<number | null>(null);

  // Connect-to-dentist state
  const [connectCode, setConnectCode] = useState('');
  const [connectStatus, setConnectStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [connectMessage, setConnectMessage] = useState('');

  // Treatment plans waiting for this patient's answer, shown as the menu badge.
  const [plansWaiting, setPlansWaiting] = useState(0);
  const handlePlansChange = useCallback((plans: TreatmentPlanDto[]) => {
    setPlansWaiting(plans.filter((plan) => plan.status === 'proposed').length);
  }, []);

  useEffect(() => {
    fetchTreatmentPlans()
      .then(handlePlansChange)
      .catch((error) => console.error('Unable to load treatment plans', error));
  }, [handlePlansChange]);

  // These loaders use .then() rather than await on purpose: react-hooks/set-state-in-effect
  // can't tell that a setState after an await runs asynchronously, so it would flag every
  // effect that calls them.
  const loadBackendJobs = useCallback(
    () =>
      fetchJobs()
        .then((jobs) => setBackendJobs(jobs))
        .catch((error) => console.error('Unable to load patient backend jobs', error)),
    [],
  );

  const loadAppointments = useCallback(() => {
    const requestId = ++appointmentsRequestId.current;
    return fetchAppointments()
      .then((items) => {
        if (requestId !== appointmentsRequestId.current) {
          return;
        }
        setAppointmentDtos(items);
        setAppointments(items.map(mapAppointmentDtoToUi));
      })
      .catch((error) => {
        if (requestId !== appointmentsRequestId.current) {
          return;
        }
        console.error('Unable to load appointments', error);
      });
  }, []);

  const handleAppointmentNotification = useCallback((notification: NotificationDto) => {
    if (!notification.notification_type.startsWith('appointment_')) return;
    void loadAppointments();
    const detail = notification.appointment_detail ?? null;
    const summary = notification.appointment_summary;
    if (detail) {
      setAppointmentDtos((prev) => {
        const next = prev.some((item) => item.id === detail.id)
          ? prev.map((item) => (item.id === detail.id ? detail : item))
          : [detail, ...prev];
        return next;
      });

      const mapped = mapAppointmentDtoToUi(detail);
      setAppointments((prev) => {
        const next = prev.some((item) => item.id === String(detail.id))
          ? prev.map((item) => (item.id === String(detail.id) ? mapped : item))
          : [mapped, ...prev];
        return next;
      });
    }
    if (summary) {
      setAppointmentDtos((prev) => {
        let updated = false;
        const next = prev.map((item) => {
          if (item.id !== summary.id) return item;
          updated = true;
          return {
            ...item,
            appointment_date: summary.appointment_date,
            duration: summary.duration,
            appointment_type: summary.appointment_type || item.appointment_type,
            status: summary.status,
          };
        });
        if (updated) return next;

        const dentistUser = {
          user_id: '',
          username: '',
          email: '',
          full_name: summary.dentist_name,
        };
        const patientUser = {
          user_id: '',
          username: '',
          email: '',
          full_name: summary.patient_name,
        };
        const cancelledBy = summary.cancelled_by_name
          ? { user_id: '', full_name: summary.cancelled_by_name }
          : null;

        const newDto: AppointmentDto = {
          id: summary.id,
          dentist_patient_link: 0,
          patient: { user: patientUser },
          dentist: { user: dentistUser },
          appointment_date: summary.appointment_date,
          status: summary.status,
          appointment_type: summary.appointment_type || '',
          duration: summary.duration,
          notes: '',
          proposal_note: '',
          counter_proposal_count: 0,
          last_proposed_by: null,
          cancelled_by: cancelledBy,
          cancellation_reason: '',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        return [newDto, ...prev];
      });

      setAppointments((prev) => {
        let updated = false;
        const dateValue = parseBackendDateTime(summary.appointment_date);
        const next = prev.map((item) => {
          if (item.id !== String(summary.id)) return item;
          updated = true;
          return {
            ...item,
            date: formatLocalDate(dateValue),
            time: formatLocalTime(dateValue),
            duration: summary.duration ?? item.duration,
            type: summary.appointment_type || item.type,
            status: mapAppointmentStatus(summary.status),
          };
        });
        if (updated) return next;

        const newItem: Appointment = {
          id: String(summary.id),
          patientId: '',
          patientName: summary.patient_name,
          patientEmail: '',
          dentistId: '',
          dentistName: summary.dentist_name,
          date: formatLocalDate(dateValue),
          time: formatLocalTime(dateValue),
          duration: summary.duration ?? 30,
          type: summary.appointment_type || 'consultation',
          status: mapAppointmentStatus(summary.status),
          notes: null,
          createdAt: new Date().toISOString(),
        };

        return [newItem, ...prev];
      });
    }

    if (appointmentsRefreshTimer.current !== null) {
      window.clearTimeout(appointmentsRefreshTimer.current);
    }
    appointmentsRefreshTimer.current = window.setTimeout(() => {
      void loadAppointments();
    }, 500);
  }, [loadAppointments]);

  useEffect(() => {
    void loadBackendJobs();
  }, [refreshKey, loadBackendJobs]);

  useEffect(() => {
    if (activeView === 'patient-dashboard' || activeView === 'patient-appointments') {
      void loadAppointments();
    }
  }, [activeView, loadAppointments]);

  useEffect(() => {
    if (activeView !== 'patient-results' && activeView !== 'patient-case-detail') {
      return;
    }

    void loadBackendJobs();
    const intervalId = window.setInterval(() => {
      void loadBackendJobs();
    }, 15000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeView, loadBackendJobs]);

  // The open job, taken from the latest backendJobs poll when present so dentist updates show live.
  const currentSelectedJob = useMemo(
    () => (selectedJob ? backendJobs.find((j) => j.job_id === selectedJob.job_id) ?? selectedJob : null),
    [backendJobs, selectedJob],
  );

  // Dynamic data reads on each render. setRefreshKey triggers re-render when mutated data changes.
  const patientCases = getCasesByPatient(CURRENT_PATIENT_ID);
  const patientResults = getPatientResults(CURRENT_PATIENT_ID);
  const upcomingAppointments = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return appointments
      .filter((appointment) =>
        appointment.date >= today && appointment.status === 'confirmed'
      )
      .sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`));
  }, [appointments]);

  const jobsById = useMemo(() => {
    const map = new Map<string, AIJobDto>();
    for (const job of backendJobs) {
      map.set(job.job_id, job);
    }
    return map;
  }, [backendJobs]);

  const sortedBackendJobs = useMemo(
    () =>
      [...backendJobs].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      ),
    [backendJobs]
  );

  const backendLinkedResults = useMemo(
    () =>
      [...patientCases]
        .filter((caseItem) => Boolean(caseItem.backendJobId))
        .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()),
    [patientCases]
  );

  // Mock-only fallback used when the patient has no backend jobs at all.
  const fallbackResultCards = useMemo(
    () =>
      (backendLinkedResults.length > 0 ? backendLinkedResults : patientResults).map((caseItem) => {
        const matchedJob = caseItem.backendJobId ? jobsById.get(caseItem.backendJobId) : undefined;
        const statusLabel = matchedJob ? getBackendJobStatusLabel(matchedJob.status) : getStatusLabel(caseItem.status);
        const statusClass = matchedJob ? getBackendJobStatusClass(matchedJob.status) : getStatusClass(caseItem.status);
        const completedDate = matchedJob?.completed_at || caseItem.sentAt;
        const metaDate = completedDate || matchedJob?.updated_at || caseItem.finalizedAt || caseItem.uploadedAt;
        const metaLabel = completedDate ? 'Completed' : 'Last Updated';
        const isReady = matchedJob
          ? matchedJob.status === 'dentist_reviewed' || matchedJob.status === 'finalized'
          : caseItem.status === 'FINALIZED' || caseItem.status === 'SENT_TO_PATIENT';

        return {
          caseItem,
          statusLabel,
          statusClass,
          metaDate,
          metaLabel,
          isReady,
        };
      }),
    [backendLinkedResults, patientResults, jobsById]
  );

  const totalDisplayResults = sortedBackendJobs.length || fallbackResultCards.length;

  const readyResultsCount = useMemo(() => {
    if (sortedBackendJobs.length > 0) {
      return sortedBackendJobs.filter(
        (j) => j.status === 'dentist_reviewed' || j.status === 'finalized'
      ).length;
    }
    return fallbackResultCards.filter((result) => result.isReady).length;
  }, [sortedBackendJobs, fallbackResultCards]);

  // Calculate stats with useMemo
  const { totalVisits, lastVisitCase } = useMemo(() => ({
    totalVisits: patientCases.length,
    lastVisitCase: patientCases.length > 0 
      ? [...patientCases].sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())[0]
      : null
  }), [patientCases]);


  const nextAppointment = upcomingAppointments[0] ?? null;

  const remindMeItems = useMemo(() => {
    const items: Array<{ id: string; icon: string; title: string; meta: string; done?: boolean; actionView?: string }> = [];

    if (nextAppointment) {
      items.push({
        id: 'next-visit',
        icon: 'calendar',
        title: `Upcoming ${getAppointmentTypeLabel(nextAppointment.type)}`,
        meta: `${getRelativeDate(nextAppointment.date)} at ${formatTime(nextAppointment.time)}`,
        actionView: 'patient-appointments',
      });
    }

    items.push({
      id: 'records',
      icon: 'file-text',
      title: `${readyResultsCount} result${readyResultsCount === 1 ? '' : 's'} ready to read`,
      meta: readyResultsCount > 0 ? 'Open Records to view your latest update' : 'No new result shared yet',
      done: readyResultsCount === 0,
      actionView: 'patient-results',
    });

    items.push({
      id: 'messages',
      icon: 'message-circle',
      title: 'Check in with your dentist',
      meta: 'Use Chat for quick questions before your next visit',
      actionView: 'patient-messages',
    });

    return items;
  }, [nextAppointment, readyResultsCount]);

  // Handle file selection
  const handleFileSelect = useCallback((file: File) => {
    const validation = validateFile(file);
    if (!validation.valid) {
      alert(validation.error);
      return;
    }

    setUploadedFile(file);
    setUploadStatus('idle');
    
    // Create preview
    const reader = new FileReader();
    reader.onloadend = () => {
      setUploadPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  }, []);

  // Handle drag events
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      handleFileSelect(files[0]);
    }
  }, [handleFileSelect]);

  // Handle file input change
  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      handleFileSelect(files[0]);
    }
  }, [handleFileSelect]);

  // Simulate upload and AI analysis
  const handleUpload = useCallback(async () => {
    if (!uploadedFile) return;

    setUploadStatus('uploading');
    setUploadProgress(0);
    setUploadError('');

    // Simulate upload progress
    const uploadInterval = setInterval(() => {
      setUploadProgress(prev => {
        if (prev >= 100) {
          clearInterval(uploadInterval);
          return 100;
        }
        return prev + 10;
      });
    }, 150);

    // Wait for "upload" to complete
    await new Promise(resolve => setTimeout(resolve, 1500));
    clearInterval(uploadInterval);
    setUploadProgress(100);

    setUploadStatus('processing');

    try {
      const links = await fetchMyLinks();
      const myLink = links.find((link) => link.patient === CURRENT_PATIENT_ID) || links[0];

      if (!myLink) {
        setUploadError('You are not connected to a dentist yet. Use the "Connect to a dentist" panel on your dashboard to link your account first.');
        setUploadStatus('error');
        return;
      }

      const uploaded = await uploadCTScan(
        myLink.id,
        uploadedFile,
        `Patient upload: ${uploadedFile.name}`
      );

      const currentPatientUser = Object.values(database.users).find(
        (user) => user.id === CURRENT_PATIENT_ID && user.role === 'patient'
      );
      const assignedDentistId =
        currentPatientUser && 'assignedDentist' in currentPatientUser
          ? currentPatientUser.assignedDentist
          : undefined;

      const createdCase = createCase(
        CURRENT_PATIENT_ID,
        CURRENT_PATIENT_NAME,
        currentPatientUser?.email || 'patient@email.com',
        assignedDentistId || 'dentist-001',
        null,
        {
          backendJobId: uploaded.job.job_id,
          ctScanId: uploaded.scan.id,
        }
      );

      createdCase.status = 'AI_ANALYZED';
      createdCase.aiAnalyzedAt = new Date().toISOString();

      // Analysis is triggered automatically via the CTScan post_save signal on the backend.
      // No need to call generateDraft here — doing so risks a 400 if the task already ran.

      setUploadStatus('complete');

      addNotification({
        userId: CURRENT_PATIENT_ID,
        userRole: 'patient',
        type: 'case',
        title: 'Image Uploaded Successfully',
        message: 'Your X-ray has been uploaded. Draft analysis is ready for dentist review.',
        actionUrl: 'patient-results'
      });

      setRefreshKey(prev => prev + 1);

      setTimeout(() => {
        setUploadedFile(null);
        setUploadPreview(null);
        setUploadProgress(0);
        setUploadStatus('idle');
        setActiveView('patient-results');
      }, 2000);
    } catch (error) {
      console.error(error);
      const msg = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setUploadError(msg ?? 'Something went wrong. Please check your connection and try again.');
      setUploadStatus('error');
    }
  }, [uploadedFile, CURRENT_PATIENT_ID, CURRENT_PATIENT_NAME]);

  // Clear upload
  const clearUpload = useCallback(() => {
    setUploadedFile(null);
    setUploadPreview(null);
    setUploadProgress(0);
    setUploadStatus('idle');
    setUploadError('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  // Handle View Full Report — open backend-backed detail page when available, otherwise fall back to legacy modal
  const handleViewFullReport = async (caseItem: Case) => {
    if (caseItem.backendJobId) {
      const cached = jobsById.get(caseItem.backendJobId);
      if (cached) {
        setSelectedJob(cached);
        setActiveView('patient-case-detail');
        return;
      }
      try {
        const fresh = await fetchJob(caseItem.backendJobId);
        setSelectedJob(fresh);
        setActiveView('patient-case-detail');
        return;
      } catch (err) {
        console.error('Unable to load job detail', err);
      }
    }
    setSelectedCase(caseItem);
    setShowReportModal(true);
  };

  const recentActivityEntries = useMemo(() => {
    if (backendJobs.length > 0) {
      return [...backendJobs]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 6)
        .map((job) => ({
          id: job.job_id,
          date: formatDate(job.created_at),
          title: `CT Scan #${job.ct_scan_id}`,
          description: job.is_fallback_mode ? 'Fallback analysis pipeline' : 'Standard analysis pipeline',
          status: getBackendJobStatusLabel(job.status),
        }));
    }

    return [...patientCases]
      .sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime())
      .slice(0, 6)
      .map((caseItem) => ({
        id: caseItem.id,
        date: formatDate(caseItem.uploadedAt),
        title: caseItem.imageType,
        description: `${caseItem.aiFindings.length} finding(s) detected`,
        status: getStatusLabel(caseItem.status),
      }));
  }, [backendJobs, patientCases]);

  const handleConnectRequest = async () => {
    const code = connectCode.trim().toUpperCase();
    if (!code) return;
    setConnectStatus('loading');
    setConnectMessage('');
    try {
      await requestDentistLink(code);
      setConnectStatus('success');
      setConnectMessage('Request sent! Your dentist will approve the connection.');
      setConnectCode('');
    } catch (error: unknown) {
      setConnectStatus('error');
      const detail = (error as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setConnectMessage(detail ?? 'Failed to send request. Check the code and try again.');
    }
  };

  const handleCreateAppointment = useCallback(async ({
    dentistPatientLinkId,
    appointmentDate,
    appointmentType,
    duration,
    notes,
    proposalNote,
    forceOverride,
  }: {
    dentistPatientLinkId: number;
    appointmentDate: string;
    appointmentType: string;
    duration: number;
    notes: string | null;
    proposalNote: string | null;
    forceOverride: boolean;
  }) => {
    const created = await createAppointment({
      dentist_patient_link: dentistPatientLinkId,
      appointment_date: appointmentDate,
      appointment_type: appointmentType ?? '',
      duration: duration ?? 30,
      notes: notes ?? '',
      proposal_note: proposalNote ?? '',
      force_override: forceOverride,
    });
    return created;
  }, []);

  const handleUpdateAppointmentStatus = useCallback(async (appointmentId: string, status: Appointment['status']) => {
    const current = appointments.find((item) => item.id === appointmentId);
    if (!current) return;

    let updated: AppointmentDto;
    if (status === 'confirmed') {
      updated = await acceptAppointment(Number(appointmentId));
    } else if (status === 'cancelled') {
      if (current.status === 'pending_dentist' || current.status === 'pending_patient') {
        updated = await declineAppointment(Number(appointmentId), '');
      } else {
        updated = await cancelAppointment(Number(appointmentId), '');
      }
    } else {
      return;
    }

    const mapped = mapAppointmentDtoToUi(updated);
    setAppointmentDtos((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setAppointments((prev) => prev.map((item) => (item.id === String(updated.id) ? mapped : item)));
  }, [appointments]);

  const handleCounterPropose = useCallback(async (appointmentId: number, payload: { appointment_date: string; duration?: number; proposal_note?: string }) => {
    const updated = await counterProposeAppointment(appointmentId, payload);
    const mapped = mapAppointmentDtoToUi(updated);
    setAppointmentDtos((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setAppointments((prev) => prev.map((item) => (item.id === String(updated.id) ? mapped : item)));
  }, []);

  const renderContent = () => {
    switch (activeView) {
      // ============== PATIENT DASHBOARD ==============
      case 'patient-dashboard': {
        const firstName = CURRENT_PATIENT_NAME.split(' ')[0];
        const hour = new Date().getHours();
        const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
        const awaitingYou = appointments.filter((a) => a.status === 'pending_patient').length;
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                <h1 className="ws-title">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
                <p className="ws-lede">
                  {nextAppointment
                    ? <>Next visit: <strong>{getRelativeDate(nextAppointment.date)}</strong> at {formatTime(nextAppointment.time)}.</>
                    : 'No visit booked yet. Pick a time that suits you.'}
                  {readyResultsCount > 0 && <> · <strong>{readyResultsCount}</strong> {readyResultsCount === 1 ? 'result is' : 'results are'} ready to read.</>}
                </p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--outline" onClick={() => setActiveView('patient-upload')}>
                  <Icon name="upload" size={16} /> Upload a scan
                </button>
                <button className="btn btn--primary" onClick={() => setShowScheduler(true)}>
                  <Icon name="calendar" size={16} /> Book a visit
                </button>
              </div>
            </header>

            <ul className="ws-stats" aria-label="Your care">
              <li className="ws-stat">
                <span className="ws-stat__label">Upcoming visits</span>
                <span className="ws-stat__value">{upcomingAppointments.length}</span>
              </li>
              <li className="ws-stat ws-stat--amber">
                <span className="ws-stat__label">Waiting on you</span>
                <span className="ws-stat__value">{awaitingYou}</span>
                <span className="ws-stat__note">{awaitingYou > 0 ? 'Times your dentist proposed' : 'Nothing to answer'}</span>
              </li>
              <li className="ws-stat ws-stat--cyan">
                <span className="ws-stat__label">Results ready</span>
                <span className="ws-stat__value">{readyResultsCount}</span>
                <span className="ws-stat__note">{totalDisplayResults} in total</span>
              </li>
              <li className="ws-stat ws-stat--coral">
                <span className="ws-stat__label">Scans sent</span>
                <span className="ws-stat__value">{totalVisits}</span>
                <span className="ws-stat__note">{lastVisitCase ? `Last on ${new Date(lastVisitCase.uploadedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'None sent yet'}</span>
              </li>
            </ul>

            <div className="ws-split">
              <div className="ws-stack">
                {nextAppointment ? (
                  <div className="ws-banner">
                    <div>
                      <p className="ws-banner__kicker">Next visit</p>
                      <p className="ws-banner__title">
                        {getAppointmentTypeLabel(nextAppointment.type)} with {nextAppointment.dentistName}
                      </p>
                      <p className="ws-banner__copy">
                        {getRelativeDate(nextAppointment.date)} at {formatTime(nextAppointment.time)} · {nextAppointment.duration} min
                      </p>
                    </div>
                    <button className="btn btn--outline btn--sm" onClick={() => setActiveView('patient-appointments')}>
                      All visits
                    </button>
                  </div>
                ) : (
                  <div className="card ws-empty">
                    <span className="ws-empty__mark"><Icon name="calendar" /></span>
                    <p className="ws-empty__title">No visit booked</p>
                    <p className="ws-empty__copy">Pick a free time with your dentist; they confirm it from their side.</p>
                    <button className="btn btn--primary btn--sm" onClick={() => setShowScheduler(true)}>Book a visit</button>
                  </div>
                )}

                <section className="card" aria-labelledby="patient-activity-title">
                  <div className="card-header">
                    <h2 className="card-title" id="patient-activity-title">Recent activity</h2>
                    <button className="btn btn--outline btn--sm" onClick={() => setActiveView('patient-results')}>
                      Results
                    </button>
                  </div>
                  {recentActivityEntries.length > 0 ? (
                    <ul className="ws-list">
                      {recentActivityEntries.map((entry) => (
                        <li className="ws-row" key={entry.id}>
                          <span className="ws-chip" aria-hidden="true"><Icon name="file-text" /></span>
                          <div className="ws-row__body">
                            <div className="ws-row__title">{entry.title}</div>
                            <div className="ws-row__meta">{entry.date} · {entry.description}</div>
                          </div>
                          <span className={`status-badge status--${getRecentActivityTone(entry.status)}`}>{entry.status}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="ws-empty ws-empty--inline">
                      <p className="ws-empty__copy">Nothing yet. Scans you send and results your dentist shares show up here.</p>
                    </div>
                  )}
                </section>
              </div>

              <div className="ws-stack">
                <section className="card" aria-labelledby="patient-actions-title">
                  <div className="card-header">
                    <h2 className="card-title" id="patient-actions-title">Quick actions</h2>
                  </div>
                  <div className="ws-actions">
                    <button className="ws-action" onClick={() => setActiveView('patient-upload')}>
                      <span className="ws-chip"><Icon name="upload" /></span> Upload a scan
                    </button>
                    <button className="ws-action ws-action--cyan" onClick={() => setActiveView('patient-results')}>
                      <span className="ws-chip"><Icon name="file-text" /></span> My results
                    </button>
                    <button className="ws-action ws-action--amber" onClick={() => setActiveView('patient-appointments')}>
                      <span className="ws-chip"><Icon name="calendar" /></span> Appointments
                    </button>
                    <button className="ws-action ws-action--coral" onClick={() => setActiveView('patient-messages')}>
                      <span className="ws-chip"><Icon name="message-circle" /></span> Messages
                    </button>
                  </div>
                </section>

                <section className="card" aria-labelledby="patient-care-title">
                  <div className="card-header">
                    <h2 className="card-title" id="patient-care-title">Your dentist</h2>
                  </div>
                  <div className="ws-row">
                    <span className="ws-avatar" aria-hidden="true"><Icon name="users" size={18} /></span>
                    <div className="ws-row__body">
                      <div className="ws-row__title">{nextAppointment?.dentistName || 'Your dentist'}</div>
                      <div className="ws-row__meta">Primary dentist</div>
                    </div>
                    <button className="btn btn--ghost btn--sm" onClick={() => setActiveView('patient-messages')}>
                      <Icon name="message-circle" size={16} /> Chat
                    </button>
                  </div>
                </section>

                <section className="card connect-card" aria-labelledby="patient-connect-title">
                  <div className="card-header">
                    <h2 className="card-title" id="patient-connect-title">Connect to a dentist</h2>
                  </div>
                  <p className="ws-row__meta">Ask your dentist for their code, which looks like <span className="connect-card__sample">DR-XXXX</span>.</p>
                  <form
                    className="connect-card__form"
                    onSubmit={(e) => { e.preventDefault(); void handleConnectRequest(); }}
                  >
                    <label className="sr-only" htmlFor="connect-code">Dentist code</label>
                    <input
                      id="connect-code"
                      type="text"
                      className="form-input connect-card__input"
                      placeholder="DR-XXXX"
                      value={connectCode}
                      maxLength={7}
                      autoComplete="off"
                      onChange={e => { setConnectCode(e.target.value.toUpperCase()); setConnectStatus('idle'); setConnectMessage(''); }}
                    />
                    <button
                      type="submit"
                      className="btn btn--primary"
                      disabled={connectStatus === 'loading' || !connectCode.trim()}
                    >
                      {connectStatus === 'loading' ? 'Sending…' : 'Send'}
                    </button>
                  </form>
                  {connectMessage && (
                    <p className={`av-msg av-msg--${connectStatus === 'success' ? 'ok' : 'error'}`} role={connectStatus === 'success' ? 'status' : 'alert'}>
                      {connectMessage}
                    </p>
                  )}
                </section>
              </div>
            </div>
          </>
        );
      }

      // ============== PATIENT RESULTS ==============
      case 'patient-results': {
        const PENDING_STATUSES = ['queued', 'segmentation_pending', 'report_requested'];
        const pendingJobs = sortedBackendJobs.filter(j => PENDING_STATUSES.includes(j.status));
        const readyJobs = sortedBackendJobs.filter(j => !PENDING_STATUSES.includes(j.status));
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Records</p>
                <h1 className="ws-title">Your results</h1>
                <p className="ws-lede">Each scan you send is read by the AI first, then checked by your dentist before it reaches you.</p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--primary" onClick={() => setActiveView('patient-upload')}>
                  <Icon name="upload" size={16} /> Upload a scan
                </button>
              </div>
            </header>

            {pendingJobs.length > 0 && (
              <section className="card ws-section" aria-labelledby="res-pending-title">
                <div className="card-header">
                  <h2 className="card-title" id="res-pending-title">Being read</h2>
                </div>
                <ul className="ws-list">
                  {pendingJobs.map((job) => (
                    <li className="ws-row" key={job.job_id}>
                      <span className="ws-chip ws-chip--cyan" aria-hidden="true"><span className="res-spinner" /></span>
                      <div className="ws-row__body">
                        <div className="ws-row__title">Scan #{job.ct_scan_id}</div>
                        <div className="ws-row__meta">
                          Sent {formatDate(job.created_at)}{job.dentist_name && <> · Dr. {job.dentist_name}</>}
                        </div>
                      </div>
                      <span className="status-badge status--info">AI reading</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {readyJobs.length > 0 ? (
              <ul className="res-list">
                {readyJobs.map((job) => {
                  const statusLabel = getBackendJobStatusLabel(job.status);
                  const statusClass = getBackendJobStatusClass(job.status);
                  const completedDate = job.completed_at;
                  const metaDate = completedDate || job.updated_at || job.created_at;
                  const metaLabel = completedDate ? 'completed' : 'updated';
                  const isReady = job.status === 'dentist_reviewed' || job.status === 'finalized';
                  const fromDentist = Boolean(job.dentist_notes?.trim());
                  const previewSource = job.dentist_notes?.trim() || job.draft_report?.trim() || '';
                  const preview = previewSource.length > 240 ? previewSource.slice(0, 240) + '…' : previewSource;
                  return (
                    <li className={`card res-card${isReady ? ' res-card--ready' : ''}`} key={job.job_id}>
                      <div className="res-card__head">
                        <div>
                          <h2 className="res-card__title">Scan #{job.ct_scan_id}</h2>
                          <p className="ws-row__meta">
                            Sent {formatDate(job.created_at)} · {metaLabel} {metaDate ? formatDate(metaDate) : '—'}
                            {job.dentist_name && <> · Dr. {job.dentist_name}</>}
                          </p>
                        </div>
                        <span className={`status-badge ${statusClass}`}>{statusLabel}</span>
                      </div>

                      {preview ? (
                        <div className={`res-note${fromDentist ? '' : ' res-note--ai'}`}>
                          <p className="res-note__label">{fromDentist ? 'From your dentist' : 'AI draft summary'}</p>
                          <p className="res-note__text">{preview}</p>
                        </div>
                      ) : (
                        <p className="ws-row__meta">{isReady ? 'No notes were added.' : 'Your dentist is still reviewing this scan.'}</p>
                      )}

                      <div className="res-card__actions">
                        <button className="btn btn--primary btn--sm" onClick={() => { setSelectedJob(job); setActiveView('patient-case-detail'); }}>
                          <Icon name="eye" size={16} /> Open report
                        </button>
                        <button className="btn btn--ghost btn--sm" onClick={() => window.print()}>
                          <Icon name="download" size={16} /> Print
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : fallbackResultCards.length > 0 ? (
              <ul className="res-list">
                {fallbackResultCards.map(({ caseItem, statusLabel, statusClass, metaDate, metaLabel, isReady }) => (
                  <li className={`card res-card${isReady ? ' res-card--ready' : ''}`} key={caseItem.id}>
                    <div className="res-card__head">
                      <div>
                        <h2 className="res-card__title">{caseItem.imageType} analysis</h2>
                        <p className="ws-row__meta">{metaLabel}: {metaDate ? formatDate(metaDate) : '—'}</p>
                      </div>
                      <span className={`status-badge ${statusClass}`}>{statusLabel}</span>
                    </div>
                    <div className="res-card__figures">
                      <span><strong>{caseItem.finalFindings.length}</strong> findings</span>
                      <span className="res-card__urgent"><strong>{caseItem.finalFindings.filter(f => f.urgency === 'high').length}</strong> high priority</span>
                    </div>
                    {caseItem.patientExplanation && (
                      <div className="res-note">
                        <p className="res-note__label">From your dentist</p>
                        <p className="res-note__text">{caseItem.patientExplanation}</p>
                      </div>
                    )}
                    <div className="res-card__actions">
                      <button className="btn btn--primary btn--sm" onClick={() => void handleViewFullReport(caseItem)}>
                        <Icon name="eye" size={16} /> Open report
                      </button>
                      <button className="btn btn--ghost btn--sm" onClick={() => window.print()}>
                        <Icon name="download" size={16} /> Print
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : pendingJobs.length === 0 && (
              <div className="card ws-empty">
                <span className="ws-empty__mark"><Icon name="file-text" /></span>
                <p className="ws-empty__title">No results yet</p>
                <p className="ws-empty__copy">Once your dentist has checked a scan, the result appears here.</p>
                <button className="btn btn--outline btn--sm" onClick={() => setActiveView('patient-upload')}>Upload a scan</button>
              </div>
            )}
          </>
        );
      }

      // ============== PATIENT UPLOAD (Panoramic Only) ==============
      case 'patient-upload': {
        const busy = uploadStatus === 'uploading' || uploadStatus === 'processing';
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">AI analysis</p>
                <h1 className="ws-title">Upload a scan</h1>
                <p className="ws-lede">Send a panoramic X-ray (OPG). The AI reads it in a few minutes and your dentist checks it before you see the result.</p>
              </div>
            </header>

            <div className="ws-split">
              <section className="card upload-panel" aria-label="Upload a panoramic X-ray">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleInputChange}
                  accept="image/jpeg,image/png,image/jpg,.dcm"
                  hidden
                />

                {uploadStatus === 'complete' && (
                  <p className="ws-alert ws-alert--ok" role="status">Uploaded. Taking you to your results…</p>
                )}
                {uploadStatus === 'error' && (
                  <p className="ws-alert" role="alert">The upload failed. {uploadError || 'Please try again.'}</p>
                )}

                {!uploadedFile ? (
                  <div
                    className={`upload-dropzone${isDragging ? ' is-dragging' : ''}`}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                  >
                    <span className="ws-empty__mark"><Icon name="upload" /></span>
                    <p className="ws-empty__title">{isDragging ? 'Drop it here' : 'Drop your panoramic X-ray here'}</p>
                    <p className="ws-empty__copy">JPG, PNG or DICOM, up to 10 MB</p>
                    <button className="btn btn--outline btn--sm" onClick={() => fileInputRef.current?.click()}>Choose a file</button>
                  </div>
                ) : (
                  <>
                    <div className="upload-file">
                      <div className="upload-file__thumb">
                        {uploadPreview && <img src={uploadPreview} alt="The chosen X-ray" />}
                      </div>
                      <div className="ws-row__body">
                        <div className="ws-row__title">{uploadedFile.name}</div>
                        <div className="ws-row__meta">{(uploadedFile.size / 1024 / 1024).toFixed(2)} MB · {uploadedFile.type || 'DICOM'}</div>
                        {uploadStatus === 'idle' && <span className="status-badge status--success">Ready to send</span>}
                        {busy && (
                          <div className="upload-file__progress">
                            <div className="upload-progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadStatus === 'processing' ? 100 : uploadProgress}>
                              <div className={`upload-progress__bar${uploadStatus === 'processing' ? ' is-working' : ''}`} style={{ width: `${uploadStatus === 'processing' ? 100 : uploadProgress}%` }} />
                            </div>
                            <span className="ws-row__meta" role="status">
                              {uploadStatus === 'uploading' ? `Uploading… ${uploadProgress}%` : 'The AI is reading your scan…'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="upload-panel__actions">
                      <button className="btn btn--ghost" onClick={clearUpload} disabled={busy}>Remove</button>
                      <button className="btn btn--primary" onClick={handleUpload} disabled={busy || uploadStatus === 'complete'}>
                        <Icon name="upload" size={16} /> {busy ? 'Sending…' : 'Upload and analyze'}
                      </button>
                    </div>
                  </>
                )}
              </section>

              <aside className="card upload-tips" aria-labelledby="upload-tips-title">
                <span className="ws-chip ws-chip--cyan" aria-hidden="true"><Icon name="tooth" /></span>
                <h2 className="card-title" id="upload-tips-title">For the clearest reading</h2>
                <ul>
                  <li>Send a panoramic X-ray (OPG) showing the whole mouth.</li>
                  <li>Keep it upright, not rotated or mirrored.</li>
                  <li>Avoid blurry or low-contrast photos of a screen.</li>
                  <li>DICOM files keep the most detail.</li>
                </ul>
              </aside>
            </div>
          </>
        );
      }

      // ============== PATIENT HISTORY (Case Timeline) ==============
      case 'patient-history': {
        const APPT_LABEL: Record<Appointment['status'], string> = {
          pending_dentist: 'Waiting on your dentist',
          pending_patient: 'Waiting on you',
          confirmed: 'Confirmed',
          completed: 'Completed',
          cancelled: 'Cancelled',
          'no-show': 'Missed',
        };
        const upcomingIds = new Set(upcomingAppointments.map((a) => a.id));
        type TimelineEvent = { id: string; when: Date; kind: 'scan' | 'visit'; title: string; meta: string; badge: string; badgeClass: string; upcoming: boolean; onOpen?: () => void };
        const events: TimelineEvent[] = [
          ...(sortedBackendJobs.length > 0
            ? sortedBackendJobs.map((job): TimelineEvent => ({
                id: `job-${job.job_id}`,
                when: new Date(job.created_at),
                kind: 'scan',
                title: `Scan #${job.ct_scan_id} sent`,
                meta: job.status === 'dentist_reviewed' || job.status === 'finalized'
                  ? `Checked by ${job.dentist_name ? `Dr. ${job.dentist_name}` : 'your dentist'}`
                  : job.status === 'draft_ready' ? 'Waiting for your dentist to check it' : job.status === 'failed' ? 'The reading did not finish' : 'Being read by the AI',
                badge: getBackendJobStatusLabel(job.status),
                badgeClass: getBackendJobStatusClass(job.status),
                upcoming: false,
                onOpen: job.status === 'dentist_reviewed' || job.status === 'finalized'
                  ? () => { setSelectedJob(job); setActiveView('patient-case-detail'); }
                  : undefined,
              }))
            : patientCases.map((caseItem): TimelineEvent => ({
                id: `case-${caseItem.id}`,
                when: new Date(caseItem.uploadedAt),
                kind: 'scan',
                title: `${caseItem.imageType} sent`,
                meta: `${caseItem.finalFindings.length || caseItem.aiFindings.length} findings`,
                badge: getStatusLabel(caseItem.status),
                badgeClass: getStatusClass(caseItem.status),
                upcoming: false,
                onOpen: caseItem.status === 'SENT_TO_PATIENT' ? () => void handleViewFullReport(caseItem) : undefined,
              }))),
          ...appointments.map((appt): TimelineEvent => {
            const when = new Date(`${appt.date}T${appt.time || '00:00'}`);
            return {
              id: `appt-${appt.id}`,
              when,
              kind: 'visit',
              title: `${getAppointmentTypeLabel(appt.type)} with ${appt.dentistName}`,
              meta: `${formatTime(appt.time)} · ${appt.duration} min`,
              badge: APPT_LABEL[appt.status] ?? appt.status,
              badgeClass: appt.status === 'pending_dentist' || appt.status === 'pending_patient' ? 'pending' : appt.status,
              upcoming: upcomingIds.has(appt.id),
            };
          }),
        ].sort((x, y) => y.when.getTime() - x.when.getTime());

        const months: { label: string; items: TimelineEvent[] }[] = [];
        for (const ev of events) {
          const label = ev.when.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
          const last = months[months.length - 1];
          if (last && last.label === label) last.items.push(ev);
          else months.push({ label, items: [ev] });
        }

        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Calendar</p>
                <h1 className="ws-title">Your care timeline</h1>
                <p className="ws-lede">Every scan you sent and every visit, newest first.</p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--primary" onClick={() => setShowScheduler(true)}>
                  <Icon name="calendar" size={16} /> Book a visit
                </button>
              </div>
            </header>

            {months.length === 0 ? (
              <div className="card ws-empty">
                <span className="ws-empty__mark"><Icon name="clock" /></span>
                <p className="ws-empty__title">Nothing on your timeline yet</p>
                <p className="ws-empty__copy">Scans you send and visits you book will line up here.</p>
              </div>
            ) : (
              <div className="tl">
                {months.map((month) => (
                  <section className="tl-month" key={month.label} aria-label={month.label}>
                    <h2 className="tl-month__label">{month.label}</h2>
                    <ol className="tl-list">
                      {month.items.map((ev) => (
                        <li className={`tl-item tl-item--${ev.kind}${ev.upcoming ? ' tl-item--upcoming' : ''}`} key={ev.id}>
                          <span className="tl-item__dot" aria-hidden="true"><Icon name={ev.kind === 'scan' ? 'file-text' : 'calendar'} size={14} /></span>
                          <div className="card tl-item__card">
                            <div className="ws-row__body">
                              <p className="tl-item__date">
                                {ev.when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                                {ev.upcoming && <span className="tl-item__soon">Upcoming</span>}
                              </p>
                              <div className="ws-row__title">{ev.title}</div>
                              <div className="ws-row__meta">{ev.meta}</div>
                            </div>
                            <div className="tl-item__aside">
                              <span className={`status-badge ${ev.badgeClass}`}>{ev.badge}</span>
                              {ev.onOpen && (
                                <button className="btn btn--ghost btn--sm" onClick={ev.onOpen}>Open report</button>
                              )}
                            </div>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </section>
                ))}
              </div>
            )}
          </>
        );
      }

      // ============== PATIENT TREATMENT ==============
      case 'patient-treatment':
        return (
          <TreatmentPlanning userRole="patient" onPlansChange={handlePlansChange} />
        );

      // ============== PATIENT MESSAGES ==============
      case 'patient-messages':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Chat</p>
                <h1 className="ws-title">Messages</h1>
              </div>
            </header>
            <MessagingSystem
              userId={CURRENT_PATIENT_ID}
              userName={CURRENT_PATIENT_NAME}
              userRole="patient"
            />
          </>
        );

      // ============== PATIENT APPOINTMENTS ==============
      case 'patient-appointments':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Visits</p>
                <h1 className="ws-title">Your appointments</h1>
                <p className="ws-lede">
                  <strong>{upcomingAppointments.length}</strong> upcoming
                  {appointments.some((a) => a.status === 'pending_patient') && <> · your dentist proposed a time, answer it below</>}
                </p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--primary" onClick={() => setShowScheduler(true)}>
                  <Icon name="calendar" size={16} /> Book a visit
                </button>
              </div>
            </header>

            {upcomingAppointments.length > 0 && (
              <div className="ws-banner">
                <div>
                  <p className="ws-banner__kicker">Next visit</p>
                  <p className="ws-banner__title">
                    {getAppointmentTypeLabel(upcomingAppointments[0].type)} with {upcomingAppointments[0].dentistName}
                  </p>
                  <p className="ws-banner__copy">
                    {getRelativeDate(upcomingAppointments[0].date)} at {formatTime(upcomingAppointments[0].time)} · {upcomingAppointments[0].duration} min
                  </p>
                </div>
              </div>
            )}

            <div className="ws-section">
              <PendingRequestsWidget
                appointments={appointmentDtos}
                userRole="patient"
                onAccept={(id) => handleUpdateAppointmentStatus(String(id), 'confirmed')}
                onDecline={(id) => handleUpdateAppointmentStatus(String(id), 'cancelled')}
                onCounterPropose={handleCounterPropose}
              />
            </div>

            <AppointmentList
              appointments={appointments}
              userRole="patient"
              onRefresh={() => void loadAppointments()}
              onUpdateStatus={handleUpdateAppointmentStatus}
            />
          </>
        );

      // ============== PATIENT CASE DETAIL (read-only) ==============
      case 'patient-case-detail':
        if (!currentSelectedJob) { setActiveView('patient-results'); return null; }
        return (
          <PatientCaseDetailView
            job={currentSelectedJob}
            onBack={() => { setActiveView('patient-results'); setSelectedJob(null); }}
          />
        );

      default:
        return <p>View not found</p>;
    }
  };

  return (
    <DashboardLayout
      role="patient"
      userName={CURRENT_PATIENT_NAME}
      userId={CURRENT_PATIENT_ID}
      activeView={activeView}
      onViewChange={setActiveView}
      reminderItems={remindMeItems}
      badges={{ 'patient-treatment': plansWaiting }}
      onNotification={handleAppointmentNotification}
    >
      {renderContent()}
      
      {/* Full Report Modal */}
      {showReportModal && selectedCase && (
        <FullReportModal 
          caseData={selectedCase} 
          onClose={() => {
            setShowReportModal(false);
            setSelectedCase(null);
          }} 
        />
      )}

      {/* Appointment Scheduler Modal */}
      {showScheduler && (
        <AppointmentScheduler
          userRole="patient"
          onCreateAppointment={handleCreateAppointment}
          onClose={() => setShowScheduler(false)}
          onSuccess={(appointment) => {
            const mapped = mapAppointmentDtoToUi(appointment);
            setAppointmentDtos((prev) => [...prev, appointment]);
            setAppointments((prev) => [...prev, mapped]);
            setShowScheduler(false);
          }}
        />
      )}
    </DashboardLayout>
  );
};

export default PatientDashboard;
