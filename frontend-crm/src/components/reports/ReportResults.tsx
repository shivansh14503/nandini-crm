'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Typography } from '@mui/material';
import { RecordLink } from '@/components/common/RecordLink';
import { ClampedText } from '@/components/common/ClampedText';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import {
    bucketSuffix,
    MAX_SUMMARY_ROWS,
    type ReportChart as ReportChartType,
    type ReportDrillMark,
    type ReportModule,
    type SummaryGroupColumn,
    type SummaryReportResult,
    type SummaryRow,
    type TableReportResult,
} from '@/types/report.types';
import { ReportChart, type ChartPoint, type ChartSelect } from './ReportChart';
import { chartDrawn, stackedSeries } from './reportChartRules';
import { formatMeasure, hintSx } from './reportUi';

/** The Reports page's results (RPT-02): a table report's page of records, or a summary's groups with totals. */

const headCellSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    whiteSpace: 'nowrap',
    py: 1,
} as const;

const cellSx = {
    fontSize: '0.8rem',
    color: 'var(--crm-slate-900)',
    borderBottom: '1px solid var(--mui-palette-border-light)',
    py: 0.9,
    verticalAlign: 'top',
} as const;

const numberCellSx = { ...cellSx, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;

const containerSx = { overflowX: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-paper)' } as const;

/** Long text columns clamp to a few lines with Show more; other cells stay on one line where they can. */
const LONG_TYPES: ReadonlySet<string> = new Set(['textarea']);
const NUMBER_TYPES: ReadonlySet<string> = new Set(['number', 'amount', 'percentage']);

export function TableResultView({
    result,
    module,
    onPageChange,
    onLimitChange,
}: {
    result: TableReportResult;
    module: ReportModule;
    /** Without these the table shows the rows it has and no pager (a dashboard list widget). */
    onPageChange?: (page: number) => void;
    onLimitChange?: (limit: number) => void;
}) {
    useDisplayFormats();
    const router = useRouter();
    const linkIndex = Math.max(0, result.columns.findIndex((c) => c.key === 'record.number'));
    if (result.total === 0) return <Typography sx={{ ...hintSx, py: 3, textAlign: 'center' }}>No records match this report.</Typography>;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <TableContainer sx={containerSx}>
                <Table size="small" stickyHeader aria-label="Report records">
                    <TableHead>
                        <TableRow>
                            {result.columns.map((c) => (
                                <TableCell key={c.key} sx={{ ...headCellSx, ...(NUMBER_TYPES.has(c.type) ? { textAlign: 'right' } : {}) }}>
                                    {c.label}
                                </TableCell>
                            ))}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {result.rows.map((row, index) => {
                            const href = recordHref(module, row.id);
                            // A record is listed once per related record the report shows, so its id may repeat.
                            return (
                                <TableRow key={`${row.id}:${index}`} hover>
                                    {result.columns.map((c, i) => {
                                        const text = row.cells[i] ?? '';
                                        const number = NUMBER_TYPES.has(c.type);
                                        return (
                                            <TableCell
                                                key={c.key}
                                                sx={number ? numberCellSx : { ...cellSx, minWidth: LONG_TYPES.has(c.type) ? 220 : 0, maxWidth: LONG_TYPES.has(c.type) ? 360 : 280, overflowWrap: 'anywhere' }}
                                            >
                                                {i === linkIndex && href && text ? (
                                                    <RecordLink href={href} onOpen={() => router.push(href)} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600 }}>
                                                        {text}
                                                    </RecordLink>
                                                ) : LONG_TYPES.has(c.type) && text ? (
                                                    <ClampedText>{text}</ClampedText>
                                                ) : (
                                                    text || <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)' }}>—</Box>
                                                )}
                                            </TableCell>
                                        );
                                    })}
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
            {onPageChange && onLimitChange && (
            <TablePagination
                component="div"
                count={result.total}
                page={result.page - 1}
                rowsPerPage={result.limit}
                rowsPerPageOptions={[25, 50, 100]}
                onPageChange={(_e, page) => onPageChange(page + 1)}
                onRowsPerPageChange={(e) => onLimitChange(Number(e.target.value))}
                labelRowsPerPage="Rows"
                sx={{ '& .MuiTablePagination-toolbar': { flexWrap: 'wrap', px: 0 }, fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}
            />
            )}
        </Box>
    );
}

/** The value a summary charts per first-level group: the first total, or the record count without one. */
export function summaryChartPoints(result: SummaryReportResult): ChartPoint[] {
    const measure = result.measures[0];
    const levelRows = result.groups.length > 1 ? result.subtotals : result.rows;
    return levelRows.map((row) => ({
        key: row.keys[0]?.value ?? '',
        label: row.keys[0]?.label ?? '',
        value: measure ? (row.values[0] ?? 0) : row.count,
        display: measure ? formatMeasure(row.values[0] ?? null, measure) : fmtCount(row.count),
    }));
}

/** One mark of a chart, to list its records: the marks a table run takes, and how the mark reads ("Lead Source: Web"). */
export interface ChartDrill {
    marks: ReportDrillMark[];
    title: string;
}

const drillMark = (group: SummaryGroupColumn, value: string): ReportDrillMark => ({ fieldKey: group.fieldKey, ...(group.bucket ? { bucket: group.bucket } : {}), value });

/**
 * A summary's chart with its caption: the first grouping by the first total (or the record count), in the chart type
 * when the data fits it (bars, or the one figure, when it doesn't). With `onDrill`, a mark opens its records.
 */
export function SummaryChart({ result, chart, caption = true, onDrill }: { result: SummaryReportResult; chart: ReportChartType; caption?: boolean; onDrill?: (drill: ChartDrill) => void }) {
    useDisplayFormats();
    const { groups } = result;
    const measure = result.measures[0];
    const valueLabel = measure ? measure.label : 'Records';
    const format = (v: number) => (measure ? formatMeasure(v, measure) : fmtCount(v));
    const drawn = chartDrawn(chart, { groups: groups.length, fn: measure?.fn ?? null });
    if (drawn === 'number') {
        const value = measure ? (result.total.values[0] ?? null) : result.total.count;
        const point = { key: 'total', label: valueLabel, value: value ?? 0, display: measure ? formatMeasure(value, measure) : fmtCount(result.total.count) };
        return <ReportChart chart="number" points={[point]} valueLabel={valueLabel} formatValue={format} />;
    }
    const points = summaryChartPoints(result);
    const stack =
        drawn === 'stacked'
            ? stackedSeries(
                  result.rows.map((row) => ({ first: row.keys[0].value, second: row.keys[1].value, label: row.keys[1].label, value: measure ? (row.values[0] ?? 0) : row.count })),
                  points.map((p) => p.key),
              )
            : null;
    const select: ChartSelect | undefined = onDrill
        ? (point, series) =>
              onDrill({
                  marks: [drillMark(groups[0], point.key), ...(series ? [drillMark(groups[1], series.key)] : [])],
                  title: `${groups[0].label}: ${point.label}${series ? ` · ${groups[1].label}: ${series.label}` : ''}`,
              })
        : undefined;
    return (
        <Box component="figure" sx={{ m: 0, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <Typography
                component="figcaption"
                sx={caption ? { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' } : { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}
            >
                {valueLabel} by {groups[0].label}
                {stack ? ` and ${groups[1].label}` : ''}
            </Typography>
            <ReportChart chart={drawn} points={points} valueLabel={valueLabel} formatValue={format} stack={stack} onSelect={select} />
        </Box>
    );
}

/** A summary's rows; with two groups each first-level value's rows close with its subtotal, and the Total ends it. */
export function SummaryTableView({ result }: { result: SummaryReportResult }) {
    useDisplayFormats();
    const { groups, measures } = result;
    const subtotals = new Map(result.subtotals.map((s) => [s.keys[0].value, s]));
    const totalLabelCells = Math.max(1, groups.length);

    const figures = (row: Pick<SummaryRow, 'count' | 'values'>, strong: boolean) => (
        <>
            <TableCell sx={{ ...numberCellSx, ...(strong ? { fontWeight: 700 } : {}) }}>{fmtCount(row.count)}</TableCell>
            {measures.map((m, i) => (
                <TableCell key={m.key} sx={{ ...numberCellSx, ...(strong ? { fontWeight: 700 } : {}) }}>
                    {formatMeasure(row.values[i] ?? null, m)}
                </TableCell>
            ))}
        </>
    );

    const body: React.ReactNode[] = [];
    result.rows.forEach((row, i) => {
        const prev = result.rows[i - 1];
        const next = result.rows[i + 1];
        const firstOfGroup = !prev || prev.keys[0]?.value !== row.keys[0]?.value;
        body.push(
            <TableRow key={row.keys.map((k) => k.value).join('\u0001') || 'all'} hover>
                {row.keys.map((k, level) => (
                    <TableCell key={level} sx={{ ...cellSx, overflowWrap: 'anywhere', maxWidth: 320, ...(level === 0 && groups.length > 1 && !firstOfGroup ? { color: 'transparent' } : {}) }}>
                        {/* A repeated first-level label stays in the DOM for screen readers but reads as one block. */}
                        {k.label}
                    </TableCell>
                ))}
                {figures(row, false)}
            </TableRow>
        );
        const subtotal = groups.length > 1 ? subtotals.get(row.keys[0].value) : undefined;
        if (subtotal && (!next || next.keys[0].value !== row.keys[0].value)) {
            body.push(
                <TableRow key={`sub-${row.keys[0].value}`} sx={{ backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                    <TableCell colSpan={groups.length} sx={{ ...cellSx, fontWeight: 700, overflowWrap: 'anywhere' }}>
                        {subtotal.keys[0].label} total
                    </TableCell>
                    {figures(subtotal, true)}
                </TableRow>
            );
        }
    });

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <TableContainer sx={containerSx}>
                <Table size="small" aria-label="Report summary">
                    <TableHead>
                        <TableRow>
                            {groups.length ? groups.map((g) => <TableCell key={g.fieldKey} sx={headCellSx}>{g.bucket ? `${g.label} (${bucketSuffix(g.bucket)})` : g.label}</TableCell>) : <TableCell sx={headCellSx} />}
                            <TableCell sx={{ ...headCellSx, textAlign: 'right' }}>Records</TableCell>
                            {measures.map((m) => (
                                <TableCell key={m.key} sx={{ ...headCellSx, textAlign: 'right' }}>
                                    {m.label}
                                </TableCell>
                            ))}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {groups.length > 0 && body}
                        <TableRow sx={{ backgroundColor: 'var(--mui-palette-background-hover)' }}>
                            <TableCell colSpan={totalLabelCells} sx={{ ...cellSx, fontWeight: 700, borderBottom: 0 }}>
                                Total
                            </TableCell>
                            {figures(result.total, true)}
                        </TableRow>
                    </TableBody>
                </Table>
            </TableContainer>
            {result.truncated && (
                <Typography sx={hintSx}>
                    There are more than {fmtCount(MAX_SUMMARY_ROWS)} groups, so the smallest are left out of the rows. The Total still counts every record.
                </Typography>
            )}
        </Box>
    );
}
