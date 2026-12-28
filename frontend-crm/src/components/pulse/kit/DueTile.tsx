import { Box } from '@mui/material';
import { dash, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { TickBar } from '@/components/dashboards/kit/TickBar';
import type { PulseDue } from '@/types/pulseScreens.types';
import { WarnChip } from './marks';

const COUNTED = 'Counted: follow-ups, tasks, calls, meetings and tickets';

/** Today's work is done or not yet; that of a day before was done on time or it wasn't. */
const WORDS = {
    today: { label: 'Due today, done so far', done: 'of what is due today is done', late: 'late: not done, and past their date' },
    day: { label: 'Due that day, done on time', done: 'of what was due that day was done on time', late: 'late: not done by the end of the day' },
    days: { label: 'Due in these days, done on time', done: 'of what was due in these days was done on time', late: 'late: not done by the end of the day they were due' },
} as const;

/** Work with a date: what is done of what was due today, on another day or over several, and what is late. */
export function DueTile({ due, when = 'today', sx }: { due: PulseDue; when?: keyof typeof WORDS; sx?: Sx }) {
    const words = WORDS[when];
    return (
        <Box data-tip={[`${due.done} of ${due.total}`, `${due.done} ${words.done}`, due.late > 0 ? `${due.late} ${words.late}` : '', COUNTED].join('\n')} sx={{ flex: '2 1 280px', minWidth: 0, p: { xs: '12px 14px', md: '14px 20px 14px 18px' }, ...sx }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: 22, ...type.label }}>
                <Box component="span" sx={{ flex: 1 }}>
                    {words.label}
                </Box>
                {due.late > 0 && <WarnChip>{due.late} late</WarnChip>}
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '16px', mt: '2px' }}>
                <Box component="span" sx={{ whiteSpace: 'nowrap', ...tnum }}>
                    <Box component="span" sx={{ ...type.value, fontSize: '1.75rem', color: dash.ink }}>
                        {due.done}
                    </Box>
                    <Box component="span" sx={{ ...type.label, ml: '6px' }}>
                        of {due.total}
                    </Box>
                </Box>
                <TickBar share={due.total ? due.done / due.total : 0} height={24} sx={{ flex: 1, minWidth: 0 }} />
            </Box>
        </Box>
    );
}
