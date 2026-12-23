import { useEffect, useMemo, useRef, useState } from 'react';
import type { AppointmentDto, CounterProposePayload } from '../../lib/backendApi';
import { parseBackendDateTime, toLocalDateInputValue, toLocalTimeInputValue } from '../../lib/dateTime';
import { formatTime, getAppointmentTypeLabel, type Appointment } from '../../data/database';
import { dayName, type Role } from '../../lib/week';
import VisitActions from './VisitActions';

interface PendingRequestsWidgetProps {
  appointments: AppointmentDto[];
  userRole: Role;
  now: Date;
  /** Brings the day a request is for forward, so it can be weighed against the rest. */
  onOpenDay: (day: string) => void;
  onSetStatus: (id: string, status: Appointment['status']) => Promise<void>;
  onSuggestTime: (id: number, payload: CounterProposePayload) => Promise<void>;
}

const SHOWN = 3;

/** Times still being agreed: the ones to answer, and the ones waiting on the other side. */
const PendingRequestsWidget = ({ appointments, userRole, now, onOpenDay, onSetStatus, onSuggestTime }: PendingRequestsWidgetProps) => {
  const [activeTab, setActiveTab] = useState<'needs-response' | 'waiting'>('needs-response');
  const [showAll, setShowAll] = useState(false);

  const { needsResponse, waiting } = useMemo(() => {
    const other: Role = userRole === 'dentist' ? 'patient' : 'dentist';
    const soonestFirst = (a: AppointmentDto, b: AppointmentDto) => a.appointment_date.localeCompare(b.appointment_date);
    return {
      needsResponse: appointments.filter((appt) => appt.status === `pending_${userRole}`).sort(soonestFirst),
      waiting: appointments.filter((appt) => appt.status === `pending_${other}`).sort(soonestFirst),
    };
  }, [appointments, userRole]);

  // Jump to the "needs response" tab when a new request arrives. This adjusts state during
  // render instead of in an effect, React's recommended pattern for reacting to a changed value.
  const [prevNeedsResponseCount, setPrevNeedsResponseCount] = useState(needsResponse.length);
  if (needsResponse.length !== prevNeedsResponseCount) {
    setPrevNeedsResponseCount(needsResponse.length);
    if (needsResponse.length > prevNeedsResponseCount) setActiveTab('needs-response');
  }

  // Answering a request removes its buttons. The panel keeps the keyboard's place for the next one.
  const panel = useRef<HTMLElement>(null);
  const answerable = useRef(needsResponse.length);
  useEffect(() => {
    if (needsResponse.length < answerable.current && document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
    answerable.current = needsResponse.length;
  }, [needsResponse.length]);

  if (needsResponse.length + waiting.length === 0) return null;
  const list = activeTab === 'needs-response' ? needsResponse : waiting;
  const shown = showAll ? list : list.slice(0, SHOWN);

  return (
    <section className="card pr" ref={panel} tabIndex={-1} aria-labelledby="pending-requests-title">
      <div className="pr-head">
        <h2 className="card-title" id="pending-requests-title">Pending requests</h2>
        <div className="ws-seg" role="group" aria-label="Which requests">
          <button type="button" className="ws-seg__btn" aria-pressed={activeTab === 'needs-response'} onClick={() => setActiveTab('needs-response')}>
            To answer ({needsResponse.length})
          </button>
          <button type="button" className="ws-seg__btn" aria-pressed={activeTab === 'waiting'} onClick={() => setActiveTab('waiting')}>
            Waiting ({waiting.length})
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="pr-none">{activeTab === 'needs-response' ? 'Nothing waiting on you.' : 'No requests waiting on the other side.'}</p>
      ) : (
        <ul className="pr-list">
          {shown.map((appt) => {
            const start = parseBackendDateTime(appt.appointment_date);
            const [date, time] = [toLocalDateInputValue(start), toLocalTimeInputValue(start)];
            const who = userRole === 'dentist' ? appt.patient.user.full_name : appt.dentist.user.full_name;
            return (
              <li key={appt.id} className="pr-item">
                <div className="pr-item__what">
                  <p className="pr-item__who">{who}</p>
                  <p className="pr-item__meta">{getAppointmentTypeLabel(appt.appointment_type)}, {appt.duration} min</p>
                  {appt.proposal_note && <p className="pr-item__note">{appt.proposal_note}</p>}
                </div>
                <button type="button" className="wk-link" onClick={() => onOpenDay(date)}>{dayName(date, now)} at {formatTime(time)}</button>
                {activeTab === 'needs-response' && (
                  <VisitActions
                    visit={{ id: String(appt.id), date, time, duration: appt.duration, proposalNote: appt.proposal_note }}
                    label={`Answer ${who}`}
                    actions={['answer']}
                    onSetStatus={onSetStatus}
                    onSuggestTime={onSuggestTime}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {list.length > SHOWN && (
        <button type="button" className="btn btn--ghost btn--sm pr-more" onClick={() => setShowAll((all) => !all)}>
          {showAll ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
};

export default PendingRequestsWidget;
