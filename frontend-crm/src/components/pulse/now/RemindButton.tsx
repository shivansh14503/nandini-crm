'use client';

import CheckIcon from '@mui/icons-material/Check';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { Box } from '@mui/material';
import { dash, type Sx } from '@/components/dashboards/kit/dash';
import { RowButton } from '../kit/RowButton';
import { clockOf } from '../kit/time';

export interface RemindButtonProps {
    /** Whom, for screen readers. */
    name: string;
    remindedAt: string | null;
    sending: boolean;
    onRemind: () => void;
    sx?: Sx;
}

/** Asks somebody to look at their work, with a notification. Once sent it says so, until it can be sent again. */
export function RemindButton({ name, remindedAt, sending, onRemind, sx }: RemindButtonProps) {
    if (remindedAt) {
        return (
            <Box component="span" data-tip={`Reminded at ${clockOf(remindedAt)}`} sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', minHeight: 28, fontSize: '0.75rem', fontWeight: 600, color: dash.goodText, whiteSpace: 'nowrap', ...sx }}>
                <CheckIcon aria-hidden sx={{ fontSize: 15 }} />
                Sent
            </Box>
        );
    }
    return (
        <RowButton Icon={SendOutlinedIcon} label={`Remind ${name}`} tip={'Remind them\nSends a notification in the CRM about the work that is late or due'} disabled={sending} onClick={onRemind} sx={sx}>
            Remind
        </RowButton>
    );
}
