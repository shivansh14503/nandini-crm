'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { Box, InputAdornment, TextField, useMediaQuery } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { GoalTargetInput, GoalTargets } from '@/types/dashboard.types';
import { dash, focusRing, type } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { EmptyNote, FailNote } from '../../kit/States';
import { failureText } from '../../kit/failureText';
import { DialogFrame } from './DialogFrame';
import { boxAt, GoalsGhost, GoalsTable } from './GoalsTable';
import { fillOf, goalsNow, readGoal, type TypedGoals } from './goalText';

/** From here on the people can be searched. */
const SEARCH_FROM = 8;

export interface GoalsDialogProps<K extends string> {
    /** `Monthly goals`. */
    title: string;
    /** From when on the goals stand, once they are read, and how they work. */
    since?: { text: string; tip: string };
    /** What each figure counts. */
    counted: Readonly<Record<K, string>>;
    targets: { data: GoalTargets<K> | undefined; isError: boolean; error: unknown; refetch: () => unknown };
    /** Whose row it starts on; the first one without. */
    person?: string;
    saving: boolean;
    onSave: (goals: GoalTargetInput<K>[]) => Promise<unknown>;
    onSaved: (goals: number) => void;
    onClose: () => void;
}

/**
 * Goals of the people the viewer may set them for: a manager's team, or everyone for who manages users. A goal stands until
 * it is changed, an empty box is no goal, and only what changed is saved.
 */
export function GoalsDialog<K extends string>({ title, since, counted, targets, person, saving, onSave, onSaved, onClose }: GoalsDialogProps<K>) {
    const [typed, setTyped] = useState<Readonly<Record<string, TypedGoals | undefined>>>({});
    const [everyone, setEveryone] = useState<TypedGoals>({});
    const [search, setSearch] = useState('');
    const [error, setError] = useState<string | null>(null);
    const table = useRef<HTMLDivElement>(null);
    const searchField = useRef<HTMLInputElement>(null);
    const touch = useMediaQuery('(pointer: coarse)', { noSsr: true });

    const { data } = targets;
    const fill = data ? fillOf(data.metrics, everyone) : {};
    const now = data ? goalsNow(data, typed, fill) : null;
    const count = now?.changes.length ?? 0;
    // The first box that doesn't read as a goal, by its row and column in the whole table.
    const unread = data && now ? unreadBox(data, everyone, now.unread) : null;

    const wanted = search.trim().toLowerCase();
    const people = (data?.people ?? []).filter(({ name, username }) => name.toLowerCase().includes(wanted) || username.toLowerCase().includes(wanted));
    // Where the dialog starts, once the people are read: at the row of `person`, or the search.
    const start = data && (person === undefined ? 0 : data.people.findIndex(({ username }) => username === person) + 1);
    useEffect(() => {
        if (start === undefined) return;
        const row = start > 0 ? boxAt(table.current, start, 0) : null;
        // On a phone the keyboard would cover the list.
        if (touch) row?.scrollIntoView({ block: 'center' });
        else (row ?? searchField.current ?? boxAt(table.current, 1, 0))?.focus();
    }, [start, touch]);

    const onType = (username: string | null, metric: string, text: string | undefined) => {
        const put = (before?: TypedGoals): TypedGoals => ({ ...before, [metric]: text });
        if (username === null) setEveryone(put);
        else setTyped((before) => ({ ...before, [username]: put(before[username]) }));
    };
    const submit = async () => {
        if (!now) return;
        if (unread) {
            // It may be someone the search has hidden.
            flushSync(() => setSearch(''));
            boxAt(table.current, unread.row, unread.column)?.focus();
            return;
        }
        setError(null);
        try {
            await onSave(now.changes);
            onSaved(count);
            onClose();
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t save the goals. Try again.'));
        }
    };

    return (
        <DialogFrame
            title={title}
            aside={
                data && (
                    <>
                        {since && (
                            <Box component="span" role="note" tabIndex={0} data-tip={since.tip} sx={{ ...type.label, color: dash.muted, borderRadius: '6px', cursor: 'help', ...focusRing }}>
                                {since.text}
                            </Box>
                        )}
                        {data.people.length >= SEARCH_FROM && (
                            <TextField
                                size="small"
                                inputRef={searchField}
                                value={search}
                                onChange={(event) => setSearch(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape' && search) {
                                        event.stopPropagation();
                                        setSearch('');
                                    } else if (event.key === 'Enter' || event.key === 'ArrowDown') {
                                        event.preventDefault();
                                        boxAt(table.current, 1, 0)?.focus();
                                    }
                                }}
                                placeholder="Search people"
                                slotProps={{
                                    htmlInput: { 'aria-label': 'Search people', autoComplete: 'off' },
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon sx={{ fontSize: 18, color: dash.muted }} />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                                sx={{ ...inputSx, width: { xs: '100%', sm: 220 }, ml: { sm: 'auto' } }}
                            />
                        )}
                    </>
                )
            }
            action={count ? `Save ${plural(count, 'goal')}` : 'Save goals'}
            doing="Saving…"
            busy={saving}
            idle={!count && !unread}
            typed={count > 0 || Boolean(unread)}
            width={760}
            error={error}
            onSubmit={() => void submit()}
            onClose={onClose}
        >
            {data && now ? (
                data.people.length ? (
                    <GoalsTable ref={table} label={title} goals={data} counted={counted} people={people} nobody={`No results for “${search.trim()}”`} typed={typed} everyone={everyone} fill={fill} totals={now.totals} empty={now.empty} onType={onType} />
                ) : (
                    <EmptyNote Icon={GroupOutlinedIcon} title="The goals of the people who report to you." />
                )
            ) : targets.isError ? (
                <FailNote onRetry={() => void targets.refetch()}>{failureText(targets.error, 'Couldn’t read the goals.')}</FailNote>
            ) : (
                <GoalsGhost />
            )}
        </DialogFrame>
    );
}

/** Where the first box is that can't be read: one of "Same for everyone", or a person's. */
function unreadBox({ metrics, people }: GoalTargets, everyone: TypedGoals, unread: ReturnType<typeof goalsNow>['unread']) {
    const column = metrics.findIndex((metric) => readGoal(everyone[metric.key] ?? '', metric) === undefined);
    if (column >= 0) return { row: 0, column };
    return unread && { row: people.findIndex(({ username }) => username === unread.username) + 1, column: unread.column };
}
