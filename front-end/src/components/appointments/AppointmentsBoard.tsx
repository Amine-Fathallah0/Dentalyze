import { useMemo, useState, type ReactNode } from 'react';
import type { AppointmentDto, CounterProposePayload } from '../../lib/backendApi';
import { formatTime, getAppointmentTypeLabel, type Appointment } from '../../data/database';
import { useNow } from '../../hooks/useNow';
import { visitsLeft, type LoadState } from '../../lib/dashboard';
import { addDays, dayDate, dayName, isoDay, longDay, splitVisits, visitActions, visitState, visitsOn, weekDays, weekLabel, type Role } from '../../lib/week';
import Icon from '../ui/Icon';
import AppointmentList from './AppointmentList';
import PendingRequestsWidget from './PendingRequestsWidget';
import VisitActions from './VisitActions';
import WeekStage from './WeekStage';

interface AppointmentsBoardProps {
  role: Role;
  title: string;
  appointments: Appointment[];
  appointmentDtos: AppointmentDto[];
  state: LoadState;
  error?: string | null;
  /** The page's own buttons, e.g. "Schedule new". */
  actions: ReactNode;
  scheduleLabel: string;
  onSchedule: () => void;
  onRefresh: () => void;
  onSetStatus: (id: string, status: Appointment['status']) => Promise<void>;
  onSuggestTime: (id: number, payload: CounterProposePayload) => Promise<void>;
}

const isOpen = (visit: Appointment) =>
  visit.status === 'confirmed' || visit.status === 'pending_dentist' || visit.status === 'pending_patient';
const mondayOf = (day: string) => weekDays(day)[0];
const firstOfMonth = (day: string) => `${day.slice(0, 7)}-01`;

/** The Appointments page of either side: requests to answer, the week with one day
    that can come forward, and every visit in a list. */
const AppointmentsBoard = ({
  role, title, appointments, appointmentDtos, state, error, actions, scheduleLabel, onSchedule, onRefresh, onSetStatus, onSuggestTime,
}: AppointmentsBoardProps) => {
  const now = useNow();
  const today = isoDay(now);
  const [range, setRange] = useState<'week' | 'month'>('week');
  const [monday, setMonday] = useState(() => mondayOf(isoDay(new Date())));
  const [month, setMonth] = useState(() => firstOfMonth(isoDay(new Date())));
  const [front, setFront] = useState<string | null>(null);

  const openDay = (day: string) => {
    setRange('week');
    setMonday(mondayOf(day));
    setFront(day);
  };
  const showMonth = () => {
    setFront(null);
    setMonth(firstOfMonth(monday === mondayOf(today) ? today : monday));
    setRange('month');
  };
  const showWeek = () => {
    setMonday(mondayOf(month === firstOfMonth(today) ? today : month));
    setRange('week');
  };
  const shift = (step: number) => {
    setFront(null);
    if (range === 'week') setMonday((current) => addDays(current, step * 7));
    else {
      setMonth((current) => {
        const next = dayDate(current);
        next.setMonth(next.getMonth() + step);
        return isoDay(next);
      });
    }
  };
  const isCurrent = range === 'week' ? monday === mondayOf(today) : month === firstOfMonth(today);
  const showCurrent = () => {
    setFront(null);
    setMonday(mondayOf(today));
    setMonth(firstOfMonth(today));
  };

  const { upcoming } = useMemo(() => splitVisits(appointments, now), [appointments, now]);
  const todays = visitsOn(appointments, today);
  const onTheBooks = visitsLeft(appointments.filter(isOpen), now).left;
  // The dentist reads about today; a patient's next visit can be months away.
  const next = role === 'dentist' ? visitsLeft(todays.filter(isOpen), now).next : visitsLeft(upcoming, now).next;
  const proposalNotes = useMemo(
    () => new Map(appointmentDtos.map((appt) => [String(appt.id), appt.proposal_note])),
    [appointmentDtos],
  );

  const nextLine = next && (
    <button type="button" className="wk-link" onClick={() => openDay(next.date)}>
      {role === 'dentist'
        ? `Next: ${getAppointmentTypeLabel(next.type)} with ${next.patientName} at ${formatTime(next.time)}`
        : `Next visit: ${getAppointmentTypeLabel(next.type)} with ${next.dentistName}, ${dayName(next.date, now).replace(/^To(day|morrow)$/, 'to$1')} at ${formatTime(next.time)}`}
    </button>
  );

  const renderVisit = (visit: Appointment) => {
    const type = getAppointmentTypeLabel(visit.type);
    const name = role === 'dentist' ? visit.patientName : type;
    const note = proposalNotes.get(visit.id) ?? '';
    return (
      <div className={`vd vd--${visit.status}`}>
        <div className="vd__about">
          <p className="vd__who">{name}</p>
          <p className="vd__what">{role === 'dentist' ? type : `With ${visit.dentistName}`}, {visit.duration} min</p>
          {visit.status !== 'confirmed' && <p className="vd__state">{visitState(visit.status, role)}</p>}
          {visit.notes && <p className="vd__note">{visit.notes}</p>}
          {visit.status.startsWith('pending') && note && <p className="vd__note">{note}</p>}
        </div>
        <VisitActions
          visit={{ id: visit.id, date: visit.date, time: visit.time, duration: visit.duration, proposalNote: note }}
          label={`${name}, ${formatTime(visit.time)}`}
          actions={visitActions(visit, role, now)}
          onSetStatus={onSetStatus}
          onSuggestTime={onSuggestTime}
        />
      </div>
    );
  };

  const isWeekEmpty = weekDays(monday).every((day) => visitsOn(appointments, day).length === 0);
  return (
    <>
      <header className="ws-head">
        <div className="ws-head__text">
          <h1 className="ws-title">{title}</h1>
          {state === 'ready' && (
            <p className="ws-lede">
              {role === 'dentist'
                ? <><strong>{todays.length}</strong> today, <strong>{onTheBooks.length}</strong> on the books.</>
                : <><strong>{upcoming.length}</strong> upcoming.</>}
              {' '}
              {nextLine ?? (role === 'dentist' && todays.length > 0 && 'No more visits to start today.')}
            </p>
          )}
        </div>
        <div className="ws-head__actions">{actions}</div>
      </header>

      {error && (
        <div className="ws-alert ws-alert--action" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn--outline btn--sm" onClick={onRefresh}>Try again</button>
        </div>
      )}

      <PendingRequestsWidget appointments={appointmentDtos} userRole={role} now={now} onOpenDay={openDay} onSetStatus={onSetStatus} onSuggestTime={onSuggestTime} />

      <section className="wk" aria-labelledby="wk-title">
        <div className="wk-bar">
          <div className="wk-bar__name" aria-live="polite">
            <h2 className="wk-bar__title" id="wk-title">
              {range === 'week' ? weekLabel(monday) : dayDate(month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </h2>
            {range === 'week' && state === 'ready' && isWeekEmpty && <p className="wk-none">No visits this week.</p>}
          </div>
          <div className="wk-bar__nav">
            {!isCurrent && <button type="button" className="btn btn--ghost btn--sm" onClick={showCurrent}>This {range}</button>}
            <button type="button" className="btn btn--outline btn--sm btn--icon" onClick={() => shift(-1)} aria-label={`Previous ${range}`}><Icon name="chevron-left" size={16} /></button>
            <button type="button" className="btn btn--outline btn--sm btn--icon" onClick={() => shift(1)} aria-label={`Next ${range}`}><Icon name="chevron-right" size={16} /></button>
            <div className="ws-seg" role="group" aria-label="Calendar range">
              <button type="button" className="ws-seg__btn" aria-pressed={range === 'week'} onClick={showWeek}>Week</button>
              <button type="button" className="ws-seg__btn" aria-pressed={range === 'month'} onClick={showMonth}>Month</button>
            </div>
          </div>
        </div>

        {range === 'week' ? (
          <WeekStage
            key={monday} monday={monday} front={front} visits={appointments} role={role} now={now}
            state={state} onFront={setFront} renderVisit={renderVisit}
            renderEmpty={(day) => (
              <div className="wk-sheet__empty">
                <p>{state === 'ready' ? 'Nothing booked on this day.' : 'Visits have not loaded yet.'}</p>
                {state === 'ready' && day >= today && <button type="button" className="btn btn--outline btn--sm" onClick={onSchedule}>{scheduleLabel}</button>}
              </div>
            )}
          />
        ) : (
          <MonthGrid month={month} today={today} appointments={appointments} onOpenDay={openDay} />
        )}
      </section>

      {state === 'ready' && <AppointmentList appointments={appointments} userRole={role} now={now} onOpenDay={openDay} />}
    </>
  );
};

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A month to look a day up in. Picking one goes to its week and brings it forward. */
const MonthGrid = ({ month, today, appointments, onOpenDay }: { month: string; today: string; appointments: Appointment[]; onOpenDay: (day: string) => void }) => {
  const cells: Array<string | null> = weekDays(month).map((day) => (day < month ? null : day));
  for (let day = addDays(cells[6]!, 1); day.slice(0, 7) === month.slice(0, 7); day = addDays(day, 1)) cells.push(day);
  return (
    <div className="cal">
      <div className="cal-grid" aria-hidden="true">
        {DAY_NAMES.map((name) => <div key={name} className="cal-dow">{name}</div>)}
      </div>
      <div className="cal-grid">
        {cells.map((day, index) => {
          if (!day) return <div key={`blank-${index}`} className="cal-blank" />;
          const count = visitsOn(appointments, day).length;
          return (
            <button
              type="button" key={day} className={`cal-day${day === today ? ' cal-day--today' : ''}`}
              aria-label={`${longDay(day)}, ${count === 0 ? 'no visits' : `${count} ${count === 1 ? 'visit' : 'visits'}`}`}
              onClick={() => onOpenDay(day)}
            >
              <span className="cal-day__n">{dayDate(day).getDate()}</span>
              {count > 0 && <span className="cal-day__count">{count}<span className="cal-day__unit"> {count === 1 ? 'visit' : 'visits'}</span></span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default AppointmentsBoard;
