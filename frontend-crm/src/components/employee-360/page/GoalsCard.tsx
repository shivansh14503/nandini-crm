import { Box } from '@mui/material';
import { Aside, PAD } from '@/components/customer-360/kit';
import { LegendItem, Swatch } from '@/components/dashboards/kit/Card';
import { dash, hatch, type } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { BarNames, ChartTitle, FigureBars, type FigureBar } from '@/components/dashboards/kit/FigureBars';
import { exactFigure, exactMoney, monthName, monthTitle, plural, shareText } from '@/components/dashboards/kit/numbers';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { Employee360Dto, Goal } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { BarRow } from '../kit';
import { monthWord } from '../words';

/** How high a chart is: what the goals leave of a card as tall as the first rows of the open work, within reason. */
const chartHeight = (goals: number, charts: number) => Math.min(260, Math.max(112, Math.floor((356 - 52 * goals) / charts) - 60 * (charts - 1)));

/** The months of a chart, the running one last. */
const barsOf = <T extends { month: string }>(months: readonly T[], look: (month: T) => Pick<FigureBar, 'value' | 'figure' | 'exact' | 'wrong'>): FigureBar[] =>
    months.map((one, i) => {
        const running = i === months.length - 1;
        return { ...look(one), key: one.month, running, name: `${monthTitle(`${one.month}-01`)}${running ? ' so far' : ''}` };
    });
const Months = ({ months, today }: { months: readonly { month: string }[]; today: string }) => <BarNames names={months.map(({ month }) => ({ key: month, text: monthName(`${month}-01`, today).slice(0, 3) }))} />;

const GoalRow = ({ goal: { label, money, goal, actual }, pace }: { goal: Goal; pace: number }) => (
    <BarRow
        label={label}
        note={
            <>
                <Box component="span" sx={{ fontSize: '0.9375rem', fontWeight: 600, color: dash.ink }}>
                    <Figure value={actual} money={money} />
                </Box>{' '}
                of <Figure value={goal} money={money} />
            </>
        }
        figure={shareText(actual, goal)}
        tip={`${exactFigure(actual, money)} of ${exactFigure(goal, money)}\nThe line is where an even pace would be today`}
        share={actual / goal}
        mark={pace}
    />
);

/** Whether there is anything for the card to show. */
export const hasGoals = ({ goals, won, solved }: Employee360Dto) => goals.length > 0 || won !== null || solved !== null;

/** How far the goals of the month are, and what the months before brought. */
export function GoalsCard({ data: { goals, won, solved, month, day } }: { data: Employee360Dto }) {
    const left = month.days - month.day;
    const height = chartHeight(goals.length, won && solved ? 2 : 1);
    const lateSolved = solved?.months.some(({ late }) => late > 0);
    const title = goals.length ? `${monthWord(month.key)} goals` : won && solved ? 'Won and solved' : won ? 'Won' : 'Tickets solved';
    return (
        <PulseCard title={title} aside={goals.length > 0 && <Aside>{left ? `${plural(left, 'day')} left` : 'Last day'}</Aside>} sx={{ width: '100%' }}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {goals.length > 0 && (
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, py: '4px', borderBottom: `1px solid ${dash.line}` }}>
                        {goals.map((goal) => (
                            <GoalRow key={goal.key} goal={goal} pace={month.day / month.days} />
                        ))}
                    </Box>
                )}
                <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', gap: '16px', px: PAD, pt: '12px', pb: '12px' }}>
                    {won && (
                        <div>
                            <ChartTitle aside={won.goal !== null && <LegendItem mark={<Box component="span" aria-hidden data-ink sx={{ width: 16, borderTop: `1.5px dashed ${dash.ink2}` }} />}>Goal <Figure value={won.goal} money /></LegendItem>}>Won, by month</ChartTitle>
                            <FigureBars label="Won, by month" height={height} goal={won.goal} bars={barsOf(won.months, ({ amount }) => ({ value: amount, figure: <Figure value={amount} money />, exact: `${exactMoney(amount)} won` }))} />
                            <Months months={won.months} today={day} />
                        </div>
                    )}
                    {solved && (
                        <div>
                            <ChartTitle aside={lateSolved && <LegendItem mark={<Swatch sx={{ background: hatch(dash.warn) }} />}>Late</LegendItem>}>Tickets solved, by month</ChartTitle>
                            <FigureBars label="Tickets solved, by month" height={height} bars={barsOf(solved.months, ({ solved: count, late }) => ({ value: count, wrong: late, figure: fmtCount(count), exact: `${plural(count, 'ticket')} solved${late ? `, ${fmtCount(late)} late` : ''}` }))} />
                            <Months months={solved.months} today={day} />
                        </div>
                    )}
                    {!won && !solved && <Box sx={{ ...type.small }}>The lines are where an even pace would be today.</Box>}
                </Box>
            </Box>
        </PulseCard>
    );
}
