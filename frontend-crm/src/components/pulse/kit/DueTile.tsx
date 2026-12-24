import { Box } from '@mui/material';
import { dash, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { TickBar } from '@/components/dashboards/kit/TickBar';
import type { PulseDue } from '@/types/pulseScreens.types';
import { WarnChip } from './marks';

const COUNTED = 'Follow-ups, tasks, calls, meetings and tickets';

/** Work with a date: what is done of what was due today, or on another day, and what is late. */
export function DueTile({ due, isToday = true, sx }: { due: PulseDue; isToday?: boolean; sx?: Sx }) {
    return (
        <Box data-tip={`${COUNTED}\n${isToday ? 'Done of those due today' : 'Done by the end of the day, of those due on it'}`} sx={{ flex: '2 1 280px', minWidth: 0, p: { xs: '12px 14px', md: '14px 20px 14px 18px' }, ...sx }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: 22, ...type.label }}>
                <Box component="span" sx={{ flex: 1 }}>
                    {isToday ? 'Due today' : 'Due that day'}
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
