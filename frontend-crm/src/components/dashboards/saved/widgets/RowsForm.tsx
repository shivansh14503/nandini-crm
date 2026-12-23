'use client';

import QueryStatsIcon from '@mui/icons-material/QueryStats';
import { Box } from '@mui/material';
import { useDisplayFormats } from '@/utils/formats';
import { Swatch } from '../../kit/Card';
import { dash, ellipsis, hatch, HOVER, hueMark, MORPH, stillSx, tnum } from '../../kit/dash';
import { plural, shareText } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { MoreRows, useRowLimit } from './MoreRows';
import { askFor, columnsSx, Headline, ReportFigure, rowSx, totalOf, Wide, type ReportFormProps } from './reportForm';
import { byValue, exactText, isDue, marksOf, OVERDUE, pointsOf, undrawable, type ReportPoint } from './reportPoints';
import { MOST_SERIES, OTHER_COLOR, useSeriesColors } from './seriesColors';
import { WidgetFrame } from './WidgetFrame';

export interface RowsFormProps extends ReportFormProps {
    /** `parts`: shares of a whole (a pie, a donut). `steps`: stages in their order, each against the first while none is larger than the one before. */
    as: 'ranks' | 'parts' | 'steps';
    /** Rows before "Show all". */
    limit: number;
    /** The report, where a very long list is read in full. */
    href: string;
}

/** The groups of a report as rows: the name, the figure and its share, and a slim bar to compare them by. */
export function RowsForm({ frame, result, as, limit, href, onOpen }: RowsFormProps) {
    useDisplayFormats();
    const [group] = result.groups;
    const total = totalOf(result);
    const { plotted } = total;
    const points = pointsOf(result);
    const due = isDue(group);
    // Stages and what is due are read in their own order, everything else from the largest down.
    const rows = as === 'steps' || due ? points : byValue(points);
    const [shown, more] = useRowLimit(rows, limit);
    const largest = as === 'parts' ? rows.filter(({ value }) => value).slice(0, MOST_SERIES) : [];
    const colorOf = useSeriesColors(largest.map(({ key }) => key));

    const problem = undrawable(rows.map(({ value }) => value));
    if (problem) {
        return (
            <WidgetFrame {...frame}>
                <EmptyNote Icon={QueryStatsIcon} title={problem} />
            </WidgetFrame>
        );
    }

    const max = Math.max(...rows.map(({ value }) => value ?? 0));
    const sum = rows.reduce((all, { value }) => all + (value ?? 0), 0);
    // A record that is in several groups counts in each: then they aren't parts of a whole.
    const whole = plotted.adds && total.value !== null && sum <= total.value * 1.0001 ? total.value : null;
    const narrows = rows.every(({ value }, i) => i === 0 || (value ?? 0) <= (rows[i - 1].value ?? 0));
    const first = as === 'steps' && narrows ? rows[0] : null;
    const base = first ? first.value : whole;
    const shareOf = ({ value }: ReportPoint) => (value === null || base === null ? null : shareText(value, base));
    const fill = hueMark(plotted.money ? 'money' : 'accent');

    return (
        <WidgetFrame {...frame} figure={<Headline value={total.value} plotted={plotted} />}>
            {as === 'parts' && <ShareBar rows={rows} named={largest.length} colorOf={colorOf} />}
            <Wide>
                <Box component="ul" sx={{ m: 0, mx: '-10px', p: 0, listStyle: 'none', ...columnsSx }}>
                    {shown.map((row) => {
                        const { key, label, value, count } = row;
                        const share = shareOf(row);
                        const said = value === null ? 'no value' : exactText(value, plotted);
                        const of = share && first && row !== first ? `${share} of ${first.label}` : '';
                        const problemRow = due && key === OVERDUE;
                        return (
                            <Box component="li" key={key}>
                                <Box
                                    component="button"
                                    type="button"
                                    onClick={() => onOpen(askFor([{ mark: marksOf([group], [key])[0], label }], value, plotted))}
                                    aria-label={[`${label}: ${said}`, of || (share && !first && share)].filter(Boolean).join(', ')}
                                    data-tip={[value === null ? '—' : said, label, of, plotted.whole ? '' : plural(count, 'record')].filter(Boolean).join('\n')}
                                    sx={{ ...rowSx, height: as === 'parts' ? 38 : 44, pb: as === 'parts' ? 0 : '6px', '&:hover .bar': { opacity: 1 } }}
                                >
                                    {as === 'parts' ? (
                                        <Swatch sx={{ backgroundColor: colorOf(key) }} />
                                    ) : (
                                        <Box aria-hidden sx={{ position: 'absolute', left: 10, right: 10, bottom: 5, height: problemRow ? 5 : 3, borderRadius: '2px', backgroundColor: dash.track, overflow: 'hidden' }}>
                                            <Box
                                                className="bar"
                                                sx={{ height: '100%', borderRadius: '2px', background: problemRow ? hatch(dash.bad) : fill, opacity: 0.8, transition: `width ${MORPH}, opacity ${HOVER}`, ...stillSx }}
                                                style={{ width: value ? `${Math.max(1.5, (100 * value) / max)}%` : 0 }}
                                            />
                                        </Box>
                                    )}
                                    <Box component="span" sx={{ flex: 1, ...ellipsis, ...(key ? {} : { color: dash.muted }) }}>
                                        {label}
                                    </Box>
                                    <ReportFigure value={value} plotted={plotted} sx={{ fontWeight: 500, ...(problemRow && value ? { color: dash.badText } : {}) }} />
                                    {base !== null && (
                                        <Box component="span" sx={{ width: 42, textAlign: 'right', fontSize: '0.8125rem', color: dash.muted, ...tnum }}>
                                            {share}
                                        </Box>
                                    )}
                                </Box>
                            </Box>
                        );
                    })}
                </Box>
            </Wide>
            <MoreRows {...more} href={href} />
        </WidgetFrame>
    );
}

/** How a whole is divided, in the order of the rows under it: the largest parts, and the rest of them in grey. */
function ShareBar({ rows, named, colorOf }: { rows: readonly ReportPoint[]; named: number; colorOf: (key: string) => string }) {
    const parts = rows.slice(0, named);
    const rest = rows.slice(named).reduce((sum, { value }) => sum + (value ?? 0), 0);
    return (
        <Box aria-hidden sx={{ display: 'flex', gap: '3px', height: 10, mt: '2px', mb: '10px' }}>
            {parts.map(({ key, value }) => (
                <Box key={key} sx={{ minWidth: 4, borderRadius: '4px', backgroundColor: colorOf(key), transition: `flex-grow ${MORPH}`, ...stillSx }} style={{ flexGrow: value ?? 0, flexBasis: 0 }} />
            ))}
            {rest > 0 && <Box sx={{ minWidth: 4, borderRadius: '4px', backgroundColor: OTHER_COLOR, transition: `flex-grow ${MORPH}`, ...stillSx }} style={{ flexGrow: rest, flexBasis: 0 }} />}
        </Box>
    );
}
