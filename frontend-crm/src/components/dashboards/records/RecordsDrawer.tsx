'use client';

import type { ReactNode } from 'react';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { Box, Drawer, IconButton, useMediaQuery, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import type { RecordsDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { MoreButton } from '../kit/Card';
import { dash, staleSx, type } from '../kit/dash';
import { Figure } from '../kit/Figure';
import { FilterChip } from '../kit/FilterChip';
import { exactMoney, plural } from '../kit/numbers';
import { EmptyNote, FailNote, Ghost } from '../kit/States';
import { RecordRows } from './RecordRows';

export interface RecordsDrawerProps {
    title: string;
    /** After the title: the days the records are of. */
    span?: string;
    /** Under the count: where else to go from here. */
    action?: ReactNode;
    /** What the list is narrowed to; a press takes it off again. */
    chips?: readonly { key: string; label: string; off: () => void }[];
    records: UseInfiniteQueryResult<InfiniteData<RecordsDto>>;
    today: string;
    onClose: () => void;
}

/**
 * A list of records over the page: how many and how much in the heading, then the records a page at a time. A drawer at the
 * side, a sheet from the bottom on phones. What its rows do is up to the desk around it (`RecordsDesk`).
 */
export function RecordsDrawer({ title, span, action, chips = [], records, today, onClose }: RecordsDrawerProps) {
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    const { data, isError, isPending, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = records;
    const first = data?.pages[0];
    /** The newest count: a record can come in while more of them are read, and move the others on by one. */
    const last = data?.pages.at(-1);
    const rows = [...new Map(data?.pages.flatMap((page) => page.rows).map((row) => [row.key, row])).values()];

    return (
        <Drawer
            open
            anchor={phone ? 'bottom' : 'right'}
            onClose={onClose}
            slotProps={{
                paper: {
                    role: 'dialog',
                    'aria-label': title,
                    sx: {
                        backgroundColor: dash.card,
                        display: 'flex',
                        flexDirection: 'column',
                        ...(phone ? { height: '92dvh', borderRadius: '18px 18px 0 0' } : { width: 'min(620px, 100vw)' }),
                    },
                },
            }}
        >
            <Box sx={{ px: { xs: '16px', md: '20px' }, pt: '16px', pb: '12px', borderBottom: `1px solid ${dash.line}` }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Box sx={{ ...type.label, color: dash.muted }}>
                            {title}
                            {span ? ` · ${span}` : ''}
                        </Box>
                        <Box aria-live="polite" sx={{ display: 'flex', alignItems: 'baseline', gap: '10px', minHeight: 36 }}>
                            {last ? (
                                <>
                                    <Box component="span" sx={type.value}>
                                        {fmtCount(last.count)}
                                    </Box>
                                    {last.money && (
                                        <Box component="span" data-tip={exactMoney(last.amount)}>
                                            <Figure value={last.amount} money sx={{ ...type.title, color: dash.ink2 }} />
                                        </Box>
                                    )}
                                </>
                            ) : (
                                <Ghost sx={{ width: 90, height: 26, mt: '6px' }} />
                            )}
                        </Box>
                    </Box>
                    <IconButton onClick={onClose} aria-label="Close" sx={{ width: 40, height: 40, mt: '-4px', mr: '-8px', color: dash.muted, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}>
                        <CloseIcon sx={{ fontSize: 20 }} />
                    </IconButton>
                </Box>
                {chips.length > 0 && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', mt: '6px' }}>
                        {chips.map(({ key, label, off }) => (
                            <FilterChip key={key} label={label} onClear={off} />
                        ))}
                    </Box>
                )}
                {action && <Box sx={{ mt: '6px' }}>{action}</Box>}
            </Box>
            <Box sx={{ flex: 1, overflowY: 'auto', overscrollBehavior: 'contain', py: '4px', ...staleSx(isFetching && !isPending && !isFetchingNextPage && rows.length === 0) }}>
                {isError && (
                    <Box sx={{ px: '16px', py: '12px' }}>
                        <FailNote onRetry={() => void refetch()}>{rows.length ? 'Couldn’t refresh this list.' : 'Couldn’t read these records.'}</FailNote>
                    </Box>
                )}
                {isPending && !isError ? (
                    Array.from({ length: 8 }, (_, i) => (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: '12px', height: 56, px: '20px' }}>
                            <Ghost sx={{ width: 28, height: 28, borderRadius: '50%' }} />
                            <Ghost sx={{ height: 12, width: `${54 - ((i * 13) % 26)}%` }} />
                            <Ghost sx={{ width: 56, height: 12, ml: 'auto' }} />
                        </Box>
                    ))
                ) : first && last && rows.length > 0 ? (
                    <>
                        <RecordRows label={title} rows={rows} lead="owner" asOf={first.asOf} today={today} amounts={first.money} />
                        {hasNextPage && (
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: '10px', py: '6px' }}>
                                <MoreButton onClick={() => void fetchNextPage()}>{isFetchingNextPage ? 'Loading…' : `Show ${Math.min(last.limit, Math.max(1, last.count - rows.length))} more`}</MoreButton>
                                <Box sx={{ ...type.small, pr: '10px' }}>
                                    {fmtCount(rows.length)} of {plural(last.count, 'record')}
                                </Box>
                            </Box>
                        )}
                    </>
                ) : (
                    !isError && <EmptyNote Icon={SearchOffIcon} title="No records here any more" />
                )}
            </Box>
        </Drawer>
    );
}
