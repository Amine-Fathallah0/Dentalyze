import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { errorDetail, type CounterProposePayload } from '../../lib/backendApi';
import type { VisitAction } from '../../lib/week';
import type { Appointment } from '../../data/database';

export interface ActionableVisit {
  id: string;
  /** Local day and time, as `2026-12-22` and `16:00`. */
  date: string;
  time: string;
  duration: number;
  proposalNote: string;
}

interface VisitActionsProps {
  visit: ActionableVisit;
  /** Names the group for screen readers, e.g. "Ines Gharbi, 5:00 PM". */
  label: string;
  actions: VisitAction[];
  onSetStatus: (id: string, status: Appointment['status']) => Promise<void>;
  onSuggestTime: (id: number, payload: CounterProposePayload) => Promise<void>;
}

const lengths = [30, 45, 60, 90];

/** The buttons a visit still allows. Turning a visit down asks once first, because
    the other side is told straight away and it cannot be undone. */
const VisitActions = ({ visit, label, actions, onSetStatus, onSuggestTime }: VisitActionsProps) => {
  const [step, setStep] = useState<'choose' | 'refuse' | 'suggest'>('choose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const group = useRef<HTMLDivElement>(null);

  if (actions.length === 0) return null;
  const isRequest = actions.includes('answer');

  const run = async (work: () => Promise<void>, fallback: string) => {
    const pressed = document.activeElement;
    setBusy(true);
    setError(null);
    try {
      await work();
      setStep('choose');
    } catch (reason) {
      setError(errorDetail(reason, fallback));
    } finally {
      // A button drops focus while it is disabled, so a refused action hands it back.
      flushSync(() => setBusy(false));
      if (document.activeElement === document.body && pressed instanceof HTMLElement) pressed.focus();
    }
  };
  const setStatus = (status: Appointment['status'], fallback: string) =>
    void run(() => onSetStatus(visit.id, status), fallback);
  const goTo = (next: typeof step) => {
    flushSync(() => { setError(null); setStep(next); });
    if (next === 'choose') group.current?.querySelector('button')?.focus();
  };

  const suggest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [date, time] = [String(form.get('date') ?? ''), String(form.get('time') ?? '')];
    if (!date || !time) {
      setError('Choose a date and a time.');
      return;
    }
    void run(() => onSuggestTime(Number(visit.id), {
      appointment_date: `${date}T${time}:00`,
      duration: Number(form.get('duration')),
      proposal_note: String(form.get('note') ?? '').trim() || undefined,
    }), 'The new time could not be sent.');
  };

  return (
    <div className="va" role="group" aria-label={label} ref={group}>
      {step === 'choose' && (
        <div className="va__row">
          {isRequest && (
            <>
              <button type="button" className="btn btn--sm btn--success" disabled={busy} onClick={() => setStatus('confirmed', 'This request could not be accepted.')}>Accept</button>
              <button type="button" className="btn btn--sm btn--outline" disabled={busy} onClick={() => goTo('suggest')}>Suggest a time</button>
              <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => goTo('refuse')}>Decline</button>
            </>
          )}
          {actions.includes('complete') && (
            <button type="button" className="btn btn--sm btn--success" disabled={busy} onClick={() => setStatus('completed', 'This visit could not be marked complete.')}>Mark complete</button>
          )}
          {actions.includes('no-show') && (
            <button type="button" className="btn btn--sm btn--outline" disabled={busy} onClick={() => setStatus('no-show', 'This visit could not be marked as a no-show.')}>No-show</button>
          )}
          {actions.includes('cancel') && (
            <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => goTo('refuse')}>Cancel visit</button>
          )}
        </div>
      )}

      {step === 'refuse' && (
        <div className="va__row">
          <span className="va__ask">{isRequest ? 'Decline this request?' : 'Cancel this visit?'}</span>
          <button type="button" className="btn btn--sm btn--danger-outline" disabled={busy} onClick={() => setStatus('cancelled', isRequest ? 'This request could not be declined.' : 'This visit could not be cancelled.')}>
            {isRequest ? 'Decline it' : 'Cancel it'}
          </button>
          <button type="button" className="btn btn--sm btn--ghost" disabled={busy} autoFocus onClick={() => goTo('choose')}>Keep it</button>
        </div>
      )}

      {step === 'suggest' && (
        <form className="va__form" noValidate onSubmit={suggest}>
          <label className="pr-field">
            <span>Date</span>
            <input className="form-input" type="date" name="date" defaultValue={visit.date} autoFocus />
          </label>
          <label className="pr-field">
            <span>Time</span>
            <input className="form-input" type="time" name="time" defaultValue={visit.time} />
          </label>
          <label className="pr-field">
            <span>Length</span>
            <select className="form-input" name="duration" defaultValue={visit.duration || 30}>
              {(lengths.includes(visit.duration) ? lengths : [visit.duration || 30, ...lengths]).map((value) => (
                <option key={value} value={value}>{value} min</option>
              ))}
            </select>
          </label>
          <label className="pr-field va__note">
            <span>Note (optional)</span>
            <input className="form-input" type="text" name="note" defaultValue={visit.proposalNote} />
          </label>
          <div className="va__row va__note">
            <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>Send suggestion</button>
            <button type="button" className="btn btn--sm btn--ghost" disabled={busy} onClick={() => goTo('choose')}>Back</button>
          </div>
        </form>
      )}

      {error && <p className="va__error" role="alert">{error}</p>}
    </div>
  );
};

export default VisitActions;
