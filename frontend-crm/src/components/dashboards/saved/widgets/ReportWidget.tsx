'use client';

import { useState, type ReactNode } from 'react';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { Box } from '@mui/material';
import { chartDrawn } from '@/components/reports/reportChart';
import { ReportExportMenu, widgetDefinition } from '@/components/reports/ReportExportMenu';
import { ROUTES } from '@/config/constants';
import { useWidgetRun } from '@/hooks/queries/useDashboards';
import { ApiClientError } from '@/services/apiClient';
import type { DashboardFilters, ReportWidgetSource, WidgetDto, WidgetFilters, WidgetReport, WidgetRunDto } from '@/types/dashboard.types';
import { reportModuleLabel, type ReportChart, type SummaryReportResult } from '@/types/report.types';
import { useDisplayFormats } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { HOVER, stillSx } from '../../kit/dash';
import { daysText } from '../../kit/numbers';
import { EmptyNote, FailNote, Ghost } from '../../kit/States';
import { failureText } from '../../screens/ScreenGate';
import { widgetName } from '../widgetFace';
import { NumberForm } from './NumberForm';
import { RecordTable } from './RecordTable';
import { totalOf, type ReportAsk } from './reportForm';
import { plottedOf } from './reportPoints';
import { keepsDates } from './recordsTable';
import { ReportRecords } from './ReportRecords';
import { ROWS } from './room';
import { RowsForm } from './RowsForm';
import { SplitForm } from './SplitForm';
import { SummaryTable } from './SummaryTable';
import { TimeForm, timeOf } from './TimeForm';
import { useWidgetDefinition } from './useReportRecords';
import { GhostRows, NoteChip, QuietCard, WidgetFrame, type WidgetFrameProps } from './WidgetFrame';

export interface ReportWidgetProps {
    widget: WidgetDto & { source: ReportWidgetSource; report: WidgetReport };
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
}

export const reportPage = ({ kind, reportId }: ReportWidgetSource) => (kind === 'standard' ? ROUTES.REPORT_STANDARD(reportId) : ROUTES.REPORT_DETAIL(reportId));

/** A report on a dashboard, narrowed to the page's people and period: as a figure, a chart or a list. */
export function ReportWidget({ widget, filters }: ReportWidgetProps) {
    useDisplayFormats();
    const today = useBusinessToday();
    const { source, view, report, followsPeriod, periodField } = widget;
    const [asked, setAsked] = useState<{ ask: ReportAsk; n: number } | null>(null);
    const { data, error, isPlaceholderData, refetch } = useWidgetRun(filters && { source, view, ...filters, followsPeriod, periodField });
    const title = widgetName(widget);
    const href = reportPage(source);

    // Deleted, or taken back from the viewer's role, since the dashboard was opened.
    if (error instanceof ApiClientError && error.status === 404) return <GoneCard title={title} />;

    const frame: Omit<WidgetFrameProps, 'children' | 'figure' | 'flush'> = {
        title,
        href,
        tip: [data ? whatOf(data) : reportModuleLabel(report.module), data ? daysOf(data.filters, today) : '', title === report.name ? '' : `Report: ${report.name}`].filter(Boolean).join('\n'),
        notes: data && filters && <Notes widget={widget} filters={filters} reached={data.filters} />,
        aside: (
            // Quiet until the card is looked at; on a touch screen there is no such moment.
            <Box sx={{ mr: '-6px', opacity: 0.55, transition: `opacity ${HOVER}`, 'section:hover &, section:focus-within &': { opacity: 1 }, '@media (hover: none)': { opacity: 1 }, '[inert] &': { visibility: 'hidden' }, ...stillSx }}>
                <ReportExportMenu module={report.module} name={title} definition={widgetDefinition(source)} variant="icon" />
            </Box>
        ),
        stale: isPlaceholderData,
    };
    const onOpen = (ask: ReportAsk) => setAsked((before) => ({ ask, n: (before?.n ?? 0) + 1 }));
    return (
        <>
            {data ? (
                <ReportForm widget={widget} data={data} frame={frame} href={href} today={today} onOpen={onOpen} />
            ) : (
                <WidgetFrame {...frame}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read this report.')}</FailNote> : <FormGhost widget={widget} />}</WidgetFrame>
            )}
            {asked && data && filters && (
                <ReportRecords key={asked.n} title={title} href={href} ask={asked.ask} today={today} source={source} module={report.module} filters={filters} reached={data.filters} onClose={() => setAsked(null)} />
            )}
        </>
    );
}

export const GoneCard = ({ title }: { title: string }) => (
    <QuietCard title={title} Icon={LinkOffIcon}>
        This report was deleted or isn’t shared with you any more
    </QuietCard>
);

interface FormProps extends Pick<ReportWidgetProps, 'widget'> {
    data: WidgetRunDto;
    frame: Omit<WidgetFrameProps, 'children' | 'figure' | 'flush'>;
    href: string;
    today: string;
    onOpen: (ask: ReportAsk) => void;
}

/** The form that shows best what the report holds, whatever chart it was given on the Reports page. */
function ReportForm({ widget: { view, size, report }, data: { result, filters: reached, previous }, frame, href, today, onOpen }: FormProps) {
    const { module } = report;
    const period = reached.period;
    const total = totalOf(result);
    /** What the figure counts. */
    const label = total.plotted.label === 'Records' ? reportModuleLabel(module) : total.plotted.label;
    if (view === 'number') {
        const history = result.kind === 'summary' && result.groups.length === 1 && overTime(result) ? timeOf({ result, period, today }).columns.map(({ value }) => value) : null;
        return <NumberForm frame={frame} total={total} label={label} before={previous && { total: totalOf(previous.result), days: previous }} history={history} today={today} onOpen={onOpen} />;
    }
    if (result.kind === 'table') return <RecordTable frame={frame} result={result} module={module} href={href} today={today} />;
    const drawn = chartDrawn(report.chart ?? 'bar', { groups: result.groups.length, fn: result.measures[0]?.fn ?? null });
    if (!result.groups.length || (view === 'chart' && drawn === 'number')) return <NumberForm frame={frame} total={total} label={label} today={today} onOpen={onOpen} />;
    if (result.total.count === 0) {
        return (
            <WidgetFrame {...frame}>
                <EmptyNote Icon={SearchOffIcon} title="Nothing found" />
            </WidgetFrame>
        );
    }
    const form = { frame, result, today, onOpen, href, limit: ROWS[size] };
    if (view === 'list') return <SummaryTable {...form} limit={10} />;
    if (drawn === 'stacked') return <SplitForm {...form} period={period} />;
    if (overTime(result)) return <TimeForm {...form} period={period} line={drawn === 'line' || drawn === 'area'} label={label} />;
    return <RowsForm {...form} as={drawn === 'pie' || drawn === 'donut' ? 'parts' : drawn === 'funnel' ? 'steps' : 'ranks'} />;
}

const overTime = ({ groups: [first] }: Pick<SummaryReportResult, 'groups'>) => Boolean(first?.bucket) && first.bucket !== 'due';

/** `Sum of Grand Total by Sales Stage`, `Opportunities`: what the card's figures are. */
function whatOf({ result, view }: WidgetRunDto): string {
    if (result.kind === 'table') return 'Records';
    const { label } = plottedOf(result);
    return view === 'number' || !result.groups.length ? label : `${label} by ${result.groups.map((group) => group.label).join(' and ')}`;
}

/** `1–22 Dec by Date Created`. A record can't be made on a day to come, so those days are left out there. */
function daysOf({ period }: WidgetFilters, today: string): string {
    if (!period) return '';
    const { from, to, field, label } = period;
    return `${daysText({ from, to: field === 'createdAt' && from <= today && today < to ? today : to }, today)} by ${label}`;
}

/** Says that a pick of the page didn't reach this report, and why. Nothing when both did. */
function Notes({ widget: { source, followsPeriod }, filters, reached }: { widget: ReportWidgetProps['widget']; filters: DashboardFilters; reached: WidgetFilters }): ReactNode {
    const datesLeft = filters.period.preset !== 'all' && !reached.period;
    const everyone = filters.people.kind !== 'everyone' && !reached.people;
    // A report that was told not to follow the page can still have dates of its own.
    const { definition, failed } = useWidgetDefinition(source, datesLeft && !followsPeriod);
    const own = followsPeriod || (definition ? keepsDates(definition) : failed);
    return (
        <>
            {datesLeft && (own || definition !== undefined) && <NoteChip label={own ? 'Own dates' : 'All dates'} tip={followsPeriod ? 'The report keeps its own dates, not the page’s' : 'This widget doesn’t follow the page’s period'} />}
            {everyone && <NoteChip label="Everyone" tip="These records aren’t assigned to anyone" />}
        </>
    );
}

const CHARTS_OVER_TIME: ReadonlySet<ReportChart> = new Set(['line', 'area', 'column']);

/** As tall as what is coming, as far as that can be known. */
function FormGhost({ widget: { view, size, report } }: Pick<ReportWidgetProps, 'widget'>) {
    if (view === 'number' || report.chart === 'number') {
        return (
            <>
                <Ghost sx={{ width: 110, height: 30, mt: '3px', mb: '10px' }} />
                <Ghost sx={{ width: 150, height: 12 }} />
            </>
        );
    }
    if (view === 'list') return <GhostRows rows={10} height={40} />;
    if (report.chart && CHARTS_OVER_TIME.has(report.chart)) return <Ghost sx={{ flex: 1, minHeight: { xs: 232, md: 262 } }} />;
    return <GhostRows rows={ROWS[size]} />;
}
