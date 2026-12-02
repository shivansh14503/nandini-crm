'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Autocomplete, Box, Button, Chip, CircularProgress, TextField, Typography } from '@mui/material';
import { errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { flattenTree } from '@/components/settings/security-groups/securityGroupTree';
import { useSecurityGroups } from '@/hooks/queries/useSecurityGroups';
import { useSetUserSecurityGroups } from '@/hooks/queries/useUserAdmin';
import { ApiClientError } from '@/services/apiClient';
import type { AdminUserDto, AdminUserGroupRef } from '@/types/userAdmin.types';
import { apiFieldErrors } from './userAdminUi';

const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && [...a].sort((x, y) => x - y).join(',') === [...b].sort((x, y) => x - y).join(',');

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
 * The user's security groups in the user drawer (SEC-11a), saved on their own ("Save groups", PUT
 * /:id/security-groups) apart from the user form. New picks are active groups only, and only for an active user;
 * archived groups they are in stay listed. Read-only chips when the admin may not manage the user. `onDirtyChange` tells
 * the drawer while picks are unsaved, so its leave guard and discard prompt cover them.
 */
export function UserSecurityGroupsField({
    user,
    lockedReason,
    onDirtyChange,
}: {
    user: AdminUserDto;
    lockedReason: string | null;
    onDirtyChange?: (dirty: boolean) => void;
}) {
    const groups = useSecurityGroups();
    const save = useSetUserSecurityGroups();
    /** What the server holds (updated after each save; the drawer's `user` is fixed for its life). */
    const [saved, setSaved] = useState<AdminUserGroupRef[]>(() => user.securityGroups ?? []);
    const [selectedIds, setSelectedIds] = useState<number[]>(() => saved.map((g) => g.id));
    const [fieldError, setFieldError] = useState('');
    const [error, setError] = useState('');
    const savedIds = useMemo(() => saved.map((g) => g.id), [saved]);

    const options = useMemo<GroupOption[]>(() => {
        const list = flattenTree(groups.data ?? []).map(({ group, depth }) => ({ id: group.id, name: group.name, isActive: group.isActive, depth }));
        // A group the list doesn't hold (deleted meanwhile, or the groups failed to load) still shows while selected.
        for (const g of saved) if (!list.some((o) => o.id === g.id)) list.push({ ...g, depth: 0 });
        return list;
    }, [groups.data, saved]);
    const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
    const selected = selectedIds.map((id) => byId.get(id)).filter((o): o is GroupOption => Boolean(o));
    // A locked field is never dirty (nothing can be picked).
    const dirty = !lockedReason && !sameIds(selectedIds, savedIds);
    useEffect(() => {
        onDirtyChange?.(dirty);
    }, [dirty, onDirtyChange]);
    useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

    if (lockedReason) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
                {saved.length === 0 ? (
                    <Typography sx={hintSx}>In no security group.</Typography>
                ) : (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                        {saved.map((g) => (
                            <Chip key={g.id} size="small" label={groupLabel(g)} sx={chipSx(g.isActive)} />
                        ))}
                    </Box>
                )}
                <Typography sx={hintSx}>{lockedReason}, so their groups can only be viewed here.</Typography>
            </Box>
        );
    }

    const pending = save.isPending;

    const submit = async () => {
        setFieldError('');
        setError('');
        try {
            const result = await save.mutateAsync({ id: user.id, groupIds: selectedIds });
            const next = result.securityGroups ?? [];
            setSaved(next);
            setSelectedIds(next.map((g) => g.id));
        } catch (err) {
            const fields = apiFieldErrors(err);
            if (fields.groupIds) setFieldError(fields.groupIds);
            else setError(errorMessage(err, err instanceof ApiClientError && err.status === 403 ? 'You may not change this user’s groups.' : 'Could not save the groups.'));
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Autocomplete
                multiple
                size="small"
                options={options}
                value={selected}
                loading={groups.isLoading}
                disabled={pending}
                disableCloseOnSelect
                filterSelectedOptions
                isOptionEqualToValue={(a, b) => a.id === b.id}
                getOptionLabel={groupLabel}
                // New picks: active groups, for an active user. Groups they are in stay (and can be removed).
                getOptionDisabled={(o) => !savedIds.includes(o.id) && (!o.isActive || !user.isActive)}
                onChange={(_e, next) => {
                    setSelectedIds(next.map((g) => g.id));
                    setFieldError('');
                }}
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
                        label="Security groups"
                        placeholder={selected.length ? '' : user.isActive ? 'Add groups' : 'In no group'}
                        error={Boolean(fieldError)}
                        helperText={fieldError || undefined}
                        sx={inputSx}
                    />
                )}
            />
            <Typography sx={hintSx}>
                Groups decide who sees this person&apos;s records under the Group access level.
                {user.isActive ? '' : ' Inactive users can’t join groups; you can still remove them.'}
            </Typography>
            {error && (
                <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {error}
                </Alert>
            )}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, flexWrap: 'wrap' }}>
                {dirty && (
                    <Button
                        size="small"
                        variant="outlined"
                        disabled={pending}
                        onClick={() => {
                            setSelectedIds(savedIds);
                            setFieldError('');
                            setError('');
                        }}
                        sx={{ ...secondaryButtonSx, minHeight: 36 }}
                    >
                        Undo
                    </Button>
                )}
                <Button
                    size="small"
                    variant="outlined"
                    disabled={!dirty || pending}
                    onClick={() => void submit()}
                    startIcon={pending ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : undefined}
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                >
                    {pending ? 'Saving…' : 'Save groups'}
                </Button>
            </Box>
        </Box>
    );
}
