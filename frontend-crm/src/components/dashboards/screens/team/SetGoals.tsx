'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import { Box } from '@mui/material';
import { useDashboards } from '@/hooks/queries/useDashboards';
import { dash, HOVER, plainButton } from '../../kit/dash';

const SetGoalsDialog = dynamic(() => import('../../saved/SetGoalsDialog').then((m) => m.SetGoalsDialog), { ssr: false });

/** What can be done about people behind their goals: the goals themselves, for whoever may set them. A narrow card may hide the word (`.word`). */
export function SetGoals() {
    const [open, setOpen] = useState(false);
    if (!useDashboards().data?.canSetGoals) return null;
    return (
        <>
            <Box
                component="button"
                type="button"
                data-press
                onClick={() => setOpen(true)}
                aria-label="Set goals"
                data-tip={'Monthly goals\nWon value, new leads, activities done'}
                sx={{
                    ...plainButton,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    minHeight: 34,
                    px: '10px',
                    borderRadius: '10px',
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    whiteSpace: 'nowrap',
                    color: dash.ink2,
                    transition: `background-color ${HOVER}, color ${HOVER}`,
                    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                }}
            >
                <FlagOutlinedIcon aria-hidden sx={{ fontSize: 16 }} />
                <span className="word">Set goals</span>
            </Box>
            {open && <SetGoalsDialog onClose={() => setOpen(false)} />}
        </>
    );
}
