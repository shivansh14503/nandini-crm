'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, TextField, Typography } from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { UserAvatar } from '@/components/common/UserAvatar';
import { hintSx } from '@/components/reports/reportUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useGoalTargets, useSaveGoalTargets } from '@/hooks/queries/useDashboards';
import type { GoalMetricKey, GoalTargetInput, GoalTargetsDto } from '@/types/dashboard.types';
import { WidgetLoading } from '../../WidgetCard';
import { monthName } from './goalMonth';

/**
 * Set monthly goals (CRM-606): the people whose goals the user may set (their team, or everyone for an admin who
 * manages users), each with a box per figure. A goal applies from the running month and stands until it is changed;
 * an empty box is no goal. Only the boxes that changed are saved.
 */

type Metric = GoalTargetsDto['metrics'][number];

/** The largest goal the server takes. */
const MAX_GOAL = 999_999_999_999;
/** People before the list gets a search box. */
const SEARCH_FROM = 8;

const boxKey = (username: string, metric: GoalMetricKey) => `${username}|${metric}`;

/** A box's text as a goal: null for an empty box (or 0), undefined when it doesn't read as one. */
function goalOf(text: string, metric: Metric): number | null | undefined {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (!(metric.money ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(trimmed)) return undefined;
    const value = Number(trimmed);
    return value > MAX_GOAL ? undefined : value || null;
}

export function SetGoalsDialog({ onClose }: { onClose: () => void }) {
    const targets = useGoalTargets(true);
    const save = useSaveGoalTargets();
    /** The boxes typed in, by person and figure. */
    const [typed, setTyped] = useState<Record<string, string>>({});
    const [search, setSearch] = useState('');
    const [error, setError] = useState<string | null>(null);
    const data = targets.data;

    const { changes, invalid } = useMemo(() => {
        const next: GoalTargetInput[] = [];
        let bad = false;
        for (const person of data?.people ?? []) {
            data!.metrics.forEach((metric, i) => {
                const text = typed[boxKey(person.username, metric.key)];
                if (text === undefined) return;
                const goal = goalOf(text, metric);
                if (goal === undefined) bad = true;
                else if (goal !== person.targets[i]) next.push({ username: person.username, metric: metric.key, target: goal });
            });
        }
        return { changes: next, invalid: bad };
    }, [data, typed]);

    const wanted = search.trim().toLowerCase();
    const people = (data?.people ?? []).filter((person) => !wanted || person.name.toLowerCase().includes(wanted));
    const busy = save.isPending;

    const submit = async () => {
        setError(null);
        try {
            await save.mutateAsync(changes);
            onClose();
        } catch (err) {
            setError(errorMessage(err, 'Could not save the goals. Try again.'));
        }
    };

    return (
        <Dialog open onClose={busy ? undefined : onClose} maxWidth="md" fullWidth slotProps={{ paper: { sx: { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}>
            <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>Set monthly goals</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '4px !important' }}>
                {error && <Alert severity="error">{error}</Alert>}
                {targets.isError && <Alert severity="error">{errorMessage(targets.error, 'Could not load the goals.')}</Alert>}
                {!data && !targets.isError && <WidgetLoading />}
                {data && (
                    <>
                        <Typography sx={hintSx}>
                            A goal applies from {monthName(data.month.key)} and stays every month until you change it. Leave a box empty for no goal. Earlier months keep the goals they had.
                        </Typography>
                        {data.people.length >= SEARCH_FROM && (
                            <TextField
                                size="small"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Search people"
                                slotProps={{
                                    htmlInput: { 'aria-label': 'Search people' },
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                                sx={{ ...inputSx, maxWidth: 320 }}
                            />
                        )}
                        {people.length === 0 && <Typography sx={hintSx}>{wanted ? `No results for "${search.trim()}"` : 'Nobody reports to you yet.'}</Typography>}
                        <Box role="list" aria-label="People and their goals" sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                            {people.map((person) => (
                                <Box
                                    key={person.username}
                                    role="listitem"
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: `minmax(150px, 1.3fr) repeat(${data.metrics.length}, minmax(0, 1fr))` },
                                        alignItems: 'start',
                                        gap: 1.25,
                                        py: 1.5,
                                        minWidth: 0,
                                        borderTop: '1px solid var(--mui-palette-border-light)',
                                        '&:first-of-type': { borderTop: 'none' },
                                    }}
                                >
                                    <Box sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' }, display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, minHeight: 40 }}>
                                        <UserAvatar name={person.name} photoUrl={person.photoUrl} size={28} />
                                        <Typography sx={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--crm-slate-900)', minWidth: 0, overflowWrap: 'anywhere' }}>{person.name}</Typography>
                                    </Box>
                                    {data.metrics.map((metric, i) => {
                                        const key = boxKey(person.username, metric.key);
                                        const text = typed[key] ?? (person.targets[i] === null ? '' : String(person.targets[i]));
                                        const bad = goalOf(text, metric) === undefined;
                                        return (
                                            <TextField
                                                key={metric.key}
                                                size="small"
                                                type="number"
                                                label={metric.label}
                                                value={text}
                                                disabled={busy}
                                                placeholder="No goal"
                                                error={bad}
                                                helperText={bad ? (metric.money ? 'An amount, at most 2 decimals.' : 'A whole number.') : undefined}
                                                onChange={(e) => setTyped((before) => ({ ...before, [key]: e.target.value }))}
                                                slotProps={{
                                                    inputLabel: { shrink: true },
                                                    htmlInput: { min: 0, step: metric.money ? 'any' : 1, inputMode: metric.money ? 'decimal' : 'numeric', 'aria-label': `${metric.label} of ${person.name}` },
                                                    input: metric.money ? { startAdornment: <InputAdornment position="start">₹</InputAdornment> } : undefined,
                                                }}
                                                sx={{ ...inputSx, minWidth: 0 }}
                                            />
                                        );
                                    })}
                                </Box>
                            ))}
                        </Box>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button onClick={onClose} disabled={busy} variant="outlined" sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button onClick={() => void submit()} disabled={busy || invalid || changes.length === 0} variant="contained" sx={primaryButtonSx}>
                    {busy ? 'Saving…' : 'Save goals'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
