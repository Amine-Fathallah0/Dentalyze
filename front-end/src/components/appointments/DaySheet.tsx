import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { formatTime, type Appointment } from '../../data/database';
import { dayDate, dayPlan, isoDay, longDay } from '../../lib/week';

interface DaySheetProps {
  day: string;
  visits: Appointment[];
  now: Date;
  /** Going back into its card. It is unmounted once `onLeft` is called. */
  leaving: boolean;
  onLeft: () => void;
  onClose: () => void;
  renderVisit: (visit: Appointment) => ReactNode;
  /** Shown when the day has no visits. */
  empty: ReactNode;
}

const GROW_MS = 420;
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
/** Going back runs the same movement in reverse, a little faster. */
const BACK_RATE = -1.5;

/** The movement from the day's card in the week to the enlarged day. Only the empty
    surface is stretched; the date slides and grows evenly and the visits fade in, so
    no text is ever squashed. */
const growFrom = (card: HTMLElement, sheet: HTMLElement): Animation[] => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return [sheet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, fill: 'both' })];
  }
  const timing: KeyframeAnimationOptions = { duration: GROW_MS, easing: EASE_OUT, fill: 'both' };
  const move = (from: DOMRect, to: DOMRect, scale: string) =>
    [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${scale})` }, { transform: 'none' }];
  const part = (name: string) => sheet.querySelector<HTMLElement>(`[data-part="${name}"]`)!;

  const [cardBox, sheetBox] = [card.getBoundingClientRect(), sheet.getBoundingClientRect()];
  const plate = part('plate').animate(
    move(cardBox, sheetBox, `${cardBox.width / sheetBox.width}, ${cardBox.height / sheetBox.height}`), timing);
  const number = part('number');
  const [smallBox, largeBox] = [card.querySelector('[data-part="number"]')!.getBoundingClientRect(), number.getBoundingClientRect()];
  return [
    plate,
    number.animate(move(smallBox, largeBox, String(smallBox.height / largeBox.height)), timing),
    // The text waits until the surface is nearly large enough to hold it.
    ...['name', 'close', 'visits'].map((name) => part(name).animate([
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 0, transform: 'translateY(8px)', offset: 0.35, easing: EASE_OUT },
      { opacity: 1, transform: 'none' },
    ], { duration: GROW_MS, fill: 'both' })),
  ];
};

/** One day, brought forward out of the week. */
const DaySheet = ({ day, visits, now, leaving, onLeft, onClose, renderVisit, empty }: DaySheetProps) => {
  const sheet = useRef<HTMLElement>(null);
  const runs = useRef<Animation[]>([]);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = sheet.current!;
    const started = growFrom(element.previousElementSibling as HTMLElement, element);
    runs.current = started;
    return () => started.forEach((run) => run.cancel());
  }, []);

  // Turning round halfway continues from where the movement is.
  useEffect(() => {
    for (const run of runs.current) {
      if (!leaving && run.playState === 'finished' && run.playbackRate > 0) continue;
      run.updatePlaybackRate(leaving ? BACK_RATE : 1);
      run.play();
    }
    if (runs.current[0]) runs.current[0].onfinish = leaving ? onLeft : null;
  }, [leaving, onLeft]);

  useEffect(() => {
    if (leaving) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    sheet.current?.focus({ preventScroll: true });
    sheet.current?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [leaving]);

  // An action can remove the button that was pressed. The day keeps the keyboard's place.
  useEffect(() => {
    if (!leaving && document.activeElement === document.body) sheet.current?.focus({ preventScroll: true });
  }, [visits, leaving]);

  const date = dayDate(day);
  const count = `${visits.length} ${visits.length === 1 ? 'visit' : 'visits'}`;
  return (
    <section ref={sheet} className="wk-sheet" tabIndex={-1} aria-labelledby={titleId} inert={leaving}>
      <div className="wk-sheet__plate" data-part="plate" aria-hidden="true" />
      <header className="wk-sheet__head">
        <span className="wk-sheet__n" data-part="number" aria-hidden="true">{date.getDate()}</span>
        <div className="wk-sheet__name" data-part="name">
          <h3 className="wk-sheet__title" id={titleId} aria-label={longDay(day)}>{date.toLocaleDateString('en-US', { weekday: 'long' })}</h3>
          <p className="wk-sheet__meta">{day === isoDay(now) ? 'Today' : date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}{visits.length > 0 && `, ${count}`}</p>
        </div>
        <button type="button" className="btn btn--outline btn--sm" data-part="close" onClick={onClose}>Back to week</button>
      </header>
      <div className="wk-sheet__body" data-part="visits">
        {visits.length === 0 ? empty : (
          <ol className="wk-rail">
            {dayPlan(visits, day, now).map((entry) => {
              if (entry.kind === 'now') {
                return <li key="now" className="wk-rail__now">Now, {formatTime(`${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`)}</li>;
              }
              if (entry.kind === 'gap') {
                return <li key={`until ${entry.until}`} className="wk-rail__gap">Nothing booked until {formatTime(entry.until)}</li>;
              }
              return (
                <li key={entry.visit.id} className="wk-rail__visit">
                  <time className="wk-rail__time" dateTime={`${entry.visit.date}T${entry.visit.time}`}>{formatTime(entry.visit.time)}</time>
                  {renderVisit(entry.visit)}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
};

export default DaySheet;
