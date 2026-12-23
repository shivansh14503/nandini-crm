import { useInfiniteQuery } from '@tanstack/react-query';
import { RECORDS_KEY } from '@/hooks/queries/dashboardKeys';
import { useDashboardPeople } from '@/hooks/queries/useDashboards';
import { useReport, useReportCatalog, useStandardReport } from '@/hooks/queries/useReports';
import { useAuth } from '@/context/AuthContext';
import { reportService } from '@/services/report.service';
import type { DashboardFilters, ReportWidgetSource, WidgetFilters } from '@/types/dashboard.types';
import type { ReportDefinition, ReportDrillMark, ReportModule, TableDefinition } from '@/types/report.types';
import { pageTests, recordsTable } from './recordsTable';

const PAGE = 25;

/** What a widget's report is made of; read only while something needs it. */
export function useWidgetDefinition(source: ReportWidgetSource, on = true): { definition: ReportDefinition | null | undefined; failed: boolean; retry: () => void } {
    const saved = useReport(on && source.kind === 'saved' ? source.reportId : null);
    const standard = useStandardReport(on && source.kind === 'standard' ? source.reportId : null);
    const read = source.kind === 'saved' ? saved : standard;
    return { definition: read.data?.definition, failed: read.isError, retry: () => void read.refetch() };
}

export interface ReportListInput {
    source: ReportWidgetSource;
    module: ReportModule;
    filters: DashboardFilters;
    /** How the page's people and period reached the widget. */
    reached: WidgetFilters;
}

/**
 * The table that lists a widget's records. `undefined` while what it is put together from is being read, null when it can't
 * be: the report's own page still shows them all.
 */
export function useRecordsTable({ source, module, filters, reached }: ReportListInput): { table: TableDefinition | null | undefined; failed: boolean; retry: () => void } {
    const viewer = useAuth().user?.username;
    const people = useDashboardPeople();
    const report = useWidgetDefinition(source);
    const catalog = useReportCatalog(module);
    const failed = report.failed || people.isError || catalog.isError;
    const retry = () => {
        report.retry();
        void people.refetch();
        void catalog.refetch();
    };
    if (report.definition === null) return { table: null, failed: false, retry };
    if (!report.definition || !people.data || !catalog.data || !viewer) return { table: undefined, failed, retry };
    const tests = pageTests(reached, filters.people, viewer, people.data);
    return { table: tests && recordsTable(report.definition, catalog.data, tests, reached.period?.field ?? null), failed: false, retry };
}

/** The records of a widget's report behind some marks, page after page. They are read again along with the rest of the dashboard. */
export function useReportRecords(module: ReportModule, table: TableDefinition | null, drill: ReportDrillMark[]) {
    return useInfiniteQuery({
        queryKey: [...RECORDS_KEY, 'report', module, table, drill],
        queryFn: async ({ pageParam, signal }) => {
            const result = await reportService.run({ module, definition: table!, page: pageParam, limit: PAGE, ...(drill.length ? { drill } : {}) }, signal);
            if (result.kind !== 'table') throw new Error('The report answered with a summary.');
            return result;
        },
        initialPageParam: 1,
        getNextPageParam: (last) => (last.page * last.limit < last.total ? last.page + 1 : undefined),
        enabled: table !== null,
        retry: 1,
        staleTime: 30_000,
    });
}
