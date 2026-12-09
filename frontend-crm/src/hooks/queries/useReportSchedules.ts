import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reportScheduleService, type ScheduleRunQuery } from '@/services/reportSchedule.service';
import type { ReportScheduleDto, ReportScheduleInput } from '@/types/reportSchedule.types';

/** Reports › Scheduled (RPT-04, Jira CRM-343). */
const SCHEDULES_KEY = ['report-schedules'] as const;

export function useReportSchedules() {
    return useQuery({
        queryKey: [...SCHEDULES_KEY, 'list'],
        queryFn: () => reportScheduleService.list(),
        staleTime: 15_000,
    });
}

export function useScheduleOptions(enabled = true) {
    return useQuery({
        queryKey: [...SCHEDULES_KEY, 'options'],
        queryFn: () => reportScheduleService.options(),
        enabled,
        staleTime: 60_000,
    });
}

export function useScheduleRuns(q: Omit<ScheduleRunQuery, 'cursor'>) {
    return useInfiniteQuery({
        queryKey: [...SCHEDULES_KEY, 'runs', q],
        queryFn: ({ pageParam }) => reportScheduleService.runs({ ...q, cursor: pageParam }),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => last.nextCursor ?? undefined,
        staleTime: 10_000,
    });
}

/** Schedule writes: the list (and the run log, which follows a deleted schedule) refresh after each. */
export function useReportScheduleMutations() {
    const queryClient = useQueryClient();
    const refresh = () => queryClient.invalidateQueries({ queryKey: [...SCHEDULES_KEY, 'list'] });
    return {
        create: useMutation({
            mutationFn: (input: ReportScheduleInput) => reportScheduleService.create(input),
            onSuccess: refresh,
        }),
        update: useMutation({
            mutationFn: ({ schedule, input }: { schedule: ReportScheduleDto; input: ReportScheduleInput }) => reportScheduleService.update(schedule.id, input, schedule.updatedAt),
            onSuccess: refresh,
        }),
        setActive: useMutation({
            mutationFn: ({ schedule, isActive }: { schedule: ReportScheduleDto; isActive: boolean }) => reportScheduleService.setActive(schedule.id, isActive, schedule.updatedAt),
            onSuccess: refresh,
        }),
        remove: useMutation({
            mutationFn: (id: string) => reportScheduleService.remove(id),
            onSuccess: refresh,
        }),
        test: useMutation({ mutationFn: reportScheduleService.test }),
    };
}
