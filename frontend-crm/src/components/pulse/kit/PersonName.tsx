import Link from 'next/link';
import { Box } from '@mui/material';
import { dash, ellipsis, focusRing, HOVER, stillSx, type Sx } from '@/components/dashboards/kit/dash';
import type { PulsePerson } from '@/types/pulseScreens.types';
import { personHref } from '../tabs';

/** A person in a list of the Pulse screens; opens their day. `back` is the query of the list. */
export const PersonName = ({ person: { username, name }, back, sx }: { person: Pick<PulsePerson, 'username' | 'name'>; back: string | null; sx?: Sx }) => (
    <Box
        component={Link}
        href={personHref(username, { back })}
        sx={{ fontWeight: 600, color: dash.ink, textDecoration: 'none', borderRadius: '4px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-700)', textDecoration: 'underline' }, ...ellipsis, ...focusRing, ...stillSx, ...sx }}
    >
        {name}
    </Box>
);
