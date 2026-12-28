import { Box } from '@mui/material';
import { dash, srOnly, tint, tnum, type } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseTeamWork } from '@/types/pulseScreens.types';
import { fmtTime } from '@/utils/formats';
import { PulseCard } from '../kit/PulseCard';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hourText = (hour: number) => fmtTime(`${String(hour).padStart(2, '0')}:00`);

/** How many people were active in each hour, by day of the week. */
export function ActiveByHour({ byHour: { hours, days }, stale }: Pick<PulseTeamWork, 'byHour'> & { stale: boolean }) {
    const most = Math.max(1, ...days.flatMap((day) => day.people.map((people) => people ?? 0)));
    return (
        <PulseCard title="Busiest hours" hint="How many people were using the CRM in each hour, on average. Darker means more people." stale={stale}>
            {days.length === 0 ? (
                <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nobody was active.</Box>
            ) : (
                <Box sx={{ position: 'relative', overflowX: 'auto', p: { xs: '10px 12px 12px', md: '12px 16px 16px' } }}>
                    <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: '3px', width: '100%', tableLayout: 'fixed', minWidth: 44 + hours.length * 28, fontSize: '0.75rem', color: dash.ink2, ...tnum }}>
                        <Box component="caption" sx={srOnly}>
                            People active in each hour, on average
                        </Box>
                        <thead>
                            <tr>
                                <Box component="th" sx={{ width: 40 }}>
                                    <Box component="span" sx={srOnly}>
                                        Day
                                    </Box>
                                </Box>
                                {hours.map((hour) => (
                                    <Box component="th" scope="col" key={hour} aria-label={hourText(hour)} sx={{ fontWeight: 400, p: 0, height: 20 }}>
                                        {hourText(hour).replace(/:00/, '').replace(/ ?[AP]M/i, '')}
                                    </Box>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {days.map(({ weekday, people }) => (
                                <tr key={weekday}>
                                    <Box component="th" scope="row" aria-label={WEEKDAYS[weekday]} sx={{ fontWeight: 400, textAlign: 'left', p: 0 }}>
                                        {WEEKDAYS[weekday].slice(0, 3)}
                                    </Box>
                                    {people.map((count, i) => (
                                        <Box
                                            component="td"
                                            key={hours[i]}
                                            data-ink
                                            data-tip={count === null ? undefined : `${plural(count, 'person', 'people')} active\n${WEEKDAYS[weekday]}, ${hourText(hours[i])} to ${hourText((hours[i] + 1) % 24)}`}
                                            sx={{ height: 30, p: 0, textAlign: 'center', borderRadius: '6px', color: count ? dash.ink : dash.muted, ...(count === null ? {} : { backgroundColor: count ? tint(dash.accent, 5 + Math.round((34 * count) / most)) : dash.soft }) }}
                                        >
                                            {count === null ? '' : Math.round(count)}
                                        </Box>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </Box>
                </Box>
            )}
        </PulseCard>
    );
}
