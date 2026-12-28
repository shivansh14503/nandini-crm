import { Box } from '@mui/material';
import { dash, ellipsis, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseListedPerson } from '@/types/pulseScreens.types';
import { PersonName } from './PersonName';

/** Somebody in a list of what was done; who left has no day to open. */
export const ListedName = ({ person, back, sx }: { person: PulseListedPerson; back: string | null; sx?: Sx }) =>
    person.active ? (
        <PersonName person={person} back={back} sx={sx} />
    ) : (
        <Box component="span" data-tip="They no longer use the CRM" sx={{ color: dash.muted, ...ellipsis, ...sx }}>
            {person.name} (left)
        </Box>
    );
