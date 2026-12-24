'use client';

import { useState } from 'react';
import { Box, Button, Collapse, Skeleton, Typography } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { usePulseNoticePeople } from '@/hooks/queries/usePulse';
import { SettingRow } from './SettingRows';

/** How many people accepted the notice as it is saved now, and who hasn't yet. */
export function NoticeStatus() {
    const { data: people, isError } = usePulseNoticePeople(true);
    const [open, setOpen] = useState(false);
    if (isError) return null;
    const waiting = people?.filter((person) => !person.acceptedAt) ?? [];
    return (
        <Box sx={{ borderTop: '1px solid var(--mui-palette-border-light)' }}>
            <SettingRow label={people ? `Accepted by ${people.length - waiting.length} of ${people.length}` : 'Accepted by'}>
                {!people ? (
                    <Skeleton width={90} />
                ) : (
                    waiting.length > 0 && (
                        <Button variant="outlined" size="small" aria-expanded={open} onClick={() => setOpen(!open)} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                            {open ? 'Hide' : `See who hasn’t`}
                        </Button>
                    )
                )}
            </SettingRow>
            <Collapse in={open && waiting.length > 0} unmountOnExit>
                <Box component="ul" sx={{ listStyle: 'none', m: 0, px: 2, pb: 1.75, maxHeight: 280, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 190px), 1fr))', gap: '8px 16px' }}>
                    {waiting.map((person) => (
                        <Box component="li" key={person.username} sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                            <UserAvatar name={person.name} photoUrl={person.photoUrl} size={26} />
                            <Typography noWrap title={person.name} sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-primary)' }}>
                                {person.name}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            </Collapse>
        </Box>
    );
}
