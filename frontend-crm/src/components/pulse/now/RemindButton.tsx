'use client';

import CheckIcon from '@mui/icons-material/Check';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { Box } from '@mui/material';
import { dash, focusRing, HOVER, plainButton, stillSx } from '@/components/dashboards/kit/dash';
import { clockOf } from '../kit/time';

export interface RemindButtonProps {
    /** Whom, for screen readers. */
    name: string;
    remindedAt: string | null;
    sending: boolean;
    onRemind: () => void;
}

/** Asks somebody to look at their work, with a notification. Once sent it says so, until it can be sent again. */
export function RemindButton({ name, remindedAt, sending, onRemind }: RemindButtonProps) {
    if (remindedAt) {
        return (
            <Box component="span" data-tip={`Reminded at ${clockOf(remindedAt)}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: '5px', minHeight: 28, fontSize: '0.75rem', fontWeight: 600, color: dash.goodText, whiteSpace: 'nowrap' }}>
                <CheckIcon aria-hidden sx={{ fontSize: 15 }} />
                Sent
            </Box>
        );
    }
    return (
        <Box
            component="button"
            type="button"
            disabled={sending}
            aria-label={`Remind ${name}`}
            data-tip="Sends them a notification in the CRM"
            onClick={onRemind}
            sx={{
                ...plainButton,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                minHeight: 28,
                px: '9px',
                borderRadius: '7px',
                border: `1px solid ${dash.lineStrong}`,
                backgroundColor: dash.card,
                color: dash.ink2,
                fontSize: '0.75rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                transition: `border-color ${HOVER}, background-color ${HOVER}, color ${HOVER}`,
                '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                '&:disabled': { opacity: 0.55, cursor: 'default' },
                '@media (pointer: coarse)': { minHeight: 40, px: '14px' },
                ...focusRing,
                ...stillSx,
            }}
        >
            <SendOutlinedIcon aria-hidden sx={{ fontSize: 14 }} />
            Remind
        </Box>
    );
}
