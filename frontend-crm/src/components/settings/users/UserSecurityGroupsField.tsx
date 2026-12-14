'use client';

import React, { useMemo } from 'react';
import { useController } from 'react-hook-form';
import { Autocomplete, Box, Chip, TextField, Typography } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { flattenTree } from '@/components/settings/security-groups/securityGroupTree';
import { useSecurityGroups } from '@/hooks/queries/useSecurityGroups';
import type { AdminUserGroupRef } from '@/types/userAdmin.types';
import type { UserFormData } from '@/validations/userAdmin.schema';

interface GroupOption extends AdminUserGroupRef {
    depth: number;
}

const hintSx = { fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

const chipSx = (active: boolean) =>
    ({
        maxWidth: '100%',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        border: '1px solid var(--mui-palette-primary-softBorder)',
        color: active ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-muted)',
        fontWeight: 600,
    }) as const;

const groupLabel = (g: AdminUserGroupRef) => (g.isActive ? g.name : `${g.name} (archived)`);

/**
 * The user's security groups in the Add / Edit user drawer (SEC-11a): the form's `groupIds`, saved with the other fields
 * by Save changes / Add user (CRM-499). New picks are active groups only, and only for an active user; archived groups
 * they are in stay listed. Read-only chips when the admin may not manage the user.
 */
export function UserSecurityGroupsField({
    savedGroups,
    userActive,
    lockedReason,
    disabled,
}: {
    /** The groups the user is in now (none on Add user). */
    savedGroups: readonly AdminUserGroupRef[];
    userActive: boolean;
    lockedReason: string | null;
    disabled?: boolean;
}) {
    const groups = useSecurityGroups();
    const { field, fieldState } = useController<UserFormData, 'groupIds'>({ name: 'groupIds' });
    const savedIds = useMemo(() => savedGroups.map((g) => g.id), [savedGroups]);

    const options = useMemo<GroupOption[]>(() => {
        const list = flattenTree(groups.data ?? []).map(({ group, depth }) => ({ id: group.id, name: group.name, isActive: group.isActive, depth }));
        // A group the list doesn't hold (deleted meanwhile, or the groups failed to load) still shows while selected.
        for (const g of savedGroups) if (!list.some((o) => o.id === g.id)) list.push({ ...g, depth: 0 });
        return list;
    }, [groups.data, savedGroups]);
    const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
    const selected = field.value.map((id) => byId.get(id)).filter((o): o is GroupOption => Boolean(o));

    if (lockedReason) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                {savedGroups.length === 0 ? (
                    <Typography sx={hintSx}>In no security group.</Typography>
                ) : (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {savedGroups.map((g) => (
                            <Chip key={g.id} size="small" label={groupLabel(g)} sx={chipSx(g.isActive)} />
                        ))}
                    </Box>
                )}
                <Typography sx={hintSx}>{lockedReason}, so their groups can only be viewed here.</Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Autocomplete
                multiple
                size="small"
                options={options}
                value={selected}
                loading={groups.isLoading}
                disabled={disabled}
                disableCloseOnSelect
                filterSelectedOptions
                isOptionEqualToValue={(a, b) => a.id === b.id}
                getOptionLabel={groupLabel}
                // New picks: active groups, for an active user. Groups they are in stay (and can be removed).
                getOptionDisabled={(o) => !savedIds.includes(o.id) && (!o.isActive || !userActive)}
                onChange={(_e, next) => field.onChange(next.map((g) => g.id))}
                onBlur={field.onBlur}
                noOptionsText={groups.isError ? 'Could not load the groups' : 'No group matches'}
                renderOption={(props, o) => {
                    const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: React.Key };
                    return (
                        <Box component="li" key={key} {...rest} sx={{ display: 'flex', alignItems: 'center', minHeight: 36, py: 0.5, fontSize: '0.84rem' }}>
                            <Box component="span" sx={{ pl: o.depth * 2, minWidth: 0, overflowWrap: 'anywhere', color: o.isActive ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-muted)' }}>
                                {o.depth > 0 ? '└ ' : ''}
                                {groupLabel(o)}
                            </Box>
                        </Box>
                    );
                }}
                renderValue={(value, getItemProps) =>
                    value.map((g, index) => {
                        const { key, ...itemProps } = getItemProps({ index });
                        return <Chip key={key} {...itemProps} size="small" label={groupLabel(g)} sx={chipSx(g.isActive)} />;
                    })
                }
                renderInput={(params) => (
                    <TextField
                        {...params}
                        inputRef={field.ref}
                        label="Security groups"
                        placeholder={selected.length ? '' : userActive ? 'Add groups' : 'In no group'}
                        error={Boolean(fieldState.error)}
                        helperText={fieldState.error?.message}
                        sx={inputSx}
                    />
                )}
            />
            <Typography sx={hintSx}>
                Groups decide who sees this person&apos;s records under the Group access level. Saved with the other details.
                {userActive ? '' : ' Inactive users can’t join groups; you can still remove them.'}
            </Typography>
        </Box>
    );
}
