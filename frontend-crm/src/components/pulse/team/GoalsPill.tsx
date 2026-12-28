'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { AppToast } from '@/components/common/AppToast';
import { plural } from '@/components/dashboards/kit/numbers';
import { PillButton } from '../kit/PillButton';

const DailyGoalsDialog = dynamic(() => import('./DailyGoalsDialog').then((m) => m.DailyGoalsDialog), { ssr: false });

/** Opens the daily goals, for who sets somebody's. */
export function GoalsPill() {
    const [open, setOpen] = useState(false);
    const [said, setSaid] = useState<string | null>(null);
    return (
        <>
            <PillButton Icon={FlagOutlinedIcon} tip={'Daily goals\nCalls, meetings and follow-ups'} onClick={() => setOpen(true)}>
                Set goals
            </PillButton>
            {open && <DailyGoalsDialog onSaved={(goals) => setSaid(`Saved ${plural(goals, 'goal')}. Right now shows how far people are with them today.`)} onClose={() => setOpen(false)} />}
            <AppToast open={said !== null} message={said ?? ''} onClose={() => setSaid(null)} />
        </>
    );
}
