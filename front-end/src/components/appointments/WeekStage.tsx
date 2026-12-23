import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formatTime, getAppointmentTypeLabel, type Appointment } from '../../data/database';
import type { LoadState } from '../../lib/dashboard';
import { dayDate, isoDay, longDay, visitState, visitsOn, weekDays, type Role } from '../../lib/week';
import DaySheet from './DaySheet';

interface WeekStageProps {
  /** The Monday of the week shown. Give the component this as its key as well. */
  monday: string;
  /** The day brought forward, if any. */
  front: string | null;
  visits: Appointment[];
  role: Role;
  now: Date;
  state: LoadState;
  onFront: (day: string | null) => void;
  renderVisit: (visit: Appointment) => ReactNode;
  renderEmpty: (day: string) => ReactNode;
}

const SHOWN = 5;

/** The week as seven day cards. One of them can come forward and grow into the whole
    day while the others step back behind it. */
const WeekStage = ({ monday, front, visits, role, now, state, onFront, renderVisit, renderEmpty }: WeekStageProps) => {
  const stage = useRef<HTMLOListElement>(null);
  const returnFocusTo = useRef<string | null>(null);

  // A day that stops being in front stays until it is back in its card.
  const [shown, setShown] = useState<{ front: string | null; leaving: string[] }>({ front, leaving: [] });
  if (shown.front !== front) {
    setShown({
      front,
      leaving: [...shown.leaving, ...(shown.front ? [shown.front] : [])].filter((day) => day !== front),
    });
  }
  const settle = useCallback((day: string) => {
    setShown((prev) => ({ ...prev, leaving: prev.leaving.filter((other) => other !== day) }));
  }, []);

  const close = (day: string) => { returnFocusTo.current = day; onFront(null); };
  useEffect(() => {
    if (front !== null || !returnFocusTo.current) return;
    stage.current?.querySelector<HTMLElement>(`[data-day="${returnFocusTo.current}"] .wk-day__open`)?.focus({ preventScroll: true });
    returnFocusTo.current = null;
  }, [front]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !front) return;
    event.stopPropagation();
    close(front);
  };

  const today = isoDay(now);
  return (
    <ol className="wk-stage" ref={stage} data-zoomed={front !== null || undefined} aria-busy={state === 'loading' || undefined} onKeyDown={onKeyDown}>
      {weekDays(monday).map((day, index) => (
        <WeekDay
          key={day} day={day} index={index} today={today} role={role} now={now} state={state}
          visits={visitsOn(visits, day)}
          isFront={front === day} isLeaving={shown.leaving.includes(day)}
          onOpen={() => onFront(day)} onClose={() => close(day)} onLeft={settle}
          renderVisit={renderVisit} renderEmpty={renderEmpty}
        />
      ))}
    </ol>
  );
};

interface WeekDayProps {
  day: string;
  index: number;
  today: string;
  role: Role;
  now: Date;
  state: LoadState;
  visits: Appointment[];
  isFront: boolean;
  isLeaving: boolean;
  onOpen: () => void;
  onClose: () => void;
  onLeft: (day: string) => void;
  renderVisit: (visit: Appointment) => ReactNode;
  renderEmpty: (day: string) => ReactNode;
}

const WeekDay = ({ day, index, today, role, now, state, visits, isFront, isLeaving, onOpen, onClose, onLeft, renderVisit, renderEmpty }: WeekDayProps) => {
  const date = dayDate(day);
  const left = useCallback(() => onLeft(day), [onLeft, day]);
  const count = visits.length === 0 ? 'no visits' : `${visits.length} ${visits.length === 1 ? 'visit' : 'visits'}`;
  return (
    <li className="wk-slot" data-day={day} data-out={isFront || isLeaving || undefined} style={{ '--day': index } as React.CSSProperties}>
      <article className={`wk-day${day === today ? ' wk-day--today' : ''}${day < today ? ' wk-day--past' : ''}`} inert={isFront}>
        <h3 className="wk-day__head">
          <button type="button" className="wk-day__open" aria-expanded={isFront} aria-label={`${day === today ? 'Today, ' : ''}${longDay(day)}${state === 'ready' ? `, ${count}` : ''}`} onClick={onOpen}>
            <span className="wk-day__n" data-part="number">{date.getDate()}</span>
            <span className="wk-day__name">{day === today ? 'Today' : date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
          </button>
        </h3>
        {state === 'loading' ? (
          <div className="wk-day__skeleton" aria-hidden="true"><span /><span /></div>
        ) : visits.length > 0 && (
          <ul className="wk-day__visits">
            {visits.slice(0, SHOWN).map((visit) => (
              <li key={visit.id} className={`wk-mini wk-mini--${visit.status}`}>
                <span className="wk-mini__time">{formatTime(visit.time)}</span>
                <span className="wk-mini__who">{role === 'dentist' ? visit.patientName : getAppointmentTypeLabel(visit.type)}</span>
                {visit.status !== 'confirmed' && (
                  <span className="wk-mini__state">{visit.status === `pending_${role}` ? 'To answer' : visit.status.startsWith('pending') ? 'Waiting' : visitState(visit.status, role)}</span>
                )}
              </li>
            ))}
            {visits.length > SHOWN && <li className="wk-mini__more">{visits.length - SHOWN} more</li>}
          </ul>
        )}
      </article>
      {(isFront || isLeaving) && (
        <DaySheet day={day} visits={visits} now={now} leaving={!isFront} onLeft={left} onClose={onClose} renderVisit={renderVisit} empty={renderEmpty(day)} />
      )}
    </li>
  );
};

export default WeekStage;
