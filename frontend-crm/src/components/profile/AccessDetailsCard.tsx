'use client';

import { Box } from '@mui/material';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { ReadOnlyField } from '@/components/forms/ReadOnlyField';
import type { ProfileDto } from '@/types/profile.types';
import { ProfileCard } from './profileUi';

/** My Profile › Access: how the user signs in, what their role lets them do and who they report to (admin-managed). */
export function AccessDetailsCard({ profile }: { profile: ProfileDto }) {
    return (
        <ProfileCard
            id="access-details"
            icon={<AdminPanelSettingsOutlinedIcon fontSize="small" />}
            title="Access"
            description={
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    <InfoOutlinedIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)' }} />
                    Ask an admin to change these.
                </Box>
            }
        >
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 3, rowGap: 2.25 }}>
                <ReadOnlyField label="Username" value={profile.username} copyable />
                <ReadOnlyField label="Role" value={profile.role} />
                <ReadOnlyField label="Reports to" value={profile.reportsTo?.name ?? ''} />
            </Box>
        </ProfileCard>
    );
}
