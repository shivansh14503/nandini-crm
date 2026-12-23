'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { SummaryReportResult } from '@/types/report.types';
import { useDisplayFormats } from '@/utils/formats';
import { dash, ellipsis, HOVER, plainButton, tint } from '../../kit/dash';
import { MoreRows, useRowLimit } from './MoreRows';
import { askFor, ReportFigure, type ReportAsk, type ReportFormProps } from './reportForm';
import { exactText, marksOf, pointsOf, splitOf, wholeOf, type Plotted } from './reportPoints';
import { MOST_SERIES } from './seriesColors';
import { scrollSx, stepInRow, tableSx } from './tableSx';
import { WidgetFrame } from './WidgetFrame';

interface Cell {
    value: number | null;
    plotted: Plotted;
    /** What it lists; null = nothing to list. */
    ask: ReportAsk | null;
}
interface Column {
    key: string;
    label: string;
    total: { value: number | null; plotted: Plotted };
}

const RECORDS: Plotted = { label: 'Records', money: false, whole: true, adds: true };

/**
 * The figures of a summary: a row per group of its first grouping and a line for all of them. A second grouping stands
 * across behind each group's own figure, its smaller values together as Other; where a report has several totals, those
 * stand across instead.
 */
function tableOf(result: SummaryReportResult): { columns: Column[]; rows: { key: string; label: string; count: number; cells: Cell[] }[] } {
    const { groups, measures, total } = result;
    const markOf = (key: string, label: string) => ({ mark: marksOf(groups, [key])[0], label });
    const plotted = measures.map(({ label, money, fn }): Plotted => ({ label, money, whole: false, adds: fn === 'sum' }));
    if (groups.length > 1 && measures.length < 2) {
        const { points, series } = splitOf(result, MOST_SERIES);
        const of = plotted[0] ?? RECORDS;
        // Averages of parts can't be put together into the one of Other, nor of a column.
        if (of.adds) {
            return {
                columns: [{ key: 'total', label: of.label, total: { value: wholeOf(result), plotted: of } }, ...series.map(({ key, label, total: value }) => ({ key, label, total: { value, plotted: of } }))],
                rows: points.map(({ key, label, value, count, parts }) => ({
                    key,
                    label,
                    count,
                    cells: [
                        { value, plotted: of, ask: askFor([markOf(key, label)], value, of) },
                        ...series.map((one, i): Cell => ({ value: parts[i], plotted: of, ask: one.other || !parts[i] ? null : askFor([markOf(key, label), { mark: marksOf([groups[1]], [one.key])[0], label: one.label }], parts[i], of) })),
                    ],
                })),
            };
        }
    }
    const rows = groups.length > 1 ? result.subtotals : result.rows;
    return {
        columns: [{ key: 'count', label: 'Records', total: { value: total.count, plotted: RECORDS } }, ...measures.map(({ key, label }, i) => ({ key, label, total: { value: total.values[i] ?? null, plotted: plotted[i] } }))],
        rows: pointsOf(result).map(({ key, label, count }, at) => ({
            key,
            label,
            count,
            cells: [{ value: count, plotted: RECORDS }, ...plotted.map((of, i) => ({ value: rows[at].values[i] ?? null, plotted: of }))].map((cell) => ({ ...cell, ask: askFor([markOf(key, label)], cell.value, cell.plotted) })),
        })),
    };
}

/** A grouped report as a small table. A row lists its group's records, a figure only the ones it counts. */
export function SummaryTable({ frame, result, limit, href, onOpen }: ReportFormProps & { limit: number; href: string }) {
    useDisplayFormats();
    const { columns, rows } = tableOf(result);
    const [shown, more] = useRowLimit(rows, limit);
    const [group] = result.groups;
    return (
        <WidgetFrame {...frame} flush>
            <Box sx={scrollSx}>
                <Box component="table" aria-label={frame.title} sx={tableSx}>
                    <thead>
                        <tr>
                            <th scope="col" className="lead">
                                {group?.label}
                            </th>
                            {columns.map(({ key, label }) => (
                                <Box component="th" key={key} scope="col" className="number" sx={{ ...ellipsis, maxWidth: 104 }} data-tip={label.length > 12 ? label : undefined}>
                                    {label}
                                </Box>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {shown.map(({ key, label, cells }) => (
                            <tr key={key} onKeyDown={stepInRow}>
                                <Box component="th" scope="row" className="lead" sx={{ ...ellipsis, maxWidth: { xs: 150, md: 220 } }}>
                                    <Press ask={cells[0].ask} say={label} onOpen={onOpen} first>
                                        <Box component="span" sx={{ ...ellipsis, ...(key ? {} : { color: dash.muted }) }}>
                                            {label}
                                        </Box>
                                    </Press>
                                </Box>
                                {cells.map(({ value, plotted, ask }, i) => (
                                    <td key={columns[i].key} className="number">
                                        <Press ask={ask} say={`${label}, ${columns[i].label}: ${value === null ? 'none' : exactText(value, plotted)}`} tip={value && !plotted.whole ? exactText(value, plotted) : undefined} onOpen={onOpen}>
                                            <ReportFigure value={value} plotted={plotted} sx={value ? { fontWeight: i === 0 ? 600 : 400 } : { color: dash.muted }} />
                                        </Press>
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr>
                            <th scope="row" className="lead">
                                Total
                            </th>
                            {columns.map(({ key, total }) => (
                                <td key={key} className="number" data-tip={total.value !== null && !total.plotted.whole ? exactText(total.value, total.plotted) : undefined}>
                                    <ReportFigure value={total.value} plotted={total.plotted} />
                                </td>
                            ))}
                        </tr>
                    </tfoot>
                </Box>
            </Box>
            <Box sx={{ px: { xs: '16px', md: '20px' } }}>
                <MoreRows {...more} href={href} />
            </Box>
        </WidgetFrame>
    );
}

/** What a figure of the table opens. The first of a row takes the Tab key; the arrow keys go on from there. */
const Press = ({ ask, say, tip, first = false, onOpen, children }: { ask: ReportAsk | null; say: string; tip?: string; first?: boolean; onOpen: (ask: ReportAsk) => void; children: ReactNode }) =>
    ask ? (
        <Box
            component="button"
            type="button"
            tabIndex={first ? 0 : -1}
            aria-label={say}
            data-tip={tip}
            onClick={() => onOpen(ask)}
            sx={{ ...plainButton, display: 'inline-flex', alignItems: 'center', maxWidth: '100%', minWidth: 0, minHeight: 28, mx: '-6px', px: '6px', borderRadius: '7px', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 11) } }}
        >
            {children}
        </Box>
    ) : (
        children
    );
