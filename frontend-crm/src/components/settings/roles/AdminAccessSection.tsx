'use client';

import React from 'react';
import { Box, Checkbox, FormControlLabel, Radio, RadioGroup, Tooltip, Typography } from '@mui/material';
import { ADMIN_AREAS, type AdminAreaKey } from '@/config/adminPages';
import type { AdminAccessMode } from './adminAccess';

const NOT_HELD_HINT = 'You don’t have this admin area yourself, so you can’t give it to a role.';
const FULL_NOT_HELD_HINT = 'Only a full admin can make a role a full admin.';

/** A choice's title and one-line explanation. */
function ChoiceLabel({ title, description }: { title: string; description: string }) {
    return (
        <Box sx={{ minWidth: 0, py: 0.5 }}>
            <Typography sx={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--crm-slate-900)', lineHeight: 1.35 }}>{title}</Typography>
            <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.4 }}>{description}</Typography>
        </Box>
    );
}

const labelSx = { alignItems: 'flex-start', mx: 0, gap: 0.5, '& .MuiRadio-root, & .MuiCheckbox-root': { mt: 0.25 } } as const;

/** Wraps a disabled choice in a tooltip saying why (a disabled input fires no hover events itself). */
function WhyDisabled({ hint, children }: { hint: string | null; children: React.ReactElement }) {
    if (!hint) return children;
    return (
        <Tooltip title={hint} placement="top-start">
            <Box component="span" sx={{ display: 'block', minWidth: 0 }}>
                {children}
            </Box>
        </Tooltip>
    );
}

/**
 * Admin › Roles editor: which parts of Admin the role opens (SEC-10). No admin access, Full admin (every area, new ones
 * included) or some areas, one checkbox per area of the admin home. An admin who isn't a full admin can't grant Full
 * admin or an area they don't hold themselves (the API refuses it too); those choices are disabled with the reason.
 */
export function AdminAccessSection({
    mode,
    ticked,
    onModeChange,
    onTickedChange,
    disabled,
    actor,
    error,
}: {
    mode: AdminAccessMode;
    ticked: readonly AdminAreaKey[];
    onModeChange: (mode: AdminAccessMode) => void;
    onTickedChange: (areas: AdminAreaKey[]) => void;
    disabled: boolean;
    /** The signed-in admin's own admin access: what they may grant. */
    actor: { fullAdmin: boolean; areas: readonly AdminAreaKey[] };
    /** The API's field error on `adminAreas` (last full admin, your own access, nothing ticked). */
    error?: string;
}) {
    const fullNotHeld = !actor.fullAdmin;
    const toggle = (key: AdminAreaKey, on: boolean) => onTickedChange(on ? [...ticked, key] : ticked.filter((k) => k !== key));

    return (
        <Box
            sx={{
                minWidth: 0,
                p: 1.5,
                borderRadius: '10px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: 'var(--mui-palette-background-subtle)',
            }}
        >
            <Typography id="role-admin-access-title" sx={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                Admin access
            </Typography>
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mb: 0.5 }}>
                Which parts of Admin the role opens. Record access still follows the module permissions below.
            </Typography>
            <RadioGroup value={mode} onChange={(e) => onModeChange(e.target.value as AdminAccessMode)} aria-labelledby="role-admin-access-title">
                <FormControlLabel
                    value="none"
                    disabled={disabled}
                    control={<Radio size="small" />}
                    label={<ChoiceLabel title="No admin access" description="The Admin panel stays hidden." />}
                    sx={labelSx}
                />
                <WhyDisabled hint={fullNotHeld && !disabled ? FULL_NOT_HELD_HINT : null}>
                    <FormControlLabel
                        value="full"
                        disabled={disabled || fullNotHeld}
                        control={<Radio size="small" />}
                        label={<ChoiceLabel title="Full admin" description="Every area of Admin, including areas added later." />}
                        sx={labelSx}
                    />
                </WhyDisabled>
                <FormControlLabel
                    value="some"
                    disabled={disabled}
                    control={<Radio size="small" />}
                    label={<ChoiceLabel title="Some areas" description="Only the areas ticked below, for example Users and security for HR." />}
                    sx={labelSx}
                />
            </RadioGroup>

            {mode === 'some' && (
                <Box
                    role="group"
                    aria-label="Admin areas"
                    sx={{
                        mt: 0.75,
                        pl: { xs: 0, sm: 3.5 },
                        display: 'grid',
                        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
                        columnGap: 2,
                        rowGap: 0.25,
                    }}
                >
                    {ADMIN_AREAS.map((area) => {
                        const checked = ticked.includes(area.key);
                        // An area the admin doesn't hold can still be unticked (a duplicated role), never ticked.
                        const notHeld = !checked && !actor.fullAdmin && !actor.areas.includes(area.key);
                        return (
                            <WhyDisabled key={area.key} hint={notHeld && !disabled ? NOT_HELD_HINT : null}>
                                <FormControlLabel
                                    disabled={disabled || notHeld}
                                    control={<Checkbox size="small" checked={checked} onChange={(e) => toggle(area.key, e.target.checked)} />}
                                    label={<ChoiceLabel title={area.title} description={area.description} />}
                                    sx={labelSx}
                                />
                            </WhyDisabled>
                        );
                    })}
                </Box>
            )}

            {error && (
                <Typography role="alert" sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)', mt: 0.75 }}>
                    {error}
                </Typography>
            )}
        </Box>
    );
}
