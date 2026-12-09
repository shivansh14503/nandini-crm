'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Button, Snackbar } from '@mui/material';
import ScheduleSendOutlinedIcon from '@mui/icons-material/ScheduleSendOutlined';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import type { ScheduleTargetPreset } from '@/types/reportSchedule.types';
import { ScheduleDialog } from './ScheduleDialog';

/** "Schedule" on a saved or standard report or a dashboard (RPT-04): opens the schedule dialog with it picked. */
export function ScheduleButton({ preset, disabled }: { preset: ScheduleTargetPreset; disabled?: boolean }) {
    const [open, setOpen] = useState(false);
    const [saved, setSaved] = useState(false);
    return (
        <>
            <Button variant="outlined" startIcon={<ScheduleSendOutlinedIcon />} disabled={disabled} onClick={() => setOpen(true)} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                Schedule
            </Button>
            {open && <ScheduleDialog schedule={null} preset={preset} onClose={() => setOpen(false)} onSaved={() => setSaved(true)} />}
            <Snackbar open={saved} autoHideDuration={6000} onClose={() => setSaved(false)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
                <Alert
                    severity="success"
                    onClose={() => setSaved(false)}
                    action={
                        <Button component={Link} href={`${ROUTES.REPORTS}?tab=scheduled`} size="small" sx={{ color: 'inherit', fontWeight: 700 }}>
                            View
                        </Button>
                    }
                >
                    Scheduled. It is listed under Reports › Scheduled.
                </Alert>
            </Snackbar>
        </>
    );
}
