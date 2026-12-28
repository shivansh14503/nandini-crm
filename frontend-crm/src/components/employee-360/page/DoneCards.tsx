import { Box } from '@mui/material';
import { Aside, listEndSx, PAD, RecordTile } from '@/components/customer-360/kit';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { BarNames, FigureBars } from '@/components/dashboards/kit/FigureBars';
import { MoreLink } from '@/components/dashboards/saved/widgets/MoreRows';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { lengthText, weekdayOf } from '@/components/pulse/kit/time';
import { personHref } from '@/components/pulse/tabs';
import { ROUTES } from '@/config/constants';
import type { DoneKind, Employee360Dto } from '@/types/employee360.types';
import { fmtCount, fmtNumber, fmtShortDay } from '@/utils/formats';
import { BarRow, barListSx } from '../kit';
import { monthWord } from '../words';

const KINDS = [
    { key: 'calls', label: 'Calls', icon: 'call' },
    { key: 'meetings', label: 'Meetings', icon: 'meeting' },
    { key: 'visits', label: 'Visits', icon: 'visit' },
    { key: 'tasks', label: 'Tasks', icon: 'task' },
] as const satisfies readonly { key: DoneKind; label: string; icon: string }[];

/** `Up to 28 Nov: 78`. */
const beforeTip = (before: number, to: string) => `${fmtCount(before)} from the 1st to ${fmtShortDay(to)}`;

/** What they got done this month, beside as much of the month before. */
export function DoneCard({ data: { done, month, beforeTo, self } }: { data: Employee360Dto }) {
    const most = Math.max(...KINDS.flatMap(({ key }) => [done[key].now, done[key].before]), 1);
    return (
        <PulseCard title={`Done in ${monthWord(month.key)}`} aside={<Aside>Compared with {monthWord(beforeTo.slice(0, 7))}</Aside>}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <Box component="ul" sx={barListSx}>
                    {KINDS.map(({ key, label, icon }) => {
                        const { now, before } = done[key];
                        return <BarRow key={key} icon={<RecordTile module="activities" type={icon} />} label={label} note={`was ${fmtCount(before)}`} figure={fmtCount(now)} tip={`${fmtCount(now)} so far this month\n${beforeTip(before, beforeTo)}`} share={now / most} mark={before ? before / most : null} />;
                    })}
                </Box>
                {self && (
                    <Box sx={{ ...listEndSx, mt: 'auto' }}>
                        <MoreLink href={`${ROUTES.ACTIVITIES}?mine=1`} sx={{ alignSelf: 'center', ml: 0 }}>
                            Show activities
                        </MoreLink>
                    </Box>
                )}
            </Box>
        </PulseCard>
    );
}

const hours = (seconds: number) => fmtNumber(seconds / 3600, { maxDecimals: 1 });

/** How much they use the CRM, for who may see that in Pulse, and what they got done. */
export function ActivityCard({ data: { activity, done, person, month, beforeTo, day: today } }: { data: Employee360Dto }) {
    if (!activity) return null;
    const { average, usual, days } = activity;
    return (
        <PulseCard title="Activity" aside={<Aside>Last {days.length} days</Aside>}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <Box sx={{ px: PAD, pt: '12px', pb: '10px' }}>
                    <Box sx={type.label}>Active a day</Box>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', columnGap: '8px' }} data-tip="On a working day, without today">
                        <Box component="span" sx={{ ...type.value, fontSize: '1.5rem' }}>
                            {average === null ? 'None' : lengthText(average)}
                        </Box>
                        {usual !== null && <Box component="span" sx={{ ...type.small, color: dash.ink2, ...tnum }}>usual {lengthText(usual)}</Box>}
                    </Box>
                    <Box sx={{ mt: '6px' }}>
                        <FigureBars
                            label="Active time, by day"
                            height={118}
                            bars={days.map(({ day, activeSeconds }) => ({
                                key: day,
                                value: activeSeconds,
                                figure: activeSeconds ? `${hours(activeSeconds)}h` : '0',
                                exact: `${lengthText(activeSeconds)} active`,
                                name: `${fmtShortDay(day, { weekday: true })}${day === today ? ' so far' : ''}`,
                                running: day === today,
                            }))}
                        />
                        <BarNames names={days.map(({ day }) => ({ key: day, text: day === today ? 'Today' : weekdayOf(day) }))} />
                    </Box>
                </Box>
                <Box sx={{ px: PAD, pt: '9px', pb: '12px', borderTop: `1px solid ${dash.line}` }}>
                    <Box sx={{ ...type.small, fontWeight: 600, color: dash.ink2 }}>Done in {monthWord(month.key)}</Box>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(76px, 1fr))', gap: '6px 0', mt: '6px', '& > *:not(:first-of-type)': { pl: '14px', borderLeft: `1px solid ${dash.line}` } }}>
                        {KINDS.map(({ key, label }) => (
                            <Box key={key} data-tip={beforeTip(done[key].before, beforeTo)}>
                                <Box sx={{ ...type.small, color: dash.ink2 }}>{label}</Box>
                                <Box sx={{ whiteSpace: 'nowrap', ...tnum }}>
                                    <Box component="span" sx={{ fontSize: '1.0625rem', fontWeight: 600, color: dash.ink }}>{fmtCount(done[key].now)}</Box>{' '}
                                    <Box component="span" sx={{ ...type.small, color: dash.ink2 }}>was {fmtCount(done[key].before)}</Box>
                                </Box>
                            </Box>
                        ))}
                    </Box>
                </Box>
                <Box sx={{ ...listEndSx, mt: 'auto' }}>
                    <MoreLink href={personHref(person.username)} sx={{ alignSelf: 'center', ml: 0 }}>
                        Open in Pulse
                    </MoreLink>
                </Box>
            </Box>
        </PulseCard>
    );
}
