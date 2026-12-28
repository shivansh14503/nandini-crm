import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { levelFill } from '@/components/customer-360/health/HealthChip';
import { dash, surface } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { daysApart, exactMoney, exactWait, plural, shortWait } from '@/components/dashboards/kit/numbers';
import { VerdictBand, VerdictNote } from '@/components/dashboards/kit/VerdictBand';
import { FigureTile, figureTilesSx, type FigureTileProps } from '@/components/pulse/kit/FigureTile';
import { WarnChip } from '@/components/pulse/kit/marks';
import type { CustomerLevel, Employee360Dto, LoadReasonKind } from '@/types/employee360.types';
import { fmtCount, fmtShortDay } from '@/utils/formats';
import { LoadChip, MarkedBar } from '../kit';
import { firstName, monthWord, reasonText } from '../words';

const lines = (...parts: (string | null | false)[]) => parts.filter(Boolean).join('\n');
const barSx = { mt: '9px', mb: '3px' } as const;
const NEEDS = ['risk', 'watch', 'good', 'new'] as const satisfies readonly CustomerLevel[];

/** How many of somebody's customers are doing how, as one bar. Decorative: the tile says the numbers. */
const HealthShares = ({ counts }: { counts: Record<CustomerLevel, number> }) => (
    <Box aria-hidden sx={{ display: 'flex', gap: '2px', height: 5, ...barSx }}>
        {NEEDS.filter((level) => counts[level] > 0).map((level) => (
            <Box key={level} data-ink sx={{ minWidth: 4, borderRadius: '3px', backgroundColor: levelFill(level) }} style={{ flex: counts[level] }} />
        ))}
    </Box>
);

type Tile = FigureTileProps & { key: string };

/** The figures there are of this person: of who sells other ones than of who solves tickets. */
function tilesOf(data: Employee360Dto): Tile[] {
    const { won, customers, deals, solved, onTime, visits, month, day, beforeTo, person } = data;
    const pace = month.day / month.days;
    const name = monthWord(month.key);
    const last = monthWord(beforeTo.slice(0, 7)).slice(0, 3);
    const tiles: Tile[] = [];
    if (won) {
        const { now, goal } = won;
        tiles.push({
            key: 'won',
            label: `Won in ${name}`,
            value: <Figure value={now} money />,
            note: goal !== null && (
                <>
                    of <Figure value={goal} money />
                </>
            ),
            tip: lines(exactMoney(now), 'Grand Totals of the opportunities won this month', goal !== null && `Goal: ${exactMoney(goal)}. The line is where an even pace would be today.`),
            bar: goal !== null && <MarkedBar share={now / goal} mark={pace} sx={barSx} />,
        });
    }
    if (solved) {
        const { now, before, reply } = solved;
        tiles.push({ key: 'solved', label: `Solved in ${name}`, value: fmtCount(now), note: `${fmtCount(before)} by then in ${last}`, tip: lines(plural(now, 'ticket') + ' closed this month', `${fmtCount(before)} by ${fmtShortDay(beforeTo)}`) });
        if (reply.minutes !== null) {
            tiles.push({ key: 'reply', label: 'First reply', value: shortWait(reply.minutes), note: reply.others !== null && `others ${shortWait(reply.others)}`, tip: lines(exactWait(reply.minutes), 'The usual wait for the first reply to a ticket this month, in business hours', reply.others !== null && `Others of the team: ${exactWait(reply.others)}`) });
        }
    }
    if (customers?.counts) {
        const { risk, watch } = customers.counts;
        const need = risk + watch;
        tiles.push({ key: 'customers', label: 'Customers', value: fmtCount(customers.rows.length), note: need ? `${fmtCount(need)} need attention` : 'all doing well', tip: lines(plural(customers.rows.length, 'customer'), risk > 0 && `${fmtCount(risk)} at risk`, watch > 0 && `${fmtCount(watch)} to watch`), bar: <HealthShares counts={customers.counts} /> });
    }
    if (deals) {
        const { count, amount, quiet } = deals;
        tiles.push({
            key: 'deals',
            label: 'Open deals',
            value: count ? <Figure value={amount} money /> : 'None',
            note: count > 0 && plural(count, 'deal'),
            aside: quiet.length > 0 && <WarnChip>{fmtCount(quiet.length)} quiet</WarnChip>,
            tip: count ? lines(exactMoney(amount), `Grand Totals of ${plural(count, 'opportunity', 'opportunities')} not closed yet`, quiet.length > 0 && `${fmtCount(quiet.length)} where nothing happened for 2 weeks`) : 'No opportunity is open',
        });
    }
    if (visits) {
        const { made, due } = visits;
        tiles.push({ key: 'visits', label: 'Visits', value: fmtCount(made), note: `of ${fmtCount(due)} in ${name}`, tip: `${plural(made, 'visit')} made of the ${fmtCount(due)} planned this month`, bar: <MarkedBar share={made / due} mark={pace} sx={barSx} /> });
    }
    tiles.push({
        key: 'onTime',
        label: 'On time',
        value: onTime.now === null ? 'None' : `${onTime.now}%`,
        note: onTime.now === null ? 'due yet' : onTime.before !== null && `was ${onTime.before}% in ${last}`,
        tip: lines('Work of this month that was done by its day, up to yesterday', 'Counted: follow-ups, tasks, calls, meetings and tickets'),
    });
    const { away, onLeave } = person;
    const next: Pick<Tile, 'value' | 'note' | 'tip'> = onLeave
        ? { value: 'On leave', note: false, tip: 'Set by an admin, without a day they are back' }
        : !away
          ? { value: 'None', note: 'planned', tip: 'No days out of office are set' }
          : away.from <= day
            ? { value: 'Now', note: `until ${fmtShortDay(away.to)}`, tip: `Away until ${fmtShortDay(away.to, { weekday: true })}` }
            : { value: fmtShortDay(away.from), note: `${away.to === away.from ? '' : `to ${fmtShortDay(away.to)}, `}in ${plural(daysApart(day, away.from), 'day')}`, tip: `Away from ${fmtShortDay(away.from, { weekday: true })} to ${fmtShortDay(away.to, { weekday: true })}` };
    tiles.push({ key: 'away', label: 'Next away', ...next });
    return tiles;
}

export interface LoadCardProps {
    data: Employee360Dto;
    /** Goes to where the page says more about a reason. */
    onReason: (kind: LoadReasonKind) => void;
}

/** How much they have to do beside the others of their team, what asks for a look, and their figures. */
export function LoadCard({ data, onReason }: LoadCardProps) {
    const { load, reasons, person, self } = data;
    const { level, open, others, team } = load;
    const others_ = others !== null && `, others in ${team.name} have ${fmtCount(others)}`;
    const held: ReactNode = `${fmtCount(open)} open${others_ || ''}`;
    return (
        <Box component="section" aria-label="Workload and numbers" sx={{ ...surface, overflow: 'hidden' }}>
            <VerdictBand title="Workload" chip={level && <LoadChip level={level} large tip={'Heavy or Light: a third more or less open work\nthan the others of the team have on average'} />} reasons={reasons.map((reason) => ({ key: reason.kind, text: reasonText(reason, self ? null : firstName(person.name)), tone: reason.kind === 'risk' ? 'bad' : 'warn', onClick: () => onReason(reason.kind) }))}>
                <VerdictNote>{held}</VerdictNote>
            </VerdictBand>
            <Box sx={{ ...figureTilesSx, borderRight: 0, backgroundColor: dash.line }}>
                {tilesOf(data).map(({ key, ...tile }) => (
                    <FigureTile key={key} {...tile} />
                ))}
            </Box>
        </Box>
    );
}
