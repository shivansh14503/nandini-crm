import { useInfiniteQuery } from '@tanstack/react-query';
import { RECORDS_KEY } from '@/hooks/queries/dashboardKeys';
import { useDashboardPeople } from '@/hooks/queries/useDashboards';
import { useReport, useReportCatalog, useStandardReport } from '@/hooks/queries/useReports';
import { useAuth } from '@/context/AuthContext';
import { reportService } from '@/services/report.service';
import type { DefinitionSource, PeopleChoice, WidgetFilters } from '@/types/dashboard.types';
import type { ReportDefinition, ReportDrillMark, ReportModule, TableDefinition } from '@/types/report.types';
import { pageTests, ranDefinition, recordsTable } from './recordsTable';

const PAGE = 25;

/** What a dashlet runs: the definition of its report, which is read, or its own. */
function useWidgetDefinition(source: DefinitionSource): { definition: ReportDefinition | null | undefined; failed: boolean; retry: () => void } {
    const saved = useReport(source.kind === 'saved' ? source.reportId : null);
    const standard = useStandardReport(source.kind === 'standard' ? source.reportId : null);
    if (source.kind === 'own') return { definition: source.definition, failed: false, retry: () => undefined };
    const read = source.kind === 'saved' ? saved : standard;
    return { definition: read.data?.definition, failed: read.isError, retry: () => void read.refetch() };
}

export interface ReportListInput {
    source: DefinitionSource;
    module: ReportModule;
    /** Whose records the dashlet shows. */
    people: PeopleChoice;
    /** How the people and the period reached the dashlet. */
    reached: WidgetFilters;
}

/**
 * The table that lists a dashlet's records. `undefined` while what it is put together from is being read, null when it can't
 * be: a report's own page still shows them all.
 */
export function useRecordsTable({ source, module, people, reached }: ReportListInput): { table: TableDefinition | null | undefined; failed: boolean; retry: () => void } {
    const viewer = useAuth().user?.username;
    const team = useDashboardPeople();
    const report = useWidgetDefinition(source);
    const catalog = useReportCatalog(module);
    const failed = report.failed || team.isError || catalog.isError;
    const retry = () => {
        report.retry();
        void team.refetch();
        void catalog.refetch();
    };
    if (report.definition === null) return { table: null, failed: false, retry };
    if (!report.definition || !team.data || !catalog.data || !viewer) return { table: undefined, failed, retry };
    return { table: recordsTable(ranDefinition(report.definition, reached), catalog.data, pageTests(reached, people, viewer, team.data), reached.period?.field ?? null), failed: false, retry };
}

/** The records of a dashlet behind some marks, page after page. They are read again along with the rest of the dashboard. */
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
