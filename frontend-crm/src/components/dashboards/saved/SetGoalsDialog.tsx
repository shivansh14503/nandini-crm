'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { Box, InputAdornment, TextField, useMediaQuery } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { useGoalTargets, useSaveGoalTargets } from '@/hooks/queries/useDashboards';
import type { GoalMetricKey } from '@/types/dashboard.types';
import { useDisplayFormats } from '@/utils/formats';
import { dash, focusRing, type } from '../kit/dash';
import { monthTitle, plural } from '../kit/numbers';
import { EmptyNote, FailNote } from '../kit/States';
import { useDesk } from '../records/desk';
import { failureText } from '../screens/ScreenGate';
import { DialogFrame } from './dialogs/DialogFrame';
import { boxAt, GoalsGhost, GoalsTable } from './dialogs/GoalsTable';
import { fillOf, goalsNow, readGoal, type TypedGoals } from './dialogs/goalText';

/** From here on the people can be searched. */
const SEARCH_FROM = 8;

/**
 * The monthly goals of the people the viewer may set them for: a manager's team, or everyone for who manages users. A goal
 * stands from this month until it is changed, an empty box is no goal, and only what changed is saved.
 */
export function SetGoalsDialog({ onClose }: { onClose: () => void }) {
    useDisplayFormats();
    const desk = useDesk();
    const targets = useGoalTargets(true);
    const save = useSaveGoalTargets();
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
    const ready = Boolean(data);
    useEffect(() => {
        if (ready && !touch) (searchField.current ?? boxAt(table.current, 1, 0))?.focus();
    }, [ready, touch]);

    const onType = (username: string | null, metric: GoalMetricKey, text: string | undefined) => {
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
            await save.mutateAsync(now.changes);
            desk.say(`Saved ${plural(count, 'goal')}`);
            onClose();
        } catch (failure) {
            setError(failureText(failure, 'Couldn’t save the goals. Try again.'));
        }
    };

    return (
        <DialogFrame
            title="Monthly goals"
            aside={
                data && (
                    <>
                        <Box
                            component="span"
                            role="note"
                            tabIndex={0}
                            data-tip={`From ${monthTitle(data.month.from)} on\nA goal stands every month until you change it. An empty box is no goal.\nEarlier months keep the goals they had.`}
                            sx={{ ...type.label, color: dash.muted, borderRadius: '6px', cursor: 'help', ...focusRing }}
                        >
                            from {monthTitle(data.month.from).split(' ')[0]}
                        </Box>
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
            busy={save.isPending}
            idle={!count && !unread}
            typed={count > 0 || Boolean(unread)}
            width={760}
            error={error}
            onSubmit={() => void submit()}
            onClose={onClose}
        >
            {data && now ? (
                data.people.length ? (
                    <GoalsTable ref={table} goals={data} people={people} nobody={`No results for “${search.trim()}”`} typed={typed} everyone={everyone} fill={fill} totals={now.totals} empty={now.empty} onType={onType} />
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
function unreadBox({ metrics, people }: NonNullable<ReturnType<typeof useGoalTargets>['data']>, everyone: TypedGoals, unread: ReturnType<typeof goalsNow>['unread']) {
    const column = metrics.findIndex(({ key, money }) => readGoal(everyone[key] ?? '', money) === undefined);
    if (column >= 0) return { row: 0, column };
    return unread && { row: people.findIndex(({ username }) => username === unread.username) + 1, column: unread.column };
}
