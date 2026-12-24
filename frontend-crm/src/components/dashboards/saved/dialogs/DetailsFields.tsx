'use client';

import { useEffect, useId, type Key, type ReactNode, type RefObject } from 'react';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { Autocomplete, Box, Checkbox, MenuItem, TextField, useMediaQuery } from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { fieldLabelSx } from '@/components/reports/reportUi';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useReportShareRoles } from '@/hooks/queries/useReports';
import type { DashboardDto, DefaultPeriodPreset } from '@/types/dashboard.types';
import { DEFAULT_PERIOD_OPTIONS, presetLabel } from '../../filters/dashboardFilters';
import { Segmented } from '../../kit/Card';
import { dash, focusRing, plainButton, type, type Sx } from '../../kit/dash';

/** What a dashboard is called, who sees it and what it opens on. */
export interface Details {
    name: string;
    scope: 'personal' | 'role';
    roleIds: number[];
    /** Null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    description: string;
}

/** Longest name the server takes. */
export const NAME_MAX = 120;

/** A name as the one line at the top of the page says it. */
export const saidName = (name: string) => (name.length > 48 ? `${name.slice(0, 47).trimEnd()}…` : name);

export const detailsOf = (dashboard: DashboardDto): Details => ({
    name: dashboard.name,
    scope: dashboard.scope === 'role' ? 'role' : 'personal',
    roleIds: dashboard.roleIds,
    defaultPeriod: dashboard.defaultPeriod,
    description: dashboard.description ?? '',
});

/** The fields under each other, with room for the ring of a focused one at the edges of the scrolling part. */
export const formSx: Sx = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: '16px', py: '4px' };

/** A field's label, with what there is to know about it behind a small mark. */
export function Label({ htmlFor, tip, children }: { htmlFor?: string; tip?: string; children: string }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', height: 20, mb: '4px' }}>
            <Box component={htmlFor ? 'label' : 'span'} htmlFor={htmlFor} sx={{ ...fieldLabelSx, mb: 0 }}>
                {children}
            </Box>
            {tip && (
                // As large as a finger needs, though only the mark shows.
                <Box component="span" role="img" tabIndex={0} aria-label={tip.replace(/\.?\n/g, '. ')} data-tip={tip} sx={{ width: 32, height: 32, m: '-6px', display: 'grid', placeItems: 'center', borderRadius: '10px', cursor: 'help', color: dash.muted, ...focusRing }}>
                    <InfoOutlinedIcon sx={{ fontSize: 14 }} />
                </Box>
            )}
        </Box>
    );
}

export interface NameFieldProps {
    ref: RefObject<HTMLInputElement | null>;
    value: string;
    onChange: (name: string) => void;
    /** It was left empty. */
    missing: boolean;
    /** The name is only a suggestion: it is selected, so that typing replaces it. */
    suggested?: boolean;
    /** Not the first thing on a phone, where the keyboard would cover the other fields. */
    patient?: boolean;
}

/** The one thing a dashboard can't do without: the dialog opens with the cursor in it. */
export function NameField({ ref, value, onChange, missing, suggested = false, patient = false }: NameFieldProps) {
    const id = useId();
    const touch = useMediaQuery('(pointer: coarse)', { noSsr: true });
    const wait = patient && touch;
    useEffect(() => {
        const input = ref.current;
        if (!input || wait) return;
        input.focus();
        input.setSelectionRange(suggested ? 0 : input.value.length, input.value.length);
    }, [ref, suggested, wait]);
    return (
        <Box>
            <Label htmlFor={id}>Name</Label>
            <TextField
                id={id}
                inputRef={ref}
                fullWidth
                size="small"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                error={missing}
                helperText={missing ? 'Give the dashboard a name.' : undefined}
                slotProps={{ htmlInput: { maxLength: NAME_MAX, autoComplete: 'off' } }}
                sx={{ ...inputSx, '& .MuiOutlinedInput-root.Mui-error .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-error-main)' } }}
            />
        </Box>
    );
}

const AUDIENCE = [
    { key: 'personal', label: 'Just me' },
    { key: 'role', label: 'People in roles' },
] as const;

/** Whether only its owner or the people of some roles see a new dashboard. It can't be changed later. */
export const AudienceField = ({ value, onChange }: { value: Details['scope']; onChange: (scope: Details['scope']) => void }) => (
    <Box>
        <Label>Who sees it</Label>
        <Segmented label="Who sees it" items={AUDIENCE} value={value} onChange={onChange} sx={{ display: 'flex', minHeight: 37, '& > button': { flex: '1 1 auto', justifyContent: 'center' } }} />
    </Box>
);

/** Its entry for no period. */
const ALL_TIME = 'all';

export function OpensOnField({ value, onChange }: { value: Details['defaultPeriod']; onChange: (period: Details['defaultPeriod']) => void }) {
    const id = useId();
    return (
        <Box>
            <Label htmlFor={id} tip={'The period it starts with\nAnyone can pick another one on the page.'}>
                Opens on
            </Label>
            <TextField id={id} select fullWidth size="small" value={value ?? ALL_TIME} slotProps={{ select: { clearTo: ALL_TIME } }} onChange={(event) => onChange(event.target.value === ALL_TIME ? null : (event.target.value as DefaultPeriodPreset))} sx={inputSx}>
                {DEFAULT_PERIOD_OPTIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                        {option.label}
                    </MenuItem>
                ))}
                <MenuItem value={ALL_TIME}>{presetLabel('all')}</MenuItem>
            </TextField>
        </Box>
    );
}

const ROLES_TIP = 'It becomes their dashboard\nThey open on it unless they chose another one, and can arrange it for themselves. Dashlets you lock stay.\nEveryone sees only the records their own role shows them.';

/** The roles whose people see a role dashboard. */
export function RolesField({ value, onChange }: { value: number[]; onChange: (roleIds: number[]) => void }) {
    const id = useId();
    const roles = useReportShareRoles(true);
    const options = roles.data ?? [];
    const picked = options.filter((role) => value.includes(role.id));
    let note: ReactNode = null;
    if (roles.isError) {
        note = (
            <>
                Couldn’t read the roles.{' '}
                <Box component="button" type="button" onClick={() => void roles.refetch()} sx={{ ...plainButton, fontWeight: 600, color: dash.accentText, borderRadius: '6px', '&:hover': { textDecoration: 'underline' } }}>
                    Try again
                </Box>
            </>
        );
    } else if (roles.data && !picked.length) note = 'Only admins see it until a role is picked.';
    return (
        <Box>
            <Label htmlFor={id} tip={ROLES_TIP}>
                Roles
            </Label>
            <Autocomplete
                id={id}
                multiple
                disableCloseOnSelect
                size="small"
                options={options}
                value={picked}
                loading={roles.isPending}
                getOptionLabel={(role) => role.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                onChange={(_event, next) => onChange(next.map((role) => role.id))}
                renderOption={(props, role, { selected }) => {
                    const { key, ...rest } = props as typeof props & { key: Key };
                    return (
                        <li key={key} {...rest}>
                            <Checkbox size="small" checked={selected} sx={{ mr: 1, p: '2px' }} />
                            {role.name}
                        </li>
                    );
                }}
                renderInput={(params) => <TextField {...params} placeholder={picked.length ? '' : 'Pick roles'} sx={inputSx} />}
                slotProps={{ listbox: { sx: { fontSize: '0.85rem' } } }}
            />
            {note && <Box sx={{ ...type.small, mt: '6px' }}>{note}</Box>}
        </Box>
    );
}

export function DescriptionField({ value, onChange }: { value: string; onChange: (text: string) => void }) {
    const id = useId();
    return (
        <Box>
            <Label htmlFor={id}>Description</Label>
            <LongTextInput label="Description" value={value} onChange={onChange} htmlInputProps={{ id }} crmFieldStyle={false} sx={inputSx} />
        </Box>
    );
}
