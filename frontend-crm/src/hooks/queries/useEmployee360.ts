import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { employee360Service } from '@/services/employee360.service';
import type { Employee360Dto, WorkRow } from '@/types/employee360.types';
import { saveBlob } from '@/utils/csvExport';

/** Employee 360. A write to any record somebody works on refreshes it (crmSyncInvalidation). */
export const EMPLOYEE_360_KEY = ['employee-360'] as const;
const pageKey = (username: string | null) => [...EMPLOYEE_360_KEY, 'page', username] as const;

/** What others did meanwhile shows when the page is opened, or looked at, again. */
const FRESH = { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } as const;

/** Somebody's page; null = the user's own. */
export const useEmployee360 = (username: string | null, enabled = true) => useQuery({ queryKey: pageKey(username), queryFn: () => employee360Service.page(username), enabled, ...FRESH });

/** Everybody whose page the user may open, or one manager's team. The list stays on screen until another team's is read. */
export const useEmployees = (team: string | null, enabled = true) => useQuery({ queryKey: [...EMPLOYEE_360_KEY, 'list', team], queryFn: () => employee360Service.list(team), enabled, placeholderData: keepPreviousData, ...FRESH });

export const useExportEmployees = () => useMutation({ mutationFn: (team: string | null) => employee360Service.listFile(team), onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName) });

/** Reminds somebody of one of their late things. */
export function useRemindEmployee(username: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (record: Pick<WorkRow, 'module' | 'id'>) => employee360Service.remind(username, record),
        onSuccess: ({ remindedAt }, { module, id }) =>
            queryClient.setQueryData<Employee360Dto>(
                pageKey(username),
                (data) => data && { ...data, work: { ...data.work, rows: data.work.rows.map((row) => (row.id === id && row.module === module ? { ...row, remindedAt } : row)) } },
            ),
    });
}
