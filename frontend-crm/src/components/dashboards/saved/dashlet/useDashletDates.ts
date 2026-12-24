import { usePeriodFields } from '@/hooks/queries/useDashboards';
import { useReport, useStandardReport } from '@/hooks/queries/useReports';
import { runsDefinition, type WidgetDto } from '@/types/dashboard.types';
import type { ReportDefinition } from '@/types/report.types';
import { keepsDates } from '../widgets/recordsTable';
import { nowDateOf } from './time';

/**
 * The dates of its records a dashlet can go by, and the definition it runs, which says whether it keeps dates of its own. They
 * are read once they are wanted (`read`); `given`: what it runs is known already.
 */
export function useDashletDates(widget: Pick<WidgetDto, 'source' | 'report' | 'periodField'>, read: boolean, given: ReportDefinition | null = null) {
    const { source, report } = widget;
    const runs = runsDefinition(source);
    const dates = usePeriodFields((read && (runs ? report?.module : nowDateOf(widget)?.module)) || null);
    const saved = useReport(read && !given && source.kind === 'saved' ? source.reportId : null);
    const standard = useStandardReport(read && !given && source.kind === 'standard' ? source.reportId : null);
    const definition = source.kind === 'own' ? source.definition : (given ?? (source.kind === 'saved' ? saved : standard).data?.definition ?? null);
    return {
        dates: dates.data,
        definition,
        keeps: Boolean(definition && dates.data && keepsDates(definition, dates.data)),
        /** Whether it keeps dates of its own isn't known yet. */
        loading: runs && (dates.isLoading || saved.isLoading || standard.isLoading),
    };
}
