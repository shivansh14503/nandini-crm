import Link from 'next/link';
import { Box } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, focusRing, HOVER, stillSx, type } from '@/components/dashboards/kit/dash';
import { ROUTES } from '@/config/constants';
import type { EmployeeRow } from '@/types/employee360.types';

/** Somebody in a list, with a line under their name; opens their page. */
export const EmployeeName = ({ person: { username, name, photoUrl }, about }: { person: EmployeeRow['person']; about: string }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
        <UserAvatar name={name} photoUrl={photoUrl} size={32} />
        <Box sx={{ minWidth: 0 }}>
            <Box data-tip={name} sx={{ ...ellipsis, fontSize: '0.8125rem', lineHeight: 1.45 }}>
                <Box component={Link} href={ROUTES.EMPLOYEE(username)} sx={{ fontWeight: 600, color: 'var(--crm-text-blue-700)', textDecoration: 'none', borderRadius: '4px', transition: `color ${HOVER}`, '&:hover': { color: 'var(--crm-text-blue-600)', textDecoration: 'underline' }, ...focusRing, ...stillSx }}>
                    {name}
                </Box>
            </Box>
            <Box data-tip={about} sx={{ ...type.small, color: dash.ink2, ...ellipsis }}>{about}</Box>
        </Box>
    </Box>
);
