'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ReportExportMenu, widgetDefinition } from '@/components/reports/ReportExportMenu';
import { SummaryChart, SummaryTableView, TableResultView } from '@/components/reports/ReportResults';
import { chartDrawn, chartShape } from '@/components/reports/reportChart';
import { formatMeasure, hintSx } from '@/components/reports/reportUi';
import { ROUTES } from '@/config/constants';
import { useWidgetRun } from '@/hooks/queries/useDashboards';
import { getModuleColor, moduleKeyFrom } from '@/theme/moduleColors';
import { isReportSource, type ReportWidgetSource, type WidgetDto, type WidgetSize } from '@/types/dashboard.types';
import { reportModuleColorKey, reportModuleLabel, type ReportResult } from '@/types/report.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { BUILT_IN_RENDERERS } from './builtins/registry';
import { CountUp } from './motion/CountUp';
import { chartMotionSx, useMotion } from './motion/motion';
import { WidgetCard, widgetIconButtonSx } from './WidgetCard';

/**
 * One dashboard widget (RPT-01; widget library CRM-594). A report widget runs its report as the viewer and shows it
 * as a number, a chart (the report's own chart type, RPT-07) or a list; a chart of a report with nothing to chart (a
 * table report without "Chart by", or a summary without a grouping) falls back to its list or number. A built-in
 * widget draws itself (builtins/registry).
 */

/** Grid columns (of 12) a width takes on a laptop. */
export const SIZE_COLUMNS: Record<WidgetSize, number> = { small: 4, medium: 6, wide: 8, large: 12 };

/** The grid columns a widget spans: the whole row on phones, a third as half a row on tablets, its own width on a laptop. */
export const widgetSpan = (size: WidgetSize) => ({ xs: 'span 12', sm: size === 'small' ? 'span 6' : 'span 12', md: `span ${SIZE_COLUMNS[size]}` }) as const;

export const widgetHref = (source: ReportWidgetSource) => (source.kind === 'standard' ? ROUTES.REPORT_STANDARD(source.reportId) : ROUTES.REPORT_DETAIL(source.reportId));

export const widgetTitle = (widget: WidgetDto) =>
    widget.title || widget.report?.name || widget.builtin?.name || (isReportSource(widget.source) ? 'Report not available' : 'Widget not available');

/** The colour of the dot before a widget's title: its report's or its own module, the brand accent for a widget of none. */
export function widgetDot(widget: WidgetDto): string | null {
    if (widget.report) return getModuleColor(reportModuleColorKey(widget.report.module)).main;
    if (!widget.builtin) return null;
    const key = moduleKeyFrom(widget.builtin.module ?? undefined);
    return key ? getModuleColor(key).main : 'var(--mui-palette-primary-main)';
}

export const widgetCaption = (widget: WidgetDto) => (widget.report ? reportModuleLabel(widget.report.module) : widget.builtin?.category);

function NumberView({ result }: { result: ReportResult }) {
    useDisplayFormats();
    const measure = result.kind === 'summary' ? result.measures[0] : undefined;
    const count = result.kind === 'table' ? result.total : result.total.count;
    // A summary shows its first total (which can be empty: an average of nothing), anything else its record count.
    const value = result.kind === 'summary' && measure ? (result.total.values[0] ?? null) : count;
    const format = (v: number | null) => (measure ? formatMeasure(v, measure) : fmtCount(v ?? 0));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.25, flex: 1, minHeight: 96, minWidth: 0 }}>
            <Typography sx={{ position: 'relative', fontSize: { xs: '1.9rem', sm: '2.2rem' }, fontWeight: 700, lineHeight: 1.1, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {value === null ? format(null) : <CountUp value={value} format={format} decimals={Number.isInteger(value) ? 0 : 2} />}
            </Typography>
            <Typography sx={hintSx}>{measure ? measure.label : count === 1 ? 'record' : 'records'}</Typography>
        </Box>
    );
}

function ReportBody({ widget, source, result }: { widget: WidgetDto; source: ReportWidgetSource; result: ReportResult }) {
    const motion = useMotion();
    if (widget.view === 'number') return <NumberView result={result} />;
    if (result.kind === 'table') {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                <TableResultView result={result} module={widget.report!.module} />
                {result.total > result.rows.length && (
                    <Typography sx={hintSx}>
                        The first {fmtCount(result.rows.length)} of {fmtCount(result.total)} records.{' '}
                        <Box component={Link} href={widgetHref(source)} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                            See them all
                        </Box>
                    </Typography>
                )}
            </Box>
        );
    }
    if (widget.view === 'chart') {
        const chart = widget.report?.chart ?? 'bar';
        if (chartDrawn(chart, chartShape(result)) === 'number') return <NumberView result={result} />;
        return (
            <Box sx={{ minWidth: 0, ...chartMotionSx(motion) }}>
                <SummaryChart result={result} chart={chart} caption={false} />
            </Box>
        );
    }
    return (
        <Box sx={{ maxHeight: 360, overflowY: 'auto', minWidth: 0 }}>
            <SummaryTableView result={result} />
        </Box>
    );
}

function ReportWidget({ widget, source, index, tools }: WidgetProps & { source: ReportWidgetSource }) {
    const run = useWidgetRun(widget.report ? source : null, widget.view);
    const title = widgetTitle(widget);
    const actions = widget.report && (
        <>
            <ReportExportMenu variant="icon" module={widget.report.module} name={widget.report.name} definition={widgetDefinition(source)} />
            <Tooltip title="Open the report">
                <IconButton component={Link} href={widgetHref(source)} size="small" aria-label={`Open the report ${title}`} sx={widgetIconButtonSx}>
                    <OpenInNewRoundedIcon sx={{ fontSize: 17 }} />
                </IconButton>
            </Tooltip>
        </>
    );
    return (
        <WidgetCard title={title} caption={widgetCaption(widget)} dot={widgetDot(widget)} actions={tools ?? actions} index={index} still={Boolean(tools)}>
            {!widget.report && <Typography sx={hintSx}>This report was deleted or isn&apos;t shared with you.</Typography>}
            {widget.report && run.isLoading && (
                <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={22} aria-label="Loading" />
                </Box>
            )}
            {run.isError && !run.data && <Alert severity="error">{errorMessage(run.error, 'Could not run this report.')}</Alert>}
            {run.data && <ReportBody widget={widget} source={source} result={run.data.result} />}
        </WidgetCard>
    );
}

function BuiltInWidget({ widget, index, tools }: WidgetProps) {
    const renderer = widget.builtin ? BUILT_IN_RENDERERS[widget.builtin.key] : null;
    return (
        <WidgetCard title={widgetTitle(widget)} caption={widgetCaption(widget)} dot={widgetDot(widget)} actions={tools ?? (renderer?.Action && <renderer.Action />)} index={index} still={Boolean(tools)}>
            {renderer ? <renderer.Body /> : <Typography sx={hintSx}>This widget isn&apos;t open to your role.</Typography>}
        </WidgetCard>
    );
}

interface WidgetProps {
    widget: WidgetDto;
    /** Its place on the dashboard (cards rise in one after another). */
    index: number;
    /** While the dashboard is being changed: the customize tools, shown in place of the widget's own buttons. */
    tools?: React.ReactNode;
}

export function DashboardWidget(props: WidgetProps) {
    const { source } = props.widget;
    return isReportSource(source) ? <ReportWidget {...props} source={source} /> : <BuiltInWidget {...props} />;
}
