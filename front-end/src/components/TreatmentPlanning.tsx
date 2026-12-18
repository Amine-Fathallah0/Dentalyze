import { useState, useCallback, useEffect, memo, type ReactNode } from 'react';
import { formatDate } from '../data/database';
import {
  acceptTreatmentPlan,
  cancelTreatmentPlan,
  completeTreatmentProcedure,
  errorDetail,
  fetchTreatmentPlans,
  type ActivePatientDto,
  type TreatmentPlanDto,
  type TreatmentProcedureDto,
} from '../lib/backendApi';
import { formatMoney } from '../lib/money';
import { ConfirmDialog, EmptyState, Icon, Modal } from './ui';
import TreatmentPlanForm from './TreatmentPlanForm';
import './TreatmentPlanning.css';

type Role = 'patient' | 'dentist';

interface TreatmentPlanningProps {
  userRole: Role;
  /** The dentist's connected patients, offered in the new plan form. */
  patients?: ActivePatientDto[];
  /** Called with every plan whenever the list changes, so the menu badge keeps up. */
  onPlansChange?: (plans: TreatmentPlanDto[]) => void;
}

const STATUS_CONFIG = {
  proposed: { variant: 'info', label: 'Proposed' },
  accepted: { variant: 'success', label: 'Accepted' },
  in_progress: { variant: 'warning', label: 'In progress' },
  completed: { variant: 'success', label: 'Completed' },
  cancelled: { variant: 'danger', label: 'Cancelled' },
} as const;

const PRIORITY_CONFIG = {
  urgent: { variant: 'danger', label: 'Urgent' },
  high: { variant: 'warning', label: 'High' },
  medium: { variant: 'default', label: 'Medium' },
  low: { variant: 'success', label: 'Low' },
} as const;

type Tone = 'default' | 'info' | 'success' | 'warning' | 'danger';

// Tones render as the shared status badges.
const TONE_CLASS: Record<Tone, string> = {
  default: 'uploaded',
  info: 'status--info',
  success: 'status--success',
  warning: 'status--warning',
  danger: 'status--error',
};

const ToneBadge = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={`status-badge ${TONE_CLASS[tone]}`}>{children}</span>
);

const completionOf = (plan: TreatmentPlanDto): number => {
  const done = plan.procedures.filter(p => p.completed_at).length;
  return Math.round((done / plan.procedures.length) * 100);
};

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Names and titles are typed by people, so they must not run as markup in the print window. */
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ESCAPES[c]);

const printPlan = (plan: TreatmentPlanDto) => {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;

  printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Treatment plan - ${escapeHtml(plan.patient_name)}</title>
          <style>
            * { box-sizing: border-box; }
            body { font-family: system-ui, sans-serif; padding: 40px; color: #1f2937; }
            h1 { color: #1d7480; border-bottom: 2px solid #1d7480; padding-bottom: 12px; }
            h2 { color: #374151; margin-top: 32px; }
            table { width: 100%; border-collapse: collapse; margin: 20px 0; }
            th, td { border: 1px solid #e5e7eb; padding: 12px; text-align: left; }
            th { background: #f9fafb; font-weight: 600; }
            .header { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 32px; }
            .summary { background: #eef8f8; border: 1px solid #b9e1e3; padding: 20px; border-radius: 8px; }
            .total { font-size: 24px; font-weight: bold; color: #1d7480; }
            .badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; }
            .badge--urgent { background: #fee2e2; color: #dc2626; }
            .badge--high { background: #fed7aa; color: #c2410c; }
            .badge--medium { background: #fef3c7; color: #d97706; }
            .badge--low { background: #d1fae5; color: #047857; }
            @media print { body { padding: 20px; } }
          </style>
        </head>
        <body>
          <h1>${escapeHtml(plan.title)}</h1>
          <div class="header">
            <div>
              <p><strong>Patient:</strong> ${escapeHtml(plan.patient_name)}</p>
              <p><strong>Dentist:</strong> Dr. ${escapeHtml(plan.dentist_name)}</p>
            </div>
            <div>
              <p><strong>Created:</strong> ${formatDate(plan.created_at)}</p>
              <p><strong>Status:</strong> ${STATUS_CONFIG[plan.status].label}</p>
            </div>
          </div>

          <h2>Procedures</h2>
          <table>
            <thead>
              <tr><th>Code</th><th>Tooth</th><th>Description</th><th>Priority</th><th>Progress</th><th>Cost</th></tr>
            </thead>
            <tbody>
              ${plan.procedures.map(p => `
                <tr>
                  <td>${escapeHtml(p.code)}</td>
                  <td>${p.tooth ?? ''}</td>
                  <td>${escapeHtml(p.description)}</td>
                  <td><span class="badge badge--${p.priority}">${PRIORITY_CONFIG[p.priority].label}</span></td>
                  <td>${p.completed_at ? `Done ${formatDate(p.completed_at)}` : 'Not done yet'}</td>
                  <td>${formatMoney(p.estimated_cost)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="summary">
            <h2 style="margin-top: 0">Cost</h2>
            <p>Total: ${formatMoney(plan.total_cost)}</p>
            <p>Insurance: -${formatMoney(plan.insurance_coverage)}</p>
            <p class="total">Patient pays: ${formatMoney(plan.patient_cost)}</p>
          </div>
        </body>
      </html>
    `);

  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => printWindow.print(), 250);
};

const ProgressRing = memo(({ 
  percentage, 
  size = 60, 
  strokeWidth = 6 
}: { 
  percentage: number; 
  size?: number; 
  strokeWidth?: number;
}) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (percentage / 100) * circumference;

  return (
    <svg className="progress-ring" width={size} height={size}>
      <circle
        className="progress-ring__background"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
      />
      <circle
        className="progress-ring__progress"
        cx={size / 2}
        cy={size / 2}
        r={radius}
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x={size / 2}
        y={size / 2}
        className="progress-ring__text"
        textAnchor="middle"
        dominantBaseline="central"
      >
        {percentage}%
      </text>
    </svg>
  );
});

ProgressRing.displayName = 'ProgressRing';

const PlanCard = memo(({ plan, userRole, onView }: { plan: TreatmentPlanDto; userRole: Role; onView: () => void }) => {
  const statusConfig = STATUS_CONFIG[plan.status];
  const otherPerson = userRole === 'dentist' ? plan.patient_name : `Dr. ${plan.dentist_name}`;

  return (
    <div
      className="plan-card"
      onClick={onView}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onView(); } }}
      role="button"
      tabIndex={0}
      aria-label={`Open ${plan.title}, ${otherPerson}`}
    >
      <div className="plan-card__header">
        <div className="plan-card__info">
          <h3 className="plan-card__title">{plan.title}</h3>
          <p className="plan-card__patient">{otherPerson}</p>
        </div>
        <ToneBadge tone={statusConfig.variant}>{statusConfig.label}</ToneBadge>
      </div>

      <div className="plan-card__body">
        <div className="plan-card__progress">
          <ProgressRing percentage={completionOf(plan)} size={56} />
        </div>
        <div className="plan-card__details">
          <div className="plan-card__stat">
            <Icon name="file-text" size={16} />
            <span>{plan.procedures.length} {plan.procedures.length === 1 ? 'procedure' : 'procedures'}</span>
          </div>
          <div className="plan-card__stat">
            <Icon name="dollar-sign" size={16} />
            <span>{formatMoney(plan.patient_cost)}</span>
          </div>
          <div className="plan-card__stat">
            <Icon name="calendar" size={16} />
            <span>{formatDate(plan.created_at)}</span>
          </div>
        </div>
      </div>
    </div>
  );
});

PlanCard.displayName = 'PlanCard';

const CostSummary = memo(({ plan, userRole }: { plan: TreatmentPlanDto; userRole: Role }) => (
  <div className="cost-summary">
    <h4 className="cost-summary__title">Cost breakdown</h4>
    <div className="cost-summary__grid">
      <div className="cost-summary__item">
        <span className="cost-summary__label">Total cost</span>
        <span className="cost-summary__value">{formatMoney(plan.total_cost)}</span>
      </div>
      <div className="cost-summary__item cost-summary__item--success">
        <span className="cost-summary__label">Insurance</span>
        <span className="cost-summary__value">-{formatMoney(plan.insurance_coverage)}</span>
      </div>
      <div className="cost-summary__divider" />
      <div className="cost-summary__item cost-summary__item--primary">
        <span className="cost-summary__label">{userRole === 'patient' ? 'You pay' : 'Patient pays'}</span>
        <span className="cost-summary__value cost-summary__value--large">{formatMoney(plan.patient_cost)}</span>
      </div>
    </div>
  </div>
));

CostSummary.displayName = 'CostSummary';

const ProcedureRow = memo(({ procedure, canComplete, busy, onComplete }: {
  procedure: TreatmentProcedureDto;
  canComplete: boolean;
  busy: boolean;
  onComplete: () => void;
}) => {
  const priorityConfig = PRIORITY_CONFIG[procedure.priority];

  return (
    <tr className="procedure-row">
      <td>
        <div className="procedure-row__code">
          <span>{procedure.description}</span>
          {procedure.code && <span className="procedure-row__code-badge">{procedure.code}</span>}
        </div>
      </td>
      <td>{procedure.tooth ?? '—'}</td>
      <td><ToneBadge tone={priorityConfig.variant}>{priorityConfig.label}</ToneBadge></td>
      <td className="procedure-row__cost">{formatMoney(procedure.estimated_cost)}</td>
      <td className="procedure-row__actions">
        {procedure.completed_at ? (
          <span className="procedure-row__completed-date">
            <Icon name="check-circle" size={14} />
            Done {formatDate(procedure.completed_at)}
          </span>
        ) : canComplete ? (
          <button className="btn btn--sm btn--success" onClick={onComplete} disabled={busy}>
            <Icon name="check-circle" size={14} />
            Mark done
          </button>
        ) : (
          <span className="ws-row__meta">Not done yet</span>
        )}
      </td>
    </tr>
  );
});

ProcedureRow.displayName = 'ProcedureRow';

const TreatmentPlanning = ({ userRole, patients = [], onPlansChange }: TreatmentPlanningProps) => {
  const [plans, setPlans] = useState<TreatmentPlanDto[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [confirming, setConfirming] = useState<'accept' | 'cancel' | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const selectedPlan = plans?.find(p => p.id === selectedPlanId) ?? null;

  const loadPlans = useCallback(() => {
    fetchTreatmentPlans()
      .then((items) => { setPlans(items); setLoadFailed(false); })
      .catch(() => setLoadFailed(true));
  }, []);

  useEffect(() => { loadPlans(); }, [loadPlans]);

  useEffect(() => {
    if (plans) onPlansChange?.(plans);
  }, [plans, onPlansChange]);

  const openPlan = (planId: number | null) => {
    setSelectedPlanId(planId);
    setFeedback(null);
  };

  const runAction = async (action: () => Promise<TreatmentPlanDto>, done: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await action();
      setPlans(prev => (prev ?? []).map(p => (p.id === updated.id ? updated : p)));
      setFeedback({ type: 'ok', message: done });
    } catch (error) {
      setFeedback({ type: 'error', message: errorDetail(error, 'That did not go through. Try again.') });
      // The other person may have changed the plan meanwhile, so show where it stands now.
      loadPlans();
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const handleCreated = (plan: TreatmentPlanDto) => {
    setPlans(prev => [plan, ...(prev ?? [])]);
    setShowForm(false);
    setFeedback({ type: 'ok', message: `"${plan.title}" was sent to ${plan.patient_name}. Work can start once they accept it.` });
  };

  const alert = feedback && (
    <p className={`ws-alert${feedback.type === 'ok' ? ' ws-alert--ok' : ''}`} role={feedback.type === 'ok' ? 'status' : 'alert'}>
      {feedback.message}
    </p>
  );

  const renderList = () => {
    if (loadFailed && !plans) {
      return (
        <EmptyState
          icon="alert-triangle"
          title="Plans could not be loaded"
          description="Check your connection, then try again."
          action={<button className="btn btn--outline" onClick={loadPlans}>Try again</button>}
        />
      );
    }
    if (!plans) return <p className="ws-row__meta" role="status">Loading plans…</p>;
    if (plans.length === 0) {
      return (
        <EmptyState
          icon="file-text"
          title="No treatment plans"
          description={
            userRole === 'patient'
              ? 'When your dentist proposes a plan, it appears here for you to accept.'
              : patients.length === 0
                ? 'You need a connected patient before you can plan treatment.'
                : 'Start one with New plan. Your patient sees it as soon as you send it.'
          }
        />
      );
    }
    return plans.map(plan => (
      <PlanCard key={plan.id} plan={plan} userRole={userRole} onView={() => openPlan(plan.id)} />
    ));
  };

  return (
    <div className="treatment-planning">
      {!selectedPlan && (
        <>
          <header className="ws-head">
            <div className="ws-head__text">
              <p className="ws-kicker">Care</p>
              <h1 className="ws-title">Treatment plans</h1>
              <p className="ws-lede">
                {userRole === 'patient'
                  ? 'Your plans, what each step costs and how far along you are.'
                  : 'Plans for your patients, their progress and costs.'}
              </p>
            </div>
            {userRole === 'dentist' && (
              <button className="btn btn--primary" onClick={() => { setFeedback(null); setShowForm(true); }} disabled={patients.length === 0}>
                <Icon name="plus" size={18} />
                New plan
              </button>
            )}
          </header>

          {alert}

          <div className="plan-grid">{renderList()}</div>
        </>
      )}

      {selectedPlan && (
        <>
          <header className="treatment-planning__header">
            <button className="btn btn--ghost btn--sm" onClick={() => openPlan(null)}>
              <Icon name="chevron-left" size={16} />
              Plans
            </button>
            <div className="treatment-planning__actions">
              <button className="btn btn--outline" onClick={() => setShowExportModal(true)}>
                <Icon name="printer" size={18} />
                Export
              </button>
              {userRole === 'dentist' && selectedPlan.status !== 'completed' && selectedPlan.status !== 'cancelled' && (
                <button className="btn btn--danger-outline" onClick={() => setConfirming('cancel')}>
                  <Icon name="x-circle" size={18} />
                  Cancel plan
                </button>
              )}
              {userRole === 'patient' && selectedPlan.status === 'proposed' && (
                <button className="btn btn--primary" onClick={() => setConfirming('accept')}>
                  <Icon name="check-circle" size={18} />
                  Accept plan
                </button>
              )}
            </div>
          </header>

          {alert}

          <div className="plan-detail">
            <div className="plan-detail__header">
              <div className="plan-detail__info">
                <h1 className="plan-detail__title">{selectedPlan.title}</h1>
                <p className="plan-detail__meta">
                  {userRole === 'dentist' ? `For ${selectedPlan.patient_name}` : `From Dr. ${selectedPlan.dentist_name}`} • {formatDate(selectedPlan.created_at)}
                </p>
              </div>
              <div className="plan-detail__status">
                <ToneBadge tone={STATUS_CONFIG[selectedPlan.status].variant}>
                  {STATUS_CONFIG[selectedPlan.status].label}
                </ToneBadge>
                <ProgressRing percentage={completionOf(selectedPlan)} />
              </div>
            </div>

            <div className="plan-detail__content">
              <div className="plan-detail__main">
                <h3 className="plan-detail__section">Procedures</h3>
                <div className="procedures-table-wrapper">
                  <table className="procedures-table">
                    <thead>
                      <tr>
                        <th scope="col">Procedure</th>
                        <th scope="col">Tooth</th>
                        <th scope="col">Priority</th>
                        <th scope="col">Cost</th>
                        <th scope="col">Progress</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPlan.procedures.map(procedure => (
                        <ProcedureRow
                          key={procedure.id}
                          procedure={procedure}
                          canComplete={userRole === 'dentist' && (selectedPlan.status === 'accepted' || selectedPlan.status === 'in_progress')}
                          busy={busy}
                          onComplete={() => void runAction(
                            () => completeTreatmentProcedure(selectedPlan.id, procedure.id),
                            `${procedure.description} is marked as done.`,
                          )}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <aside className="plan-detail__sidebar">
                <CostSummary plan={selectedPlan} userRole={userRole} />

                {selectedPlan.accepted_at ? (
                  <div className="consent-badge">
                    <Icon name="check-circle" size={18} />
                    <div>
                      <span className="consent-badge__label">{userRole === 'patient' ? 'You accepted this plan' : 'Accepted by the patient'}</span>
                      <span className="consent-badge__date">{formatDate(selectedPlan.accepted_at)}</span>
                    </div>
                  </div>
                ) : userRole === 'dentist' && selectedPlan.status === 'proposed' && (
                  <p className="ws-row__meta">Waiting for {selectedPlan.patient_name} to accept. You can mark procedures done after that.</p>
                )}
              </aside>
            </div>
          </div>

          <Modal isOpen={showExportModal} onClose={() => setShowExportModal(false)} title="Export treatment plan" size="sm">
            <div className="export-options">
              <p>Choose an export format:</p>
              <button className="export-option" onClick={() => { printPlan(selectedPlan); setShowExportModal(false); }}>
                <Icon name="printer" size={24} />
                <div>
                  <span className="export-option__title">Print / PDF</span>
                  <span className="export-option__desc">Open in print dialog for PDF or printing</span>
                </div>
              </button>
            </div>
          </Modal>

          {confirming === 'accept' && (
            <ConfirmDialog
              title="Accept this plan?"
              tone="primary"
              confirmLabel="Accept plan"
              cancelLabel="Not yet"
              busy={busy}
              onConfirm={() => void runAction(() => acceptTreatmentPlan(selectedPlan.id), 'You accepted the plan. Your dentist can start the work.')}
              onCancel={() => setConfirming(null)}
            >
              <p>You agree to the work in “{selectedPlan.title}”. Your share is {formatMoney(selectedPlan.patient_cost)}.</p>
              <p>Message your dentist first if anything is unclear.</p>
            </ConfirmDialog>
          )}

          {confirming === 'cancel' && (
            <ConfirmDialog
              title="Cancel this plan?"
              confirmLabel="Cancel plan"
              cancelLabel="Keep plan"
              busy={busy}
              onConfirm={() => void runAction(() => cancelTreatmentPlan(selectedPlan.id), 'The plan is cancelled.')}
              onCancel={() => setConfirming(null)}
            >
              <p>{selectedPlan.patient_name} will see it as cancelled, and no more procedures can be marked done.</p>
              <p>This cannot be undone, but you can send a new plan.</p>
            </ConfirmDialog>
          )}
        </>
      )}

      {showForm && (
        <TreatmentPlanForm patients={patients} onClose={() => setShowForm(false)} onCreated={handleCreated} />
      )}
    </div>
  );
};

export default memo(TreatmentPlanning);
