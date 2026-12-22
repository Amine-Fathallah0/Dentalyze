import type { AIJobDto } from './backendApi';
import type { Appointment } from '../data/database';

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

type Visit = Pick<Appointment, 'date' | 'time' | 'duration'>;
const startsAt = (visit: Visit) => new Date(`${visit.date}T${visit.time}`).getTime();

/** The visits that are not over yet, earliest first, and the next one to start.
    A visit under way is still in the list, but it is not the next one. */
export const visitsLeft = <T extends Visit>(visits: T[], now: Date): { left: T[]; next: T | undefined } => {
  const left = visits
    .filter((visit) => startsAt(visit) + visit.duration * 60_000 > now.getTime())
    .sort((a, b) => startsAt(a) - startsAt(b));
  return { left, next: left.find((visit) => startsAt(visit) > now.getTime()) };
};
