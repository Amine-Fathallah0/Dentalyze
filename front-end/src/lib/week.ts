import type { Appointment } from '../data/database';

/** Dates here are local calendar days written as `2026-12-22`. */
export type Role = 'patient' | 'dentist';
type Status = Appointment['status'];
type Visit = Pick<Appointment, 'id' | 'date' | 'time' | 'duration' | 'status'>;

/** A stretch without visits is worth showing from this many minutes. */
const GAP_MINUTES = 30;

const pad2 = (value: number) => String(value).padStart(2, '0');
export const isoDay = (day: Date): string => `${day.getFullYear()}-${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`;
/** Midnight of that day, here. `new Date('2026-12-22')` would be midnight in UTC. */
export const dayDate = (iso: string): Date => new Date(`${iso}T00:00:00`);

export const addDays = (iso: string, days: number): string => {
  const day = dayDate(iso);
  day.setDate(day.getDate() + days);
  return isoDay(day);
};

/** The seven days, Monday first, of the week a day falls in. */
export const weekDays = (iso: string): string[] => {
  const monday = addDays(iso, -((dayDate(iso).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
};

const monthDay = (day: Date) => day.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

/** "December 21 to 27, 2026", naming the month and the year twice only when they change. */
export const weekLabel = (monday: string): string => {
  const first = dayDate(monday);
  const last = dayDate(addDays(monday, 6));
  if (first.getFullYear() !== last.getFullYear()) {
    return `${monthDay(first)}, ${first.getFullYear()} to ${monthDay(last)}, ${last.getFullYear()}`;
  }
  const end = first.getMonth() === last.getMonth() ? String(last.getDate()) : monthDay(last);
  return `${monthDay(first)} to ${end}, ${last.getFullYear()}`;
};

export const longDay = (iso: string): string =>
  dayDate(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
/** "Today", "Tomorrow" or "Tue, Dec 29", with the year when it is another one. */
export const dayName = (iso: string, now: Date): string => {
  const today = isoDay(now);
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  const day = dayDate(iso);
  return day.toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: day.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
};

const startsAt = (visit: Visit) => new Date(`${visit.date}T${visit.time}`).getTime();
const endsAt = (visit: Visit) => startsAt(visit) + visit.duration * 60_000;
const byStart = (a: Visit, b: Visit) => startsAt(a) - startsAt(b);
const clock = (at: number) => { const time = new Date(at); return `${pad2(time.getHours())}:${pad2(time.getMinutes())}`; };

/** The visits that take up time on a day, earliest first. Cancelled ones do not. */
export const visitsOn = <T extends Visit>(visits: T[], day: string): T[] =>
  visits.filter((visit) => visit.date === day && visit.status !== 'cancelled').sort(byStart);

export type PlanEntry<T> =
  | { kind: 'visit'; visit: T }
  | { kind: 'gap'; until: string }
  | { kind: 'now' };

/** A day read from top to bottom: its visits, the long stretches without one, and
    the current time when the day is today. */
export const dayPlan = <T extends Visit>(visits: T[], day: string, now: Date): PlanEntry<T>[] => {
  const ordered = [...visits].sort(byStart);
  const plan: PlanEntry<T>[] = [];
  let nowPlaced = ordered.length === 0 || day !== isoDay(now);
  let busyUntil: number | null = null;
  for (const visit of ordered) {
    const start = startsAt(visit);
    if (!nowPlaced && now.getTime() < start) {
      plan.push({ kind: 'now' });
      nowPlaced = true;
    }
    if (busyUntil !== null && start - busyUntil >= GAP_MINUTES * 60_000) plan.push({ kind: 'gap', until: clock(start) });
    plan.push({ kind: 'visit', visit });
    busyUntil = Math.max(busyUntil ?? 0, endsAt(visit));
  }
  if (!nowPlaced) plan.push({ kind: 'now' });
  return plan;
};

/** Confirmed visits that are not over, soonest first, and everything settled or over,
    latest first. Requests still being agreed are in neither. */
export const splitVisits = <T extends Visit>(visits: T[], now: Date): { upcoming: T[]; past: T[] } => {
  const isOver = (visit: T) => endsAt(visit) <= now.getTime();
  const isSettled = (visit: T) => visit.status === 'completed' || visit.status === 'cancelled' || visit.status === 'no-show';
  return {
    upcoming: visits.filter((visit) => visit.status === 'confirmed' && !isOver(visit)).sort(byStart),
    past: visits.filter((visit) => isSettled(visit) || isOver(visit)).sort((a, b) => byStart(b, a)),
  };
};

export type VisitAction = 'answer' | 'complete' | 'no-show' | 'cancel';

/** What the reader can still do with a visit. The server refuses to close a visit
    before it starts, so those two are only offered from then on. */
export const visitActions = (visit: Visit, role: Role, now: Date): VisitAction[] => {
  if (visit.status === `pending_${role}`) return ['answer'];
  if (visit.status !== 'confirmed') return [];
  const actions: VisitAction[] = [];
  if (role === 'dentist' && startsAt(visit) <= now.getTime()) actions.push('complete', 'no-show');
  if (visit.date >= isoDay(now)) actions.push('cancel');
  return actions;
};

/** A visit's state, said from the reader's side. */
export const visitState = (status: Status, role: Role): string => {
  if (status === `pending_${role}`) return 'To answer';
  switch (status) {
    case 'pending_dentist': return 'Waiting for your dentist';
    case 'pending_patient': return 'Waiting for the patient';
    case 'confirmed': return 'Confirmed';
    case 'completed': return 'Completed';
    case 'cancelled': return 'Cancelled';
    case 'no-show': return 'No-show';
  }
};
