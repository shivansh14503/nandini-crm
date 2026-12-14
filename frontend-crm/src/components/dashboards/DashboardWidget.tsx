'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import { errorMessage, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ReportExportMenu, widgetDefinition } from '@/components/reports/ReportExportMenu';
import { SummaryChart, SummaryTableView, TableResultView } from '@/components/reports/ReportResults';
import { chartDrawn, chartShape } from '@/components/reports/reportChart';
import { formatMeasure, hintSx } from '@/components/reports/reportUi';
import { ROUTES } from '@/config/constants';
import { useWidgetRun } from '@/hooks/queries/useDashboards';
import { getModuleColor } from '@/theme/moduleColors';
import type { WidgetDto, WidgetSize } from '@/types/dashboard.types';
import { reportModuleColorKey, reportModuleLabel, type ReportResult } from '@/types/report.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';

/**
 * One dashboard widget (RPT-01): runs its report as the viewer and shows it as a number, a chart (the report's own
 * chart type, RPT-07) or a list. A chart of a report with nothing to chart (a table report without "Chart by", or a
 * summary without a grouping) falls back to its list or number.
 */

/** Grid columns (of 12) a widget spans: one column on phones, two on tablets, its own width on a laptop. */
export const WIDGET_COLUMNS: Record<WidgetSize, { xs: string; sm: string; md: string }> = {
    small: { xs: 'span 12', sm: 'span 6', md: 'span 4' },
    medium: { xs: 'span 12', sm: 'span 12', md: 'span 6' },
    large: { xs: 'span 12', sm: 'span 12', md: 'span 12' },
};

export const widgetHref = (source: WidgetDto['source']) => (source.kind === 'standard' ? ROUTES.REPORT_STANDARD(source.reportId) : ROUTES.REPORT_DETAIL(source.reportId));

export const widgetTitle = (widget: WidgetDto) => widget.title || widget.report?.name || 'Report not available';

function NumberView({ result }: { result: ReportResult }) {
    useDisplayFormats();
    const measure = result.kind === 'summary' ? result.measures[0] : undefined;
    const value =
        result.kind === 'table' ? fmtCount(result.total) : measure ? formatMeasure(result.total.values[0] ?? null, measure) : fmtCount(result.total.count);
    const caption = measure ? measure.label : (result.kind === 'table' ? result.total : result.total.count) === 1 ? 'record' : 'records';
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.25, minHeight: 96, minWidth: 0 }}>
            <Typography sx={{ fontSize: { xs: '1.9rem', sm: '2.2rem' }, fontWeight: 700, lineHeight: 1.1, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {value}
            </Typography>
            <Typography sx={hintSx}>{caption}</Typography>
        </Box>
    );
}

function WidgetBody({ widget, result }: { widget: WidgetDto; result: ReportResult }) {
    if (widget.view === 'number') return <NumberView result={result} />;
    if (result.kind === 'table') {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                <TableResultView result={result} module={widget.report!.module} />
                {result.total > result.rows.length && (
                    <Typography sx={hintSx}>
                        The first {fmtCount(result.rows.length)} of {fmtCount(result.total)} records.{' '}
                        <Box component={Link} href={widgetHref(widget.source)} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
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
        return <SummaryChart result={result} chart={chart} caption={false} />;
    }
    return (
        <Box sx={{ maxHeight: 360, overflowY: 'auto', minWidth: 0 }}>
            <SummaryTableView result={result} />
        </Box>
    );
}

export function DashboardWidget({ widget }: { widget: WidgetDto }) {
    const available = Boolean(widget.report);
    const run = useWidgetRun(widget.source, widget.view, available);
    const color = widget.report ? getModuleColor(reportModuleColorKey(widget.report.module)) : null;
    return (
        <Box component="section" aria-label={widgetTitle(widget)} sx={{ ...surfaceSx, gridColumn: WIDGET_COLUMNS[widget.size], display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: { xs: 1.5, sm: 2 }, pt: 1.5, pb: 1, minWidth: 0 }}>
                {color && <Box aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: color.main }} />}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {widgetTitle(widget)}
                    </Typography>
                    {widget.report && <Typography sx={{ ...hintSx, fontSize: '0.72rem' }}>{reportModuleLabel(widget.report.module)}</Typography>}
                </Box>
                {widget.report && <ReportExportMenu variant="icon" module={widget.report.module} name={widget.report.name} definition={widgetDefinition(widget.source)} />}
                {available && (
                    <Tooltip title="Open the report">
                        <IconButton
                            component={Link}
                            href={widgetHref(widget.source)}
                            size="small"
                            aria-label={`Open the report ${widgetTitle(widget)}`}
                            sx={{ width: 32, height: 32, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                        >
                            <OpenInNewRoundedIcon sx={{ fontSize: 17 }} />
                        </IconButton>
                    </Tooltip>
                )}
            </Box>
            <Box sx={{ px: { xs: 1.5, sm: 2 }, pb: 2, flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                {!available && <Typography sx={hintSx}>This report was deleted or isn&apos;t shared with you.</Typography>}
                {available && run.isLoading && (
                    <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                        <CircularProgress size={22} aria-label="Loading" />
                    </Box>
                )}
                {run.isError && <Alert severity="error">{errorMessage(run.error, 'Could not run this report.')}</Alert>}
                {run.data && <WidgetBody widget={widget} result={run.data.result} />}
            </Box>
        </Box>
    );
}
