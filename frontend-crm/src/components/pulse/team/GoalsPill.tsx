'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { Box } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { pillSx } from '@/components/dashboards/filters/pill';
import { dash, focusRing } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';

const DailyGoalsDialog = dynamic(() => import('./DailyGoalsDialog').then((m) => m.DailyGoalsDialog), { ssr: false });

/** Opens the daily goals, for who sets somebody's. */
export function GoalsPill() {
    const [open, setOpen] = useState(false);
    const [said, setSaid] = useState<string | null>(null);
    return (
        <>
            <Box
                component="button"
                type="button"
                onClick={() => setOpen(true)}
                data-tip={'Daily goals\nCalls, meetings and follow-ups'}
                sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', gap: '7px', px: '12px', flexShrink: 0, whiteSpace: 'nowrap', ...focusRing }}
            >
                <FlagOutlinedIcon aria-hidden sx={{ fontSize: 18, color: dash.muted }} />
                Set goals
            </Box>
            {open && <DailyGoalsDialog onSaved={(goals) => setSaid(`Saved ${plural(goals, 'goal')}. Right now shows how far people are with them today.`)} onClose={() => setOpen(false)} />}
            <AppToast open={said !== null} message={said ?? ''} onClose={() => setSaid(null)} />
        </>
    );
}
