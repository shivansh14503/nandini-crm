'use client';

import { useState } from 'react';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import { Box } from '@mui/material';
import type { WidgetFilters } from '@/types/dashboard.types';
import { useDisplayFormats } from '@/utils/formats';
import type { BarColumn } from '../../kit/BarChart';
import { Swatch } from '../../kit/Card';
import { ChartFrame } from '../../kit/ChartFrame';
import { dash, ellipsis, focusRing, HOVER, MORPH, plainButton, stillSx, tint, type } from '../../kit/dash';
import { axisTicks } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { MoreRows, useRowLimit } from './MoreRows';
import { askFor, columnsSx, Grow, Headline, ReportFigure, totalOf, Wide, type ReportFormProps } from './reportForm';
import { byValue, exactText, marksOf, splitOf, undrawable, type Plotted, type Series, type SplitPoint } from './reportPoints';
import { MOST_SERIES, useSeriesColors } from './seriesColors';
import { TimeNotes, timeOf } from './TimeForm';
import { stepInRow } from './tableSx';
import { slotName } from './timeline';
import { WidgetFrame } from './WidgetFrame';

/** A report grouped twice, drawn as groups split into the values of its second grouping. */

export interface SplitFormProps extends ReportFormProps {
    period: WidgetFilters['period'];
    /** Rows before "Show all". */
    limit: number;
    /** The report, where a very long list is read in full. */
    href: string;
}

const DIM = 0.2;

export function SplitForm(props: SplitFormProps) {
    const { frame, result } = props;
    const { points, series } = splitOf(result, MOST_SERIES);
    const colorOf = useSeriesColors(series.slice(0, MOST_SERIES).map(({ key }) => key));
    const [lit, setLit] = useState<string | null>(null);
    const problem = undrawable(points.flatMap(({ parts }) => parts));
    if (problem) {
        return (
            <WidgetFrame {...frame}>
                <EmptyNote Icon={QueryStatsIcon} title={problem} />
            </WidgetFrame>
        );
    }
    const drawn = { ...props, points, series, colorOf, lit: series.some(({ key }) => key === lit) ? lit : null, onLit: setLit };
    const { bucket } = result.groups[0];
    return bucket && bucket !== 'due' ? <SplitColumns {...drawn} /> : <SplitRows {...drawn} />;
}

interface SplitProps extends SplitFormProps {
    points: SplitPoint[];
    series: Series[];
    colorOf: (key: string) => string;
    /** The series pointed at in the legend: the others step back. */
    lit: string | null;
    onLit: (key: string | null) => void;
}

/** What the colours stand for, with what each comes to in all. A press lists its records. */
function Legend({ result, series, colorOf, onLit, onOpen }: SplitProps) {
    const { plotted } = totalOf(result);
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 4px', mx: '-6px', mb: '6px' }} onPointerLeave={() => onLit(null)}>
            {series.map(({ key, label, total, other }) => (
                <Box
                    key={key}
                    component={other ? 'span' : 'button'}
                    {...(other ? {} : { type: 'button' as const, onClick: () => onOpen(askFor([{ mark: marksOf([result.groups[1]], [key])[0], label }], total, plotted)), 'aria-label': `${label}: ${exactText(total, plotted)}` })}
                    data-tip={`${exactText(total, plotted)}\n${label}`}
                    onPointerEnter={() => onLit(key)}
                    onFocus={() => onLit(key)}
                    onBlur={() => onLit(null)}
                    sx={{
                        ...(other ? {} : { ...plainButton, '&:hover': { backgroundColor: tint(dash.accent, 7) } }),
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        minHeight: 26,
                        maxWidth: '100%',
                        px: '6px',
                        borderRadius: '7px',
                        ...type.small,
                        color: dash.ink2,
                        transition: `background-color ${HOVER}`,
                    }}
                >
                    <Swatch sx={{ backgroundColor: colorOf(key) }} />
                    <Box component="span" sx={ellipsis}>
                        {label}
                    </Box>
                    <ReportFigure value={total} plotted={plotted} sx={{ color: dash.muted }} />
                </Box>
            ))}
        </Box>
    );
}

/** One bar per group, as long as its total, in the colours of its parts. A press on the row lists the group, on a part only that. */
function SplitRows(props: SplitProps) {
    useDisplayFormats();
    const { frame, result, points, series, colorOf, lit, limit, href, onOpen } = props;
    const total = totalOf(result);
    const { plotted } = total;
    const { groups } = result;
    const rows = groups[0].bucket ? points : byValue(points);
    const [shown, more] = useRowLimit(rows, limit);
    const max = Math.max(...rows.map(({ value }) => value ?? 0));
    return (
        <WidgetFrame {...frame} figure={<Headline value={total.value} plotted={plotted} />}>
            <Legend {...props} />
            <Wide>
                <Box component="ul" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none', ...columnsSx }}>
                    {shown.map(({ key, label, value, parts }) => (
                        <Box
                            component="li"
                            key={key}
                            onKeyDown={stepInRow}
                            sx={{ position: 'relative', height: 50, px: '10px', pt: '6px', borderRadius: '10px', transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 6) } }}
                        >
                            <Box
                                component="button"
                                type="button"
                                onClick={() => onOpen(askFor([{ mark: marksOf(groups, [key])[0], label }], value, plotted))}
                                aria-label={`${label}: ${value === null ? 'no value' : exactText(value, plotted)}`}
                                sx={{
                                    ...plainButton,
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '10px',
                                    width: '100%',
                                    height: 22,
                                    ...type.body,
                                    // The whole row is the button; the parts of its bar lie above it.
                                    '&::after': { content: '""', position: 'absolute', inset: 0, borderRadius: '10px' },
                                    '&:focus-visible': { outline: 'none' },
                                    '&:focus-visible::after': { boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 70)}` },
                                }}
                            >
                                <Box component="span" sx={{ flex: 1, ...ellipsis, ...(key ? {} : { color: dash.muted }) }}>
                                    {label}
                                </Box>
                                <ReportFigure value={value} plotted={plotted} sx={{ fontWeight: 500 }} />
                            </Box>
                            <Box sx={{ display: 'flex', gap: '2px', height: 18, transition: `width ${MORPH}`, ...stillSx }} style={{ width: value ? `${Math.max(1.5, (100 * value) / max)}%` : 0 }}>
                                {parts.map((part, i) => part > 0 && <Part key={series[i].key} {...{ series: series[i], part, plotted, group: label }} color={colorOf(series[i].key)} dim={lit !== null && lit !== series[i].key} onPick={() => onOpen(askFor([{ mark: marksOf(groups, [key])[0], label }, { mark: marksOf([groups[1]], [series[i].key])[0], label: series[i].label }], part, plotted))} />)}
                            </Box>
                        </Box>
                    ))}
                </Box>
            </Wide>
            <MoreRows {...more} href={href} />
        </WidgetFrame>
    );
}

/** A part of a row's bar: taller to hit than it is drawn. Other stands for several values, which can't be listed at once. */
function Part({ series: { label, other }, part, plotted, group, color, dim, onPick }: { series: Series; part: number; plotted: Plotted; group: string; color: string; dim: boolean; onPick: () => void }) {
    const said = exactText(part, plotted);
    return (
        <Box
            component={other ? 'span' : 'button'}
            {...(other ? {} : { type: 'button' as const, tabIndex: -1, onClick: onPick, 'aria-label': `${group}, ${label}: ${said}` })}
            data-tip={`${said}\n${label}\n${group}`}
            sx={{
                ...(other ? {} : plainButton),
                position: 'relative',
                zIndex: 1,
                display: 'flex',
                alignItems: 'center',
                minWidth: 3,
                height: '100%',
                '& > span': { width: '100%', height: 8, borderRadius: '2px', transition: `opacity ${HOVER}, height ${HOVER}`, ...stillSx },
                '&:first-of-type > span': { borderTopLeftRadius: '4px', borderBottomLeftRadius: '4px' },
                '&:last-of-type > span': { borderTopRightRadius: '4px', borderBottomRightRadius: '4px' },
                '&:hover > span': { height: 12 },
                ...focusRing,
                borderRadius: '4px',
            }}
            style={{ flexGrow: part, flexBasis: 0 }}
        >
            <Box component="span" data-tip-at sx={{ backgroundColor: color, opacity: dim ? DIM : 1 }} />
        </Box>
    );
}

/** One column per day (week, month…), its parts one on the other. The parts are read in the tooltip; a press lists the column's records. */
function SplitColumns(props: SplitProps) {
    useDisplayFormats();
    const { frame, result, points, series, colorOf, lit, period, today, onOpen } = props;
    const [point, setPoint] = useState<number | null>(null);
    const total = totalOf(result);
    const { group, bucket, plotted, time, columns, undated } = timeOf({ result, period, today });
    const partsOf = new Map(points.map(({ key, parts }) => [key, parts]));
    const ticks = axisTicks(Math.max(0, ...columns.map(({ value }) => value ?? 0)), !plotted.money);
    const top = ticks[ticks.length - 1];
    const at = point === null ? undefined : columns[point];
    const worded = columns.map((column): BarColumn => {
        const parts = series.flatMap(({ label }, i) => {
            const part = partsOf.get(column.key)?.[i];
            return part ? [`${label} ${exactText(part, plotted)}`] : [];
        });
        // From the top of the column down, as it is seen.
        return { ...column, tip: [...column.tip.split('\n').slice(0, 2), ...parts.toReversed()].join('\n'), say: [column.say, ...parts].join(', ') };
    });
    return (
        <WidgetFrame {...frame} figure={at ? <Headline name={slotName(time.slots[point!], bucket, today)} value={at.value} plotted={plotted} /> : <Headline value={total.value} plotted={plotted} />}>
            <Legend {...props} />
            <Grow>
                <ChartFrame<BarColumn>
                    label={`${plotted.label} by ${group.label} and ${result.groups[1].label}`}
                    columns={worded}
                    ticks={ticks}
                    money={plotted.money}
                    point={at ? point : null}
                    onPoint={setPoint}
                    onPick={(index) => onOpen(askFor([{ mark: marksOf([group], [columns[index].key])[0], label: slotName(time.slots[index], bucket, today) }], columns[index].value, plotted))}
                    draw={({ key, value, running }) =>
                        !!value && (
                            <Box
                                aria-hidden
                                data-tip-at
                                sx={{
                                    position: 'absolute',
                                    bottom: 0,
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    width: 'min(62%, 24px)',
                                    display: 'flex',
                                    flexDirection: 'column-reverse',
                                    gap: '2px',
                                    borderRadius: '4px 4px 0 0',
                                    overflow: 'hidden',
                                    // Not over yet: paler, so that a low column doesn't read as a bad one.
                                    opacity: running ? 0.55 : 1,
                                    transition: `height ${MORPH}, opacity ${HOVER}`,
                                    '[data-lit="true"] > &': { opacity: 1 },
                                    ...stillSx,
                                }}
                                style={{ height: `max(${(100 * value) / top}%, 3px)` }}
                            >
                                {partsOf.get(key)?.map((part, i) => part > 0 && <Box key={series[i].key} sx={{ minHeight: 2, backgroundColor: colorOf(series[i].key), opacity: lit === null || lit === series[i].key ? 1 : DIM, transition: `opacity ${HOVER}`, ...stillSx }} style={{ flexGrow: part, flexBasis: 0 }} />)}
                            </Box>
                        )
                    }
                />
            </Grow>
            <TimeNotes time={time} bucket={bucket} undated={undated?.count ?? 0} onUndated={() => onOpen(askFor([{ mark: marksOf([group], [''])[0], label: `${group.label}: none` }], undated?.value ?? null, plotted))} />
        </WidgetFrame>
    );
}

