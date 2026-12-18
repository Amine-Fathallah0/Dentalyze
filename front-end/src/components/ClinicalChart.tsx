import { useRef, useState, type FormEvent } from 'react';
import {
  errorDetail,
  fetchToothChart,
  saveToothRecord,
  type ActivePatientDto,
  type SurfaceState,
  type ToothRecordDto,
  type ToothSurface,
} from '../lib/backendApi';
import { ADULT_QUADRANTS, CHILD_QUADRANTS, CHILD_TEETH, toothLabel, type NumberingSystem } from '../lib/teeth';
import { ConfirmDialog, Icon } from './ui';

const SURFACES: ToothSurface[] = ['O', 'M', 'D', 'B', 'L'];

const SURFACE_STATES: { value: SurfaceState; label: string }[] = [
  { value: 'finding', label: 'Finding' },
  { value: 'planned', label: 'Planned' },
  { value: 'completed', label: 'Completed' },
  { value: 'existing', label: 'Existing restoration' },
];

const STATUSES: { value: ToothRecordDto['status']; label: string }[] = [
  { value: '', label: 'Present' },
  { value: 'missing', label: 'Missing' },
  { value: 'implant', label: 'Implant' },
];

/** Front teeth have a cutting edge where the others have a chewing surface. */
const surfaceName = (surface: ToothSurface, tooth: number): string => {
  if (surface === 'O') return tooth % 10 <= 3 ? 'Incisal' : 'Occlusal';
  return { M: 'Mesial', D: 'Distal', B: 'Buccal', L: 'Lingual' }[surface];
};

const describe = (record: ToothRecordDto): string => {
  const parts = SURFACES.flatMap(surface => {
    const state = SURFACE_STATES.find(s => s.value === record.surfaces[surface]);
    return state ? [`${surfaceName(surface, record.tooth)}: ${state.label.toLowerCase()}`] : [];
  });
  if (record.status) parts.unshift(record.status === 'missing' ? 'Missing' : 'Implant');
  return parts.join(', ');
};

const emptyRecord = (tooth: number): ToothRecordDto => ({ tooth, status: '', surfaces: {}, notes: '' });

const isEmpty = (record: ToothRecordDto): boolean =>
  !record.status && !record.notes.trim() && Object.keys(record.surfaces).length === 0;

const sameRecord = (a: ToothRecordDto, b: ToothRecordDto): boolean =>
  a.status === b.status && a.notes === b.notes && SURFACES.every(s => a.surfaces[s] === b.surfaces[s]);

const SIDES = {
  top: '10,10 40,10 35,18 15,18',
  bottom: '10,40 15,32 35,32 40,40',
  left: '10,10 15,18 15,32 10,40',
  right: '40,10 40,40 35,32 35,18',
};

const ToothDrawing = ({ record, visible }: { record: ToothRecordDto; visible: Record<SurfaceState, boolean> }) => {
  // Mesial faces the midline and buccal faces the cheek, so both depend on the quadrant.
  const quadrant = Math.floor(record.tooth / 10);
  const onPatientsRight = [1, 4, 5, 8].includes(quadrant);
  const isLower = [3, 4, 7, 8].includes(quadrant);
  const shapes: Record<ToothSurface, string> = {
    B: isLower ? SIDES.bottom : SIDES.top,
    L: isLower ? SIDES.top : SIDES.bottom,
    M: onPatientsRight ? SIDES.right : SIDES.left,
    D: onPatientsRight ? SIDES.left : SIDES.right,
    O: '15,18 35,18 35,32 15,32',
  };

  return (
    <svg viewBox="0 0 50 50" className="tooth-svg" aria-hidden="true">
      <rect className="tooth-base" x="5" y="5" width="40" height="40" rx="4" />
      {SURFACES.map(surface => {
        const state = record.surfaces[surface];
        return (
          <polygon
            key={surface}
            className={`tooth-surface${state && visible[state] ? ` surface-${state}` : ''}`}
            points={shapes[surface]}
          />
        );
      })}
      {record.status === 'missing' && (
        <>
          <line className="missing-x" x1="10" y1="10" x2="40" y2="40" />
          <line className="missing-x" x1="40" y1="10" x2="10" y2="40" />
        </>
      )}
      {record.status === 'implant' && (
        <>
          <circle className="implant-circle" cx="25" cy="25" r="12" />
          <line className="implant-line" x1="25" y1="13" x2="25" y2="37" />
        </>
      )}
    </svg>
  );
};

const ClinicalChart = ({ patients }: { patients: ActivePatientDto[] }) => {
  const [linkId, setLinkId] = useState<number | null>(null);
  const [records, setRecords] = useState<Record<number, ToothRecordDto> | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [numbering, setNumbering] = useState<NumberingSystem>('FDI');
  const [dentition, setDentition] = useState<'adult' | 'child'>('adult');
  const [visible, setVisible] = useState<Record<SurfaceState, boolean>>({ finding: true, planned: true, completed: true, existing: true });
  const [draft, setDraft] = useState<ToothRecordDto | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);
  // What to do once the dentist agrees to lose the unsaved changes.
  const [afterDiscard, setAfterDiscard] = useState<(() => void) | null>(null);
  const latestLoad = useRef(0);

  const patient = patients.find(p => p.id === linkId) ?? null;
  const savedRecord = (tooth: number) => records?.[tooth] ?? emptyRecord(tooth);
  const hasChanges = draft !== null && !sameRecord(draft, savedRecord(draft.tooth));
  const charted = Object.values(records ?? {}).sort((a, b) => a.tooth - b.tooth);
  const teeth = dentition === 'adult' ? ADULT_QUADRANTS : CHILD_QUADRANTS;

  const loadChart = async (id: number | null) => {
    const load = ++latestLoad.current;
    setLinkId(id);
    setDraft(null);
    setFeedback(null);
    setRecords(null);
    setLoadFailed(false);
    if (id === null) return;
    try {
      const items = await fetchToothChart(id);
      if (load === latestLoad.current) setRecords(Object.fromEntries(items.map(item => [item.tooth, item])));
    } catch {
      if (load === latestLoad.current) setLoadFailed(true);
    }
  };

  const openTooth = (tooth: number | null) => {
    setFeedback(null);
    setDraft(tooth === null ? null : savedRecord(tooth));
    if (tooth !== null) setDentition(CHILD_TEETH.includes(tooth) ? 'child' : 'adult');
  };

  const leaveTooth = (next: () => void) => {
    if (saving) return;
    if (hasChanges) setAfterDiscard(() => next);
    else next();
  };

  const updateDraft = (changes: Partial<ToothRecordDto>) => {
    setDraft(prev => prev && { ...prev, ...changes });
  };

  const setSurface = (surface: ToothSurface, state: SurfaceState | '') => {
    if (!draft) return;
    const surfaces = { ...draft.surfaces };
    if (state) surfaces[surface] = state;
    else delete surfaces[surface];
    updateDraft({ surfaces });
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft || linkId === null) return;
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveToothRecord(linkId, draft);
      setRecords(prev => {
        const next = { ...prev };
        if (isEmpty(saved)) delete next[saved.tooth];
        else next[saved.tooth] = saved;
        return next;
      });
      setDraft(null);
      setFeedback({ type: 'ok', message: `Tooth ${toothLabel(saved.tooth, numbering)} is saved.` });
    } catch (error) {
      setFeedback({ type: 'error', message: errorDetail(error, 'The tooth could not be saved. Your changes are still here, so try again.') });
    } finally {
      setSaving(false);
    }
  };

  const renderTooth = (tooth: number) => {
    const isSelected = draft?.tooth === tooth;
    // The open tooth shows the changes as they are made.
    const record = isSelected ? draft : savedRecord(tooth);
    const summary = describe(record) || (record.notes ? 'has notes' : '');
    return (
      <button
        type="button"
        key={tooth}
        className={`tooth-svg-container${isSelected ? ' selected' : ''}`}
        aria-pressed={isSelected}
        aria-label={`Tooth ${toothLabel(tooth, numbering)}${summary ? `, ${summary}` : ''}`}
        onClick={() => leaveTooth(() => openTooth(isSelected ? null : tooth))}
      >
        <ToothDrawing record={record} visible={visible} />
        <span className="tooth-number">{toothLabel(tooth, numbering)}</span>
      </button>
    );
  };

  const renderChart = () => {
    if (!patient) {
      return (
        <div className="card ws-empty">
          <span className="ws-empty__mark"><Icon name="tooth" /></span>
          <p className="ws-empty__title">Choose a patient</p>
          <p className="ws-empty__copy">Their dental chart opens here, ready to view or edit.</p>
        </div>
      );
    }
    if (loadFailed) {
      return (
        <div className="card ws-empty">
          <span className="ws-empty__mark"><Icon name="alert-triangle" /></span>
          <p className="ws-empty__title">The chart could not be loaded</p>
          <p className="ws-empty__copy">Check your connection, then try again.</p>
          <button className="btn btn--outline" onClick={() => void loadChart(patient.id)}>Try again</button>
        </div>
      );
    }
    if (!records) return <p className="ws-row__meta" role="status">Loading chart…</p>;

    return (
      <div className={`chart-layout${draft ? ' chart-layout--detail' : ''}`}>
        <section className="card" aria-labelledby="chart-title">
          <div className="card-header">
            <h2 className="card-title" id="chart-title">Dental chart · {patient.patient_name}</h2>
          </div>
          <div className="clinical-odontogram">
            <div className="odontogram-controls">
              <label className="control-group">
                <span className="control-group__label">Numbering</span>
                <select className="form-input" value={numbering} onChange={(e) => setNumbering(e.target.value as NumberingSystem)}>
                  <option value="FDI">FDI (ISO)</option>
                  <option value="Universal">Universal</option>
                </select>
              </label>

              <div className="control-group">
                <span className="control-group__label">Dentition</span>
                <div className="ws-seg" role="group" aria-label="Dentition">
                  <button className="ws-seg__btn" aria-pressed={dentition === 'adult'} onClick={() => setDentition('adult')}>Adult (32)</button>
                  <button className="ws-seg__btn" aria-pressed={dentition === 'child'} onClick={() => setDentition('child')}>Child (20)</button>
                </div>
              </div>

              <fieldset className="control-group">
                <legend className="control-group__label">Show</legend>
                <div className="layer-toggles">
                  {SURFACE_STATES.map(({ value, label }) => (
                    <label key={value} className={`layer-toggle layer-toggle--${value}`}>
                      <input
                        type="checkbox"
                        checked={visible[value]}
                        onChange={(e) => setVisible(prev => ({ ...prev, [value]: e.target.checked }))}
                      />
                      <span className="layer-toggle__swatch" aria-hidden="true" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            <div className="odontogram-chart">
              {([
                ['Upper', ['UR', teeth.upperRight], ['UL', teeth.upperLeft]],
                ['Lower', ['LR', teeth.lowerRight], ['LL', teeth.lowerLeft]],
              ] as const).map(([jaw, right, left]) => (
                <div className={`jaw-section jaw-section--${jaw.toLowerCase()}`} key={jaw}>
                  <div className="jaw-label">{jaw}</div>
                  <div className="quadrant-row">
                    {[right, left].map(([label, row], i) => (
                      <div className="quadrant" key={label}>
                        {i === 1 && <span className="midline" aria-hidden="true" />}
                        <div className="quadrant-label">{label}</div>
                        <div className="teeth-row">{row.map(renderTooth)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {!draft && <p className="ws-row__meta">Select a tooth to chart it.</p>}
          </div>
        </section>

        {draft && (
          <form className="card tooth-panel" aria-labelledby="tooth-title" onSubmit={(e) => void handleSave(e)}>
            <div className="card-header">
              <h2 className="card-title" id="tooth-title">Tooth {toothLabel(draft.tooth, numbering)}</h2>
              <button type="button" className="btn btn--ghost btn--icon" onClick={() => leaveTooth(() => openTooth(null))} aria-label="Close tooth">
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="tooth-panel__group">
              <span className="control-group__label">Tooth is</span>
              <div className="ws-seg" role="group" aria-label="Tooth is">
                {STATUSES.map(({ value, label }) => (
                  <button
                    key={label}
                    type="button"
                    className="ws-seg__btn"
                    aria-pressed={draft.status === value}
                    onClick={() => updateDraft(value === 'missing' ? { status: value, surfaces: {} } : { status: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {draft.status !== 'missing' && (
              <fieldset className="tooth-panel__group tooth-panel__surfaces">
                <legend className="control-group__label">Surfaces</legend>
                {SURFACES.map(surface => (
                  <label key={surface} className="tooth-panel__surface">
                    <span>{surfaceName(surface, draft.tooth)}</span>
                    <select
                      className="form-input"
                      value={draft.surfaces[surface] ?? ''}
                      onChange={(e) => setSurface(surface, e.target.value as SurfaceState | '')}
                    >
                      <option value="">Sound</option>
                      {SURFACE_STATES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
            )}

            <label className="tooth-panel__group">
              <span className="control-group__label">Notes</span>
              <textarea
                className="form-input tooth-panel__notes"
                value={draft.notes}
                onChange={(e) => updateDraft({ notes: e.target.value })}
                placeholder="Clinical notes for this tooth"
              />
            </label>

            <button type="submit" className="btn btn--primary" disabled={saving || !hasChanges} aria-busy={saving}>
              <Icon name="save" size={16} /> Save changes
            </button>
          </form>
        )}
      </div>
    );
  };

  return (
    <>
      <header className="ws-head">
        <div className="ws-head__text">
          <p className="ws-kicker">Charting</p>
          <h1 className="ws-title">Clinical chart</h1>
          <p className="ws-lede">Pick a patient to see their odontogram, findings and notes.</p>
        </div>
      </header>

      <section className="card chart-picker" aria-label="Patient">
        <label className="chart-picker__field">
          <span className="control-group__label">Patient</span>
          <select
            className="form-input"
            value={linkId ?? ''}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              leaveTooth(() => void loadChart(id));
            }}
          >
            <option value="">Choose a patient</option>
            {patients.map(p => <option key={p.id} value={p.id}>{p.patient_name}</option>)}
          </select>
        </label>
        {patient && (
          <div className="ws-case__who">
            <span className="ws-avatar ws-avatar--lg" aria-hidden="true">{patient.patient_name.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
            <div className="ws-row__body">
              <div className="ws-row__title">{patient.patient_name}</div>
              {records && (
                <div className="ws-row__meta">{charted.length === 1 ? '1 tooth charted' : `${charted.length} teeth charted`}</div>
              )}
            </div>
          </div>
        )}
        {patients.length === 0 && (
          <p className="ws-row__meta">No connected patients yet. Accept a request in the patients hub first.</p>
        )}
      </section>

      {feedback && (
        <p className={`ws-alert${feedback.type === 'ok' ? ' ws-alert--ok' : ''}`} role={feedback.type === 'ok' ? 'status' : 'alert'}>
          {feedback.message}
        </p>
      )}

      {renderChart()}

      {charted.length > 0 && (
        <section className="card ws-section" aria-labelledby="conditions-title">
          <div className="card-header">
            <h2 className="card-title" id="conditions-title">Charted teeth</h2>
          </div>
          <ul className="conditions-grid">
            {charted.map(record => (
              <li key={record.tooth}>
                <button type="button" className="condition-item" onClick={() => leaveTooth(() => openTooth(record.tooth))}>
                  <span className="condition-item__tooth">{toothLabel(record.tooth, numbering)}</span>
                  <span className="condition-item__text">
                    {describe(record) && <span className="ws-row__title">{describe(record)}</span>}
                    {record.notes && <span className="ws-row__meta">{record.notes}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {afterDiscard && draft && (
        <ConfirmDialog
          title="Discard your changes?"
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={() => { afterDiscard(); setAfterDiscard(null); }}
          onCancel={() => setAfterDiscard(null)}
        >
          <p>Tooth {toothLabel(draft.tooth, numbering)} has changes that are not saved.</p>
        </ConfirmDialog>
      )}
    </>
  );
};

export default ClinicalChart;
