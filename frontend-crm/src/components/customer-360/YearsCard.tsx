import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { dash, MORPH, stillSx, tint, tnum, type, wash } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Year360, Years360 } from '@/types/customer360.types';
import { fmtNumber } from '@/utils/formats';
import { PAD } from './kit';
import { yearText } from './words';

/** Where a bar begins, under its figure. */
const FIGURE = 22;

interface Bar {
    from: string;
    value: number;
    figure: ReactNode;
    /** All of it, for the tooltip and for screen readers. */
    exact: string;
}

/** A pale bar with a solid cap for each year, its figure on top. This year isn't over: dashed and striped, so a low bar doesn't read as a bad one. */
function YearBars({ title, bars, color, height }: { title: string; bars: readonly Bar[]; color: string; height: number }) {
    const most = Math.max(...bars.map(({ value }) => value), 1);
    return (
        <Box role="group" aria-label={`${title} by year`}>
            <Box component="h3" sx={{ m: 0, fontSize: '0.8125rem', fontWeight: 600, lineHeight: 1.5, color: dash.ink }}>
                {title}
            </Box>
            <Box sx={{ display: 'flex', height, borderBottom: `1px solid ${dash.lineStrong}` }}>
                {bars.map(({ from, value, figure, exact }, i) => {
                    const running = i === bars.length - 1;
                    const name = `${yearText(from, true)}${running ? ' so far' : ''}`;
                    return (
                        <Box key={from} role="img" aria-label={`${name}: ${exact}`} data-tip={`${exact}\n${name}`} sx={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
                            <Box sx={{ height: FIGURE, fontSize: '0.75rem', lineHeight: `${FIGURE}px`, fontWeight: running ? 700 : 500, color: value ? dash.ink : dash.muted }}>{figure}</Box>
                            <Box
                                data-ink
                                sx={{
                                    width: 'min(64%, 46px)',
                                    borderRadius: '4px 4px 0 0',
                                    transition: `height ${MORPH}`,
                                    ...(running
                                        ? { border: `1.5px dashed ${color}`, borderBottom: 0, backgroundColor: wash(color, 5), backgroundImage: `repeating-linear-gradient(135deg, ${tint(color, 20)} 0 3px, transparent 3px 7px)` }
                                        : { backgroundColor: wash(color, 16), backgroundImage: `linear-gradient(${color}, ${color})`, backgroundSize: '100% 3px', backgroundRepeat: 'no-repeat' }),
                                    ...stillSx,
                                }}
                                style={value ? { height: `max(calc((100% - ${FIGURE}px) * ${value / most}), 3px)` } : { height: 0, border: 0 }}
                            />
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
}

const ratioText = (ratio: number) => fmtNumber(ratio, { maxDecimals: ratio < 100 ? 1 : 0 });
const has = <K extends 'business' | 'tickets'>(list: readonly Year360[], part: K) => list.every((year) => year[part] !== null);

/** What the customer brought in and what they asked of us, year by year: as much of it as the viewer's role opens. */
export function YearsCard({ years: { list, perLakh } }: { years: Years360 }) {
    const [business, tickets] = [has(list, 'business'), has(list, 'tickets')];
    // Two charts stand on one another; one alone has the room of both.
    const height = business && tickets ? 112 : 190;
    return (
        <PulseCard title={`${business && tickets ? 'Business and support' : business ? 'Business' : 'Support'}, by year`}>
            <Box sx={{ px: PAD, pt: '12px', pb: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {business && (
                    <YearBars
                        title="Business"
                        height={height}
                        color={dash.accent}
                        bars={list.map(({ from, business }) => ({ from, value: business!, figure: <Figure value={business!} money />, exact: `${exactMoney(business!)} won` }))}
                    />
                )}
                {tickets && (
                    <YearBars title="Tickets" height={height} color={dash.ink2} bars={list.map(({ from, tickets }) => ({ from, value: tickets!, figure: <Figure value={tickets!} />, exact: plural(tickets!, 'ticket') }))} />
                )}
                <Box aria-hidden sx={{ display: 'flex', mt: '-8px', ...type.small, color: dash.ink2, ...tnum }}>
                    {list.map(({ from }) => (
                        <Box key={from} sx={{ flex: '1 1 0', minWidth: 0, textAlign: 'center' }}>
                            {yearText(from)}
                        </Box>
                    ))}
                </Box>
            </Box>
            {perLakh && (
                <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '12px', px: PAD, py: '11px', borderTop: `1px solid ${dash.line}`, ...type.label }}>
                    Tickets per ₹1 lakh
                    <Box component="span" data-tip={'Tickets opened for every ₹1 lakh won, this year\nThe lower, the less support their business takes'} sx={{ whiteSpace: 'nowrap', ...tnum }}>
                        <Box component="strong" sx={{ fontSize: '1.0625rem', fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink }}>
                            {ratioText(perLakh.now)}
                        </Box>
                        {perLakh.before !== null && ` was ${ratioText(perLakh.before)}`}
                    </Box>
                </Box>
            )}
        </PulseCard>
    );
}
