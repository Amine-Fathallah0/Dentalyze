import { useState, useEffect, useMemo, type JSX } from 'react';
import {
  fetchAppointmentTypeSuggestions,
  fetchAvailableSlots,
  fetchMyLinks,
  type AppointmentDto,
  type AvailableSlotsResponse,
  type DentistPatientLinkDto,
} from '../../lib/backendApi';

interface AppointmentSchedulerProps {
  userRole: 'patient' | 'dentist';
  dentistPatients?: Array<{ id: string; name: string; email: string }>;
  /**
   * For patients: id of the dentist they want to book with (Dentist PK = User UUID).
   * For dentists: ignored — the link is selected via patient picker.
   */
  defaultDentistId?: string;
  onCreateAppointment: (payload: {
    dentistPatientLinkId: number;
    appointmentDate: string;
    appointmentType: string;
    duration: number;
    notes: string | null;
    proposalNote: string | null;
    forceOverride: boolean;
  }) => Promise<AppointmentDto>;
  onClose: () => void;
  onSuccess: (appointment: AppointmentDto) => void;
}

const icons: Record<string, JSX.Element> = {
  x: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  ),
  clock: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <polyline points="12 6 12 12 16 14"/>
    </svg>
  ),
  chevronLeft: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="15 18 9 12 15 6"/>
    </svg>
  ),
  chevronRight: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6"/>
    </svg>
  ),
};

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_LABELS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const durations = [
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '1 hour' },
  { value: 90, label: '1.5 hours' },
];

const formatDayLabel = (date: Date, today: Date) => {
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, today)) return 'Today';
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (sameDay(date, tomorrow)) return 'Tomorrow';
  return DAY_LABELS[(date.getDay() + 6) % 7];
};

const toIsoDate = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatDisplayTime = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
};

const VISIBLE_DAYS = 7;
const INITIAL_SLOTS_VISIBLE = 14;

const AppointmentScheduler = ({
  userRole,
  dentistPatients = [],
  defaultDentistId,
  onCreateAppointment,
  onClose,
  onSuccess,
}: AppointmentSchedulerProps) => {
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const [windowStart, setWindowStart] = useState<Date>(today);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(toIsoDate(today));
  const [selectedTime, setSelectedTime] = useState<string>('');
  const [duration, setDuration] = useState<number>(30);

  const [appointmentType, setAppointmentType] = useState('');
  const [proposalNote, setProposalNote] = useState('');
  const [notes, setNotes] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showAllSlots, setShowAllSlots] = useState(false);

  const [selectedPatientLinkId, setSelectedPatientLinkId] = useState<string>('');
  const [resolvedDentistLink, setResolvedDentistLink] = useState<DentistPatientLinkDto | null>(null);
  const [patientLinks, setPatientLinks] = useState<DentistPatientLinkDto[]>([]);
  const [selectedDentistLinkId, setSelectedDentistLinkId] = useState<string>('');

  const [slotsResponse, setSlotsResponse] = useState<AvailableSlotsResponse | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const formatDentistLabel = (link: DentistPatientLinkDto, idx: number) => {
    if (link.dentist_name) {
      return link.dentist_name;
    }
    const tail = link.dentist ? link.dentist.slice(-6) : String(link.id);
    return `Dentist ${idx + 1} · ${tail}`;
  };

  // Appointment type suggestions (dentist only — patients leave blank)
  useEffect(() => {
    if (userRole !== 'dentist') return;
    fetchAppointmentTypeSuggestions().then(setSuggestions).catch(() => setSuggestions([]));
  }, [userRole]);

  // Resolve patient → dentist link (the patient must be linked to the chosen dentist)
  useEffect(() => {
    if (userRole !== 'patient') return;
    fetchMyLinks().then((links) => {
      const active = links.filter((l) => l.is_active);
      setPatientLinks(active);
      const match = defaultDentistId
        ? active.find((l) => l.dentist === defaultDentistId)
        : active[0];
      setResolvedDentistLink(match ?? null);
      setSelectedDentistLinkId(match ? String(match.id) : '');
    }).catch(() => setResolvedDentistLink(null));
  }, [userRole, defaultDentistId]);

  // Determine the dentist id for the slot query
  const dentistIdForSlots: string | null = userRole === 'patient'
    ? (resolvedDentistLink?.dentist ?? null)
    : (() => {
        if (!selectedPatientLinkId) return null;
        const match = dentistPatients.find((p) => p.id === selectedPatientLinkId);
        return match?.id ?? null;  // dentistPatients here carries link id, not dentist id — rebuilt below
      })();

  // For dentists we use a different approach: links are passed via dentistPatients (id=link.id).
  // The dentist's own id can be inferred from any link they have (they ARE the dentist).
  // We fetch slots for the dentist (themselves). The simpler path: for dentists, slot queries
  // hit /dentists/<self>/available-slots/. But our endpoint validates dentist===self anyway.
  // We'll piggy-back: if dentist, only proceed when a patient link is chosen, and we'll need
  // the dentist's own user_id. We grab it from /me/.
  const [dentistSelfId, setDentistSelfId] = useState<string | null>(null);
  useEffect(() => {
    if (userRole !== 'dentist') return;
    import('../../lib/backendApi').then(({ fetchMe }) =>
      fetchMe().then((me) => setDentistSelfId(me.user_id))
    );
  }, [userRole]);

  const effectiveDentistId = userRole === 'patient' ? dentistIdForSlots : dentistSelfId;

  // Window of days shown in the carousel
  const visibleDays = useMemo(() => {
    return Array.from({ length: VISIBLE_DAYS }, (_, i) => {
      const d = new Date(windowStart);
      d.setDate(windowStart.getDate() + i);
      return d;
    });
  }, [windowStart]);

  // Fetch slots whenever the date window or duration changes
  useEffect(() => {
    if (!effectiveDentistId) {
      setSlotsResponse(null);
      return;
    }
    const start = visibleDays[0];
    const end = visibleDays[visibleDays.length - 1];
    setSlotsLoading(true);
    setSlotsError(null);
    fetchAvailableSlots(effectiveDentistId, toIsoDate(start), toIsoDate(end), duration)
      .then((resp) => setSlotsResponse(resp))
      .catch(() => setSlotsError('Could not load available slots.'))
      .finally(() => setSlotsLoading(false));
  }, [effectiveDentistId, windowStart, duration, visibleDays]);

  const slotsForSelected = slotsResponse?.slots[selectedDateIso] ?? [];
  const visibleSlots = showAllSlots ? slotsForSelected : slotsForSelected.slice(0, INITIAL_SLOTS_VISIBLE);

  const navigateWindow = (deltaDays: number) => {
    const next = new Date(windowStart);
    next.setDate(windowStart.getDate() + deltaDays);
    if (next < today) return;
    setWindowStart(next);
    setShowAllSlots(false);
    setSelectedTime('');
  };

  const monthLabel = `${MONTH_LABELS[windowStart.getMonth()].slice(0, 3)} ${windowStart.getFullYear()}`;

  const filteredSuggestions = suggestions.filter((s) =>
    s.toLowerCase().includes(appointmentType.toLowerCase()) && s !== appointmentType,
  );

  const canSubmit = (() => {
    if (!selectedDateIso || !selectedTime) return false;
    if (userRole === 'dentist' && !selectedPatientLinkId) return false;
    if (userRole === 'patient' && !resolvedDentistLink) return false;
    return true;
  })();

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const linkId = userRole === 'dentist'
      ? Number(selectedPatientLinkId)
      : resolvedDentistLink!.id;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created = await onCreateAppointment({
        dentistPatientLinkId: linkId,
        appointmentDate: `${selectedDateIso}T${selectedTime}:00`,
        appointmentType: appointmentType.trim(),
        duration,
        notes: notes.trim() || null,
        proposalNote: proposalNote.trim() || null,
        forceOverride: false,
      });
      onSuccess(created);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setSubmitError(detail || 'Could not create appointment.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedDateObj = (() => {
    const [y, m, d] = selectedDateIso.split('-').map(Number);
    return new Date(y, m - 1, d);
  })();
  const formattedSelectedDate = selectedDateObj.toLocaleDateString(undefined, {
    weekday: 'long', month: 'long', day: 'numeric',
  });
  const slotEndTime = (() => {
    if (!selectedTime) return '';
    const [h, m] = selectedTime.split(':').map(Number);
    const start = new Date(2000, 0, 1, h, m);
    const end = new Date(start.getTime() + duration * 60_000);
    return `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
  })();

  return (
    <div className="sch-root">
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <div className="sch" role="dialog" aria-modal="true" aria-labelledby="sch-title">
        <header className="sch__head">
          <div>
            <p className="ws-kicker">{userRole === 'patient' ? 'Request a visit' : 'Schedule'}</p>
            <h2 className="sch__title" id="sch-title">{userRole === 'patient' ? 'Book an appointment' : 'New appointment'}</h2>
          </div>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close">
            {icons.x}
          </button>
        </header>

        <div className="sch__body">
          {userRole === 'dentist' && (
            <label className="pr-field">
              <span>Patient</span>
              <select
                className="form-input"
                value={selectedPatientLinkId}
                onChange={(e) => setSelectedPatientLinkId(e.target.value)}
              >
                <option value="">Choose a patient</option>
                {dentistPatients.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </label>
          )}

          {userRole === 'patient' && (
            <label className="pr-field">
              <span>Dentist</span>
              <select
                className="form-input"
                value={selectedDentistLinkId}
                onChange={(e) => {
                  const linkId = e.target.value;
                  setSelectedDentistLinkId(linkId);
                  const match = patientLinks.find((l) => String(l.id) === linkId) ?? null;
                  setResolvedDentistLink(match);
                  setSelectedTime('');
                  setShowAllSlots(false);
                }}
              >
                <option value="">Choose a dentist</option>
                {patientLinks.map((link, idx) => (
                  <option key={link.id} value={String(link.id)}>{formatDentistLabel(link, idx)}</option>
                ))}
              </select>
            </label>
          )}

          <section className="sch-panel" aria-labelledby="sch-when">
            <div className="sch-panel__head">
              <h3 className="sch-panel__title" id="sch-when">Date and time</h3>
              <div className="cal-nav">
                <button className="btn btn--ghost btn--sm" onClick={() => navigateWindow(-VISIBLE_DAYS)} disabled={windowStart <= today} aria-label="Previous week">
                  {icons.chevronLeft}
                </button>
                <span className="cal-nav__label">{monthLabel}</span>
                <button className="btn btn--ghost btn--sm" onClick={() => navigateWindow(VISIBLE_DAYS)} aria-label="Next week">
                  {icons.chevronRight}
                </button>
              </div>
            </div>

            <div className="sch-days" role="group" aria-label="Day">
              {visibleDays.map((d) => {
                const iso = toIsoDate(d);
                const isPast = d < today;
                const isSelected = iso === selectedDateIso;
                const dayCount = slotsResponse?.slots[iso]?.length ?? 0;
                const noSlots = !slotsLoading && slotsResponse !== null && dayCount === 0;
                return (
                  <button
                    key={iso}
                    className={`sch-day${noSlots ? ' sch-day--empty' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedDateIso(iso);
                      setShowAllSlots(false);
                      setSelectedTime('');
                    }}
                    disabled={isPast}
                  >
                    <span className="sch-day__label">{formatDayLabel(d, today)}</span>
                    <span className="sch-day__n">{d.getDate()}</span>
                  </button>
                );
              })}
            </div>

            {slotsLoading && <p className="ws-row__meta" role="status">Loading times…</p>}
            {slotsError && <p className="av-msg av-msg--error" role="alert">{slotsError}</p>}
            {!slotsLoading && !slotsError && slotsForSelected.length === 0 && (
              <p className="ws-row__meta">
                {effectiveDentistId ? 'No free times on this day.' : userRole === 'patient' ? 'Choose a dentist to see their free times.' : 'Loading your calendar…'}
              </p>
            )}
            {visibleSlots.length > 0 && (
              <div className="sch-slots" role="group" aria-label="Time">
                {visibleSlots.map((time) => (
                  <button
                    key={time}
                    className="sch-slot"
                    aria-pressed={time === selectedTime}
                    onClick={() => setSelectedTime(time)}
                  >
                    {time}
                  </button>
                ))}
              </div>
            )}
            {slotsForSelected.length > INITIAL_SLOTS_VISIBLE && (
              <button className="btn btn--ghost btn--sm sch-more" onClick={() => setShowAllSlots((v) => !v)}>
                {showAllSlots ? 'Show fewer times' : `Show all ${slotsForSelected.length} times`}
              </button>
            )}
          </section>

          {selectedTime && (
            <p className="sch-picked" role="status">
              {icons.clock}
              <span>{formattedSelectedDate}, {formatDisplayTime(selectedTime)} – {formatDisplayTime(slotEndTime)}</span>
            </p>
          )}

          <section className="sch-panel" aria-label="Details">
            <div className="pr-field">
              <span id="sch-duration">Duration</span>
              <div className="ws-seg" role="group" aria-labelledby="sch-duration">
                {durations.map((d) => (
                  <button key={d.value} className="ws-seg__btn" aria-pressed={duration === d.value} onClick={() => setDuration(d.value)}>
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="pr-field sch-type">
              <span>Type{userRole === 'patient' && ' (optional)'}</span>
              <input
                className="form-input"
                type="text"
                value={appointmentType}
                onChange={(e) => { setAppointmentType(e.target.value); setShowSuggestions(true); }}
                onFocus={() => setShowSuggestions(true)}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                placeholder="Checkup, cleaning, root canal…"
              />
              {showSuggestions && filteredSuggestions.length > 0 && (
                <ul className="sch-suggest">
                  {filteredSuggestions.map((sug) => (
                    <li key={sug} onMouseDown={() => { setAppointmentType(sug); setShowSuggestions(false); }}>
                      {sug}
                    </li>
                  ))}
                </ul>
              )}
            </label>

            {userRole === 'patient' && (
              <label className="pr-field">
                <span>Note to your dentist (optional)</span>
                <input
                  className="form-input"
                  type="text"
                  value={proposalNote}
                  onChange={(e) => setProposalNote(e.target.value)}
                  placeholder="Anything they should know about this visit"
                  maxLength={500}
                />
              </label>
            )}

            <label className="pr-field">
              <span>Private notes (optional)</span>
              <textarea
                className="form-input sch-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </section>

          {submitError && <p className="ws-alert" role="alert">{submitError}</p>}
        </div>

        <footer className="sch__foot">
          <button className="btn btn--ghost" onClick={onClose}>Cancel</button>
          <button
            className="btn btn--primary"
            disabled={!canSubmit || isSubmitting}
            onClick={handleSubmit}
          >
            {isSubmitting
              ? 'Sending…'
              : userRole === 'patient' ? 'Send request' : 'Confirm appointment'}
          </button>
        </footer>
      </div>
    </div>
  );
};

export default AppointmentScheduler;
