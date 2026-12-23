'use client';

import type { CountAmountDto, SalesMetricDto, SalesMetricKey, SalesScreenDto } from '@/types/dashboardScreens.types';
import { LegendItem, Swatch } from '../kit/Card';
import { dash, hatch, hueMark, type Hue } from '../kit/dash';
import { Figure } from '../kit/Figure';
import { bucketText, exactMoney, plural } from '../kit/numbers';
import { SALES_METRICS } from '../screens/sales/salesMetrics';
import { heightFor, WallBody, type WallPanel } from './WallBody';
import { goalFoot, historyFoot, shareFoot, WallChange, type WallFoot, type WallTile } from './WallNumbers';
import { ROW, RowBar, WallRows, type WallRow } from './WallRows';
import { LEAST_CHART, TotalTrend } from './WallTrends';
import { againstText, spanText, wasText } from './wallWords';

const hueOf = ({ money }: Pick<SalesMetricDto, 'money'>): Hue => (money ? 'money' : 'accent');
/** The rows of the list beside the chart. */
const TOP = 5;

/**
 * Sales on a wall: are we on track? What was won and how far that is into the goal, first and largest; what came in, what
 * is open, and the deals nobody has touched as the one number that is coloured. Below, the way there and who brings it.
 */
export function SalesWall({ data, stale }: { data: SalesScreenDto; stale: boolean }) {
    const { metrics, goal, pipeline, quiet, expiring, period, day } = data;
    const metric = (key: SalesMetricKey) => metrics.find((other) => other.key === key);
    // The figures the role has; new opportunities only stand in for the quotations.
    const shown = [metric('won'), metric('deals'), metric('leads'), metric('quotations') ?? metric('opportunities')].flatMap((found) => found ?? []);
    const against = againstText(period, day);
    const tiles: WallTile[] = shown.map((figure, i) => {
        const { key, value, previous, money, series } = figure;
        const won = key === 'won';
        return {
            key,
            label: SALES_METRICS[key].label,
            value,
            money,
            big: won,
            // The days it is compared with are said once.
            note: <WallChange value={value} previous={previous} money={money} against={i === 0 ? against : undefined} />,
            said: wasText(previous, money, against),
            foot: won && goal ? goalFoot(goal, true, 'money') : historyFoot(series.values, hueOf(figure)),
        };
    });
    const weigh = weigher(pipeline);
    if (pipeline) tiles.push({ key: 'pipeline', label: 'Open pipeline', value: pipeline.amount, money: true, note: plural(pipeline.count, 'deal') });
    // What slips away unless somebody acts: warm, or just a 0.
    const slipping = (key: string, label: string, { count, amount }: CountAmountDto, foot?: WallFoot | null): WallTile => ({
        key,
        label,
        value: count,
        ...(count ? { tone: 'warn', note: <Figure value={amount} money />, said: exactMoney(amount), foot } : {}),
    });
    if (quiet) tiles.push(slipping('quiet', 'Quiet deals', quiet, pipeline && shareFoot(weigh(quiet), weigh(pipeline), hatch(dash.warn), 'Of pipeline')));
    else if (expiring) tiles.push(slipping('expiring', 'Expiring quotations', expiring));
    return <WallBody tiles={tiles} panels={shown.length ? panelsOf(data, shown[0]) : []} stale={stale} />;
}

/** Deals without line items are worth nothing yet: while that is all of them, what counts is how many there are. */
const weigher = (pipeline: SalesScreenDto['pipeline']) => (part: CountAmountDto) => (pipeline?.amount ? part.amount : part.count);

/** The first figure's way through the period, and the five who (or which) brought the most of it. */
function panelsOf(data: SalesScreenDto, lead: SalesMetricDto): WallPanel[] {
    const { goal, pipeline, period, day, narrowed } = data;
    const { label } = SALES_METRICS[lead.key];
    const hue = hueOf(lead);
    const before = period.buckets.flatMap((bucket) => bucket.before ?? []);
    // The goal counts only the people who hold one: its pace says something about this line only when that is everyone.
    const pace = lead.key === 'won' && goal && goal.actual === lead.value ? goal : null;
    const panels: WallPanel[] = [];
    if (period.buckets.length > 1) {
        panels.push({
            key: 'trend',
            title: `${label}, running total`,
            legend: (
                <>
                    <LegendItem mark={<Swatch sx={{ backgroundColor: hueMark(hue) }} />}>{spanText(period, day)}</LegendItem>
                    {before.length > 0 && <LegendItem mark={<Swatch sx={{ width: 14, height: 0, borderRadius: 0, borderTop: `2px dashed ${dash.prev}` }} />}>{bucketText({ from: before[0].from, to: before[before.length - 1].to }, 'month', day)}</LegendItem>}
                    {pace && <LegendItem mark={<Swatch sx={{ width: 14, height: 0, borderRadius: 0, borderTop: `2px dotted ${dash.ink2}` }} />}>Goal pace</LegendItem>}
                </>
            ),
            share: 64,
            least: LEAST_CHART,
            draw: (height) => <TotalTrend label={label} metric={lead} period={period} day={day} goal={pace} height={height} />,
        });
    } else if (pipeline && pipeline.count > 0) {
        // One day has no way through it: what is open, stage by stage, says more.
        const weigh = weigher(pipeline);
        const max = Math.max(...pipeline.stages.map(weigh));
        const stages = pipeline.stages
            .filter(({ count }) => count > 0)
            .map((stage): WallRow => ({ key: stage.key, title: stage.label, figure: <Figure value={stage.amount} money />, bar: <RowBar max={max} parts={[{ fill: dash.money, value: weigh(stage) - weigh(stage.quiet) }, { fill: hatch(dash.warn), value: weigh(stage.quiet) }]} /> }));
        panels.push({
            key: 'stages',
            title: 'Open pipeline by stage',
            legend: pipeline.stages.some(({ quiet }) => quiet.count > 0) && <LegendItem mark={<Swatch sx={{ background: hatch(dash.warn) }} />}>Quiet</LegendItem>,
            share: 64,
            least: heightFor(stages.length, ROW),
            draw: (height) => <WallRows label="Open pipeline by stage" rows={stages} height={height} columns={stages.length > 5 ? 2 : 1} />,
        });
    }
    // Of one person there is nothing to rank but where the deals came from.
    const byPeople = !narrowed || lead.people.length > 1;
    const top = (byPeople ? lead.people : lead.sources).filter(({ key, value }) => key && value > 0).slice(0, TOP);
    if (top.length) {
        const max = top[0].value;
        const rows = top.map(
            ({ key, label: name, value, person }): WallRow => ({
                key,
                // Someone who has left still has a name, if no account any more.
                ...(byPeople ? { person: person ?? { username: key, name, photoUrl: null, away: false } } : {}),
                title: name,
                figure: <Figure value={value} money={lead.money} />,
                bar: <RowBar max={max} parts={[{ fill: hueMark(hue), value }]} />,
            }),
        );
        const title = `${label} by ${byPeople ? 'person' : 'source'}`;
        panels.push({ key: 'top', title, share: 36, least: heightFor(rows.length, ROW), draw: (height) => <WallRows label={title} rows={rows} height={height} /> });
    }
    return panels;
}
