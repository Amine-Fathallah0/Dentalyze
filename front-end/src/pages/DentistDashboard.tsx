import { cloneElement, useState, useRef, useCallback, useEffect, useMemo, type JSX } from 'react';
import { useAuth } from '../context/useAuth';
import DashboardLayout from '../components/layout/DashboardLayout';
import UiIcon from '../components/ui/Icon';
import AppointmentList from '../components/appointments/AppointmentList';
import AppointmentScheduler from '../components/appointments/AppointmentScheduler';
import PendingRequestsWidget from '../components/appointments/PendingRequestsWidget';
import DentistAvailabilityEditor from '../components/availability/DentistAvailabilityEditor';
import MessagingSystem from '../components/MessagingSystem';
import TreatmentPlanning from '../components/TreatmentPlanning';
import ClinicalChart from '../components/ClinicalChart';
import PatientSearch from '../components/PatientSearch';
import DentistCaseDetailView from '../components/DentistCaseDetailView';
import { acceptAppointment, approveLink, cancelAppointment, completeAppointment, counterProposeAppointment, createAppointment, declineAppointment, errorDetail, fetchActivePatients, fetchAppointments, fetchJobs, fetchMe, fetchPendingLinks, generateDraft, markAppointmentNoShow, rejectLink, reviewJob, uploadCTScan, type ActivePatientDto, type AIJobDto, type AppointmentDto, type MeDto, type PendingLinkDto, type NotificationDto } from '../lib/backendApi';
import { parseBackendDateTime } from '../lib/dateTime';
import { splitOpenCases, visitsLeft, type LoadState } from '../lib/dashboard';
import PatientsHub from './PatientsHub';
import {
  database,
  formatDate,
  formatTime,
  getAppointmentTypeLabel,
  type Appointment
} from '../data/database';


// Better icons with improved styling
const icons: Record<string, JSX.Element> = {
  home: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  users: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>,
  'user-plus': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>,
  'user-check': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="8.5" cy="7" r="4"/><polyline points="17 11 19 13 23 9"/></svg>,
  'user-x': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="18" y1="8" x2="23" y2="13"/><line x1="23" y1="8" x2="18" y2="13"/></svg>,
  upload: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>,
  inbox: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11L2 12v6a2 2 0 002 2h16a2 2 0 002-2v-6l-3.45-6.89A2 2 0 0016.76 4H7.24a2 2 0 00-1.79 1.11z"/></svg>,
  'file-text': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>,
  'check-circle': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>,
  check: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>,
  'x-circle': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>,
  clock: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
  activity: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>,
  eye: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>,
  edit: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
  save: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>,
  info: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
  'message-circle': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"/></svg>,
  send: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>,
  'alert-triangle': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  'alert-circle': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
  x: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
  tooth: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2C8 2 5 5 5 9c0 2 1 4 2 5v6a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-6c1-1 2-3 2-5 0-4-3-7-7-7z"/></svg>,
  download: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>,
  calendar: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
  phone: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72 12.84 12.84 0 00.7 2.81 2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45 12.84 12.84 0 002.81.7A2 2 0 0122 16.92z"/></svg>,
  mail: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>,
  'chevron-left': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>,
  'map-pin': <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>,
  award: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/></svg>,
  briefcase: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/></svg>,
  hash: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>,
  shield: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
};

// The page's own drawings first; any other name comes from the shared set.
const Icon = ({ name, size }: { name: string; size?: number }) => {
  const icon = icons[name];
  if (!icon) return <UiIcon name={name} size={size ?? 20} />;
  return size ? cloneElement(icon, { width: size, height: size }) : icon;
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

const VALID_FILE_TYPES = ['image/jpeg', 'image/png', 'image/jpg', 'application/dicom'] as const;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

const validateFile = (file: File): { valid: boolean; error?: string } => {
  if (!VALID_FILE_TYPES.includes(file.type as typeof VALID_FILE_TYPES[number]) && !file.name.toLowerCase().endsWith('.dcm')) {
    return { valid: false, error: 'Invalid file type. Please upload JPG, PNG, or DICOM files.' };
  }
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: 'File too large. Maximum size is 10MB.' };
  }
  return { valid: true };
};

type DashboardSource = 'cases' | 'appointments' | 'patients' | 'requests';
const sourceNames: Record<DashboardSource, string> = {
  cases: 'cases', appointments: 'appointments', patients: 'patients', requests: 'patient requests',
};
const listNames = (names: string[]) => new Intl.ListFormat('en').format(names);

const DentistDashboard = () => {
  const { user } = useAuth();
  const currentDentistId = user?.id ?? '';
  const currentDentistName = user?.name ?? '';
  const [activeView, setActiveView] = useState('dentist-dashboard');
  // The patient picked in the top bar's search; the patients page opens on them.
  const [searchedPatient, setSearchedPatient] = useState<{ name: string; pick: number } | null>(null);
  const [reviewingJob, setReviewingJob] = useState<AIJobDto | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [jobActionLoading, setJobActionLoading] = useState(false);
  const [showScheduler, setShowScheduler] = useState(false);
  const [showAvailability, setShowAvailability] = useState(false);
  // The availability slide-over closes on Escape.
  useEffect(() => {
    if (!showAvailability) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowAvailability(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAvailability]);
  const [overviewMode, setOverviewMode] = useState<'week' | 'month'>('week');
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const d = new Date();
    d.setDate(1);
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [appointmentDtos, setAppointmentDtos] = useState<AppointmentDto[]>([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0); // Force re-render for dynamic data
  const [backendJobs, setBackendJobs] = useState<AIJobDto[]>([]);
  const [backendJobsLoading, setBackendJobsLoading] = useState(false);
  const [backendJobsError, setBackendJobsError] = useState<string | null>(null);
  // How the last load of each source went. The dashboard only shows a figure
  // once its source is ready, so a failed load never reads as zero.
  const [loads, setLoads] = useState<Record<DashboardSource, LoadState>>({
    cases: 'loading', appointments: 'loading', patients: 'loading', requests: 'loading',
  });
  const settleLoad = useCallback((source: DashboardSource, state: LoadState) => {
    setLoads((prev) => (prev[source] === state ? prev : { ...prev, [source]: state }));
  }, []);
  const appointmentsRequestId = useRef(0);
  const appointmentsRefreshTimer = useRef<number | null>(null);
  
  // Upload state
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'processing' | 'complete' | 'error'>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedPatientForUpload, setSelectedPatientForUpload] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Profile editing state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [meData, setMeData] = useState<MeDto | null>(null);
  const [profileForm, setProfileForm] = useState({
    name: currentDentistName || database.dentistProfile.name,
    email: database.dentistProfile.email,
    phone: database.dentistProfile.phone,
    clinic: database.dentistProfile.clinic,
    specialization: database.dentistProfile.specialization,
    address: database.dentistProfile.address,
    availability: database.dentistProfile.availability
  });
  
  // Pending requests — real backend data
  const [pendingRequestsState, setPendingRequestsState] = useState<PendingLinkDto[]>([]);
  const [activePatients, setActivePatients] = useState<ActivePatientDto[]>([]);

  const loadPendingLinks = useCallback(async () => {
    try {
      const links = await fetchPendingLinks();
      setPendingRequestsState(links);
      settleLoad('requests', 'ready');
    } catch {
      settleLoad('requests', 'failed');
    }
  }, [settleLoad]);

  const loadActivePatients = useCallback(async () => {
    try {
      const patients = await fetchActivePatients();
      setActivePatients(patients);
      settleLoad('patients', 'ready');
    } catch {
      settleLoad('patients', 'failed');
    }
  }, [settleLoad]);

  useEffect(() => {
    void loadPendingLinks();
    void loadActivePatients();
  }, [loadPendingLinks, loadActivePatients]);
  
  const [actionFeedback, setActionFeedback] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const loadJobs = useCallback(async () => {
    const shouldLoadJobs = activeView === 'dentist-dashboard' || activeView === 'dentist-patients';
    if (!shouldLoadJobs) {
      return;
    }

    setBackendJobsLoading(true);
    setBackendJobsError(null);
    try {
      const jobs = await fetchJobs();
      setBackendJobs(jobs);
      settleLoad('cases', 'ready');
    } catch (error) {
      console.error(error);
      setBackendJobsError('Check your connection, then try again.');
      settleLoad('cases', 'failed');
    } finally {
      setBackendJobsLoading(false);
    }
  }, [activeView, settleLoad]);

  const loadAppointments = useCallback(async () => {
    const requestId = ++appointmentsRequestId.current;
    setAppointmentsLoading(true);
    setAppointmentsError(null);
    try {
      const items = await fetchAppointments();
      if (requestId !== appointmentsRequestId.current) {
        return;
      }
      setAppointmentDtos(items);
      setAppointments(items.map(mapAppointmentDtoToUi));
      settleLoad('appointments', 'ready');
    } catch {
      if (requestId !== appointmentsRequestId.current) {
        return;
      }
      setAppointmentsError('Unable to load appointments.');
      settleLoad('appointments', 'failed');
    } finally {
      if (requestId === appointmentsRequestId.current) {
        setAppointmentsLoading(false);
      }
    }
  }, [settleLoad]);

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
    } else if (status === 'completed') {
      updated = await completeAppointment(Number(appointmentId));
    } else if (status === 'no-show') {
      updated = await markAppointmentNoShow(Number(appointmentId));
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

  useEffect(() => {
    void loadJobs();
  }, [loadJobs, refreshKey]);

  useEffect(() => {
    if (activeView === 'dentist-dashboard' || activeView === 'dentist-appointments') {
      void loadAppointments();
    }
  }, [activeView, loadAppointments]);

  useEffect(() => {
    fetchMe().then(data => {
      setMeData(data);
      setProfileForm(prev => ({
        ...prev,
        name: data.full_name,
        email: data.email,
        phone: data.contact_number ?? prev.phone,
        address: data.location ?? prev.address,
      }));
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const shouldAutoRefresh = activeView === 'dentist-patients';
    if (!shouldAutoRefresh) {
      return;
    }

    void loadJobs();
    const intervalId = window.setInterval(() => {
      void loadJobs();
    }, 15000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeView, loadJobs]);

  useEffect(() => {
    if (activeView === 'dentist-patients' || activeView === 'dentist-dashboard') {
      void loadActivePatients();
      void loadPendingLinks();
    }
  }, [activeView, loadActivePatients, loadPendingLinks]);

  const dentistPatientsForScheduler = useMemo(
    () => activePatients.map((patient) => ({
      id: String(patient.id),
      name: patient.patient_name,
      email: patient.patient_email,
    })),
    [activePatients]
  );
  const calendarLabel = useMemo(
    () => calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    [calendarMonth]
  );
  const weekStart = useMemo(() => {
    const d = new Date(selectedDate);
    const weekday = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - weekday);
    d.setHours(0, 0, 0, 0);
    return d;
  }, [selectedDate]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, idx) => {
      const d = new Date(weekStart);
      d.setDate(weekStart.getDate() + idx);
      return d;
    }),
    [weekStart]
  );
  const weekLabel = useMemo(() => {
    const end = new Date(weekStart);
    end.setDate(weekStart.getDate() + 6);
    const startLabel = weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endLabel = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${startLabel} - ${endLabel}`;
  }, [weekStart]);
  const calendarCells = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const totalDays = new Date(year, month + 1, 0).getDate();
    const leadingBlanks = (firstDay.getDay() + 6) % 7; // Monday = 0
    const cells: Array<Date | null> = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= totalDays; day += 1) {
      const d = new Date(year, month, day);
      d.setHours(0, 0, 0, 0);
      cells.push(d);
    }
    return cells;
  }, [calendarMonth]);
  const selectedDateStr = useMemo(() => formatLocalDate(selectedDate), [selectedDate]);
  const selectedAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.date === selectedDateStr)
      .sort((a, b) => a.time.localeCompare(b.time)),
    [appointments, selectedDateStr]
  );
  const { dentistProfile } = database;
  // Ticks every half minute, so a visit stops being "next" once it starts.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const todaysAppointments = useMemo(() => {
    const today = formatLocalDate(now);
    return appointments.filter((appointment) =>
      appointment.date === today
      && (appointment.status === 'pending_dentist' || appointment.status === 'pending_patient' || appointment.status === 'confirmed')
    );
  }, [appointments, now]);
  const { left: visitsToCome, next: nextVisit } = useMemo(() => visitsLeft(todaysAppointments, now), [todaysAppointments, now]);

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

  // Handle upload
  const handleUpload = useCallback(async () => {
    if (!uploadedFile || !selectedPatientForUpload) {
      alert('Please select a patient first.');
      return;
    }

    // selectedPatientForUpload holds the link id (from activePatients)
    setUploadError(null);
    const linkId = Number(selectedPatientForUpload);
    const patient = activePatients.find(p => p.id === linkId);
    if (!patient) return;

    setUploadStatus('uploading');
    setUploadProgress(0);

    const uploadInterval = setInterval(() => {
      setUploadProgress(prev => {
        if (prev >= 100) { clearInterval(uploadInterval); return 100; }
        return prev + 10;
      });
    }, 150);

    await new Promise(resolve => setTimeout(resolve, 1500));
    clearInterval(uploadInterval);
    setUploadProgress(100);
    setUploadStatus('processing');

    try {
      const uploaded = await uploadCTScan(
        linkId,
        uploadedFile,
        `Dentist upload for ${patient.patient_name}: ${uploadedFile.name}`
      );

      await generateDraft(uploaded.job.job_id);

      setUploadStatus('complete');
      setRefreshKey(prev => prev + 1);

      setTimeout(() => {
        setUploadedFile(null);
        setUploadPreview(null);
        setUploadProgress(0);
        setUploadStatus('idle');
        setSelectedPatientForUpload('');
        setActiveView('dentist-patients');
      }, 2000);
    } catch (error: unknown) {
      console.error(error);
      const axiosErr = error as { response?: { data?: Record<string, unknown> } };
      const data = axiosErr?.response?.data;
      let msg = 'Upload failed.';
      if (data) {
        const first = Object.values(data)[0];
        if (Array.isArray(first)) msg = String(first[0]);
        else if (typeof first === 'string') msg = first;
        else msg = JSON.stringify(data);
      }
      setUploadError(msg);
      setUploadStatus('error');
    }
  }, [uploadedFile, selectedPatientForUpload, activePatients]);

  // Clear upload
  const clearUpload = useCallback(() => {
    setUploadedFile(null);
    setUploadPreview(null);
    setUploadProgress(0);
    setUploadStatus('idle');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  // Calculate stats
  const casesThisMonth = useMemo(() => {
    const now = new Date();
    return backendJobs.filter(job => {
      const d = new Date(job.created_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;
  }, [backendJobs]);

  const { toReview, inProgress } = useMemo(() => splitOpenCases(backendJobs), [backendJobs]);

  const openCase = (job: AIJobDto) => {
    setReviewingJob(job);
    setReviewNotes(job.dentist_notes || '');
    setActiveView('case-detail');
  };

  // One line per case. The button carries the patient's name for screen readers.
  const renderCaseRow = (job: AIJobDto) => {
    const patient = job.patient_name || 'Unknown patient';
    const failed = job.status === 'failed';
    const action = failed ? 'Try again' : job.status === 'draft_ready' ? 'Review' : 'Open';
    return (
      <li className="ws-row" key={job.job_id}>
        <span className="ws-avatar" aria-hidden="true">{patient.split(' ').map((n) => n[0]).join('').slice(0, 2)}</span>
        <div className="ws-row__body">
          <div className="ws-row__title">{patient}</div>
          <div className="ws-row__meta">
            {failed && <span className="ws-row__problem">Processing failed · </span>}
            {job.status === 'draft_ready' && 'AI draft ready · '}
            Scan #{job.ct_scan_id} · {formatDate(job.created_at)}
          </div>
        </div>
        <button
          className="btn btn--outline btn--sm"
          aria-label={`${action}: ${patient}, scan #${job.ct_scan_id}`}
          onClick={() => (failed ? void handleGenerateDraftForJob(job) : openCase(job))}
          disabled={failed && jobActionLoading}
        >
          {action}
        </button>
      </li>
    );
  };

  const showAllPatients = () => { setSearchedPatient(null); setActiveView('dentist-patients'); };

  const renderCaseGroup = (title: string, jobs: AIJobDto[], limit: number) => jobs.length > 0 && (
    <div className="ws-group">
      <h3 className="ws-group__title">{title} <span className="ws-group__count">{jobs.length}</span></h3>
      <ul className="ws-list">{jobs.slice(0, limit).map(renderCaseRow)}</ul>
      {jobs.length > limit && (
        <button className="btn btn--ghost btn--sm" onClick={showAllPatients}>
          {jobs.length - limit} more in Patients
        </button>
      )}
    </div>
  );

  const reloadDashboard = () => {
    void loadJobs();
    void loadAppointments();
    void loadActivePatients();
    void loadPendingLinks();
  };

  const renderFigure = (label: string, source: DashboardSource, value: number, tone = '') => (
    <li className={`ws-stat${tone}`}>
      <span className="ws-stat__label">{label}</span>
      <span className="ws-stat__value">
        {loads[source] === 'ready' ? value : <><span aria-hidden="true">–</span><span className="visually-hidden">{loads[source] === 'failed' ? 'Not available' : 'Loading'}</span></>}
      </span>
    </li>
  );

  // Waiting cases first: they are what the dentist opens this page for.
  const renderOpenCases = () => {
    if (backendJobsLoading) {
      return (
        <div className="ws-empty" role="status">
          <span className="ws-empty__mark"><Icon name="loader" /></span>
          <p className="ws-empty__title">Loading cases</p>
        </div>
      );
    }
    if (backendJobsError) {
      return (
        <div className="ws-empty ws-empty--error">
          <span className="ws-empty__mark"><Icon name="alert-triangle" /></span>
          <p className="ws-empty__title">Cases could not be loaded</p>
        </div>
      );
    }
    if (toReview.length === 0 && inProgress.length === 0) {
      return (
        <div className="ws-empty">
          <span className="ws-empty__mark"><Icon name="check-circle" /></span>
          <p className="ws-empty__title">All caught up</p>
          <p className="ws-empty__copy">No case needs your review and no scan is being processed.</p>
        </div>
      );
    }
    return (
      <>
        {renderCaseGroup('Needs your review', toReview, 5)}
        {renderCaseGroup('Being processed', inProgress, 3)}
      </>
    );
  };

  // Pending request handlers
  const handleAcceptPatient = async (requestId: string) => {
    try {
      await approveLink(Number(requestId));
      setPendingRequestsState(prev => prev.filter(r => String(r.id) !== requestId));
      void loadActivePatients();
      setActionFeedback({ type: 'success', message: 'Patient accepted successfully!' });
    } catch (error) {
      setActionFeedback({ type: 'error', message: errorDetail(error, 'Failed to accept patient. Please try again.') });
    }
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const handleRejectPatient = async (requestId: string) => {
    try {
      await rejectLink(Number(requestId));
      setPendingRequestsState(prev => prev.filter(r => String(r.id) !== requestId));
      setActionFeedback({ type: 'info', message: 'Patient request has been declined.' });
    } catch {
      setActionFeedback({ type: 'error', message: 'Failed to decline request. Please try again.' });
    }
    setTimeout(() => setActionFeedback(null), 4000);
  };


  // Backend job action handlers
  const handleGenerateDraftForJob = async (job: AIJobDto) => {
    setJobActionLoading(true);
    try {
      const updated = await generateDraft(job.job_id);
      setRefreshKey(prev => prev + 1);
      setReviewingJob(updated);
      setActionFeedback({ type: 'success', message: 'Draft report generated. You can now review it.' });
    } catch {
      setActionFeedback({ type: 'error', message: 'Failed to generate draft. Please try again.' });
    } finally {
      setJobActionLoading(false);
      setTimeout(() => setActionFeedback(null), 4000);
    }
  };

  const handleReviewJobAction = async (decision: 'reviewed' | 'finalized') => {
    if (!reviewingJob) return;
    setJobActionLoading(true);
    try {
      const updated = await reviewJob(reviewingJob.job_id, decision, reviewNotes);
      setRefreshKey(prev => prev + 1);
      setReviewingJob(updated);
      setReviewNotes(updated.dentist_notes || '');
      setActionFeedback({ type: 'success', message: decision === 'finalized' ? 'Report finalized successfully.' : 'Report marked as reviewed.' });
      if (decision === 'finalized') setActiveView('dentist-patients');
    } catch {
      setActionFeedback({ type: 'error', message: 'Failed to save review. Please try again.' });
    } finally {
      setJobActionLoading(false);
      setTimeout(() => setActionFeedback(null), 4000);
    }
  };

  // Profile handlers
  const handleProfileSave = () => {
    setIsEditingProfile(false);
    setActionFeedback({ type: 'success', message: 'Profile updated successfully!' });
    setTimeout(() => setActionFeedback(null), 4000);
  };

  const handleProfileCancel = () => {
    setProfileForm({
      name: meData?.full_name ?? currentDentistName ?? database.dentistProfile.name,
      email: meData?.email ?? database.dentistProfile.email,
      phone: meData?.contact_number ?? database.dentistProfile.phone,
      clinic: database.dentistProfile.clinic,
      specialization: database.dentistProfile.specialization,
      address: meData?.location ?? database.dentistProfile.address,
      availability: database.dentistProfile.availability
    });
    setIsEditingProfile(false);
  };

  const renderContent = () => {
    switch (activeView) {
      // ============== DENTIST DASHBOARD ==============
      case 'dentist-dashboard': {
        const hour = now.getHours();
        const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
        const firstName = currentDentistName.split(' ')[0];
        const notLoaded = (Object.keys(loads) as DashboardSource[]).filter((source) => loads[source] === 'failed');
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">{now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
                <h1 className="ws-title">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
                {(loads.cases === 'ready' || loads.appointments === 'ready') && (
                  <p className="ws-lede">
                    {loads.cases === 'ready' && <><strong>{toReview.length}</strong> {toReview.length === 1 ? 'case needs' : 'cases need'} your review</>}
                    {loads.cases === 'ready' && loads.appointments === 'ready' && ' · '}
                    {loads.appointments === 'ready' && <><strong>{todaysAppointments.length}</strong> {todaysAppointments.length === 1 ? 'appointment' : 'appointments'} today</>}
                  </p>
                )}
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--outline" onClick={() => setActiveView('dentist-appointments')}>
                  <Icon name="calendar" size={16} /> Schedule
                </button>
                <button className="btn btn--primary" onClick={() => setActiveView('dentist-upload')}>
                  <Icon name="upload" size={16} /> New analysis
                </button>
              </div>
            </header>

            {notLoaded.length > 0 && (
              <div className="ws-alert ws-alert--action" role="alert">
                <span>Could not load your {listNames(notLoaded.map((source) => sourceNames[source]))}. Check your connection, then try again.</span>
                <button className="btn btn--outline btn--sm" onClick={reloadDashboard}>Try again</button>
              </div>
            )}

            <ul className="ws-stats" aria-label="Practice snapshot">
              {renderFigure('Active patients', 'patients', activePatients.length)}
              {renderFigure('Needs review', 'cases', toReview.length, ' ws-stat--coral')}
              {renderFigure('Pending requests', 'requests', pendingRequestsState.length, ' ws-stat--amber')}
              {renderFigure('Cases this month', 'cases', casesThisMonth, ' ws-stat--cyan')}
            </ul>

            <div className="ws-split">
              <section className="card" aria-labelledby="dentist-cases-title">
                <div className="card-header">
                  <h2 className="card-title" id="dentist-cases-title">Cases</h2>
                  <button className="btn btn--outline btn--sm" onClick={showAllPatients}>
                    View all
                  </button>
                </div>
                {renderOpenCases()}
              </section>

              <div className="ws-stack">
                <section className="card" aria-labelledby="dentist-today-title">
                  <div className="card-header">
                    <h2 className="card-title" id="dentist-today-title">Today</h2>
                    {loads.appointments === 'ready' && nextVisit && <span className="ws-row__meta">Next at {formatTime(nextVisit.time)}</span>}
                  </div>
                  {loads.appointments === 'ready' && visitsToCome.length > 0 ? (
                    <>
                      <ul className="ws-list">
                        {visitsToCome.slice(0, 5).map(appointment => (
                          <li className="ws-row" key={appointment.id}>
                            <span className="ws-avatar" aria-hidden="true">{appointment.patientName.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
                            <div className="ws-row__body">
                              <div className="ws-row__title">{appointment.patientName}</div>
                              <div className="ws-row__meta">{getAppointmentTypeLabel(appointment.type)}</div>
                            </div>
                            <span className="ws-row__aside">{formatTime(appointment.time)}</span>
                          </li>
                        ))}
                      </ul>
                      {visitsToCome.length > 5 && (
                        <button className="btn btn--ghost btn--sm" onClick={() => setActiveView('dentist-appointments')}>
                          {visitsToCome.length - 5} more in Appointments
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="ws-empty ws-empty--inline">
                      <p className="ws-empty__copy">
                        {loads.appointments === 'failed' ? "Today's appointments could not be loaded."
                          : loads.appointments === 'loading' ? 'Loading appointments…'
                          : todaysAppointments.length > 0 ? 'No more visits today.'
                          : 'Nothing booked for today.'}
                      </p>
                    </div>
                  )}
                </section>

                <section className="card" aria-labelledby="dentist-actions-title">
                  <div className="card-header">
                    <h2 className="card-title" id="dentist-actions-title">Quick actions</h2>
                  </div>
                  <div className="ws-actions">
                    <button className="ws-action" onClick={() => setActiveView('dentist-upload')}>
                      <span className="ws-chip"><Icon name="upload" /></span> New analysis
                    </button>
                    <button className="ws-action ws-action--cyan" onClick={() => setActiveView('dentist-patients')}>
                      <span className="ws-chip"><Icon name="inbox" /></span> Patients hub
                    </button>
                    <button className="ws-action ws-action--amber" onClick={() => setActiveView('dentist-appointments')}>
                      <span className="ws-chip"><Icon name="calendar" /></span> Appointments
                    </button>
                    <button className="ws-action ws-action--coral" onClick={() => setActiveView('dentist-messages')}>
                      <span className="ws-chip"><Icon name="message-circle" /></span> Messages
                    </button>
                  </div>
                </section>
              </div>
            </div>
          </>
        );
      }

      // ============== DENTIST PATIENTS HUB ==============
      case 'dentist-patients':
        return (
          <PatientsHub
            key={searchedPatient?.pick ?? 'all'}
            openOn={searchedPatient?.name}
            backendJobs={backendJobs}
            activePatients={activePatients}
            pendingLinks={pendingRequestsState}
            loading={backendJobsLoading}
            onOpenCase={(job) => {
              setReviewingJob(job);
              setReviewNotes(job.dentist_notes || '');
              setActiveView('case-detail');
            }}
            onAcceptPatient={handleAcceptPatient}
            onRejectPatient={handleRejectPatient}
            onRefresh={() => setRefreshKey(prev => prev + 1)}
          />
        );

      // ============== DENTIST APPOINTMENTS ==============
      case 'dentist-appointments': {
        const todayStr = formatLocalDate(new Date());
        const renderDay = (cell: Date) => {
          const dateStr = formatLocalDate(cell);
          const count = appointments.filter((a) => a.date === dateStr).length;
          const classes = ['cal-day'];
          if (dateStr === todayStr) classes.push('cal-day--today');
          if (count > 0) classes.push('cal-day--busy');
          return (
            <button
              key={dateStr}
              className={classes.join(' ')}
              aria-pressed={dateStr === selectedDateStr}
              aria-label={`${cell.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}, ${count} ${count === 1 ? 'appointment' : 'appointments'}`}
              onClick={() => setSelectedDate(cell)}
            >
              <span className="cal-day__n">{cell.getDate()}</span>
              <span className="cal-day__count">{count > 0 ? `${count} appt` : '·'}</span>
            </button>
          );
        };
        const shiftMonth = (delta: number) => {
          const next = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + delta, 1);
          setCalendarMonth(next);
          setSelectedDate(next);
        };
        const shiftWeek = (delta: number) => {
          const next = new Date(weekStart);
          next.setDate(weekStart.getDate() + delta * 7);
          setSelectedDate(next);
          setCalendarMonth(new Date(next.getFullYear(), next.getMonth(), 1));
        };
        const shift = overviewMode === 'month' ? shiftMonth : shiftWeek;
        const unit = overviewMode === 'month' ? 'month' : 'week';
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Schedule</p>
                <h1 className="ws-title">Appointments</h1>
                <p className="ws-lede">
                  <strong>{todaysAppointments.length}</strong> today · <strong>{appointments.length}</strong> on the books
                </p>
              </div>
              <div className="ws-head__actions">
                <button className="btn btn--outline" onClick={() => setShowAvailability(true)}>
                  <Icon name="clock" size={16} /> Availability
                </button>
                <button className="btn btn--primary" onClick={() => setShowScheduler(true)}>
                  <Icon name="calendar" size={16} /> Schedule new
                </button>
              </div>
            </header>

            {todaysAppointments.length > 0 && (
              <div className="ws-banner">
                <div>
                  <p className="ws-banner__kicker">Today</p>
                  <p className="ws-banner__title">
                    {todaysAppointments.length} {todaysAppointments.length === 1 ? 'appointment' : 'appointments'}
                  </p>
                  <p className="ws-banner__copy">
                    {nextVisit
                      ? <>Next: {getAppointmentTypeLabel(nextVisit.type)} with {nextVisit.patientName} at {formatTime(nextVisit.time)}</>
                      : 'No more visits to start today.'}
                  </p>
                </div>
              </div>
            )}

            {appointmentsError && <p className="ws-alert" role="alert">{appointmentsError}</p>}

            <div className="ws-split">
              <div className="ws-stack">
                <section className="card" aria-labelledby="cal-title">
                  <div className="card-header cal-head">
                    <h2 className="card-title" id="cal-title">Calendar</h2>
                    <div className="cal-tools">
                      <div className="cal-nav">
                        <button className="btn btn--outline btn--sm" onClick={() => shift(-1)} aria-label={`Previous ${unit}`}>
                          <Icon name="chevron-left" size={16} />
                        </button>
                        <span className="cal-nav__label" aria-live="polite">{overviewMode === 'month' ? calendarLabel : weekLabel}</span>
                        <button className="btn btn--outline btn--sm" onClick={() => shift(1)} aria-label={`Next ${unit}`}>
                          <Icon name="chevron-right" size={16} />
                        </button>
                      </div>
                      <div className="ws-seg" role="group" aria-label="Calendar range">
                        <button className="ws-seg__btn" aria-pressed={overviewMode === 'week'} onClick={() => setOverviewMode('week')}>Week</button>
                        <button className="ws-seg__btn" aria-pressed={overviewMode === 'month'} onClick={() => setOverviewMode('month')}>Month</button>
                      </div>
                    </div>
                  </div>
                  <div className="cal-grid" aria-hidden="true">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => (
                      <div key={day} className="cal-dow">{day}</div>
                    ))}
                  </div>
                  <div className="cal-grid">
                    {overviewMode === 'month'
                      ? calendarCells.map((cell, idx) => (cell ? renderDay(cell) : <div key={`blank-${idx}`} className="cal-blank" />))
                      : weekDays.map(renderDay)}
                  </div>
                </section>

                {appointmentsLoading ? (
                  <div className="ws-empty" role="status">
                    <span className="ws-empty__mark"><Icon name="loader" /></span>
                    <p className="ws-empty__title">Loading appointments</p>
                  </div>
                ) : (
                  <AppointmentList
                    appointments={appointments}
                    userRole="dentist"
                    onRefresh={() => void loadAppointments()}
                    onUpdateStatus={handleUpdateAppointmentStatus}
                  />
                )}
              </div>

              <div className="ws-stack">
                <section className="card" aria-labelledby="day-title">
                  <div className="card-header">
                    <h2 className="card-title" id="day-title">
                      {selectedDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                    </h2>
                  </div>
                  {selectedAppointments.length === 0 ? (
                    <div className="ws-empty ws-empty--inline">
                      <p className="ws-empty__copy">Nothing booked on this day.</p>
                    </div>
                  ) : (
                    <ul className="ws-list">
                      {selectedAppointments.map((appointment) => (
                        <li className="ws-row" key={appointment.id}>
                          <span className="ws-avatar" aria-hidden="true">{appointment.patientName.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
                          <div className="ws-row__body">
                            <div className="ws-row__title">{appointment.patientName}</div>
                            <div className="ws-row__meta">{getAppointmentTypeLabel(appointment.type)} · {appointment.duration} min</div>
                          </div>
                          <span className="ws-row__aside">{formatTime(appointment.time)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <PendingRequestsWidget
                  appointments={appointmentDtos}
                  userRole="dentist"
                  onAccept={(id) => handleUpdateAppointmentStatus(String(id), 'confirmed')}
                  onDecline={(id) => handleUpdateAppointmentStatus(String(id), 'cancelled')}
                  onCounterPropose={handleCounterPropose}
                />
              </div>
            </div>
          </>
        );
      }

      // ============== DENTIST UPLOAD ==============
      case 'dentist-upload':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">AI analysis</p>
                <h1 className="ws-title">New analysis</h1>
                <p className="ws-lede">Upload a radiograph for one of your patients; the AI draft appears in their case once it is read.</p>
              </div>
            </header>

            <section className="card upload-panel" aria-label="Upload a scan">
              <label className="upload-panel__field">
                <span className="control-group__label">Patient</span>
                <select
                  className="form-input"
                  value={selectedPatientForUpload}
                  onChange={(e) => setSelectedPatientForUpload(e.target.value)}
                >
                  <option value="">Choose a patient</option>
                  {activePatients.map(patient => (
                    <option key={patient.id} value={patient.id}>{patient.patient_name}</option>
                  ))}
                </select>
                {activePatients.length === 0 && (
                  <span className="ws-row__meta">No connected patients yet. Accept a request in the patients hub to upload scans.</span>
                )}
              </label>

              <div
                className={`upload-dropzone${isDragging ? ' is-dragging' : ''}${uploadPreview ? ' has-file' : ''}`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.dcm"
                  onChange={handleInputChange}
                  hidden
                />
                {uploadPreview ? (
                  <div className="upload-dropzone__preview">
                    <img src={uploadPreview} alt="The chosen scan" />
                    <button className="btn btn--ghost btn--sm" onClick={clearUpload}>Remove file</button>
                  </div>
                ) : (
                  <>
                    <span className="ws-empty__mark"><Icon name="upload" /></span>
                    <p className="ws-empty__title">Drop a scan here</p>
                    <p className="ws-empty__copy">JPG, PNG or DICOM</p>
                    <button className="btn btn--outline btn--sm" onClick={() => fileInputRef.current?.click()}>Choose a file</button>
                  </>
                )}
              </div>

              {uploadedFile && (
                <div className="upload-panel__file">
                  <div className="ws-row__body">
                    <div className="ws-row__title">{uploadedFile.name}</div>
                    <div className="ws-row__meta">{(uploadedFile.size / (1024 * 1024)).toFixed(2)} MB</div>
                  </div>
                  <span className="status-badge uploaded">{uploadStatus.charAt(0).toUpperCase() + uploadStatus.slice(1)}</span>
                </div>
              )}

              {uploadStatus !== 'idle' && (
                <div
                  className="upload-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={uploadProgress}
                  aria-label="Upload progress"
                >
                  <div className="upload-progress__bar" style={{ width: `${uploadProgress}%` }} />
                </div>
              )}

              {uploadError && <p className="ws-alert" role="alert">{uploadError}</p>}

              <div className="upload-panel__actions">
                <button className="btn btn--ghost" onClick={clearUpload} disabled={!uploadedFile}>Clear</button>
                <button
                  className="btn btn--primary"
                  onClick={() => void handleUpload()}
                  disabled={!uploadedFile || !selectedPatientForUpload || uploadStatus === 'uploading' || uploadStatus === 'processing'}
                >
                  <Icon name="upload" size={16} /> Upload and analyze
                </button>
              </div>
            </section>
          </>
        );

      // ============== DENTIST CASE DETAIL ==============
      case 'case-detail':
        if (!reviewingJob) { setActiveView('dentist-patients'); return null; }
        return (
          <DentistCaseDetailView
            job={reviewingJob}
            reviewNotes={reviewNotes}
            onNotesChange={setReviewNotes}
            onBack={() => { setActiveView('dentist-patients'); setReviewingJob(null); }}
            onGenerateDraft={handleGenerateDraftForJob}
            onReview={handleReviewJobAction}
            loading={jobActionLoading}
          />
        );

      // ============== DENTIST PROFILE ==============
      case 'dentist-profile': {
        const profileFields: { icon: string; label: string; value: string; code?: boolean }[] = [
          { icon: 'users', label: 'Full name', value: profileForm.name },
          { icon: 'mail', label: 'Email', value: profileForm.email },
          { icon: 'hash', label: 'Dentist code', value: meData?.dentist_code ?? '—', code: true },
          { icon: 'shield', label: 'License number', value: dentistProfile.licenseNumber },
          { icon: 'briefcase', label: 'Clinic or practice', value: profileForm.clinic },
          { icon: 'award', label: 'Specialization', value: profileForm.specialization },
          { icon: 'phone', label: 'Phone', value: profileForm.phone },
          { icon: 'map-pin', label: 'Address', value: profileForm.address },
          { icon: 'clock', label: 'Availability', value: profileForm.availability },
        ];
        const editFields: { key: keyof typeof profileForm; label: string; type: string; wide?: boolean }[] = [
          { key: 'name', label: 'Full name', type: 'text' },
          { key: 'email', label: 'Email', type: 'email' },
          { key: 'phone', label: 'Phone', type: 'tel' },
          { key: 'clinic', label: 'Clinic or practice', type: 'text' },
          { key: 'specialization', label: 'Specialization', type: 'text' },
          { key: 'availability', label: 'Availability', type: 'text' },
          { key: 'address', label: 'Address', type: 'text', wide: true },
        ];
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Account</p>
                <h1 className="ws-title">Your profile</h1>
                <p className="ws-lede">What patients see when they look you up, and your dentist code to share with them.</p>
              </div>
              <div className="ws-head__actions">
                {!isEditingProfile ? (
                  <button className="btn btn--primary" onClick={() => setIsEditingProfile(true)}>
                    <Icon name="edit" size={16} /> Edit profile
                  </button>
                ) : (
                  <>
                    <button className="btn btn--ghost" onClick={handleProfileCancel}>Cancel</button>
                    <button className="btn btn--primary" onClick={handleProfileSave}>
                      <Icon name="save" size={16} /> Save changes
                    </button>
                  </>
                )}
              </div>
            </header>

            <ul className="ws-stats" aria-label="Your practice">
              <li className="ws-stat">
                <span className="ws-stat__label">Active patients</span>
                <span className="ws-stat__value">{activePatients.length}</span>
              </li>
              <li className="ws-stat ws-stat--amber">
                <span className="ws-stat__label">Pending requests</span>
                <span className="ws-stat__value">{pendingRequestsState.length}</span>
              </li>
              <li className="ws-stat ws-stat--cyan">
                <span className="ws-stat__label">Cases this month</span>
                <span className="ws-stat__value">{casesThisMonth}</span>
              </li>
            </ul>

            <section className="card" aria-labelledby="profile-title">
              <div className="card-header">
                <h2 className="card-title" id="profile-title">Professional information</h2>
                <span className={`status-badge ${dentistProfile.status}`}>
                  {dentistProfile.status.charAt(0).toUpperCase() + dentistProfile.status.slice(1)}
                </span>
              </div>

              {!isEditingProfile ? (
                <dl className="profile-grid">
                  {profileFields.map((field) => (
                    <div className="profile-item" key={field.label}>
                      <span className="ws-chip" aria-hidden="true"><Icon name={field.icon} /></span>
                      <div>
                        <dt className="profile-label">{field.label}</dt>
                        <dd className={`profile-value${field.code ? ' profile-value--code' : ''}`}>{field.value}</dd>
                      </div>
                    </div>
                  ))}
                </dl>
              ) : (
                <div className="profile-grid">
                  {editFields.map((field) => (
                    <label className={`profile-field${field.wide ? ' profile-field--wide' : ''}`} key={field.key}>
                      <span className="profile-label">{field.label}</span>
                      <input
                        className="form-input"
                        type={field.type}
                        value={profileForm[field.key]}
                        onChange={(e) => setProfileForm(prev => ({ ...prev, [field.key]: e.target.value }))}
                      />
                    </label>
                  ))}
                  <p className="profile-locked">
                    <Icon name="info" size={16} />
                    Your dentist code ({meData?.dentist_code ?? '—'}), license number and account status are set by the clinic and cannot be changed here.
                  </p>
                </div>
              )}
            </section>
          </>
        );
      }

      // ============== CLINICAL CHARTING ==============
      case 'dentist-charting':
        return <ClinicalChart patients={activePatients} />;

      // ============== DENTIST MESSAGES ==============
      case 'dentist-messages':
        return (
          <>
            <header className="ws-head">
              <div className="ws-head__text">
                <p className="ws-kicker">Inbox</p>
                <h1 className="ws-title">Messages</h1>
              </div>
            </header>
            <MessagingSystem
              userId={currentDentistId}
              userName={currentDentistName}
              userRole="dentist"
            />
          </>
        );

      // ============== DENTIST TREATMENT PLANS ==============
      case 'dentist-treatment':
        return (
          <TreatmentPlanning userRole="dentist" patients={activePatients} />
        );

      default:
        return <p>View not found</p>;
    }
  };

  return (
    <DashboardLayout
      role="dentist"
      userName={currentDentistName}
      userId={currentDentistId}
      activeView={activeView}
      onViewChange={(view) => { setSearchedPatient(null); setActiveView(view); }}
      search={(
        <PatientSearch
          patients={activePatients}
          state={loads.patients}
          onOpen={(patient) => { setSearchedPatient((prev) => ({ name: patient.patient_name, pick: (prev?.pick ?? 0) + 1 })); setActiveView('dentist-patients'); }}
        />
      )}
      onProfileClick={() => setActiveView('dentist-profile')}
      onNotification={handleAppointmentNotification}
      badges={{
        'dentist-patients':
          backendJobs.filter(j => j.status === 'draft_ready' || j.status === 'segmentation_pending').length +
          pendingRequestsState.length,
      }}
    >
      {actionFeedback && (
        <p className={`ws-alert ws-alert--${actionFeedback.type === 'success' ? 'ok' : actionFeedback.type === 'error' ? 'error' : 'info'}`} role="status">
          {actionFeedback.message}
        </p>
      )}
      {meData?.is_dentist && meData.verification_status !== 'verified' && (activeView === 'dentist-dashboard' || activeView === 'dentist-patients') && (
        <div className="ws-banner" role="status">
          <div>
            <p className="ws-banner__kicker">Your account</p>
            <p className="ws-banner__title">
              {meData.verification_status === 'pending' ? 'Waiting for verification' : 'Not accepting new patients'}
            </p>
            <p className="ws-banner__copy">
              {meData.verification_status === 'pending' && 'An administrator is checking your details. Until then, patients cannot connect with your code.'}
              {meData.verification_status === 'rejected' && 'An administrator turned down your registration, so patients cannot connect with your code.'}
              {meData.verification_status === 'suspended' && 'An administrator suspended your account. Your current patients stay connected, but no new ones can join.'}
            </p>
          </div>
        </div>
      )}
      {renderContent()}

      {/* Appointment Scheduler Modal */}
      {showScheduler && (
        <AppointmentScheduler
          userRole="dentist"
          dentistPatients={dentistPatientsForScheduler}
          onCreateAppointment={handleCreateAppointment}
          onClose={() => setShowScheduler(false)}
          onSuccess={(appointment) => {
            const mapped = mapAppointmentDtoToUi(appointment);
            setAppointmentDtos((prev) => [appointment, ...prev]);
            setAppointments((prev) => [mapped, ...prev]);
            setShowScheduler(false);
          }}
        />
      )}

      {showAvailability && (
        <div className="drawer-root">
          <div className="drawer-scrim" onClick={() => setShowAvailability(false)} aria-hidden="true" />
          <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="availability-title">
            <header className="drawer__head">
              <div>
                <p className="ws-kicker">Schedule</p>
                <h2 className="drawer__title" id="availability-title">Availability</h2>
              </div>
              <button className="btn btn--ghost btn--sm" onClick={() => setShowAvailability(false)} aria-label="Close availability">
                <Icon name="x" size={18} />
              </button>
            </header>
            <div className="drawer__body">
              <DentistAvailabilityEditor />
            </div>
          </aside>
        </div>
      )}

    </DashboardLayout>
  );
};

export default DentistDashboard;
