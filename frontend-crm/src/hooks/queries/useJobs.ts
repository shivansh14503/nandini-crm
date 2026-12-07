import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { jobsService } from '@/services/jobs.service';
import type { JobQueueKey, JobState } from '@/types/jobs.types';

/** Admin › Jobs Monitor (SYS-02). Counts move by the second, so the overview refreshes every 10 s while open. */
export const JOBS_KEY = ['admin-jobs'] as const;

export function useJobsOverview() {
    return useQuery({ queryKey: [...JOBS_KEY, 'overview'], queryFn: () => jobsService.overview(), refetchInterval: 10_000, refetchIntervalInBackground: false });
}

export function useQueueJobs(queue: JobQueueKey | null, state: JobState, page: number) {
    return useQuery({
        queryKey: [...JOBS_KEY, 'jobs', queue, state, page],
        queryFn: () => jobsService.jobs(queue ?? '', state, page),
        enabled: Boolean(queue),
        placeholderData: keepPreviousData,
        refetchInterval: 15_000,
    });
}

export function useJobMutations() {
    const queryClient = useQueryClient();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: JOBS_KEY });
    return {
        retry: useMutation({ mutationFn: ({ queue, id }: { queue: JobQueueKey; id: string }) => jobsService.retry(queue, id), onSuccess: refresh }),
        remove: useMutation({ mutationFn: ({ queue, id }: { queue: JobQueueKey; id: string }) => jobsService.remove(queue, id), onSuccess: refresh }),
        setPaused: useMutation({ mutationFn: ({ queue, paused }: { queue: JobQueueKey; paused: boolean }) => jobsService.setPaused(queue, paused), onSuccess: refresh }),
    };
}
