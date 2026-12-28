import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { notifyCrmUpdate } from '@/services/crmSync';
import { employee360Service, type HandOverItem } from '@/services/employee360.service';
import type { DaysAway, Employee360Dto, HandedModule, WorkRow } from '@/types/employee360.types';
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

/**
 * What falls due while somebody is away, and who has it meanwhile. `username` null: the user's own; `days` null: their days
 * out of office, or today. The rows stay on screen until those of other days are read.
 */
export const useWhileAway = (username: string | null, days: DaysAway | null) =>
    useQuery({ queryKey: [...EMPLOYEE_360_KEY, 'away', username, days], queryFn: () => employee360Service.whileAway(username, days), placeholderData: keepPreviousData, ...FRESH });

/** Records have other owners now: their lists are read again, in every tab, and the pages before the button is free. */
async function ownersChanged(queryClient: QueryClient, modules: readonly HandedModule[]): Promise<void> {
    // The open deal of a renewal goes with it.
    const touched = new Set<HandedModule>([...modules, ...(modules.includes('contracts') ? (['opportunities'] as const) : [])]);
    touched.forEach((name) => notifyCrmUpdate(`/api/${name}`));
    await queryClient.invalidateQueries({ queryKey: EMPLOYEE_360_KEY }, { cancelRefetch: false });
}

/** Hands work over while its owner is away. */
export function useHandOver(username: string | null) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ days, items }: { days: DaysAway; items: readonly HandOverItem[] }) => employee360Service.handOver(username, days, items),
        onSettled: (_result, _error, { items }) => ownersChanged(queryClient, items.map(({ module }) => module)),
    });
}

/** Gives it back before they are. */
export function useUndoHandOver(username: string | null) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (handed: readonly { handOver: number; module: HandedModule }[]) => employee360Service.undoHandOver(username, handed.map(({ handOver }) => handOver)),
        onSettled: (_result, _error, handed) => ownersChanged(queryClient, handed.map(({ module }) => module)),
    });
}
