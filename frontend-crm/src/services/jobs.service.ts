import type { ApiResponse } from '../types/api.types';
import type { JobPage, JobQueue, JobQueueKey, JobsOverview, JobState } from '../types/jobs.types';
import { apiClient } from './apiClient';

const BASE = '/api/admin/jobs';
const enc = encodeURIComponent;

/** Admin › Jobs Monitor (SYS-02): backend modules/jobs/jobs.routes.ts. */
export const jobsService = {
    async overview(): Promise<JobsOverview> {
        return (await apiClient.get<ApiResponse<JobsOverview>>(`${BASE}/overview`)).data;
    },
    async jobs(queue: JobQueueKey, state: JobState, page: number): Promise<JobPage> {
        return (await apiClient.get<ApiResponse<JobPage>>(`${BASE}/queues/${enc(queue)}/jobs`, { params: { state, page } })).data;
    },
    async retry(queue: JobQueueKey, id: string): Promise<void> {
        await apiClient.post(`${BASE}/queues/${enc(queue)}/jobs/${enc(id)}/retry`);
    },
    async remove(queue: JobQueueKey, id: string): Promise<void> {
        await apiClient.delete(`${BASE}/queues/${enc(queue)}/jobs/${enc(id)}`);
    },
    async setPaused(queue: JobQueueKey, paused: boolean): Promise<JobQueue> {
        return (await apiClient.post<ApiResponse<JobQueue>>(`${BASE}/queues/${enc(queue)}/${paused ? 'pause' : 'resume'}`)).data;
    },
};
