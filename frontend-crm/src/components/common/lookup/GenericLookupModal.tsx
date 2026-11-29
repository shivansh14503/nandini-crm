'use client';

import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogContent,
    DialogTitle,
    Grid,
    IconButton,
    InputAdornment,
    MenuItem,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TableSortLabel,
    TextField,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { splitMulti, joinMulti } from '@/types/lookup.types';
import type { LookupServerSpec } from './lookupConfigs';
import type {
    LookupColumn,
    LookupFilterField,
    LookupFilterValues,
    LookupSearchPredicate,
} from '@/types/lookup.types';

/** What a server-mode picker asks for: its search box, filter values (locked ones applied) and column sort. */
export interface LookupQueryState {
    /** The search box text, trimmed. */
    search: string;
    filters: LookupFilterValues;
    sort: { id: string; dir: 'asc' | 'desc' } | null;
}

/**
 * Server mode: the parent fetches the rows (e.g. `useServerLookupModal` over `POST /api/<module>/query`) and the
 * dialog only renders them. Typed text filters and the search box reach `onQueryChange` once typing pauses; selects,
 * Clear and sorting at once. Each open starts with a call carrying the opening values.
 */
export interface LookupServerSource<T> {
    /** Rows loaded so far for the current query (filtered and sorted by the server). */
    rows: T[];
    /** Records the current query matches (the footer's "of N"). */
    total: number;
    /** Every record the picker can offer, its locked filters applied (the count beside the title); defaults to `total`. */
    recordCount?: number;
    hasMore: boolean;
    /** First page of a new query loading (a spinner when there are no rows yet). */
    loading: boolean;
    /** Called when the list is scrolled near its end while `hasMore`. */
    onLoadMore: () => void;
    onQueryChange: (state: LookupQueryState) => void;
}

/** How long typed filters wait before a server-mode picker asks again. */
const SERVER_TYPING_DELAY_MS = 250;

export interface GenericLookupModalProps<T extends { id: string }> {
    open: boolean;
    onClose: () => void;
    onSelect: (item: T) => void;
    title: string;
    subtitle?: string;
    columns: LookupColumn<T>[];
    /** Every record the picker offers, filtered and sorted in the browser (client mode; ignored with `server`). */
    data?: T[];
    /** Rows come from the server instead of `data` (see LookupServerSource). */
    server?: LookupServerSource<T>;
    /** The preset's server spec: with `server`, columns whose `sortBy` key is `null` can't be sorted (no sort arrow). */
    serverSpec?: LookupServerSpec;
    filterFields?: LookupFilterField[];
    /** Filter values the dialog opens with (e.g. the text already typed in the field); "Clear" still resets to blank. */
    initialFilterValues?: LookupFilterValues;
    /** Filters fixed at these values: always applied, shown locked (disabled, lock icon) and kept by "Clear". */
    lockedFilterValues?: LookupFilterValues;
    /** Receives the filter values and the main search text. Defaults to text match + exact filter match. */
    searchPredicate?: LookupSearchPredicate<T>;
    selectedId?: string;
    /** Rows that can't be picked: returns why (shown on the row, which is dimmed and not clickable), or undefined. */
    disabledReason?: (item: T) => string | undefined;
    searchPlaceholder?: string;
    /** Show the main free-text Search box (default true). Presets with a full field form can hide it. */
    showSearchBox?: boolean;
    /** Shows a spinner instead of the empty state while data is being fetched. */
    loading?: boolean;
    emptyMessage?: string;
    /** What the count beside the title counts (default "record" / "records"). */
    recordLabel?: { one: string; other: string };
    /** Optional button beside Search / Clear, e.g. "Create Contact" when the record isn't there yet. */
    createAction?: { label: string; onClick: () => void };
}

const inputSx = {
    '& .MuiOutlinedInput-root': {
        fontSize: '0.82rem',
        backgroundColor: 'var(--mui-palette-background-paper)',
        borderRadius: '8px',
        '& fieldset': { borderColor: 'var(--mui-palette-border-main)' },
        '&:hover fieldset': { borderColor: 'var(--mui-palette-border-strong)' },
        '&.Mui-focused fieldset': { borderColor: 'var(--mui-palette-primary-main)' },
    },
    '& .MuiInputLabel-root': { fontSize: '0.8rem' },
} as const;

/** A locked filter: the soft fill of a locked form input, its value kept readable, a lock in place of the arrow. */
const lockedFilterSx = {
    '& .MuiOutlinedInput-root.Mui-disabled': {
        backgroundColor: 'var(--mui-palette-background-subtle)',
        '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--mui-palette-border-main)' },
    },
    '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: 'var(--crm-slate-600)', color: 'var(--crm-slate-600)' },
    '& .MuiInputLabel-root.Mui-disabled': { color: 'var(--mui-palette-text-secondary)' },
    '& .MuiSelect-icon': { display: 'none' },
    // A select keeps its end adornment clear of the (hidden) arrow; with no arrow the lock sits at the far right, as in
    // a locked text filter.
    '& .MuiSelect-select.MuiInputBase-input.MuiOutlinedInput-input': { paddingRight: '36px' },
    '& .MuiOutlinedInput-root .MuiInputAdornment-positionEnd': { right: '10px' },
} as const;

const lockAdornment = (
    <InputAdornment position="end" sx={{ mr: 0.5 }}>
        <LockOutlinedIcon sx={{ fontSize: 16, color: 'var(--mui-palette-text-muted)' }} />
    </InputAdornment>
);

const headCellSx = {
    fontSize: '0.68rem',
    fontWeight: 700,
    color: 'var(--mui-palette-text-secondary)',
    letterSpacing: 0.4,
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    whiteSpace: 'nowrap',
} as const;

const fieldValue = <T,>(item: T, key: string): string => {
    const v = (item as Record<string, unknown>)[key];
    return v === null || v === undefined ? '' : String(v);
};

const cellText = <T,>(row: T, col: LookupColumn<T>): string =>
    col.getValue ? col.getValue(row) : fieldValue(row, col.id);

const initialFilters = (fields: LookupFilterField[]): LookupFilterValues =>
    Object.fromEntries(fields.map((f) => [f.key, f.defaultValue ?? '']));

const NO_DATA: never[] = [];

/** Rows rendered at first and added each time the list is scrolled near its end. */
const SCROLL_BATCH = 30;

/**
 * Universal record picker dialog: filter bar and an infinitely scrolling results table, at one fixed size for every
 * picker (the Product Catalog's), so the dialog does not grow or shrink with the rows a filter leaves.
 * Clicking a row (or pressing Enter on it) calls `onSelect` and closes the dialog.
 */
export function GenericLookupModal<T extends { id: string }>(props: GenericLookupModalProps<T>) {
    // Mount a fresh instance per open so filters and paging always start from their defaults.
    return props.open ? <LookupDialog {...props} /> : null;
}

function LookupDialog<T extends { id: string }>({
    onClose,
    onSelect,
    title,
    subtitle,
    columns,
    data = NO_DATA as T[],
    server,
    serverSpec,
    filterFields = [],
    initialFilterValues,
    lockedFilterValues,
    searchPredicate,
    selectedId,
    disabledReason,
    searchPlaceholder = 'Search…',
    showSearchBox = true,
    loading = false,
    emptyMessage,
    recordLabel = { one: 'record', other: 'records' },
    createAction,
}: GenericLookupModalProps<T>) {
    const [query, setQuery] = useState('');
    const [filters, setFilters] = useState<LookupFilterValues>(() => ({
        ...initialFilters(filterFields),
        ...initialFilterValues,
        ...lockedFilterValues,
    }));
    const isLocked = (key: string) => lockedFilterValues?.[key] !== undefined;
    const [visibleCount, setVisibleCount] = useState(SCROLL_BATCH);
    const firstRowRef = useRef<HTMLTableRowElement>(null);
    const scrollRef = useRef<HTMLDivElement>(null);
    const sentinelRef = useRef<HTMLDivElement>(null);
    /** Back to the first batch at the top of the list, after the filters, search or sort change. */
    const restartList = () => {
        setVisibleCount(SCROLL_BATCH);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    };
    const [sort, setSort] = useState<{ id: string; dir: 'asc' | 'desc' } | null>(null);
    const deferredQuery = useDeferredValue(query);

    const matches = useCallback(
        (item: T, values: LookupFilterValues, q: string) => {
            if (searchPredicate) return searchPredicate(item, values, q);
            const filtersMatch = filterFields.every((f) => {
                if (!values[f.key]) return true;
                if (f.type === 'multiselect') return splitMulti(values[f.key]).includes(fieldValue(item, f.key));
                return fieldValue(item, f.key) === values[f.key];
            });
            if (!filtersMatch) return false;
            return !q || columns.some((c) => cellText(item, c).toLowerCase().includes(q));
        },
        [searchPredicate, filterFields, columns]
    );

    // The count beside the title: every record this picker can offer (its locked filters applied).
    const clientRecordCount = useMemo(() => {
        if (server) return 0;
        if (!lockedFilterValues) return data.length;
        const locked = { ...Object.fromEntries(filterFields.map((f) => [f.key, ''])), ...lockedFilterValues };
        return data.filter((item) => matches(item, locked, '')).length;
    }, [server, data, lockedFilterValues, filterFields, matches]);

    const clientFiltered = useMemo(() => {
        if (server) return NO_DATA as T[];
        const q = deferredQuery.trim().toLowerCase();
        const rows = data.filter((item) => matches(item, filters, q));
        const sortCol = sort && columns.find((c) => c.id === sort.id);
        if (!sort || !sortCol) return rows;
        const dir = sort.dir === 'asc' ? 1 : -1;
        return [...rows].sort(
            (a, b) => dir * cellText(a, sortCol).localeCompare(cellText(b, sortCol), undefined, { sensitivity: 'base' })
        );
    }, [server, data, deferredQuery, filters, columns, matches, sort]);

    // Server mode: the query reaches the parent (typed text once it settles; selects and sort at once).
    const textKeys = useMemo(() => filterFields.filter((f) => f.type !== 'select' && f.type !== 'multiselect').map((f) => f.key), [filterFields]);
    const typed = useMemo(() => JSON.stringify([query.trim(), textKeys.map((k) => (filters[k] ?? '').trim())]), [query, textKeys, filters]);
    const settledTyped = useDebouncedValue(typed, SERVER_TYPING_DELAY_MS);
    const serverState = useMemo<LookupQueryState>(() => {
        const [search, texts] = JSON.parse(settledTyped) as [string, string[]];
        const settledFilters = { ...filters };
        textKeys.forEach((k, i) => {
            settledFilters[k] = texts[i] ?? '';
        });
        return { search, filters: settledFilters, sort };
    }, [settledTyped, textKeys, filters, sort]);
    const serverStateKey = JSON.stringify(serverState);
    const onQueryChange = server?.onQueryChange;
    const onQueryChangeRef = useRef(onQueryChange);
    useEffect(() => {
        onQueryChangeRef.current = onQueryChange;
    }, [onQueryChange]);
    useEffect(() => {
        onQueryChangeRef.current?.(JSON.parse(serverStateKey) as LookupQueryState);
    }, [serverStateKey]);

    const recordCount = server ? (server.recordCount ?? server.total) : clientRecordCount;
    const filteredTotal = server ? server.total : clientFiltered.length;
    const visibleRows = server ? server.rows : clientFiltered.slice(0, visibleCount);
    const hasMore = server ? server.hasMore : visibleRows.length < clientFiltered.length;
    const loadingRows = server ? server.loading && server.rows.length === 0 : loading;
    const onLoadMore = server?.onLoadMore;

    // Infinite scroll: when the marker under the last row comes into view (scrolled near the end, or the rows don't
    // fill the dialog yet), render the next batch.
    useEffect(() => {
        const root = scrollRef.current;
        const sentinel = sentinelRef.current;
        if (!hasMore || !root || !sentinel || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((e) => e.isIntersecting)) return;
                if (onLoadMore) onLoadMore();
                else setVisibleCount((n) => n + SCROLL_BATCH);
            },
            { root, rootMargin: '0px 0px 160px 0px' }
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
        // A server page landing (more rows) re-arms the observer, so a short page that leaves the marker in view loads on.
    }, [hasMore, visibleCount, onLoadMore, visibleRows.length]);

    const updateFilter = (key: string, value: string) => {
        if (isLocked(key)) return;
        setFilters((prev) => ({ ...prev, [key]: value }));
        restartList();
    };

    const toggleSort = (id: string) => {
        setSort((prev) => (prev?.id === id ? { id, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { id, dir: 'asc' }));
        restartList();
    };

    const handleReset = () => {
        setQuery('');
        setFilters({ ...initialFilters(filterFields), ...lockedFilterValues });
        restartList();
    };

    const choose = (row: T) => {
        if (disabledReason?.(row)) return;
        onSelect(row);
        onClose();
    };

    return (
        <Dialog
            open
            onClose={onClose}
            fullWidth
            maxWidth="lg"
            aria-labelledby="lookup-dialog-title"
            slotProps={{
                // One fixed size for every picker: the width of maxWidth="lg" and a set height, capped to the screen.
                paper: { sx: { borderRadius: '14px', boxShadow: '0 20px 50px rgba(15,23,42,0.18)', height: 'min(680px, calc(100% - 64px))', maxHeight: 'none' } },
            }}
        >
            <DialogTitle id="lookup-dialog-title" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1.5, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography component="span" sx={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                            {title}
                        </Typography>
                        <Box
                            component="span"
                            sx={{
                                px: 1,
                                py: 0.2,
                                borderRadius: '10px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                color: 'var(--crm-text-blue-700)',
                                backgroundColor: 'var(--mui-palette-primary-soft)',
                                border: '1px solid var(--mui-palette-primary-softBorder)',
                            }}
                        >
                            {recordCount} {recordCount === 1 ? recordLabel.one : recordLabel.other}
                        </Box>
                    </Box>
                    {subtitle && <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', mt: 0.3 }}>{subtitle}</Typography>}
                </Box>
                <IconButton aria-label="Close" onClick={onClose} size="small" sx={{ color: 'var(--mui-palette-text-secondary)' }}>
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>

            <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {/* Filter bar */}
                <Box
                    component="form"
                    onSubmit={(e: React.FormEvent) => {
                        e.preventDefault();
                        firstRowRef.current?.focus();
                    }}
                    sx={{ px: 3, py: 2, backgroundColor: 'var(--mui-palette-background-subtle)', borderBottom: '1px solid var(--mui-palette-border-main)' }}
                >
                    <Grid container spacing={1.5} sx={{ alignItems: 'center' }}>
                        {showSearchBox && (
                        <Grid size={{ xs: 12, md: 3 }}>
                            <TextField
                                autoFocus
                                fullWidth
                                size="small"
                                label="Search"
                                placeholder={searchPlaceholder}
                                value={query}
                                onChange={(e) => {
                                    setQuery(e.target.value);
                                    restartList();
                                }}
                                sx={inputSx}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                        </Grid>
                        )}
                        {filterFields.map((f) => (
                            <Grid key={f.key} size={{ xs: 6, md: f.width ?? 2 }}>
                                {f.type === 'multiselect' ? (
                                    <TextField
                                        select
                                        fullWidth
                                        size="small"
                                        label={f.label}
                                        value={splitMulti(filters[f.key])}
                                        onChange={(e) => {
                                            const v = e.target.value as unknown as string | string[];
                                            updateFilter(f.key, joinMulti(typeof v === 'string' ? splitMulti(v) : v));
                                        }}
                                        disabled={isLocked(f.key)}
                                        sx={isLocked(f.key) ? [inputSx, lockedFilterSx] : inputSx}
                                        slotProps={{
                                            input: isLocked(f.key) ? { endAdornment: lockAdornment } : undefined,
                                            select: {
                                                multiple: true,
                                                renderValue: (v) => (v as string[]).join(', '),
                                                MenuProps: { slotProps: { paper: { sx: { maxHeight: 280 } } } },
                                            },
                                        }}
                                    >
                                        {(f.options ?? []).map((o) => (
                                            <MenuItem key={o.value} value={o.value} sx={{ fontSize: '0.82rem' }}>
                                                {o.label}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                ) : f.type === 'select' ? (
                                    <TextField
                                        select
                                        fullWidth
                                        size="small"
                                        label={f.label}
                                        value={filters[f.key] ?? ''}
                                        onChange={(e) => updateFilter(f.key, e.target.value)}
                                        disabled={isLocked(f.key)}
                                        sx={isLocked(f.key) ? [inputSx, lockedFilterSx] : inputSx}
                                        slotProps={isLocked(f.key) ? { input: { endAdornment: lockAdornment } } : undefined}
                                    >
                                        {(f.options ?? []).map((o) => (
                                            <MenuItem key={o.value} value={o.value} sx={{ fontSize: '0.82rem' }}>
                                                {o.label}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                ) : (
                                    <TextField
                                        fullWidth
                                        size="small"
                                        label={f.label}
                                        placeholder={f.placeholder}
                                        value={filters[f.key] ?? ''}
                                        onChange={(e) => updateFilter(f.key, e.target.value)}
                                        disabled={isLocked(f.key)}
                                        sx={isLocked(f.key) ? [inputSx, lockedFilterSx] : inputSx}
                                        slotProps={isLocked(f.key) ? { input: { endAdornment: lockAdornment } } : undefined}
                                    />
                                )}
                            </Grid>
                        ))}
                        <Grid size={{ xs: 12, md: 'grow' }} sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                            <Button
                                type="submit"
                                variant="contained"
                                size="small"
                                startIcon={<SearchIcon sx={{ fontSize: 16 }} />}
                                sx={{
                                    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                                    textTransform: 'none',
                                    fontWeight: 700,
                                    borderRadius: '8px',
                                    height: 36,
                                    px: 2,
                                    boxShadow: 'none',
                                    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: 'none' },
                                }}
                            >
                                Search
                            </Button>
                            <Button
                                variant="outlined"
                                size="small"
                                onClick={handleReset}
                                startIcon={<RestartAltIcon sx={{ fontSize: 16 }} />}
                                sx={{
                                    textTransform: 'none',
                                    fontWeight: 600,
                                    borderRadius: '8px',
                                    height: 36,
                                    borderColor: 'var(--mui-palette-border-main)',
                                    color: 'var(--crm-slate-600)',
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    '&:hover': { borderColor: 'var(--mui-palette-border-strong)', backgroundColor: 'var(--mui-palette-background-subtle)' },
                                }}
                            >
                                Clear
                            </Button>
                            {createAction && (
                                <Button
                                    variant="outlined"
                                    size="small"
                                    onClick={createAction.onClick}
                                    startIcon={<AddIcon sx={{ fontSize: 16 }} />}
                                    sx={{
                                        textTransform: 'none',
                                        fontWeight: 700,
                                        borderRadius: '8px',
                                        height: 36,
                                        borderColor: 'var(--mui-palette-primary-softBorder)',
                                        color: 'var(--crm-text-blue-700)',
                                        backgroundColor: 'var(--mui-palette-primary-soft)',
                                        '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--crm-blue-100)' },
                                    }}
                                >
                                    {createAction.label}
                                </Button>
                            )}
                        </Grid>
                    </Grid>
                </Box>

                {/* Results */}
                <TableContainer ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                    <Table size="small" stickyHeader>
                        <TableHead>
                            <TableRow>
                                {columns.map((c) => (
                                    <TableCell key={c.id} align={c.align} sx={{ ...headCellSx, minWidth: c.minWidth, width: c.width }}>
                                        {c.sortable && !(server && serverSpec?.sortBy?.[c.id] === null) ? (
                                            <TableSortLabel
                                                active={sort?.id === c.id}
                                                direction={sort?.id === c.id ? sort.dir : 'asc'}
                                                onClick={() => toggleSort(c.id)}
                                            >
                                                {c.label.toUpperCase()}
                                            </TableSortLabel>
                                        ) : (
                                            c.label.toUpperCase()
                                        )}
                                    </TableCell>
                                ))}
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {visibleRows.map((row, idx) => {
                                const isSelected = row.id === selectedId;
                                const disabled = disabledReason?.(row);
                                return (
                                    <TableRow
                                        key={row.id}
                                        ref={idx === 0 ? firstRowRef : undefined}
                                        hover={!disabled}
                                        tabIndex={0}
                                        selected={isSelected}
                                        aria-disabled={disabled ? true : undefined}
                                        title={disabled}
                                        onClick={() => choose(row)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                choose(row);
                                            }
                                        }}
                                        sx={{
                                            cursor: disabled ? 'not-allowed' : 'pointer',
                                            ...(disabled ? { '& td': { opacity: 0.55 } } : {}),
                                            '&:hover': { backgroundColor: disabled ? 'transparent !important' : 'var(--mui-palette-background-subtle) !important' },
                                            '&.Mui-selected': { backgroundColor: 'var(--mui-palette-primary-soft)' },
                                            '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: -2 },
                                            '& td': { borderBottom: '1px solid var(--mui-palette-border-light)' },
                                        }}
                                    >
                                        {columns.map((c, colIdx) => (
                                            <TableCell key={c.id} align={c.align} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-600)', py: 1.1, width: c.width }}>
                                                {c.render ? c.render(row) : cellText(row, c) || '-'}
                                                {/* Why the row can't be picked, on the row itself so it reads on touch too (no hover). */}
                                                {disabled && colIdx === 0 && (
                                                    <Typography component="span" sx={{ display: 'block', fontSize: '0.7rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>
                                                        {disabled}
                                                    </Typography>
                                                )}
                                            </TableCell>
                                        ))}
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>

                    {hasMore && (
                        <Box ref={sentinelRef} sx={{ py: 1.5, display: 'flex', justifyContent: 'center' }}>
                            <CircularProgress size={18} />
                        </Box>
                    )}

                    {loadingRows && (
                        <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                            <CircularProgress size={28} />
                        </Box>
                    )}

                    {!loadingRows && filteredTotal === 0 && visibleRows.length === 0 && (
                        <Box sx={{ py: 6, textAlign: 'center' }}>
                            <SearchOffIcon sx={{ fontSize: 36, color: 'var(--crm-slate-300)' }} />
                            <Typography sx={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-700)', mt: 1 }}>
                                {emptyMessage ?? 'No matching records'}
                            </Typography>
                            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)', mt: 0.3 }}>
                                Try a different search term or clear the filters.
                            </Typography>
                        </Box>
                    )}
                </TableContainer>

                {/* Footer */}
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        px: 3,
                        py: 1.25,
                        borderTop: '1px solid var(--mui-palette-border-main)',
                        backgroundColor: 'var(--mui-palette-background-paper)',
                    }}
                >
                    <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Showing {visibleRows.length} of {filteredTotal}
                        {hasMore ? ' · scroll for more' : ''}
                    </Typography>
                </Box>
            </DialogContent>
        </Dialog>
    );
}
