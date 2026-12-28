import { Box } from '@mui/material';
import { staleSx, surface } from '@/components/dashboards/kit/dash';
import { Figure } from '@/components/dashboards/kit/Figure';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { FigureTile, figureTilesSx } from '@/components/pulse/kit/FigureTile';
import { WarnChip } from '@/components/pulse/kit/marks';
import type { EmployeesDto } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { MarkedBar } from '../kit';
import { monthWord } from '../words';

/** All of them together. */
export function EmployeeTiles({ data: { rows, totals, month }, before, stale }: { data: EmployeesDto; /** `Nov`: the month before. */ before: string; stale: boolean }) {
    const { away, open, late, won, onTime, customers } = totals;
    const name = monthWord(month.key);
    return (
        <Box component="section" aria-label="All of them together" sx={{ ...surface, overflow: 'hidden', ...staleSx(stale) }}>
            <Box sx={{ ...figureTilesSx, borderRight: 0 }}>
                <FigureTile label="Employees" value={fmtCount(rows.length)} note={away ? `${fmtCount(away)} away today` : 'all at work today'} tip={'People whose page you can open\nAway: out of office today, or on leave'} />
                <FigureTile label="Open work" value={fmtCount(open)} note={false} aside={late > 0 && <WarnChip>{fmtCount(late)} late</WarnChip>} tip={`${plural(open, 'thing')} to do\nLate, due within 30 days, or without a date`} />
                {won && (
                    <FigureTile
                        label={`Won in ${name}`}
                        value={<Figure value={won.now} money />}
                        note={
                            won.goal !== null && (
                                <>
                                    of <Figure value={won.goal} money />
                                </>
                            )
                        }
                        tip={`${exactMoney(won.now)} won this month${won.goal === null ? '' : `\nTheir goals add up to ${exactMoney(won.goal)}. The line is where an even pace would be today.`}`}
                        bar={won.goal !== null && <MarkedBar share={won.now / won.goal} mark={month.day / month.days} sx={{ mt: '9px', mb: '3px' }} />}
                    />
                )}
                <FigureTile
                    label="On time"
                    value={onTime.now === null ? 'None' : `${onTime.now}%`}
                    note={onTime.now === null ? 'due yet' : onTime.before !== null && `was ${onTime.before}% in ${before}`}
                    tip={'Work of this month that was done by its day, up to yesterday\nCounted: follow-ups, tasks, calls, meetings and tickets'}
                />
                {customers && <FigureTile label="Customers in need" value={fmtCount(customers.need)} note={`of ${fmtCount(customers.total)}`} tip={`${fmtCount(customers.need)} of ${plural(customers.total, 'customer')} are at risk or to be watched`} />}
            </Box>
        </Box>
    );
}
