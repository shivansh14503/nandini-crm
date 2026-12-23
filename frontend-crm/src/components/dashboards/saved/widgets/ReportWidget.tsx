'use client';

import { useState } from 'react';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import { chartDrawn } from '@/components/reports/reportChart';
import { ROUTES } from '@/config/constants';
import { useWidgetRun } from '@/hooks/queries/useDashboards';
import { ApiClientError } from '@/services/apiClient';
import type { DashboardFilters, DefinitionSource, WidgetDto, WidgetFilters, WidgetReport, WidgetRunDto, WidgetRunInput } from '@/types/dashboard.types';
import { reportModuleLabel, type ReportChart, type SummaryReportResult } from '@/types/report.types';
import { useDisplayFormats } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { Card, NoteChip, QuietCard, type CardProps } from '../../kit/Card';
import { failureText } from '../../kit/failureText';
import { daysText } from '../../kit/numbers';
import { EmptyNote, FailNote, Ghost, GhostRows } from '../../kit/States';
import { runOf } from '../dashlet/asks';
import { widgetName } from '../widgetFace';
import { NumberForm } from './NumberForm';
import { RecordTable } from './RecordTable';
import { totalOf, type ReportAsk } from './reportForm';
import { plottedOf } from './reportPoints';
import { ReportRecords } from './ReportRecords';
import { ROWS } from './room';
import { RowsForm } from './RowsForm';
import { SplitForm } from './SplitForm';
import { SummaryTable } from './SummaryTable';
import { TimeForm, timeOf } from './TimeForm';

type DefinitionWidget = WidgetDto & { source: DefinitionSource; report: WidgetReport };

export interface ReportWidgetProps {
    widget: DefinitionWidget;
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    page: DashboardFilters | null;
}

/** The page of the report it shows; records by a definition of the dashlet's own have none. */
const pageOf = (source: DefinitionSource): string | undefined => (source.kind === 'standard' ? ROUTES.REPORT_STANDARD(source.reportId) : source.kind === 'saved' ? ROUTES.REPORT_DETAIL(source.reportId) : undefined);

/** Rows of a list until somebody says how many. */
const LIST_ROWS = 10;

/** Records by a report's definition, or by one of the dashlet's own, narrowed to its people and period or the page's: as a figure, a chart or a list. */
export function ReportWidget({ widget, page }: ReportWidgetProps) {
    useDisplayFormats();
    const today = useBusinessToday();
    const { source, report } = widget;
    const asked = runOf(widget, page);
    const [opened, setOpened] = useState<{ ask: ReportAsk; n: number } | null>(null);
    const { data, error, isPlaceholderData, refetch } = useWidgetRun(asked);
    const title = widgetName(widget);
    const href = pageOf(source);

    // Deleted, or taken back from the viewer's role, since the dashboard was opened.
    if (error instanceof ApiClientError && error.status === 404) return <GoneCard title={title} own={source.kind === 'own'} />;

    const frame: Omit<CardProps, 'children' | 'figure' | 'flush'> = {
        title,
        href,
        tip: [data ? whatOf(data, report) : reportModuleLabel(report.module), data ? daysOf(data.filters, today) : '', !href || title === report.name ? '' : `Report: ${report.name}`].filter(Boolean).join('\n'),
        notes: data && asked && <Notes asked={asked} reached={data.filters} />,
        stale: isPlaceholderData,
    };
    const onOpen = (ask: ReportAsk) => setOpened((before) => ({ ask, n: (before?.n ?? 0) + 1 }));
    return (
        <>
            {data ? (
                <ReportForm widget={widget} data={data} frame={frame} href={href} today={today} onOpen={onOpen} />
            ) : (
                <Card {...frame}>{error ? <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these records.')}</FailNote> : <FormGhost widget={widget} />}</Card>
            )}
            {opened && data && asked && (
                <ReportRecords key={opened.n} title={title} href={href} ask={opened.ask} today={today} source={source} module={report.module} people={asked.people} reached={data.filters} onClose={() => setOpened(null)} />
            )}
        </>
    );
}

/** What it shows is gone; `own`: records of a module the viewer's role doesn't list. */
export const GoneCard = ({ title, own }: { title: string; own: boolean }) => (
    <QuietCard title={title} Icon={own ? LockOutlinedIcon : LinkOffIcon}>
        {own ? 'These records aren’t open to your role' : 'This report was deleted or isn’t shared with you any more'}
    </QuietCard>
);

/** The type of the chart, as the definition stands right now; null = there is nothing to plot. */
function chartOf({ source, report }: DefinitionWidget): ReportChart | null {
    if (source.kind !== 'own') return report.chart;
    const { definition } = source;
    return definition.kind === 'table' && !definition.chartBy ? null : definition.chart;
}

interface FormProps extends Pick<ReportWidgetProps, 'widget'> {
    data: WidgetRunDto;
    frame: Omit<CardProps, 'children' | 'figure' | 'flush'>;
    /** The report's page. */
    href?: string;
    today: string;
    onOpen: (ask: ReportAsk) => void;
}

/** The form that shows best what the definition holds, whatever chart it was given. */
function ReportForm({ widget, data: { result, filters: reached, previous }, frame, href, today, onOpen }: FormProps) {
    const { view, size, rows, report } = widget;
    const { module } = report;
    const period = reached.period;
    const total = totalOf(result);
    /** What the figure counts. */
    const label = total.plotted.label === 'Records' ? reportModuleLabel(module) : total.plotted.label;
    if (view === 'number') {
        const history = result.kind === 'summary' && result.groups.length === 1 && overTime(result) ? timeOf({ result, period, today }).columns.map(({ value }) => value) : null;
        return <NumberForm frame={frame} total={total} label={label} before={previous && { total: totalOf(previous.result), days: previous }} history={history} today={today} onOpen={onOpen} />;
    }
    if (result.kind === 'table') return <RecordTable frame={frame} result={result} module={module} href={href} today={today} onOpen={onOpen} />;
    const drawn = chartDrawn(chartOf(widget) ?? 'bar', { groups: result.groups.length, fn: result.measures[0]?.fn ?? null });
    if (!result.groups.length || (view === 'chart' && drawn === 'number')) return <NumberForm frame={frame} total={total} label={label} today={today} onOpen={onOpen} />;
    if (result.total.count === 0) {
        return (
            <Card {...frame}>
                <EmptyNote Icon={SearchOffIcon} title="Nothing found" />
            </Card>
        );
    }
    const form = { frame, result, today, onOpen, href, limit: ROWS[size] };
    if (view === 'list') return <SummaryTable {...form} limit={rows ?? LIST_ROWS} />;
    if (drawn === 'stacked') return <SplitForm {...form} period={period} />;
    if (overTime(result)) return <TimeForm {...form} period={period} line={drawn === 'line' || drawn === 'area'} label={label} />;
    return <RowsForm {...form} as={drawn === 'pie' || drawn === 'donut' ? 'parts' : drawn === 'funnel' ? 'steps' : 'ranks'} />;
}

const overTime = ({ groups: [first] }: Pick<SummaryReportResult, 'groups'>) => Boolean(first?.bucket) && first.bucket !== 'due';

/** `Sum of Grand Total by Sales Stage`, `Opportunities`: what the card's figures are. */
function whatOf({ result, view }: WidgetRunDto, { module }: WidgetReport): string {
    if (result.kind === 'table') return reportModuleLabel(module);
    const { label } = plottedOf(result);
    return view === 'number' || !result.groups.length ? label : `${label} by ${result.groups.map((group) => group.label).join(' and ')}`;
}

/** `1–22 Dec by Date Created`. A record can't be made on a day to come, so those days are left out there. */
function daysOf({ period }: WidgetFilters, today: string): string {
    if (!period) return '';
    const { from, to, field, label } = period;
    return `${daysText({ from, to: field === 'createdAt' && from <= today && today < to ? today : to }, today)} by ${label}`;
}

/** Says that the people or the days that are picked didn't reach these records, and why. Nothing when both did. */
const Notes = ({ asked, reached }: { asked: WidgetRunInput; reached: WidgetFilters }) => (
    <>
        {asked.followsPeriod && asked.period.preset !== 'all' && !reached.period && <NoteChip label="Own dates" tip="It keeps dates of its own, not the page’s" />}
        {asked.people.kind !== 'everyone' && !reached.people && <NoteChip label="Everyone" tip="These records aren’t assigned to anyone" />}
    </>
);

const CHARTS_OVER_TIME: ReadonlySet<ReportChart> = new Set(['line', 'area', 'column']);

/** As tall as what is coming, as far as that can be known. */
function FormGhost({ widget }: Pick<ReportWidgetProps, 'widget'>) {
    const { view, size, rows } = widget;
    const chart = chartOf(widget);
    if (view === 'number' || chart === 'number') {
        return (
            <>
                <Ghost sx={{ width: 110, height: 30, mt: '3px', mb: '10px' }} />
                <Ghost sx={{ width: 150, height: 12 }} />
            </>
        );
    }
    if (view === 'list') return <GhostRows rows={rows ?? LIST_ROWS} height={40} />;
    if (chart && CHARTS_OVER_TIME.has(chart)) return <Ghost sx={{ flex: 1, minHeight: { xs: 232, md: 262 } }} />;
    return <GhostRows rows={ROWS[size]} />;
}
