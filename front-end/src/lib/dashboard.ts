import type { AIJobDto } from './backendApi';

/** How the last load of a piece of data went. */
export type LoadState = 'loading' | 'ready' | 'failed';

const createdAt = (job: AIJobDto) => Date.parse(job.created_at);

/** The open cases: those waiting for the dentist, longest wait first, and the
    scans still being processed, newest first. Finished cases are left out. */
export const splitOpenCases = (jobs: AIJobDto[]): { toReview: AIJobDto[]; inProgress: AIJobDto[] } => ({
  toReview: jobs
    .filter((job) => job.status === 'draft_ready' || job.status === 'failed')
    .sort((a, b) => createdAt(a) - createdAt(b)),
  inProgress: jobs
    .filter((job) => job.status === 'queued' || job.status === 'segmentation_pending' || job.status === 'report_requested')
    .sort((a, b) => createdAt(b) - createdAt(a)),
});
