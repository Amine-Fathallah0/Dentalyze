import { useMemo, useState } from 'react';
import { formatTime, getAppointmentTypeLabel, type Appointment } from '../../data/database';
import { dayName, splitVisits, visitState, type Role } from '../../lib/week';

interface AppointmentListProps {
  appointments: Appointment[];
  userRole: Role;
  now: Date;
  /** Brings the visit's day forward in the week, where it can be acted on. */
  onOpenDay: (day: string) => void;
}

const SHOWN = 8;

/** Every visit, to look one up: what is confirmed and still to come, or what is over. */
const AppointmentList = ({ appointments, userRole, now, onOpenDay }: AppointmentListProps) => {
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>('upcoming');
  const [showAll, setShowAll] = useState(false);
  const { upcoming, past } = useMemo(() => splitVisits(appointments, now), [appointments, now]);

  const list = activeTab === 'upcoming' ? upcoming : past;
  const shown = showAll ? list : list.slice(0, SHOWN);
  const pick = (tab: typeof activeTab) => { setActiveTab(tab); setShowAll(false); };

  return (
    <section className="vl" aria-labelledby="visits-title">
      <div className="vl-head">
        <h2 className="wk-bar__title" id="visits-title">All visits</h2>
        <div className="ws-seg" role="group" aria-label="Which appointments">
          <button type="button" className="ws-seg__btn" aria-pressed={activeTab === 'upcoming'} onClick={() => pick('upcoming')}>Upcoming ({upcoming.length})</button>
          <button type="button" className="ws-seg__btn" aria-pressed={activeTab === 'past'} onClick={() => pick('past')}>Past ({past.length})</button>
        </div>
      </div>

      {list.length === 0 ? (
        <p className="vl-none">{activeTab === 'upcoming' ? 'No upcoming appointments. Confirmed visits appear here, soonest first.' : 'No past appointments. Visits that have passed appear here.'}</p>
      ) : (
        <table className="vl-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Time</th>
              <th scope="col">{userRole === 'dentist' ? 'Patient' : 'Dentist'}</th>
              <th scope="col">Visit</th>
              {activeTab === 'past' && <th scope="col">Status</th>}
            </tr>
          </thead>
          <tbody>
            {shown.map((visit) => (
              <tr key={visit.id}>
                <td className="vl-day"><button type="button" className="wk-link" onClick={() => onOpenDay(visit.date)}>{dayName(visit.date, now)}</button></td>
                <td className="vl-time">{formatTime(visit.time)}</td>
                <td className="vl-who">{userRole === 'dentist' ? visit.patientName : visit.dentistName}</td>
                <td className="vl-what">{getAppointmentTypeLabel(visit.type)}, {visit.duration} min</td>
                {activeTab === 'past' && <td className="vl-state">{visitState(visit.status, userRole)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {list.length > SHOWN && (
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowAll((all) => !all)}>
          {showAll ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
};

export default AppointmentList;
