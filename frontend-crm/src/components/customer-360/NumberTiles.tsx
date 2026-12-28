import { Box } from '@mui/material';
import { dash, surface } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { daysApart, exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { FigureTile, figureTilesSx, type FigureTileProps } from '@/components/pulse/kit/FigureTile';
import { WarnChip } from '@/components/pulse/kit/marks';
import { momentText } from '@/components/pulse/kit/time';
import type { Health360, Numbers360 } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import { HealthBand, type HealthBandProps } from './HealthBand';
import { sinceText } from './words';

const lines = (...parts: (string | null | false)[]) => parts.filter(Boolean).join('\n');

/** The numbers of a customer that the viewer's role opens, each with what it is made of in its tooltip. */
function tilesOf({ business, contracts, deals, tickets, talk }: Numbers360, today: string): (FigureTileProps & { key: string })[] {
    const tiles: (FigureTileProps & { key: string })[] = [];
    if (business) {
        const { total, thisYear, orders } = business;
        tiles.push({
            key: 'business',
            label: 'Business',
            value: orders ? <Figure value={total} money /> : 'None',
            note: orders === 0 ? 'yet' : orders === 1 && thisYear === total ? 'first order' : <><Figure value={thisYear} money /> this year</>,
            tip: orders ? lines(exactMoney(total), `Grand Totals of ${plural(orders, 'opportunity', 'opportunities')} won`, `${exactMoney(thisYear)} of it in this financial year`) : 'No opportunity was won yet',
        });
    }
    if (contracts) {
        const { running, yearly, visits } = contracts;
        const count = plural(running, 'contract');
        tiles.push(
            yearly === null || !running
                ? { key: 'contracts', label: 'Contracts', value: running ? fmtCount(running) : 'None', note: 'running', tip: running ? `${count} running today` : 'No contract runs today' }
                : { key: 'contracts', label: 'Contracts', value: <Figure value={yearly} money />, note: `a year, ${fmtCount(running)} running`, tip: lines(`${exactMoney(yearly)} a year`, `From ${count} running today`) },
        );
        if (!business && visits) tiles.push({ key: 'visits', label: 'Visits', value: fmtCount(visits.used), note: `of ${fmtCount(visits.agreed)} used`, tip: 'Visits made and agreed on the contracts that run today' });
    }
    if (deals) {
        const { count, amount } = deals;
        tiles.push({
            key: 'deals',
            label: 'Open deals',
            value: count ? <Figure value={amount} money /> : 'None',
            note: count > 0 && plural(count, 'deal'),
            tip: count ? lines(exactMoney(amount), `Grand Totals of ${plural(count, 'opportunity', 'opportunities')} not closed yet`) : 'No opportunity is open',
        });
    }
    if (tickets) {
        const { open, late } = tickets;
        tiles.push({ key: 'tickets', label: 'Open tickets', value: open ? fmtCount(open) : 'None', note: null, aside: late > 0 && <WarnChip>{fmtCount(late)} late</WarnChip>, tip: lines(open ? plural(open, 'open ticket') : 'No ticket is open', late > 0 && `${fmtCount(late)} past the due time`) });
    }
    tiles.push({
        key: 'talk',
        label: 'Last talk',
        value: talk ? sinceText(talk.day, today) : 'None',
        note: talk ? [daysApart(talk.day, today) > 0 && 'ago', talk.person?.name].filter(Boolean).join(', ') : 'yet',
        tip: talk ? lines(momentText(talk.at, today), 'The last call, meeting or visit where somebody was reached, or a ticket by phone') : 'No call, meeting or visit was completed yet',
    });
    return tiles;
}

/** Five numbers, or as many as the viewer's role opens, under how the customer is doing. */
export const NumberTiles = ({ numbers, today, health, onReason }: { numbers: Numbers360; today: string; health: Health360 | null; onReason: HealthBandProps['onReason'] }) => (
    <Box component="section" aria-label={health ? 'Health and numbers' : 'Numbers'} sx={{ ...surface, overflow: 'hidden' }}>
        {health && <HealthBand health={health} onReason={onReason} />}
        <Box sx={{ ...figureTilesSx, borderRight: 0, backgroundColor: dash.line }}>
            {tilesOf(numbers, today).map(({ key, ...tile }) => (
                <FigureTile key={key} {...tile} />
            ))}
        </Box>
    </Box>
);
