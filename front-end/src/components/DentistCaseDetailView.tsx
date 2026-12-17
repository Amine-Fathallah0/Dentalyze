import { useState, type ReactNode } from 'react';
import AuthenticatedScanImage from './AuthenticatedScanImage';
import AuthenticatedScanOverlay from './AuthenticatedScanOverlay';
import { Icon } from './ui';
import { getBackendJobStatusClass, getBackendJobStatusLabel } from '../lib/jobUtils';
import { formatDate } from '../data/database';
import type { AIJobDto } from '../lib/backendApi';
import './DentistCaseDetailView.css';

interface DentistCaseDetailViewProps {
  job: AIJobDto;
  reviewNotes: string;
  onNotesChange: (v: string) => void;
  onBack: () => void;
  onGenerateDraft: (job: AIJobDto) => Promise<void>;
  onReview: (decision: 'reviewed' | 'finalized') => Promise<void>;
  loading: boolean;
}

function formatReportText(text: string): ReactNode {
  const lines = text.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let bulletBuffer: string[] = [];
  let keyCounter = 0;

  const flushBullets = () => {
    if (bulletBuffer.length === 0) return;
    nodes.push(
      <ul key={`ul-${keyCounter++}`} className="cdv-report-bullets">
        {bulletBuffer.map((b, i) => (
          <li key={i} className="cdv-report-bullet">{b}</li>
        ))}
      </ul>
    );
    bulletBuffer = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      flushBullets();
      continue;
    }

    if (/^\d[a-z]?\.\s+/i.test(trimmed)) {
      flushBullets();
      nodes.push(
        <h5 key={`h-${keyCounter++}`} className="cdv-report-header">
          {trimmed}
        </h5>
      );
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
      bulletBuffer.push(trimmed.replace(/^[-•]\s+/, ''));
      continue;
    }

    flushBullets();
    nodes.push(
      <p key={`p-${keyCounter++}`} className="cdv-report-para">
        {trimmed}
      </p>
    );
  }

  flushBullets();
  return <>{nodes}</>;
}

const DentistCaseDetailView = ({
  job,
  reviewNotes,
  onNotesChange,
  onBack,
  onGenerateDraft,
  onReview,
  loading,
}: DentistCaseDetailViewProps) => {
  const [notesOpen, setNotesOpen] = useState(false);

  const baseImageUrl = job.scan_file_url;
  const overlayUrl = job.mask_image_url;
  const annotatedFallbackUrl = job.annotated_image_url || null;
  const canGenerateDraft = ['queued', 'segmentation_pending', 'report_requested', 'failed'].includes(job.status);
  const canReview = job.status === 'draft_ready' || job.status === 'dentist_reviewed';
  const canFinalize = job.status === 'draft_ready' || job.status === 'dentist_reviewed';

  const legendEntries =
    job.mask_label_map && Object.keys(job.mask_label_map).length > 0
      ? [...new Set(Object.values(job.mask_label_map as Record<string, string>))].map(
          (label, idx) => {
            const c = idx + 1;
            return { label, color: `rgb(${(c * 59) % 255},${(c * 97) % 255},${(c * 149) % 255})` };
          }
        )
      : [];

  return (
    <div className="cdv-root">
      <header className="cdv-topbar">
        <button className="btn btn--ghost btn--sm cdv-back" onClick={onBack}>
          <Icon name="chevron-left" size={16} />
          Patients
        </button>
        <div className="cdv-meta">
          <p className="ws-kicker">Case review</p>
          <h1 className="ws-title">Scan #{job.ct_scan_id}</h1>
          <p className="cdv-meta__sub">
            {job.patient_name || 'Unknown patient'} · uploaded {formatDate(job.created_at)}
          </p>
        </div>
        <span className={`status-badge ${getBackendJobStatusClass(job.status)}`}>
          {getBackendJobStatusLabel(job.status)}
        </span>
      </header>

      <div className="cdv-layout">
        {/* The lightbox: always dark, so the radiograph is the brightest
            thing on the screen in either theme. */}
        <section className="cdv-viewer" aria-label="Radiograph">
          <div className="cdv-canvas-wrap">
            {baseImageUrl ? (
              overlayUrl ? (
                <AuthenticatedScanOverlay
                  baseSrc={baseImageUrl}
                  maskSrc={overlayUrl}
                  alt={`Radiograph, scan ${job.ct_scan_id}`}
                  labelMap={job.mask_label_map}
                  style={{ width: '100%', display: 'block' }}
                />
              ) : (
                <AuthenticatedScanImage
                  src={annotatedFallbackUrl || baseImageUrl}
                  alt={`Radiograph, scan ${job.ct_scan_id}`}
                  style={{ width: '100%', display: 'block' }}
                />
              )
            ) : (
              <div className="cdv-no-scan">
                <Icon name="activity" size={28} />
                <p>The radiograph appears here once it has been processed.</p>
              </div>
            )}
          </div>
          {legendEntries.length > 0 && (
            <ul className="cdv-legend" aria-label="Segmentation legend">
              {legendEntries.map(({ label, color }) => (
                <li key={label} className="cdv-legend-chip">
                  <span className="cdv-legend-swatch" style={{ background: color }} />
                  {label}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cdv-panel" aria-labelledby="cdv-report-title">
          <div className="cdv-report-head">
            <h2 className="cdv-section__label" id="cdv-report-title">AI draft report</h2>
            <button
              className="btn btn--outline btn--sm"
              onClick={() => setNotesOpen(o => !o)}
              aria-expanded={notesOpen}
              aria-controls="cdv-notes"
            >
              <Icon name="edit" size={14} />
              Notes
            </button>
          </div>

          {job.draft_report ? (
            <div className={`cdv-report${notesOpen ? ' cdv-report--collapsed' : ''}`}>
              {formatReportText(job.draft_report)}
            </div>
          ) : (
            <p className="cdv-report-empty">
              {canGenerateDraft
                ? 'No report yet. Generate a draft to start the review.'
                : 'No report is available for this scan.'}
            </p>
          )}

          <div className={`cdv-notes-drawer${notesOpen ? ' is-open' : ''}`}>
            <div>
              <label className="visually-hidden" htmlFor="cdv-notes">Your notes</label>
              <textarea
                id="cdv-notes"
                className="cdv-notes"
                value={reviewNotes}
                onChange={(e) => onNotesChange(e.target.value)}
                placeholder="Add your notes before the report goes to the patient"
              />
            </div>
          </div>

          {(canGenerateDraft || canReview || canFinalize) && (
            <div className="cdv-actions">
              {canGenerateDraft && (
                <button className="btn btn--primary" onClick={() => void onGenerateDraft(job)} disabled={loading}>
                  <Icon name="activity" size={16} />
                  {job.status === 'failed' ? 'Try the draft again' : 'Generate draft'}
                </button>
              )}
              {canReview && (
                <button className="btn btn--outline" onClick={() => void onReview('reviewed')} disabled={loading}>
                  <Icon name="check-circle" size={16} />
                  Mark reviewed
                </button>
              )}
              {canFinalize && (
                <button className="btn btn--primary" onClick={() => void onReview('finalized')} disabled={loading}>
                  <Icon name="send" size={16} />
                  Finalize and send
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default DentistCaseDetailView;
