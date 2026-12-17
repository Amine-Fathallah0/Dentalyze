import { useEffect, useMemo, useState } from 'react';
import {
  createDentistOverride,
  deleteDentistOverride,
  fetchDentistOverrides,
  fetchDentistSchedule,
  replaceDentistSchedule,
  type DentistAvailabilityOverrideDto,
  type DentistScheduleEntry,
} from '../../lib/backendApi';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT_START = '09:00';
const DEFAULT_END = '17:00';

interface ScheduleRow {
  weekday: number;
  enabled: boolean;
  start_time: string;
  end_time: string;
}

const buildDefaultSchedule = (): ScheduleRow[] =>
  Array.from({ length: 7 }, (_, idx) => ({
    weekday: idx,
    enabled: idx < 5,
    start_time: DEFAULT_START,
    end_time: DEFAULT_END,
  }));

const DentistAvailabilityEditor = () => {
  const [schedule, setSchedule] = useState<ScheduleRow[]>(() => buildDefaultSchedule());
  const [overrides, setOverrides] = useState<DentistAvailabilityOverrideDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [overrideDate, setOverrideDate] = useState('');
  const [overrideBlocked, setOverrideBlocked] = useState(false);
  const [overrideStart, setOverrideStart] = useState('');
  const [overrideEnd, setOverrideEnd] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [scheduleEntries, overrideEntries] = await Promise.all([
        fetchDentistSchedule(),
        fetchDentistOverrides(),
      ]);

      setOverrides(overrideEntries);
      if (scheduleEntries.length === 0) {
        setSchedule(buildDefaultSchedule());
        return;
      }
      setSchedule((prev) => {
        const next = prev.map((row) => ({ ...row, enabled: false }));
        for (const entry of scheduleEntries) {
          const idx = entry.weekday;
          const existing = next[idx];
          if (!existing) continue;
          if (!existing.enabled) {
            existing.enabled = true;
            existing.start_time = entry.start_time.slice(0, 5);
            existing.end_time = entry.end_time.slice(0, 5);
          }
        }
        return next;
      });
    } catch (err) {
      console.error(err);
      setError('Unable to load availability.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSaveSchedule = async () => {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const payload: DentistScheduleEntry[] = schedule
        .filter((row) => row.enabled)
        .map((row) => ({
          weekday: row.weekday,
          start_time: row.start_time,
          end_time: row.end_time,
        }));
      await replaceDentistSchedule(payload);
      setMessage('Schedule saved.');
    } catch (err) {
      console.error(err);
      setError('Unable to save schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateOverride = async () => {
    setError(null);
    setMessage(null);
    if (!overrideDate) {
      setError('Please select a date.');
      return;
    }
    if (!overrideBlocked && (!overrideStart || !overrideEnd)) {
      setError('Start and end times are required.');
      return;
    }
    try {
      const payload = {
        date: overrideDate,
        start_time: overrideBlocked ? null : overrideStart,
        end_time: overrideBlocked ? null : overrideEnd,
        is_blocked: overrideBlocked,
        reason: overrideReason,
      };
      const created = await createDentistOverride(payload as Omit<DentistAvailabilityOverrideDto, 'id'>);
      setOverrides((prev) => [created, ...prev]);
      setOverrideDate('');
      setOverrideBlocked(false);
      setOverrideStart('');
      setOverrideEnd('');
      setOverrideReason('');
      setMessage('Override added.');
    } catch (err) {
      console.error(err);
      setError('Unable to add override.');
    }
  };

  const handleDeleteOverride = async (id: number) => {
    try {
      await deleteDentistOverride(id);
      setOverrides((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      console.error(err);
      setError('Unable to delete override.');
    }
  };

  const sortedOverrides = useMemo(
    () => [...overrides].sort((a, b) => b.date.localeCompare(a.date)),
    [overrides],
  );

  if (loading) {
    return <p className="ws-row__meta" role="status">Loading availability…</p>;
  }

  return (
    <div className="av">
      <section className="av-section" aria-labelledby="av-week-title">
        <h3 className="av-section__title" id="av-week-title">Weekly schedule</h3>
        <ul className="av-week">
          {schedule.map((row) => (
            <li key={row.weekday} className={`av-day${row.enabled ? '' : ' av-day--off'}`}>
              <label className="av-day__toggle">
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => setSchedule((prev) => prev.map((item) =>
                    item.weekday === row.weekday ? { ...item, enabled: e.target.checked } : item
                  ))}
                />
                <span>{WEEKDAYS[row.weekday]}</span>
              </label>
              <input
                className="form-input"
                type="time"
                aria-label={`${WEEKDAYS[row.weekday]} opens`}
                value={row.start_time}
                disabled={!row.enabled}
                onChange={(e) => setSchedule((prev) => prev.map((item) =>
                  item.weekday === row.weekday ? { ...item, start_time: e.target.value } : item
                ))}
              />
              <input
                className="form-input"
                type="time"
                aria-label={`${WEEKDAYS[row.weekday]} closes`}
                value={row.end_time}
                disabled={!row.enabled}
                onChange={(e) => setSchedule((prev) => prev.map((item) =>
                  item.weekday === row.weekday ? { ...item, end_time: e.target.value } : item
                ))}
              />
            </li>
          ))}
        </ul>
        <div className="av-actions">
          <button className="btn btn--primary" onClick={handleSaveSchedule} disabled={saving}>
            {saving ? 'Saving…' : 'Save schedule'}
          </button>
          {message && <span className="av-msg av-msg--ok" role="status">{message}</span>}
          {error && <span className="av-msg av-msg--error" role="alert">{error}</span>}
        </div>
      </section>

      <section className="av-section" aria-labelledby="av-override-title">
        <h3 className="av-section__title" id="av-override-title">Date overrides</h3>
        <div className="av-override-form">
          <div className="av-override-form__row">
            <label className="pr-field">
              <span>Date</span>
              <input className="form-input" type="date" value={overrideDate} onChange={(e) => setOverrideDate(e.target.value)} />
            </label>
            <label className="pr-field">
              <span>From</span>
              <input className="form-input" type="time" value={overrideStart} onChange={(e) => setOverrideStart(e.target.value)} disabled={overrideBlocked} />
            </label>
            <label className="pr-field">
              <span>To</span>
              <input className="form-input" type="time" value={overrideEnd} onChange={(e) => setOverrideEnd(e.target.value)} disabled={overrideBlocked} />
            </label>
          </div>
          <label className="av-day__toggle">
            <input type="checkbox" checked={overrideBlocked} onChange={(e) => setOverrideBlocked(e.target.checked)} />
            <span>Block the whole day</span>
          </label>
          <label className="pr-field">
            <span>Reason (optional)</span>
            <input className="form-input" type="text" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
          </label>
          <button className="btn btn--outline" onClick={handleCreateOverride}>Add override</button>
        </div>

        {sortedOverrides.length === 0 ? (
          <p className="ws-row__meta">No overrides yet.</p>
        ) : (
          <ul className="av-overrides">
            {sortedOverrides.map((override) => (
              <li key={override.id} className={`av-override${override.is_blocked ? ' av-override--blocked' : ''}`}>
                <div className="ws-row__body">
                  <div className="ws-row__title">{override.date}</div>
                  <div className="ws-row__meta">
                    {override.is_blocked
                      ? 'Blocked'
                      : `${override.start_time?.slice(0, 5)} – ${override.end_time?.slice(0, 5)}`}
                    {override.reason ? ` · ${override.reason}` : ''}
                  </div>
                </div>
                <button className="btn btn--sm btn--danger-outline" onClick={() => handleDeleteOverride(override.id)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default DentistAvailabilityEditor;
