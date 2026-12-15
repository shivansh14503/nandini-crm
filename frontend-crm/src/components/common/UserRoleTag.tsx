'use client';

import React from 'react';
import { Box, Chip, Typography, type AutocompleteRenderValueGetItemProps } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { keyedOption } from '@/components/common/keyedOption';
import { findCrmUser } from '@/services/masterData.store';
import type { CrmUser, UserRoleTier } from '@/types/user.types';

/**
 * Who is who in user pickers (CRM-500): a role tag ("Admin", "Manager") on selected chips and options, and option lists
 * grouped under Admins, Managers and Team. The tier comes from the user directory (`CrmUser.roleTier`, decided by the
 * API: full admin role = Admin; a Manager role or someone with reports = Manager). The tag is a word, never colour alone.
 * See `docs/system-design.md` §8.55.
 */

const TIER_ORDER: Record<UserRoleTier, number> = { admin: 0, manager: 1, team: 2 };

/** Group header of each tier in a picker's option list. */
export const USER_TIER_GROUP_LABELS: Record<UserRoleTier, string> = { admin: 'Admins', manager: 'Managers', team: 'Team' };

/** The tag a tier shows; Team shows none (most people), so the tags stand out. */
const TIER_TAG: Partial<Record<UserRoleTier, string>> = { admin: 'Admin', manager: 'Manager' };

const TIER_TAG_SX: Record<'admin' | 'manager', object> = {
    admin: {
        backgroundColor: 'var(--mui-palette-primary-soft)',
        borderColor: 'var(--mui-palette-primary-softBorder)',
        color: 'var(--crm-text-blue-800)',
    },
    manager: {
        backgroundColor: 'var(--mui-palette-info-soft)',
        borderColor: 'var(--mui-palette-info-softBorder)',
        color: 'var(--mui-palette-info-dark)',
    },
};

type UserRef = Pick<CrmUser, 'roleTier'> | string | null | undefined;

/** The tier of a user, or of the username / name a field stores (looked up in the directory). Team when unknown. */
export function userRoleTier(user: UserRef): UserRoleTier {
    const found = typeof user === 'string' ? findCrmUser(user) : user;
    return found?.roleTier ?? 'team';
}

/** The tier's group header ("Admins", "Managers", "Team"), for an Autocomplete's `groupBy`. */
export function userTierGroup(user: UserRef): string {
    return USER_TIER_GROUP_LABELS[userRoleTier(user)];
}

/**
 * `items` ordered Admins, Managers, then Team, keeping their order inside each tier. An Autocomplete grouped with
 * `userTierGroup` needs its options in this order (MUI groups neighbouring options only).
 */
export function sortByUserTier<T>(items: readonly T[], userOf: (item: T) => UserRef = (item) => item as UserRef): T[] {
    return items
        .map((item, index) => ({ item, index, rank: TIER_ORDER[userRoleTier(userOf(item))] }))
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .map((x) => x.item);
}

/** A small "Admin" / "Manager" pill; nothing for Team. */
export function UserRoleTag({ user, tier }: { user?: UserRef; tier?: UserRoleTier }) {
    const t = tier ?? userRoleTier(user);
    const label = TIER_TAG[t];
    if (!label || t === 'team') return null;
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
                px: 0.6,
                height: 18,
                borderRadius: '999px',
                border: '1px solid',
                fontSize: '0.66rem',
                fontWeight: 700,
                lineHeight: 1,
                letterSpacing: '0.02em',
                whiteSpace: 'nowrap',
                // Inter's line box sits the capitals high; trim it to the capitals so the word is centred (CRM-501).
                // Browsers without text-box get the same centring from a 2px nudge.
                '& > span': { textBox: 'trim-both cap alphabetic' },
                '@supports not (text-box: trim-both cap alphabetic)': { pt: '2px' },
                ...TIER_TAG_SX[t],
            }}
        >
            <span>{label}</span>
        </Box>
    );
}

/** A selected chip's label: the name, then its role tag ("Anshul Gupta  Manager"). Ellipsises the name, never the tag. */
export function UserChipLabel({ name, user }: { name: React.ReactNode; user: UserRef }) {
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, minWidth: 0, maxWidth: '100%' }}>
            <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {name}
            </Box>
            <UserRoleTag user={user} />
        </Box>
    );
}

/**
 * One option of a user picker: the name with its role tag (and any `adornment`, e.g. an away chip) on the first line,
 * `detail` (default: the user's role) on the second.
 */
export function UserOptionContent({
    name,
    user,
    detail,
    adornment,
}: {
    name: React.ReactNode;
    user: (Pick<CrmUser, 'roleTier'> & { role?: string }) | string | null | undefined;
    detail?: React.ReactNode;
    adornment?: React.ReactNode;
}) {
    const found = typeof user === 'string' ? findCrmUser(user) : user;
    const second = detail ?? found?.role;
    return (
        <Box component="span" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.15, minWidth: 0 }}>
            <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', minWidth: 0 }}>
                <Box component="span" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    {name}
                </Box>
                <UserRoleTag tier={userRoleTier(found)} />
                {adornment}
            </Box>
            {second ? (
                <Typography component="span" sx={{ fontSize: '0.74rem', lineHeight: 1.3, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                    {second}
                </Typography>
            ) : null}
        </Box>
    );
}

/**
 * A user option's content with a check mark at the end while the person is picked (CRM-503). Multi-select user pickers
 * keep the people already chosen in the list, under their Admins / Managers / Team heading, so the list shows who is in
 * (checked) and a click on a checked row takes the person out. Don't set `filterSelectedOptions` on them.
 */
export function SelectableUserOption({ selected, children }: { selected: boolean; children: React.ReactNode }) {
    return (
        <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0 }}>
            <Box component="span" sx={{ flex: 1, minWidth: 0 }}>
                {children}
            </Box>
            {selected ? <CheckRoundedIcon aria-hidden sx={{ flexShrink: 0, fontSize: 18, color: 'var(--crm-text-blue-600)' }} /> : null}
        </Box>
    );
}

/**
 * One user row of an Autocomplete, keyed by `id`, for `renderOption`:
 * `renderOption={(props, u) => userOptionRow(props, u.id, u.name, u.username)}`. Shows `UserOptionContent`, with a
 * check mark while the option is selected (MUI's `aria-selected` on the row).
 */
export function userOptionRow(
    props: React.HTMLAttributes<HTMLLIElement> & { key?: React.Key },
    id: string | number,
    name: React.ReactNode,
    user: Parameters<typeof UserOptionContent>[0]['user'],
    detail?: React.ReactNode,
) {
    const selected = props['aria-selected'] === true || props['aria-selected'] === 'true';
    return keyedOption(
        props,
        id,
        <SelectableUserOption selected={selected}>
            <UserOptionContent name={name} user={user} detail={detail} />
        </SelectableUserOption>,
    );
}

type InputSlotProps = { slotProps: { input: { endAdornment?: React.ReactNode } & object } & object };

/**
 * A single-select user Autocomplete's input params with the picked user's role tag at the end of the input:
 * `renderInput={(params) => <TextField {...withUserRoleTag(params, value)} … />}`.
 */
export function withUserRoleTag<P extends InputSlotProps>(params: P, user: UserRef): P {
    if (userRoleTier(user) === 'team') return params;
    return {
        ...params,
        slotProps: {
            ...params.slotProps,
            input: {
                ...params.slotProps.input,
                endAdornment: (
                    <>
                        <UserRoleTag user={user} />
                        {params.slotProps.input.endAdornment}
                    </>
                ),
            },
        },
    };
}

/**
 * A multi-select user Autocomplete's `renderValue`: small chips reading "Name  Manager" (`UserChipLabel`):
 * `renderValue={userChips((u) => u.name, (u) => u.username)}`.
 */
export function userChips<T>(nameOf: (item: T) => React.ReactNode, userOf: (item: T) => UserRef) {
    function renderUserChips(values: readonly T[], getItemProps: AutocompleteRenderValueGetItemProps<true>) {
        return values.map((item, index) => {
            const { key, ...itemProps } = getItemProps({ index });
            return <Chip key={key} size="small" {...itemProps} label={<UserChipLabel name={nameOf(item)} user={userOf(item)} />} sx={{ maxWidth: '100%' }} />;
        });
    }
    return renderUserChips;
}
