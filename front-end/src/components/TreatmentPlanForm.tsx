import { useState, type FormEvent } from 'react';
import { Icon, Modal } from './ui';
import {
  createTreatmentPlan,
  errorDetail,
  type ActivePatientDto,
  type TreatmentPlanDto,
  type TreatmentPriority,
} from '../lib/backendApi';
import { formatMoney } from '../lib/money';
import { ADULT_TEETH, CHILD_TEETH } from '../lib/teeth';

interface TreatmentPlanFormProps {
  patients: ActivePatientDto[];
  onClose: () => void;
  onCreated: (plan: TreatmentPlanDto) => void;
}

interface ProcedureDraft {
  key: number;
  description: string;
  tooth: string;
  code: string;
  priority: TreatmentPriority;
  cost: string;
}

const blankProcedure = (key: number): ProcedureDraft => ({
  key, description: '', tooth: '', code: '', priority: 'medium', cost: '',
});

const TreatmentPlanForm = ({ patients, onClose, onCreated }: TreatmentPlanFormProps) => {
  const [linkId, setLinkId] = useState(patients.length === 1 ? String(patients[0].id) : '');
  const [title, setTitle] = useState('');
  const [procedures, setProcedures] = useState<ProcedureDraft[]>([blankProcedure(0)]);
  const [insurance, setInsurance] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const total = procedures.reduce((sum, p) => sum + (Number(p.cost) || 0), 0);
  const covered = Number(insurance) || 0;

  const updateProcedure = (key: number, changes: Partial<ProcedureDraft>) => {
    setProcedures(prev => prev.map(p => (p.key === key ? { ...p, ...changes } : p)));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (covered > total) {
      setError('Insurance cannot cover more than the total cost.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      onCreated(await createTreatmentPlan({
        dentist_patient_link: Number(linkId),
        title: title.trim(),
        insurance_coverage: insurance || '0',
        procedures: procedures.map(p => ({
          description: p.description.trim(),
          code: p.code.trim(),
          tooth: p.tooth ? Number(p.tooth) : null,
          priority: p.priority,
          estimated_cost: p.cost,
        })),
      }));
    } catch (err) {
      setError(errorDetail(err, 'The plan could not be saved. Check the fields and try again.'));
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title="New treatment plan" size="xl" closeOnOverlay={false}>
      <form className="plan-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="plan-form__row">
          <label className="plan-form__field">
            <span>Patient</span>
            <select className="form-input" value={linkId} onChange={(e) => setLinkId(e.target.value)} required>
              <option value="">Choose a patient</option>
              {patients.map(p => <option key={p.id} value={p.id}>{p.patient_name}</option>)}
            </select>
          </label>
          <label className="plan-form__field">
            <span>Plan name</span>
            <input className="form-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Lower left molar" pattern=".*\S.*" title="Give the plan a name" required />
          </label>
        </div>

        <h3 className="plan-form__heading">Procedures</h3>
        <ol className="plan-form__procedures">
          {procedures.map((p, index) => (
            <li className="plan-form__procedure" key={p.key}>
              <label className="plan-form__field plan-form__field--wide">
                <span>Description</span>
                <input className="form-input" value={p.description} onChange={(e) => updateProcedure(p.key, { description: e.target.value })} maxLength={255} placeholder="Composite filling" pattern=".*\S.*" title="Describe the procedure" required />
              </label>
              <label className="plan-form__field">
                <span>Tooth</span>
                <select className="form-input" value={p.tooth} onChange={(e) => updateProcedure(p.key, { tooth: e.target.value })}>
                  <option value="">None</option>
                  <optgroup label="Adult">
                    {ADULT_TEETH.map(t => <option key={t} value={t}>{t}</option>)}
                  </optgroup>
                  <optgroup label="Child">
                    {CHILD_TEETH.map(t => <option key={t} value={t}>{t}</option>)}
                  </optgroup>
                </select>
              </label>
              <label className="plan-form__field">
                <span>Code</span>
                <input className="form-input" value={p.code} onChange={(e) => updateProcedure(p.key, { code: e.target.value })} maxLength={20} placeholder="Optional" />
              </label>
              <label className="plan-form__field">
                <span>Priority</span>
                <select className="form-input" value={p.priority} onChange={(e) => updateProcedure(p.key, { priority: e.target.value as TreatmentPriority })}>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <label className="plan-form__field">
                <span>Cost ($)</span>
                <input className="form-input" type="number" min="0" max="99999999" step="0.01" inputMode="decimal" value={p.cost} onChange={(e) => updateProcedure(p.key, { cost: e.target.value })} required />
              </label>
              <button
                type="button"
                className="btn btn--ghost btn--icon"
                onClick={() => setProcedures(prev => prev.filter(other => other.key !== p.key))}
                disabled={procedures.length === 1}
                aria-label={`Remove procedure ${index + 1}`}
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="btn btn--outline btn--sm plan-form__add"
          onClick={() => setProcedures(prev => [...prev, blankProcedure(prev[prev.length - 1].key + 1)])}
        >
          <Icon name="plus" size={16} /> Add procedure
        </button>

        <div className="plan-form__totals">
          <label className="plan-form__field">
            <span>Covered by insurance ($)</span>
            <input className="form-input" type="number" min="0" max="99999999" step="0.01" inputMode="decimal" value={insurance} onChange={(e) => setInsurance(e.target.value)} placeholder="0" />
          </label>
          <dl className="plan-form__sum">
            <div><dt>Total</dt><dd>{formatMoney(total)}</dd></div>
            <div><dt>Patient pays</dt><dd>{formatMoney(Math.max(0, total - covered))}</dd></div>
          </dl>
        </div>

        {error && <p className="plan-form__error" role="alert">{error}</p>}

        <div className="plan-form__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={saving} aria-busy={saving}>
            <Icon name="send" size={16} /> Send to patient
          </button>
        </div>
      </form>
    </Modal>
  );
};

export default TreatmentPlanForm;
