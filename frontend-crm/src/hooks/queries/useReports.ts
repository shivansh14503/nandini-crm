import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { reportService } from '@/services/report.service';
import type { ReportDefinition, ReportDrillMark, ReportDto, ReportModule, ReportUpdateInput } from '@/types/report.types';

/** The Reports page (RPT-02, Jira CRM-314). */

const REPORTS_KEY = ['reports'] as const;
const reportKey = (id: string) => [...REPORTS_KEY, id] as const;

/** Saved reports the user may open: their own and those shared with their role. */
export function useReports() {
    return useQuery({ queryKey: REPORTS_KEY, queryFn: () => reportService.list(), staleTime: 30_000 });
}

export function useReport(id: string | null) {
    return useQuery({ queryKey: reportKey(id ?? ''), queryFn: () => reportService.get(id!), enabled: Boolean(id), staleTime: 30_000 });
}

/** Standard reports (RPT-03) on modules the user can view. */
export function useStandardReports() {
    return useQuery({ queryKey: ['reports-standard'], queryFn: () => reportService.standard(), staleTime: 5 * 60_000 });
}

export function useStandardReport(id: string | null) {
    return useQuery({ queryKey: ['reports-standard', id], queryFn: () => reportService.standardOne(id!), enabled: Boolean(id), staleTime: 5 * 60_000 });
}

/**
 * What a module's reports can show (columns, groupings, totals): its own fields, then those of the related modules at
 * the end of `paths`. While another path's fields load, the fields already there stay.
 */
export function useReportCatalog(module: ReportModule, paths: readonly string[] = []) {
    return useQuery({ queryKey: ['report-catalog', module, paths], queryFn: () => reportService.catalog(module, paths), staleTime: 60_000, placeholderData: keepPreviousData });
}

/** Every module's links to other modules the user can view: the builder's module tree. */
export function useReportLinks() {
    return useQuery({ queryKey: ['report-links'], queryFn: () => reportService.links(), staleTime: 5 * 60_000 });
}

/** Roles a report can be shared with. */
export function useReportShareRoles(enabled: boolean) {
    return useQuery({ queryKey: ['report-share-roles'], queryFn: () => reportService.shareRoles(), enabled, staleTime: 5 * 60_000 });
}

/**
 * Runs a definition (a page of a table report, or a whole summary); null definition = nothing to run yet. `drill`
 * narrows a table report to the records behind those marks of a chart (RPT-07).
 */
export function useReportRun(module: ReportModule, definition: ReportDefinition | null, page: number, limit: number, drill?: ReportDrillMark[]) {
    return useQuery({
        queryKey: ['report-run', module, definition, definition?.kind === 'table' ? page : 1, limit, drill ?? null],
        queryFn: ({ signal }) => reportService.run({ module, definition: definition!, page, limit, ...(drill?.length ? { drill } : {}) }, signal),
        enabled: Boolean(definition),
        placeholderData: keepPreviousData,
        staleTime: 15_000,
        retry: false,
    });
}

export function useReportMutations() {
    const queryClient = useQueryClient();
    const refresh = (saved?: ReportDto) => {
        if (saved) queryClient.setQueryData(reportKey(saved.id), saved);
        return queryClient.invalidateQueries({ queryKey: REPORTS_KEY, exact: true });
    };
    return {
        create: useMutation({ mutationFn: reportService.create, onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ id, ...input }: ReportUpdateInput & { id: string }) => reportService.update(id, input), onSuccess: refresh }),
        remove: useMutation({
            mutationFn: (id: string) => reportService.remove(id),
            onSuccess: (_data, id) => {
                queryClient.removeQueries({ queryKey: reportKey(id) });
                return refresh();
            },
        }),
    };
}
