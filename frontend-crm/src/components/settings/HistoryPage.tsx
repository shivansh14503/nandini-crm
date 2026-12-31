'use client';

import { useMemo } from 'react';
import { Alert, Autocomplete, Box, Button, Skeleton, TextField, Typography } from '@mui/material';
import { errorMessage, inputSx } from '@/components/settings/form-customization/builderUi';
import { actionButtonSx } from '@/components/settings/import-history/importHistoryUi';
import { useMasterData } from '@/hooks/queries/useMasterData';

/** What Import History and Export History share: the module tabs' frame, the user filter, the loading rows, Load more. */

interface HistoryUser {
    username: string;
    name: string;
}

/** The frame of a history page's module tabs (`PillTabs`). */
export const historyTabsSx = {
    p: 0.5,
    borderRadius: '10px',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    border: '1px solid var(--mui-palette-border-main)',
} as const;

/** The users a history page filters by (sorted by name), and each username's name for the rows. */
export function useHistoryUsers(): { users: HistoryUser[]; names: Map<string, string> } {
    const { users: all } = useMasterData();
    const users = useMemo<HistoryUser[]>(
        () => [...all].map((u) => ({ username: u.username, name: u.name || u.username })).sort((a, b) => a.name.localeCompare(b.name)),
        [all]
    );
    const names = useMemo(() => new Map(users.map((u) => [u.username.toLowerCase(), u.name])), [users]);
    return { users, names };
}

/** The "Imported by" / "Exported by" filter: one user, or anyone while empty. */
export function HistoryUserFilter({
    label,
    users,
    value,
    onChange,
}: {
    label: string;
    users: readonly HistoryUser[];
    value: string | null;
    onChange: (username: string | null) => void;
}) {
    // A user who is no longer in the list (deleted since) still shows while picked.
    const selected = value ? (users.find((u) => u.username === value) ?? { username: value, name: value }) : null;
    return (
        <Autocomplete
            size="small"
            options={users}
            value={selected}
            onChange={(_, option) => onChange(option?.username ?? null)}
            getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            renderOption={({ key, ...props }, o) => (
                <Box component="li" key={key} {...props}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{o.name}</Typography>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{o.username}</Typography>
                    </Box>
                </Box>
            )}
            renderInput={(p) => <TextField {...p} label={label} placeholder="Anyone" />}
            sx={{ ...inputSx, width: { xs: '100%', sm: 260 }, minWidth: 0 }}
        />
    );
}

/** Placeholder rows while the first page loads. */
export function HistoryLoading({ rowHeight }: { rowHeight: number }) {
    return (
        <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} variant="rounded" height={rowHeight} sx={{ borderRadius: '8px' }} />
            ))}
        </Box>
    );
}

/** Under the rows: a failed refresh (the rows on screen stay) and Load more. */
export function HistoryFooter({
    query,
    refreshFallback,
    hasRows,
}: {
    query: { isError: boolean; error: unknown; hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
    refreshFallback: string;
    hasRows: boolean;
}) {
    return (
        <>
            {query.isError && hasRows && <Alert severity="warning">{errorMessage(query.error, refreshFallback)}</Alert>}
            {query.hasNextPage && (
                <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                    <Button variant="outlined" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} sx={actionButtonSx}>
                        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                </Box>
            )}
        </>
    );
}
