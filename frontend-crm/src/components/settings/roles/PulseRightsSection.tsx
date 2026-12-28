'use client';

import { Box, MenuItem, TextField, Typography } from '@mui/material';
import { inputSx, LabeledSwitch } from '@/components/settings/form-customization/builderUi';
import { PULSE_VIEWS, type PulseRights, type PulseView } from '@/types/role.types';

const VIEW_LABELS: Record<PulseView, string> = { all: 'Everyone', team: 'People who report to them', none: 'Nobody' };

export interface PulseRightsSectionProps {
    value: PulseRights;
    onChange: (value: PulseRights) => void;
    disabled: boolean;
    /** The signed-in admin may give a role that sees everyone (the API refuses it otherwise). */
    mayGiveEveryone: boolean;
    /** The API's field error on `pulse`. */
    error?: string;
}

/** Admin › Roles editor: whose activity the role sees in Pulse, and whether it may export it (CRM-711) and see where they are (CRM-728). */
export function PulseRightsSection({ value, onChange, disabled, mayGiveEveryone, error }: PulseRightsSectionProps) {
    const seesNobody = value.view === 'none';
    return (
        <Box>
            <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)', mb: 0.25 }}>Pulse</Typography>
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                Whose activity people with this role see. Never that of somebody above them: only a Super Admin sees a Super Admin, and nobody sees their own managers. Everything they look at is kept in Pulse › View log.
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: '8px 24px' }}>
                <TextField
                    select
                    size="small"
                    label="Sees the activity of"
                    value={value.view}
                    onChange={(event) => {
                        const view = event.target.value as PulseView;
                        onChange({ view, export: view !== 'none' && value.export, location: view !== 'none' && value.location });
                    }}
                    disabled={disabled}
                    error={Boolean(error)}
                    helperText={error || ' '}
                    slotProps={{ select: { clearTo: 'none' } }}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 280 }, maxWidth: '100%' }}
                >
                    {PULSE_VIEWS.map((view) => (
                        <MenuItem key={view} value={view} disabled={view === 'all' && !mayGiveEveryone}>
                            {VIEW_LABELS[view]}
                            {view === 'all' && !mayGiveEveryone && ' (your own role doesn’t)'}
                        </MenuItem>
                    ))}
                </TextField>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 40 }}>
                    <LabeledSwitch label="Can export it" checked={value.export} disabled={disabled || seesNobody} onChange={(mayExport) => onChange({ ...value, export: mayExport })} />
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>Can export it</Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 40 }}>
                    <LabeledSwitch label="Can see their location" checked={value.location} disabled={disabled || seesNobody} onChange={(location) => onChange({ ...value, location })} />
                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>Can see and ping their location</Typography>
                </Box>
            </Box>
        </Box>
    );
}
