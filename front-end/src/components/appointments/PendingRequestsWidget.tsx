import { useMemo, useState } from 'react';
import type { AppointmentDto, CounterProposePayload } from '../../lib/backendApi';
import { parseBackendDateTime, toLocalDateInputValue, toLocalTimeInputValue } from '../../lib/dateTime';

interface PendingRequestsWidgetProps {
  appointments: AppointmentDto[];
  userRole: 'patient' | 'dentist';
  onAccept: (id: number) => Promise<void>;
  onDecline: (id: number) => Promise<void>;
  onCounterPropose: (id: number, payload: CounterProposePayload) => Promise<void>;
}

const durations = [30, 45, 60, 90];

const formatDateTime = (iso: string) => {
  const date = parseBackendDateTime(iso);
  const dateLabel = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timeLabel = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${dateLabel} at ${timeLabel}`;
};

const PendingRequestsWidget = ({
  appointments,
  userRole,
  onAccept,
  onDecline,
  onCounterPropose,
}: PendingRequestsWidgetProps) => {
  const [activeTab, setActiveTab] = useState<'needs-response' | 'waiting'>('needs-response');
  const [counterForId, setCounterForId] = useState<number | null>(null);
  const [counterDate, setCounterDate] = useState('');
  const [counterTime, setCounterTime] = useState('');
  const [counterDuration, setCounterDuration] = useState(30);
  const [counterNote, setCounterNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const needsResponseStatus = userRole === 'dentist' ? 'pending_dentist' : 'pending_patient';
  const waitingStatus = userRole === 'dentist' ? 'pending_patient' : 'pending_dentist';

  const pending = useMemo(
    () => appointments.filter((appt) => appt.status === 'pending_dentist' || appt.status === 'pending_patient'),
    [appointments],
  );

  const needsResponse = pending.filter((appt) => appt.status === needsResponseStatus);
  const waiting = pending.filter((appt) => appt.status === waitingStatus);

  // Jump to the "needs response" tab when a new request arrives. This adjusts state during
  // render instead of in an effect, React's recommended pattern for reacting to a changed value.
  const [prevNeedsResponseCount, setPrevNeedsResponseCount] = useState(needsResponse.length);
  if (needsResponse.length !== prevNeedsResponseCount) {
    setPrevNeedsResponseCount(needsResponse.length);
    if (needsResponse.length > prevNeedsResponseCount) {
      setActiveTab('needs-response');
    }
  }

  const openCounterForm = (appt: AppointmentDto) => {
    const date = parseBackendDateTime(appt.appointment_date);
    const isoDate = toLocalDateInputValue(date);
    const time = toLocalTimeInputValue(date);
    setCounterForId(appt.id);
    setCounterDate(isoDate);
    setCounterTime(time);
    setCounterDuration(appt.duration || 30);
    setCounterNote(appt.proposal_note || '');
    setError(null);
  };

  const submitCounter = async () => {
    if (!counterForId || !counterDate || !counterTime) {
      setError('Please select a date and time.');
      return;
    }
    try {
      await onCounterPropose(counterForId, {
        appointment_date: `${counterDate}T${counterTime}:00`,
        duration: counterDuration,
        proposal_note: counterNote.trim() || undefined,
      });
      setCounterForId(null);
      setCounterNote('');
      setError(null);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(detail || 'Unable to submit counter proposal.');
    }
  };

  const list = activeTab === 'needs-response' ? needsResponse : waiting;

  return (
    <section className="card" aria-labelledby="pending-requests-title">
      <div className="card-header pr-head">
        <h2 className="card-title" id="pending-requests-title">Pending requests</h2>
        <div className="ws-seg" role="group" aria-label="Which requests">
          <button className="ws-seg__btn" aria-pressed={activeTab === 'needs-response'} onClick={() => setActiveTab('needs-response')}>
            To answer ({needsResponse.length})
          </button>
          <button className="ws-seg__btn" aria-pressed={activeTab === 'waiting'} onClick={() => setActiveTab('waiting')}>
            Waiting ({waiting.length})
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="ws-empty ws-empty--inline">
          <p className="ws-empty__copy">
            {activeTab === 'needs-response' ? 'Nothing waiting on you.' : 'No requests waiting on the other side.'}
          </p>
        </div>
      ) : (
        <ul className="pr-list">
          {list.map((appt) => (
            <li key={appt.id} className="pr-item">
              <div className="pr-item__row">
                <div className="ws-row__body">
                  <div className="ws-row__title">
                    {userRole === 'dentist' ? appt.patient.user.full_name : appt.dentist.user.full_name}
                  </div>
                  <div className="ws-row__meta">
                    {appt.appointment_type || 'Appointment'} · {formatDateTime(appt.appointment_date)} · {appt.duration} min
                  </div>
                  {appt.proposal_note && <p className="pr-item__note">{appt.proposal_note}</p>}
                </div>
                {activeTab === 'needs-response' && (
                  <div className="pr-item__actions">
                    <button className="btn btn--sm btn--success" onClick={() => onAccept(appt.id)}>Accept</button>
                    <button className="btn btn--sm btn--danger-outline" onClick={() => onDecline(appt.id)}>Decline</button>
                    <button
                      className="btn btn--sm btn--outline"
                      aria-expanded={counterForId === appt.id}
                      onClick={() => openCounterForm(appt)}
                    >
                      Suggest a time
                    </button>
                  </div>
                )}
              </div>

              {counterForId === appt.id && (
                <div className="pr-counter">
                  <div className="pr-counter__fields">
                    <label className="pr-field">
                      <span>Date</span>
                      <input className="form-input" type="date" value={counterDate} onChange={(e) => setCounterDate(e.target.value)} />
                    </label>
                    <label className="pr-field">
                      <span>Time</span>
                      <input className="form-input" type="time" value={counterTime} onChange={(e) => setCounterTime(e.target.value)} />
                    </label>
                    <label className="pr-field">
                      <span>Length</span>
                      <select className="form-input" value={counterDuration} onChange={(e) => setCounterDuration(Number(e.target.value))}>
                        {durations.map((value) => (
                          <option key={value} value={value}>{value} min</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="pr-field">
                    <span>Note (optional)</span>
                    <input className="form-input" type="text" value={counterNote} onChange={(e) => setCounterNote(e.target.value)} />
                  </label>
                  {error && <p className="ws-alert" role="alert">{error}</p>}
                  <div className="pr-item__actions">
                    <button className="btn btn--primary btn--sm" onClick={submitCounter}>Send suggestion</button>
                    <button className="btn btn--ghost btn--sm" onClick={() => setCounterForId(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export default PendingRequestsWidget;
