'use client';

import { Button, Tooltip } from '@mui/material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { Contact360 } from '@/types/customer360.types';
import { telHref } from '@/utils/contactLinks';
import { useEmailDesk } from './EmailDesk';

const buttonSx = { ...secondaryButtonSx, height: 36, borderColor: 'var(--mui-palette-border-main)' } as const;

/** Call and Email in the header of an organization: its main contact, or else the first of its people. */
export function MainContactActions({ people }: { people: readonly Contact360[] | null | undefined }) {
    const { write, desk } = useEmailDesk();
    // The main one stands first, those who left the job last.
    const person = people?.[0];
    if (!person || person.left) return null;
    const { id, name, phone, canEmail } = person;
    const call = telHref(phone);
    return (
        <>
            {call && (
                <Tooltip title={`Call ${name}, ${phone}`}>
                    <Button component="a" href={call} variant="outlined" startIcon={<CallOutlinedIcon sx={{ fontSize: 16 }} />} aria-label={`Call ${name}`} sx={buttonSx}>
                        Call
                    </Button>
                </Tooltip>
            )}
            {canEmail && (
                <Tooltip title={`Email ${name}`}>
                    <Button onClick={() => write({ module: 'contacts', id })} variant="outlined" startIcon={<MailOutlinedIcon sx={{ fontSize: 16 }} />} aria-label={`Email ${name}`} sx={buttonSx}>
                        Email
                    </Button>
                </Tooltip>
            )}
            {desk}
        </>
    );
}
