import { z } from 'zod';
import { JOB_STATES } from './jobs.rules.js';

/** `GET /queues/:queue/jobs?state=&page=`: the list (failed by default) and a 1-based page. */
export const jobListQuerySchema = z.object({
    state: z.enum(JOB_STATES, { error: 'Pick a job list.' }).default('failed'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type JobListQuery = z.infer<typeof jobListQuerySchema>;

/** `:queue` and `:id` of a job route (BullMQ ids are short strings: numbers or a scheduler's key). */
export const jobParamsSchema = z.object({
    queue: z.string().min(1).max(40),
    id: z.string().min(1).max(200),
});

export const queueParamsSchema = z.object({ queue: z.string().min(1).max(40) });
