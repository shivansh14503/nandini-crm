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
import HistoryIcon from '@mui/icons-material/History';
import ManageSearchIcon from '@mui/icons-material/ManageSearch';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { LockAdornment, lockedInputPaddingSx } from '@/components/forms/LockedField';
import { splitMulti, joinMulti } from '@/types/lookup.types';
import type {
    LookupColumn,
    LookupFilterField,
    LookupFilterValues,
    LookupSearchPredicate,
} from '@/types/lookup.types';

/** What a server-mode picker asks for: its search box and filter values (locked ones applied). */
export interface LookupQueryState {
    /** The search box text, trimmed. */
    search: string;
    filters: LookupFilterValues;
}

/**
 * Server mode, search first (CRM-496): the parent fetches the rows (`useServerLookupModal`) and the dialog only renders
 * them. The dialog never lists the whole module: it opens on the user's recently viewed records (or empty, when the
 * admin turns them off) and asks for the top N matches only when Search is pressed (button or Enter). Each open starts
 * with a call carrying the opening values; Search and Clear send the next ones. Column sorts reorder the rows shown.
 */
export interface LookupServerSource<T> {
    /** The rows of the current query: recently viewed records, or a search's top matches. */
    rows: T[];
    /** Records the current query matches (more than `rows` when a search finds more than the limit). */
    total: number;
    /** Every record the picker can offer, its locked filters applied (the count beside the title); defaults to `total`. */
    recordCount?: number;
    /**
     * `recent`: nothing searched yet (recently viewed records); `search`: the top matches of a search; `all`: every
     * record the filters keep (no recently viewed, no limit), e.g. the Product Catalog of a record's Product Category.
     */
    mode: 'recent' | 'search' | 'all';
    /** The admin shows recently viewed records when a picker opens. */
    showRecent: boolean;
    /** Records a search shows at most (the admin's Records shown). */
    resultLimit: number;
    /** The current query is loading (a spinner when there are no rows yet). */
    loading: boolean;
    onQueryChange: (state: LookupQueryState) => void;
    /** A row was picked (it counts as a view of the record). */
    onPicked?: (id: string) => void;
}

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
    filterFields?: LookupFilterField[];
    /** Filter values the dialog opens with (e.g. the text already typed in the field); "Clear" still resets to blank. */
    initialFilterValues?: LookupFilterValues;
    /** Filters fixed at these values: always applied, shown locked (disabled, lock icon) and kept by "Clear". */
    lockedFilterValues?: LookupFilterValues;
    /** Receives the filter values and the main search text. Defaults to text match + exact filter match. */
    searchPredicate?: LookupSearchPredicate<T>;
    selectedId?: string;
    searchPlaceholder?: string;
    /** Show the main free-text Search box (default true). Presets with a full field form can hide it. */
    showSearchBox?: boolean;
    /** Shows a spinner instead of the empty state while data is being fetched. */
    loading?: boolean;
    emptyMessage?: string;
    /** What the count beside the title counts (default "record" / "records"). */
    recordLabel?: { one: string; other: string };
    /**
     * Server mode: the hint shown before any search when there are no recently viewed records (default "Type to search"
     * with how to search), e.g. the Product Catalog's "Select a Product Category first".
     */
    idleMessage?: string;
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

/** A locked text filter: the shared lock with its tight gap, so the value never runs under it. */
const lockedTextFilterSx = [lockedFilterSx, lockedInputPaddingSx] as const;
const textLockAdornment = <LockAdornment />;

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
 * Universal record picker dialog: filter bar and a results table, the width of every picker the same and the height
 * fitting the rows shown (a search shows at most the admin's top N), up to a cap where the results scroll (CRM-582). Client mode filters `data` as you
 * type and scrolls infinitely; server mode is search first (see LookupServerSource). Clicking a row (or Enter on it)
 * calls `onSelect` and closes the dialog; Up / Down move between rows, Down from a text box reaches the first one.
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
    filterFields = [],
    initialFilterValues,
    lockedFilterValues,
    searchPredicate,
    selectedId,
    searchPlaceholder = 'Search…',
    showSearchBox = true,
    loading = false,
    emptyMessage,
    idleMessage,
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

    // Server mode: the query reaches the parent when the dialog opens and on Search / Clear, never while typing.
    const [submitted, setSubmitted] = useState<LookupQueryState>(() => ({ search: '', filters }));
    const submittedKey = JSON.stringify(submitted);
    const onQueryChange = server?.onQueryChange;
    const onQueryChangeRef = useRef(onQueryChange);
    useEffect(() => {
        onQueryChangeRef.current = onQueryChange;
    }, [onQueryChange]);
    useEffect(() => {
        onQueryChangeRef.current?.(JSON.parse(submittedKey) as LookupQueryState);
    }, [submittedKey]);

    // A server query's rows, in the column sort asked for (the server already picked the top ones).
    const serverRows = useMemo(() => {
        if (!server) return NO_DATA as T[];
        const sortCol = sort && columns.find((c) => c.id === sort.id);
        if (!sort || !sortCol) return server.rows;
        const dir = sort.dir === 'asc' ? 1 : -1;
        return [...server.rows].sort((a, b) => dir * cellText(a, sortCol).localeCompare(cellText(b, sortCol), undefined, { sensitivity: 'base' }));
    }, [server, sort, columns]);

    const recordCount = server ? (server.recordCount ?? server.total) : clientRecordCount;
    const filteredTotal = server ? server.total : clientFiltered.length;
    const visibleRows = server ? serverRows : clientFiltered.slice(0, visibleCount);
    const hasMore = !server && visibleRows.length < clientFiltered.length;
    const loadingRows = server ? server.loading && server.rows.length === 0 : loading;
    /** What the server-mode results area shows above (or instead of) its rows. */
    const searchFirst = server
        ? server.mode === 'all'
            ? null
            : server.mode === 'recent'
              ? server.showRecent && visibleRows.length > 0
                  ? { heading: 'Recently viewed', note: null }
                  : { heading: null, note: null }
              : {
                    heading: 'Search results',
                    note: server.total > server.rows.length ? `Showing the top ${server.rows.length} of ${server.total.toLocaleString()} matches. Refine your search to narrow them down.` : null,
                }
        : null;
    /** Server mode, nothing searched yet and no recently viewed records to show: the "type to search" hint. */
    const awaitingSearch = Boolean(server && server.mode === 'recent' && !loadingRows && visibleRows.length === 0);

    // Infinite scroll: when the marker under the last row comes into view (scrolled near the end, or the rows don't
    // fill the dialog yet), render the next batch.
    useEffect(() => {
        const root = scrollRef.current;
        const sentinel = sentinelRef.current;
        if (!hasMore || !root || !sentinel || typeof IntersectionObserver === 'undefined') return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((e) => e.isIntersecting)) return;
                setVisibleCount((n) => n + SCROLL_BATCH);
            },
            { root, rootMargin: '0px 0px 160px 0px' }
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [hasMore, visibleCount, visibleRows.length]);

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
        const blank = { ...initialFilters(filterFields), ...lockedFilterValues };
        setQuery('');
        setFilters(blank);
        restartList();
        // Back to the opening view (recently viewed records, or the search hint).
        if (server) setSubmitted({ search: '', filters: blank });
    };

    const choose = (row: T) => {
        server?.onPicked?.(row.id);
        onSelect(row);
        onClose();
    };

    /** Up / Down move between the result rows (Down from a filter field goes to the first row). */
    const moveFocus = (from: HTMLElement | null, step: 1 | -1) => {
        const rows = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('tbody tr[tabindex="0"]') ?? []);
        if (rows.length === 0) return false;
        const at = from ? rows.indexOf(from) : -1;
        const next = at === -1 ? (step === 1 ? 0 : -1) : at + step;
        if (next < 0 || next >= rows.length) return false;
        rows[next].focus();
        return true;
    };

    return (
        <Dialog
            open
            onClose={onClose}
            fullWidth
            maxWidth="lg"
            aria-labelledby="lookup-dialog-title"
            slotProps={{
                // The width of maxWidth="lg"; the height fits the rows shown (CRM-582), up to 680px or the screen, where the
                // results scroll inside. The results area keeps a floor so loading, empty and hint states don't jump.
                paper: { sx: { borderRadius: '14px', boxShadow: '0 20px 50px rgba(15,23,42,0.18)', maxHeight: 'min(680px, calc(100% - 64px))' } },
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
                        if (server) {
                            restartList();
                            setSort(null);
                            setSubmitted({ search: query.trim(), filters });
                        } else firstRowRef.current?.focus();
                    }}
                    onKeyDown={(e: React.KeyboardEvent) => {
                        // Down from a text box goes to the first result (a select's own menu keeps its arrows).
                        if (e.key !== 'ArrowDown' || !(e.target instanceof HTMLInputElement)) return;
                        if (moveFocus(null, 1)) e.preventDefault();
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
                                        slotProps={{
                                            input: isLocked(f.key) ? { endAdornment: lockAdornment } : undefined,
                                            // An empty-valued option ("All") shows its label when picked, not a blank box.
                                            ...((f.options ?? []).some((o) => o.value === '') && {
                                                select: { clearTo: '', displayEmpty: true },
                                                inputLabel: { shrink: true },
                                            }),
                                        }}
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
                                        sx={isLocked(f.key) ? [inputSx, ...lockedTextFilterSx] : inputSx}
                                        slotProps={isLocked(f.key) ? { input: { endAdornment: textLockAdornment } } : undefined}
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

                {/* Search first (server mode): what the rows are, and whether the search found more than it shows. */}
                {searchFirst?.heading && !loadingRows && (
                    <Box
                        role="status"
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            columnGap: 1.5,
                            rowGap: 0.25,
                            px: 3,
                            py: 1,
                            borderBottom: '1px solid var(--mui-palette-border-light)',
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                            {server?.mode === 'recent' ? (
                                <HistoryIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />
                            ) : (
                                <SearchIcon sx={{ fontSize: 16, color: 'var(--crm-text-blue-600)' }} />
                            )}
                            <Typography component="h3" sx={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--crm-slate-900)', letterSpacing: 0.2 }}>
                                {searchFirst.heading}
                            </Typography>
                        </Box>
                        {searchFirst.note && (
                            <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', minWidth: 0 }}>{searchFirst.note}</Typography>
                        )}
                    </Box>
                )}

                {/* Results */}
                <TableContainer ref={scrollRef} sx={{ flex: '1 1 auto', minHeight: 'min(180px, 25vh)', overflow: 'auto' }}>
                    {!awaitingSearch && (
                    <Table size="small" stickyHeader>
                        <TableHead>
                            <TableRow>
                                {columns.map((c) => (
                                    <TableCell key={c.id} align={c.align} sx={{ ...headCellSx, minWidth: c.minWidth, width: c.width }}>
                                        {c.sortable ? (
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
                                return (
                                    <TableRow
                                        key={row.id}
                                        ref={idx === 0 ? firstRowRef : undefined}
                                        hover
                                        tabIndex={0}
                                        selected={isSelected}
                                        onClick={() => choose(row)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                choose(row);
                                            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                                                e.preventDefault();
                                                moveFocus(e.currentTarget, e.key === 'ArrowDown' ? 1 : -1);
                                            }
                                        }}
                                        sx={{
                                            cursor: 'pointer',
                                            '&:hover': { backgroundColor: 'var(--mui-palette-background-subtle) !important' },
                                            '&.Mui-selected': { backgroundColor: 'var(--mui-palette-primary-soft)' },
                                            '&:focus-visible': { outline: '2px solid var(--mui-palette-primary-main)', outlineOffset: -2 },
                                            '& td': { borderBottom: '1px solid var(--mui-palette-border-light)' },
                                        }}
                                    >
                                        {columns.map((c) => (
                                            <TableCell key={c.id} align={c.align} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-600)', py: 1.1, width: c.width }}>
                                                {c.render ? c.render(row) : cellText(row, c) || '-'}
                                            </TableCell>
                                        ))}
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                    )}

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

                    {awaitingSearch && (
                        <Box sx={{ py: 6, px: 3, textAlign: 'center' }}>
                            <ManageSearchIcon sx={{ fontSize: 38, color: 'var(--mui-palette-text-muted)' }} />
                            <Typography sx={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-700)', mt: 1 }}>
                                {idleMessage ?? 'Type to search'}
                            </Typography>
                            {!idleMessage && (
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)', mt: 0.3, maxWidth: 420, mx: 'auto' }}>
                                    Enter a name, number or other detail (or pick a filter) and press Search. The top {server?.resultLimit} matches are shown.
                                </Typography>
                            )}
                        </Box>
                    )}

                    {!loadingRows && !awaitingSearch && filteredTotal === 0 && visibleRows.length === 0 && (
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
                        {server
                            ? server.mode === 'all'
                                ? `Showing ${visibleRows.length} of ${filteredTotal.toLocaleString()}`
                                : server.mode === 'search'
                                ? `Showing ${visibleRows.length} of ${filteredTotal.toLocaleString()} ${filteredTotal === 1 ? 'match' : 'matches'}`
                                : visibleRows.length
                                  ? `${visibleRows.length} recently viewed`
                                  : 'Search to see records'
                            : `Showing ${visibleRows.length} of ${filteredTotal}${hasMore ? ' · scroll for more' : ''}`}
                    </Typography>
                </Box>
            </DialogContent>
        </Dialog>
    );
}
