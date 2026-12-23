import { useCallback } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { usePermissions } from '@/hooks/usePermissions';
import type { WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { REPORT_MODULE_KEYS, type ReportModule } from '@/types/report.types';
import { newWidget } from '../board/reportOptions';
import { ownWhat } from './definitions';
import { startDate, startTable } from './starts';

/** What a dashlet starts with where the viewer lists it: what is planned is what most people want to see first. */
const FIRST: ReportModule = 'activities';
/** The width a list with the usual columns of its module needs. */
export const LIST_WIDTH: WidgetSize = 'wide';

/** The modules whose records a dashlet can list: those the viewer's role shows (as `useReportModules`, without the report builder that comes with it). */
export function useOwnModules(): ReportModule[] {
    const { canList } = usePermissions();
    return REPORT_MODULE_KEYS.filter((module) => canList(module));
}

/** A dashlet of the viewer's own to set up: a list of records with their usual columns, following the page. Null: their role lists none. */
export function useNewDashlet(): () => WidgetDto | null {
    const { canList } = usePermissions();
    const showsNumbers = useShowRecordNumber();
    return useCallback(() => {
        const first = canList(FIRST) ? FIRST : REPORT_MODULE_KEYS.find((module) => canList(module));
        return first ? newWidget({ ...ownWhat(first, startTable(first, showsNumbers), 'list'), size: LIST_WIDTH, periodField: startDate(first) }) : null;
    }, [canList, showsNumbers]);
}
