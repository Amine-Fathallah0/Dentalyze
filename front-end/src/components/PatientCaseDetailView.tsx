import AuthenticatedScanImage from './AuthenticatedScanImage';
import AuthenticatedScanOverlay from './AuthenticatedScanOverlay';
import { Icon } from './ui';
import { getBackendJobStatusLabel, getBackendJobStatusClass } from '../lib/jobUtils';
import { formatDate } from '../data/database';
import type { AIJobDto } from '../lib/backendApi';
import { formatReportText, scanLegend } from '../lib/caseReport';
import './DentistCaseDetailView.css';

interface PatientCaseDetailViewProps {
  job: AIJobDto;
  onBack: () => void;
}

/** The patient's read-only reading room: the radiograph on the lightbox,
    the dentist's notes first, then the AI draft they were based on. */
const PatientCaseDetailView = ({ job, onBack }: PatientCaseDetailViewProps) => {
  const baseImageUrl = job.scan_file_url;
  const overlayUrl = job.mask_image_url;
  const annotatedFallbackUrl = job.annotated_image_url || null;
  const isFinalized = job.status === 'finalized';
  const isReviewed = job.status === 'dentist_reviewed' || job.status === 'finalized';
  const legendEntries = scanLegend(job);

  return (
    <div className="cdv-root">
      <header className="cdv-topbar">
        <button className="btn btn--ghost btn--sm cdv-back" onClick={onBack}>
          <Icon name="chevron-left" size={16} />
          Results
        </button>
        <div className="cdv-meta">
          <p className="ws-kicker">Your report</p>
          <h1 className="ws-title">Scan #{job.ct_scan_id}</h1>
          <p className="cdv-meta__sub">
            Sent {formatDate(job.created_at)}
            {job.dentist_name && <> · Dr. {job.dentist_name}</>}
          </p>
        </div>
        <span className={`status-badge ${getBackendJobStatusClass(job.status)}`}>
          {getBackendJobStatusLabel(job.status)}
        </span>
      </header>

      <div className="cdv-layout">
        <section className="cdv-viewer" aria-label="Your radiograph">
          <div className="cdv-canvas-wrap">
            {baseImageUrl ? (
              overlayUrl ? (
                <AuthenticatedScanOverlay
                  baseSrc={baseImageUrl}
                  maskSrc={overlayUrl}
                  alt={`Your radiograph, scan ${job.ct_scan_id}`}
                  labelMap={job.mask_label_map}
                  style={{ width: '100%', display: 'block' }}
                />
              ) : (
                <AuthenticatedScanImage
                  src={annotatedFallbackUrl || baseImageUrl}
                  alt={`Your radiograph, scan ${job.ct_scan_id}`}
                  style={{ width: '100%', display: 'block' }}
                />
              )
            ) : (
              <div className="cdv-no-scan">
                <Icon name="activity" size={28} />
                <p>Your radiograph appears here once it has been processed.</p>
              </div>
            )}
          </div>
          {legendEntries.length > 0 && (
            <ul className="cdv-legend" aria-label="What the colours mean">
              {legendEntries.map(({ label, color }) => (
                <li key={label} className="cdv-legend-chip">
                  <span className="cdv-legend-swatch" style={{ background: color }} />
                  {label}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cdv-panel" aria-label="Report">
          {!isReviewed && (
            <p className="ws-alert ws-alert--info" role="status">
              Your dentist has not checked this scan yet. Their notes appear here once they have.
            </p>
          )}

          <h2 className="cdv-section__label">From your dentist</h2>
          {job.dentist_notes ? (
            <div className="res-note">
              <p className="res-note__text">{job.dentist_notes}</p>
            </div>
          ) : (
            <p className="cdv-report-empty">
              {isReviewed ? 'Your dentist did not add notes to this scan.' : 'No notes yet.'}
            </p>
          )}

          <h2 className="cdv-section__label pcdv-ai-label">AI draft report</h2>
          {job.draft_report ? (
            <div className="cdv-report">{formatReportText(job.draft_report)}</div>
          ) : (
            <p className="cdv-report-empty">The AI draft is not ready yet.</p>
          )}

          {isFinalized && (
            <p className="ws-alert ws-alert--ok pcdv-final">
              <Icon name="check-circle" size={16} /> Finalized on {job.completed_at ? formatDate(job.completed_at) : '—'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

export default PatientCaseDetailView;
