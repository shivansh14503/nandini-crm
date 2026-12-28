import { Box } from '@mui/material';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { BarNames, ChartTitle, FigureBars, type FigureBar } from '@/components/dashboards/kit/FigureBars';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Year360, Years360 } from '@/types/customer360.types';
import { fmtNumber } from '@/utils/formats';
import { PAD } from './kit';
import { yearText } from './words';

type Bar = Pick<FigureBar, 'value' | 'figure' | 'exact'> & { from: string };

/** One of the two charts; this year isn't over. */
const YearBars = ({ title, bars, ...look }: { title: string; bars: readonly Bar[]; color: string; height: number }) => (
    <div>
        <ChartTitle>{title}</ChartTitle>
        <FigureBars
            label={`${title} by year`}
            bars={bars.map(({ from, ...bar }, i) => {
                const running = i === bars.length - 1;
                return { ...bar, key: from, running, name: `${yearText(from, true)}${running ? ' so far' : ''}` };
            })}
            {...look}
        />
    </div>
);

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
                <Box sx={{ mt: '-8px' }}>
                    <BarNames names={list.map(({ from }) => ({ key: from, text: yearText(from) }))} />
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
