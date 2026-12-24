'use client';

import React from 'react';
import { Box, Button, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { getModuleColor } from '@/theme/moduleColors';
import { inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import {
    FULL_PERMISSIONS,
    OWN_RECORDS_PERMISSIONS,
    PERMISSION_ACTION_LABELS,
    MODULE_RIGHTS,
    PERMISSION_ACTIONS,
    PERMISSION_MODULES,
    levelLabel,
    levelsFor,
    normalizePermissions,
    samePermissions,
    uniformPermissions,
    type AccessLevel,
    type ModulePermissions,
    type PermissionAction,
    type PermissionModuleDef,
    type RolePermissions,
} from '@/utils/permissions';

/** The table's own columns; a module's own rights (MODULE_RIGHTS) share the "Other rights" column. */
const COMMON_ACTIONS = PERMISSION_ACTIONS.filter((action) => !MODULE_RIGHTS.has(action));
const moduleRightsOf = (module: PermissionModuleDef) => module.actions.filter((action) => MODULE_RIGHTS.has(action));

/** One-click starting points for the whole grid. */
const PRESETS: { key: string; label: string; build: () => RolePermissions }[] = [
    { key: 'full', label: 'Full access', build: () => FULL_PERMISSIONS },
    { key: 'own', label: 'Own records', build: () => OWN_RECORDS_PERMISSIONS },
    // Like Own records, widened to the user's security groups (Admin › Security Groups).
    {
        key: 'group',
        label: 'Group records',
        build: () => normalizePermissions({ ...uniformPermissions('group'), referrals: { ...uniformPermissions('group').referrals, view: 'all' } }),
    },
    {
        key: 'view',
        label: 'View only',
        build: () => normalizePermissions(Object.fromEntries(PERMISSION_MODULES.map((m) => [m.key, { view: 'all' }]))),
    },
    { key: 'none', label: 'No access', build: () => uniformPermissions('none') },
];

const headCellSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    color: 'var(--crm-slate-600)',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    whiteSpace: 'nowrap',
    py: 1,
} as const;

/** Text colour of a level in the select: brand for All / Yes, emerald for Group, amber for Own, muted for None / No. */
const levelColor = (level: AccessLevel) =>
    level === 'all'
        ? 'var(--crm-text-blue-700)'
        : level === 'group'
          ? 'var(--crm-emerald-700)'
          : level === 'own'
            ? 'var(--crm-amber-700)'
            : 'var(--mui-palette-text-muted)';

interface LevelSelectProps {
    module: PermissionModuleDef;
    action: PermissionAction;
    value: AccessLevel;
    /** The module's levels: Export follows View, Edit after sub-opportunity follows Edit. */
    perms: ModulePermissions;
    disabled?: boolean;
    onChange: (level: AccessLevel) => void;
    fullWidth?: boolean;
}

function LevelSelect({ module, action, value, perms, disabled, onChange, fullWidth }: LevelSelectProps) {
    const levels = levelsFor(module, action);
    // View is the list only (CRM-480): every action stands on its own, except Export, which exports the list, and Edit
    // after sub-opportunity, which widens Edit (CRM-694).
    const locked = disabled || (action === 'export' && (perms.view ?? 'none') === 'none') || (action === 'editParent' && (perms.edit ?? 'none') === 'none');
    return (
        <TextField
            select
            size="small"
            value={value}
            disabled={locked}
            onChange={(e) => onChange(e.target.value as AccessLevel)}
            sx={{
                ...inputSx,
                width: fullWidth ? '100%' : 96,
                '& .MuiSelect-select': { fontSize: '0.8rem', fontWeight: 600, color: levelColor(value), py: '6px' },
            }}
            slotProps={{ htmlInput: { 'aria-label': `${module.label} ${PERMISSION_ACTION_LABELS[action]}` } }}
        >
            {levels.map((level) => (
                <MenuItem
                    key={level}
                    value={level}
                    sx={{ fontSize: '0.82rem', color: levelColor(level), fontWeight: 600 }}
                >
                    {levelLabel(action, level)}
                </MenuItem>
            ))}
        </TextField>
    );
}

/** A module's identity colour: Sub-opportunities show their opportunity's (as their pages do). */
const dotColor = (module: PermissionModuleDef) => getModuleColor(module.key === 'sub-opportunities' ? 'opportunities' : module.key).main;

/** A module's dot and name. In the table (`noWrap`) the name stays on one line and the column grows to fit it (CRM-491). */
const ModuleName = ({ module, noWrap }: { module: PermissionModuleDef; noWrap?: boolean }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
        <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: dotColor(module) }} />
        <Typography
            component="span"
            sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...(noWrap ? { whiteSpace: 'nowrap' } : { overflowWrap: 'anywhere' }) }}
        >
            {module.label}
        </Typography>
    </Box>
);

export interface PermissionGridProps {
    value: RolePermissions;
    onChange: (next: RolePermissions) => void;
    disabled?: boolean;
}

/**
 * The per-module permission grid of the role editor: a table (modules × View / Create / Edit / Delete / Export /
 * Import / Bulk action, plus Other rights for a module's own rights) from `md` up, one card per module below. Every change is normalized (permissions.ts): View is the module's
 * list only, so the other actions don't follow it, except Export (No while View is None).
 */
export function PermissionGrid({ value, onChange, disabled }: PermissionGridProps) {
    const theme = useTheme();
    const wide = useMediaQuery(theme.breakpoints.up('md'));

    const setLevel = (module: PermissionModuleDef, action: PermissionAction, level: AccessLevel) => {
        const nextModule = { ...value[module.key], [action]: level };
        // Turning View to None turns Export off; raising View again leaves Export No until it is set.
        onChange(normalizePermissions({ ...value, [module.key]: nextModule }));
    };

    // The preset the grid matches right now (none while the modules are mixed), shown as the selected pill.
    const activePreset = React.useMemo(() => PRESETS.find((preset) => samePermissions(value, preset.build()))?.key ?? null, [value]);

    const presets = (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', mr: 0.5 }}>Set every module to:</Typography>
            {PRESETS.map((preset) => {
                const selected = activePreset === preset.key;
                return (
                    <Button
                        key={preset.key}
                        size="small"
                        variant="outlined"
                        disabled={disabled}
                        aria-pressed={selected}
                        onClick={() => onChange(preset.build())}
                        sx={{
                            ...secondaryButtonSx,
                            minHeight: 32,
                            fontSize: '0.78rem',
                            px: 1.25,
                            ...(selected && {
                                borderColor: 'var(--crm-blue-300)',
                                backgroundColor: 'var(--mui-palette-primary-soft)',
                                color: 'var(--crm-text-blue-900)',
                                fontWeight: 700,
                                '&:hover': {
                                    borderColor: 'var(--crm-blue-300)',
                                    backgroundColor: 'var(--mui-palette-primary-soft)',
                                    color: 'var(--crm-text-blue-900)',
                                },
                                '&.Mui-disabled': {
                                    borderColor: 'var(--mui-palette-primary-softBorder)',
                                    backgroundColor: 'var(--mui-palette-primary-soft)',
                                    color: 'var(--crm-text-blue-700)',
                                },
                            }),
                        }}
                    >
                        {preset.label}
                    </Button>
                );
            })}
        </Box>
    );

    const legend = (
        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.6 }}>
            <b>All</b>: every record. <b>Group</b>: records assigned to or created by anyone in the user’s security groups (and their sub-groups;
            set up in Admin › Security Groups). <b>Own</b>: records the user is assigned to or created. <b>None</b>: not allowed. <b>View</b> is the
            module’s list: with View None the list and its menu item are hidden, but Create, Edit, Delete and Import still work, and any
            single record opens from search, links and duplicate checks (a module with every right None is off). Export needs View. <b>Bulk action</b> shows the list’s Bulk action menu (No hides it): its actions still need Edit (Bulk
            update, Mark as Active / Inactive) or Delete (Delete Selected), and each selected record is checked. Create, Export, Import and
            Bulk action are Yes or No. Products have no owner, so they are All or None.
            Sub-opportunities and Documents belong to their opportunity’s owner, so Group and Own look at the opportunity, and{' '}
            <b>Create</b> and <b>Import</b> add to the opportunities the role’s <b>Edit</b> on the same row reaches. Sub-opportunities’ Edit also marks them Closed
            Won, and their <b>Delete</b> frees what they billed. Each opportunity has one document.
            Development Projects add two rights: <b>Send versions</b> (the user can be picked as a project’s Developer) and <b>Test &amp;
            close</b> (tests versions and closes projects). Opportunities add <b>Edit after sub-opportunity</b>: once an opportunity has a
            sub-opportunity, only roles with Yes here can still edit it (it needs Edit).
        </Typography>
    );

    if (!wide) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {presets}
                {legend}
                {PERMISSION_MODULES.map((module) => {
                    const perms = value[module.key];
                    return (
                        <Box
                            key={module.key}
                            sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', p: 1.5, backgroundColor: 'var(--mui-palette-background-paper)' }}
                        >
                            <ModuleName module={module} />
                            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1.25, mt: 1.25 }}>
                                {module.actions.map((action) => (
                                    <Box key={action} sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--crm-slate-600)', mb: 0.4, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                            {PERMISSION_ACTION_LABELS[action]}
                                        </Typography>
                                        <LevelSelect
                                            module={module}
                                            action={action}
                                            value={perms[action] ?? 'none'}
                                            perms={perms}
                                            disabled={disabled}
                                            onChange={(level) => setLevel(module, action, level)}
                                            fullWidth
                                        />
                                    </Box>
                                ))}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {presets}
            {legend}
            <TableContainer sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 1180 }}>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={{ ...headCellSx, minWidth: 170 }}>Module</TableCell>
                            {COMMON_ACTIONS.map((action) => (
                                <TableCell key={action} sx={headCellSx} align="center">
                                    {PERMISSION_ACTION_LABELS[action]}
                                </TableCell>
                            ))}
                            <TableCell sx={headCellSx}>Other rights</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {PERMISSION_MODULES.map((module) => {
                            const perms = value[module.key];
                                    return (
                                <TableRow key={module.key} sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' }, '&:last-child td': { borderBottom: 0 } }}>
                                    <TableCell sx={{ py: 0.75, borderColor: 'var(--mui-palette-border-light)', whiteSpace: 'nowrap' }}>
                                        <ModuleName module={module} noWrap />
                                    </TableCell>
                                    {COMMON_ACTIONS.map((action) => (
                                        <TableCell key={action} align="center" sx={{ py: 0.75, borderColor: 'var(--mui-palette-border-light)' }}>
                                            {module.actions.includes(action) ? (
                                                <LevelSelect
                                                    module={module}
                                                    action={action}
                                                    value={perms[action] ?? 'none'}
                                                    perms={perms}
                                                    disabled={disabled}
                                                    onChange={(level) => setLevel(module, action, level)}
                                                />
                                            ) : (
                                                <Box component="span" title="This module has no such action" sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '0.85rem' }}>
                                                    —
                                                </Box>
                                            )}
                                        </TableCell>
                                    ))}
                                    <TableCell sx={{ py: 0.75, borderColor: 'var(--mui-palette-border-light)' }}>
                                        {moduleRightsOf(module).length ? (
                                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                                {moduleRightsOf(module).map((action) => (
                                                    <Box key={action} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                                                        <Typography component="span" sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-slate-600)', whiteSpace: 'nowrap' }}>
                                                            {PERMISSION_ACTION_LABELS[action]}
                                                        </Typography>
                                                        <LevelSelect
                                                            module={module}
                                                            action={action}
                                                            value={perms[action] ?? 'none'}
                                                            perms={perms}
                                                            disabled={disabled}
                                                            onChange={(level) => setLevel(module, action, level)}
                                                        />
                                                    </Box>
                                                ))}
                                            </Box>
                                        ) : (
                                            <Box component="span" title="This module has no rights of its own" sx={{ color: 'var(--mui-palette-text-muted)', fontSize: '0.85rem' }}>
                                                —
                                            </Box>
                                        )}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            </TableContainer>
        </Box>
    );
}
