'use client';

import React from 'react';
import { Box } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import { findCrmUser } from '@/services/masterData.store';
import type { CrmUser, UserRoleTier } from '@/types/user.types';

/**
 * Who is who in Admin › Security Groups (CRM-500, CRM-529, CRM-577): a role tag ("Admin", "Manager") on the Members
 * picker's selected chips and options (its option list grouped under Admins, Managers and Team) and on the member pills
 * of each group card. Only Security Groups shows them: the user wants role tags nowhere else, so other user pickers and
 * lists stay plain. The tier comes from the user directory (`CrmUser.roleTier`, decided by the
 * API: full admin role = Admin; a Manager role or someone with reports = Manager). The tag is a word, never colour alone.
 * See `docs/system-design.md` §8.55.
 */

const TIER_ORDER: Record<UserRoleTier, number> = { admin: 0, manager: 1, team: 2 };

/** Group header of each tier in a picker's option list. */
const USER_TIER_GROUP_LABELS: Record<UserRoleTier, string> = { admin: 'Admins', manager: 'Managers', team: 'Team' };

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
