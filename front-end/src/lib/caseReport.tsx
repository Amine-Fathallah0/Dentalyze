import type { ReactNode } from 'react';
import type { AIJobDto } from './backendApi';

/** Turns the AI report's plain text into headings, bullets and paragraphs. */
export function formatReportText(text: string): ReactNode {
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

/** One colour per segmentation label, matching the overlay's palette. */
export function scanLegend(job: AIJobDto): { label: string; color: string }[] {
  if (!job.mask_label_map || Object.keys(job.mask_label_map).length === 0) return [];
  return [...new Set(Object.values(job.mask_label_map as Record<string, string>))].map((label, idx) => {
    const c = idx + 1;
    return { label, color: `rgb(${(c * 59) % 255},${(c * 97) % 255},${(c * 149) % 255})` };
  });
}
