'use client';

import React, { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    InputAdornment,
    Link,
    MenuItem,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import SyncRoundedIcon from '@mui/icons-material/SyncRounded';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import {
    Badge,
    errorMessage,
    inputSx,
    LabeledSwitch,
    panelHeaderSx,
    PillTabs,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { currencyKeys, useCurrencyOverview, useCurrencySettings, useRefreshRates, useTestRateSource } from '@/hooks/queries/useCurrencies';
import { BASE_CURRENCY, CURRENCY_CATALOG, MAX_EXCHANGE_RATE, rateDecimals, roundRate } from '@/lib/currencies';
import {
    RATE_SOURCE_INFO,
    RATE_SOURCE_LABELS,
    RATE_SOURCES,
    REFRESH_HOURS,
    type CurrencyAdminRow,
    type CurrencySettings,
    type RateSource,
    type SourceTest,
} from '@/types/currency.types';
import { fmtCount, fmtDay, fmtInstant, fmtMoney } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** The screen's copy of the setting: fixed rates as typed, so a half-typed rate isn't lost. */
interface Draft {
    quotationCurrencies: string[];
    sources: Record<RateSource, boolean>;
    refreshHours: CurrencySettings['refreshHours'];
    fixedText: Record<string, string>;
}

const FOREIGN = CURRENCY_CATALOG.filter((c) => c.code !== BASE_CURRENCY);
const CATALOG_ORDER = new Map(CURRENCY_CATALOG.map((c, i) => [c.code, i]));
/** The dropdown lists the offered currencies in the list's order (INR, USD, EUR, GBP, then A to Z). */
const inCatalogOrder = (codes: string[]) => [...codes].sort((a, b) => (CATALOG_ORDER.get(a) ?? 0) - (CATALOG_ORDER.get(b) ?? 0));

const toDraft = (s: CurrencySettings): Draft => ({
    quotationCurrencies: [...s.quotationCurrencies],
    sources: { ...s.sources },
    refreshHours: s.refreshHours,
    fixedText: Object.fromEntries(Object.entries(s.fixedRates).map(([code, rate]) => [code, String(rate)])),
});

/** The setting a draft saves: fixed rates only for offered currencies, blank ones left out. */
const toSettings = (d: Draft): CurrencySettings => ({
    quotationCurrencies: d.quotationCurrencies,
    sources: d.sources,
    refreshHours: d.refreshHours,
    fixedRates: Object.fromEntries(
        d.quotationCurrencies.filter((code) => (d.fixedText[code] ?? '').trim() !== '').map((code) => [code, Number(d.fixedText[code].trim())]),
    ),
});

/** The problem with a typed fixed rate (same rules as the API and the quotation's Exchange Rate), or null. */
function fixedRateIssue(text: string | undefined): string | null {
    const value = (text ?? '').trim();
    if (!value) return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return 'Enter a number.';
    if (n <= 0) return 'Must be more than 0.';
    if (n > MAX_EXCHANGE_RATE) return 'Too large.';
    if (roundRate(n) !== n) return `At most ${rateDecimals(n)} decimals.`;
    return null;
}

const rupees = (rate: number) => fmtMoney(rate, { minDecimals: 2, maxDecimals: rateDecimals(rate), currencyCode: BASE_CURRENCY });

const linkSx = { color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } } as const;
const headCellSx = {
    fontSize: '0.7rem',
    fontWeight: 700,
    color: 'var(--mui-palette-text-secondary)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    whiteSpace: 'nowrap',
} as const;
const cellSx = { fontSize: '0.84rem', color: 'var(--mui-palette-text-primary)', verticalAlign: 'top', py: 1.25 } as const;
const titleSx = { fontWeight: 700, fontSize: '0.9rem', color: 'var(--crm-slate-900)', ...sectionTitleCaseSx } as const;
const subtitleSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' } as const;

/**
 * Admin › Company Formats › Currencies (admin plan ORG-04, Jira CRM-291; a tab of Company Formats since CRM-294): which currencies the quotation Currency dropdown
 * offers besides INR, the exchange rate sources (Frankfurter, then ExchangeRate-API for anything it didn't quote) and
 * how often they are asked again, and fixed rates that replace the fetched ones. Saved as the `company.currencies`
 * setting; the rates themselves come from `/api/admin/currencies`. A quotation starts with the rate shown here and the
 * user may change it on the quotation.
 */
export function CurrenciesPanel() {
    const queryClient = useQueryClient();
    const { query, save, reset } = useCurrencySettings();
    const overview = useCurrencyOverview();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
    const saved = query.data?.value ?? null;
    const current = draft ?? (saved ? toDraft(saved) : null);

    const issues = useMemo(
        () => (current ? Object.fromEntries(current.quotationCurrencies.map((code) => [code, fixedRateIssue(current.fixedText[code])])) : {}),
        [current],
    );
    const valid = Object.values(issues).every((x) => x === null);
    const dirty = Boolean(draft && saved && JSON.stringify(toSettings(draft)) !== JSON.stringify(saved));
    useLeaveGuard(dirty, 'You have unsaved currency changes. Leave this page and lose them?');

    const change = (fn: (next: Draft) => void) => {
        if (!current) return;
        const next: Draft = { ...current, quotationCurrencies: [...current.quotationCurrencies], sources: { ...current.sources }, fixedText: { ...current.fixedText } };
        fn(next);
        setDraft(next);
        setBanner(null);
    };

    const afterSave = (text: string) => {
        setDraft(null);
        setBanner({ severity: 'success', text });
        // The quotation dropdown and the source switches follow the saved setting.
        void queryClient.invalidateQueries({ queryKey: currencyKeys.all });
    };

    const onSave = async () => {
        if (!draft || !valid) return;
        try {
            await save.mutateAsync(toSettings(draft));
            afterSave('Currencies saved. New quotations offer them from now on.');
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    const onReset = async () => {
        try {
            await reset.mutateAsync();
            afterSave('Currencies are back to the built-in US Dollar, Euro, British Pound and UAE Dirham, with both rate sources on.');
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    if (query.isError) return <Alert severity="error">{errorMessage(query.error, "Couldn't load the currencies.")}</Alert>;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                <Box sx={{ minWidth: 0, flex: '1 1 320px' }}>
                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)' }}>
                        Currencies
                    </Typography>
                    <Typography sx={{ mt: 0.25, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 780 }}>
                        Pick the currencies a quotation can be in. The CRM&apos;s own currency is the Indian Rupee: product prices and GST are in rupees. A quotation in
                        another currency starts with the rate shown here, the user can change it on the quotation, and it carries no GST.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', width: { xs: '100%', sm: 'auto' } }}>
                    <Button variant="outlined" onClick={() => void onReset()} disabled={!saved || reset.isPending || save.isPending} sx={secondaryButtonSx}>
                        Reset to built-in
                    </Button>
                    <Button variant="outlined" onClick={() => setDraft(null)} disabled={!dirty || save.isPending} sx={secondaryButtonSx}>
                        Discard changes
                    </Button>
                    <Tooltip title={dirty && !valid ? 'Fix the highlighted rates first' : ''}>
                        <span>
                            <Button variant="contained" onClick={() => void onSave()} disabled={!dirty || !valid || save.isPending} sx={primaryButtonSx}>
                                {save.isPending ? 'Saving…' : 'Save'}
                            </Button>
                        </span>
                    </Tooltip>
                </Box>
            </Box>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            {!current ? (
                <Skeleton variant="rounded" height={420} />
            ) : (
                <>
                    <RatesCard draft={current} change={change} dirty={dirty} />
                    <CurrencyTable draft={current} change={change} issues={issues} rows={overview.data?.currencies ?? null} />
                </>
            )}
        </Box>
    );
}

function RatesCard({ draft, change, dirty }: { draft: Draft; change: (fn: (next: Draft) => void) => void; dirty: boolean }) {
    const overview = useCurrencyOverview();
    const refresh = useRefreshRates();
    const test = useTestRateSource();
    const [tests, setTests] = useState<Partial<Record<RateSource, SourceTest | { error: string }>>>({});
    const [refreshNote, setRefreshNote] = useState<{ ok: boolean; text: string } | null>(null);
    const data = overview.data;
    const savedSourceOn = Boolean(data?.sources.some((s) => s.enabled));

    const runTest = async (source: RateSource) => {
        setTests((t) => ({ ...t, [source]: undefined }));
        try {
            const result = await test.mutateAsync(source);
            setTests((t) => ({ ...t, [source]: result }));
        } catch (err) {
            setTests((t) => ({ ...t, [source]: { error: errorMessage(err) } }));
        }
    };

    const runRefresh = async () => {
        setRefreshNote(null);
        try {
            const { outcome } = await refresh.mutateAsync();
            const failed = outcome.results.filter((r) => !r.ok);
            setRefreshNote(
                outcome.ok
                    ? { ok: true, text: `Rates fetched: ${outcome.results.filter((r) => r.ok).map((r) => `${fmtCount(r.count)} from ${r.label}`).join(', ')}.` }
                    : { ok: false, text: failed.map((r) => `${r.label}: ${r.error}`).join(' ') || 'No source answered.' },
            );
        } catch (err) {
            setRefreshNote({ ok: false, text: errorMessage(err) });
        }
    };

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
                    <Typography sx={titleSx}>Exchange rates</Typography>
                    <Typography sx={subtitleSx}>
                        {overview.isLoading
                            ? 'Loading…'
                            : data?.fetchedAt
                              ? `Last fetched ${fmtInstant(data.fetchedAt)}${data.nextRefreshAt ? ` · next fetch after ${fmtInstant(data.nextRefreshAt)}` : ''}`
                              : 'Not fetched yet. The rates are fetched the first time someone opens a quotation, or now with Fetch rates now.'}
                    </Typography>
                </Box>
                <Tooltip title={!savedSourceOn ? 'Switch on a rate source and save first.' : dirty ? 'Uses the saved sources. Save your changes first to fetch with them.' : ''}>
                    <span>
                        <Button
                            variant="outlined"
                            size="small"
                            startIcon={refresh.isPending ? <CircularProgress size={14} /> : <SyncRoundedIcon fontSize="small" />}
                            onClick={() => void runRefresh()}
                            disabled={refresh.isPending || !savedSourceOn}
                            sx={{ ...secondaryButtonSx, minHeight: 34, backgroundColor: 'var(--mui-palette-background-paper)' }}
                        >
                            Fetch rates now
                        </Button>
                    </span>
                </Tooltip>
            </Box>

            <Box sx={{ p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {overview.isError && <Alert severity="warning">{errorMessage(overview.error, "Couldn't load the fetched rates.")}</Alert>}
                {refreshNote && (
                    <Alert severity={refreshNote.ok ? 'success' : 'error'} onClose={() => setRefreshNote(null)}>
                        {refreshNote.text}
                    </Alert>
                )}

                {RATE_SOURCES.map((source, i) => {
                    const status = data?.sources.find((s) => s.key === source);
                    const result = tests[source];
                    const testing = test.isPending && test.variables === source;
                    return (
                        <Box
                            key={source}
                            sx={{
                                display: 'grid',
                                gridTemplateColumns: { xs: 'auto minmax(0, 1fr)', md: 'auto minmax(0, 1fr) auto' },
                                columnGap: 1.5,
                                rowGap: 1,
                                alignItems: 'start',
                                pb: 1.5,
                                borderBottom: '1px solid var(--mui-palette-border-light)',
                            }}
                        >
                            <Box sx={{ pt: 0.25 }}>
                                <LabeledSwitch checked={draft.sources[source]} onChange={(on) => change((next) => void (next.sources[source] = on))} label={`Use ${RATE_SOURCE_LABELS[source]}`} />
                            </Box>
                            <Box sx={{ minWidth: 0 }}>
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                    <Link href={RATE_SOURCE_INFO[source].href} target="_blank" rel="noopener noreferrer" sx={{ ...linkSx, fontWeight: 700, fontSize: '0.86rem' }}>
                                        {RATE_SOURCE_LABELS[source]}
                                    </Link>
                                    <Badge tone="neutral">{i === 0 ? 'Asked first' : 'Fallback'}</Badge>
                                </Box>
                                <Typography sx={{ ...subtitleSx, mt: 0.25 }}>{RATE_SOURCE_INFO[source].description}</Typography>
                                {status?.lastError && (!status.lastOkAt || (status.lastErrorAt ?? '') > status.lastOkAt) ? (
                                    <StatusLine ok={false} text={`Last try failed${status.lastErrorAt ? ` ${fmtInstant(status.lastErrorAt)}` : ''}: ${status.lastError}`} />
                                ) : status?.lastOkAt ? (
                                    <StatusLine ok text={`Last answered ${fmtInstant(status.lastOkAt)}`} />
                                ) : null}
                                {result && (
                                    <StatusLine
                                        ok={'ok' in result && result.ok}
                                        text={
                                            'ok' in result
                                                ? result.ok
                                                    ? `Test: answered in ${fmtCount(result.ms)} ms with ${fmtCount(Object.keys(result.rates).length)} rates${result.rateDate ? ` for ${fmtDay(result.rateDate)}` : ''}${result.rates.USD ? ` (1 USD = ${rupees(result.rates.USD)})` : ''}.`
                                                    : `Test failed: ${result.error}`
                                                : `Test failed: ${result.error}`
                                        }
                                    />
                                )}
                            </Box>
                            <Box sx={{ gridColumn: { xs: '2', md: 'auto' } }}>
                                <Button
                                    variant="outlined"
                                    size="small"
                                    onClick={() => void runTest(source)}
                                    disabled={testing}
                                    startIcon={testing ? <CircularProgress size={14} /> : undefined}
                                    sx={{ ...secondaryButtonSx, minHeight: 34 }}
                                >
                                    Test
                                </Button>
                            </Box>
                        </Box>
                    );
                })}

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                    <Typography component="label" htmlFor="currency-refresh-hours" sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)' }}>
                        Fetch new rates every
                    </Typography>
                    <TextField
                        id="currency-refresh-hours"
                        select
                        size="small"
                        value={draft.refreshHours}
                        onChange={(e) => change((next) => void (next.refreshHours = Number(e.target.value) as Draft['refreshHours']))}
                        sx={{ ...inputSx, width: 140 }}
                    >
                        {REFRESH_HOURS.map((h) => (
                            <MenuItem key={h} value={h}>
                                {h} hours
                            </MenuItem>
                        ))}
                    </TextField>
                    <Typography sx={subtitleSx}>Both sources publish new rates once a working day.</Typography>
                </Box>
                {!draft.sources.frankfurter && !draft.sources.openErApi && (
                    <Alert severity="info">With both sources off, quotations start with the fixed rates below; users type the rate for any other currency.</Alert>
                )}
                {draft.sources.openErApi && (
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)' }}>
                        <Link href={RATE_SOURCE_INFO.openErApi.href} target="_blank" rel="noopener noreferrer" sx={linkSx}>
                            Rates By Exchange Rate API
                        </Link>
                    </Typography>
                )}
            </Box>
        </Box>
    );
}

function StatusLine({ ok, text }: { ok: boolean; text: string }) {
    const Icon = ok ? CheckCircleOutlineRoundedIcon : ErrorOutlineRoundedIcon;
    return (
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, mt: 0.75 }}>
            <Icon sx={{ fontSize: 16, mt: '1px', color: ok ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-error-main)' }} />
            <Typography sx={{ fontSize: '0.78rem', color: ok ? 'var(--mui-palette-text-secondary)' : 'var(--mui-palette-error-main)', overflowWrap: 'anywhere', minWidth: 0 }}>
                {text}
            </Typography>
        </Box>
    );
}

type TableView = 'offered' | 'all';

function CurrencyTable({
    draft,
    change,
    issues,
    rows,
}: {
    draft: Draft;
    change: (fn: (next: Draft) => void) => void;
    issues: Record<string, string | null>;
    rows: CurrencyAdminRow[] | null;
}) {
    const [view, setView] = useState<TableView>('offered');
    const [search, setSearch] = useState('');
    const fetched = useMemo(() => new Map((rows ?? []).map((r) => [r.code, r])), [rows]);
    const offered = new Set(draft.quotationCurrencies);
    const term = search.trim().toLowerCase();
    const matches = (code: string, name: string) => !term || code.toLowerCase().includes(term) || name.toLowerCase().includes(term);
    const visible = FOREIGN.filter((c) => (view === 'all' || offered.has(c.code)) && matches(c.code, c.name));
    const showBase = matches(BASE_CURRENCY, CURRENCY_CATALOG[0].name);

    const toggle = (code: string, on: boolean) =>
        change((next) => {
            next.quotationCurrencies = on ? inCatalogOrder([...next.quotationCurrencies, code]) : next.quotationCurrencies.filter((c) => c !== code);
        });

    return (
        <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
                    <Typography sx={titleSx}>Quotation currencies</Typography>
                    <Typography sx={subtitleSx}>
                        The Currency dropdown on quotations: Indian Rupee, then {draft.quotationCurrencies.length ? draft.quotationCurrencies.join(', ') : 'nothing else'}.
                    </Typography>
                </Box>
                <TextField
                    size="small"
                    placeholder="Search currencies"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    slotProps={{
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchRoundedIcon fontSize="small" sx={{ color: 'var(--mui-palette-text-muted)' }} />
                                </InputAdornment>
                            ),
                        },
                        htmlInput: { 'aria-label': 'Search currencies' },
                    }}
                    sx={{ ...inputSx, flex: { xs: '1 1 100%', sm: '0 1 240px' } }}
                />
            </Box>
            <Box sx={{ p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <PillTabs<TableView>
                    items={[
                        { key: 'offered', label: 'Offered', count: draft.quotationCurrencies.length + 1 },
                        { key: 'all', label: 'All currencies', count: CURRENCY_CATALOG.length },
                    ]}
                    value={view}
                    onChange={setView}
                />
                <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 760 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={{ ...headCellSx, width: 64 }}>Offer</TableCell>
                                <TableCell sx={headCellSx}>Currency</TableCell>
                                <TableCell sx={headCellSx}>Latest rate</TableCell>
                                <TableCell sx={{ ...headCellSx, width: 220 }}>Fixed rate</TableCell>
                                <TableCell sx={headCellSx}>Quotations start with</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {showBase && (
                                <TableRow>
                                    <TableCell sx={cellSx}>
                                        <Tooltip title="The CRM's own currency is always offered.">
                                            <span>
                                                <Checkbox size="small" checked disabled slotProps={{ input: { 'aria-label': 'Offer Indian Rupee' } }} sx={{ p: 0.5 }} />
                                            </span>
                                        </Tooltip>
                                    </TableCell>
                                    <TableCell sx={cellSx}>
                                        <CurrencyName code={BASE_CURRENCY} name={CURRENCY_CATALOG[0].name} symbol={CURRENCY_CATALOG[0].symbol} />
                                        <Box sx={{ mt: 0.5 }}>
                                            <Badge tone="system">Base currency</Badge>
                                        </Box>
                                    </TableCell>
                                    <TableCell sx={cellSx}>—</TableCell>
                                    <TableCell sx={cellSx}>—</TableCell>
                                    <TableCell sx={{ ...cellSx, color: 'var(--mui-palette-text-secondary)' }}>No conversion, GST as usual</TableCell>
                                </TableRow>
                            )}
                            {visible.map((c) => {
                                const on = offered.has(c.code);
                                const row = fetched.get(c.code);
                                const text = draft.fixedText[c.code] ?? '';
                                const issue = on ? issues[c.code] : null;
                                const fixed = on && text.trim() && !issue ? Number(text.trim()) : null;
                                const starting = fixed ?? row?.fetchedRate ?? null;
                                return (
                                    <TableRow key={c.code} hover>
                                        <TableCell sx={cellSx}>
                                            <Checkbox size="small" checked={on} onChange={(e) => toggle(c.code, e.target.checked)} slotProps={{ input: { 'aria-label': `Offer ${c.name}` } }} sx={{ p: 0.5 }} />
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            <CurrencyName code={c.code} name={c.name} symbol={c.symbol} />
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            {rows === null ? (
                                                <Skeleton width={90} />
                                            ) : row?.fetchedRate ? (
                                                <>
                                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{rupees(row.fetchedRate)}</Typography>
                                                    <Typography sx={{ ...subtitleSx, fontSize: '0.72rem' }}>
                                                        {row.fetchedSource ? RATE_SOURCE_LABELS[row.fetchedSource] : ''}
                                                        {row.rateDate ? `, ${fmtDay(row.rateDate)}` : ''}
                                                    </Typography>
                                                </>
                                            ) : (
                                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)' }}>Not fetched</Typography>
                                            )}
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            <TextField
                                                size="small"
                                                value={text}
                                                disabled={!on}
                                                placeholder={on ? 'Use latest' : 'Offer it first'}
                                                onChange={(e) => {
                                                    const value = e.target.value;
                                                    change((next) => void (next.fixedText[c.code] = value));
                                                }}
                                                error={Boolean(issue)}
                                                helperText={issue ?? undefined}
                                                slotProps={{
                                                    input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
                                                    htmlInput: { inputMode: 'decimal', 'aria-label': `Fixed rate for 1 ${c.code}` },
                                                }}
                                                sx={{ ...inputSx, width: '100%' }}
                                            />
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            {!on ? (
                                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)' }}>Not offered</Typography>
                                            ) : starting ? (
                                                <>
                                                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                                                        1 {c.code} = {rupees(starting)}
                                                    </Typography>
                                                    <Typography sx={{ ...subtitleSx, fontSize: '0.72rem' }}>{fixed ? 'Fixed rate' : 'Latest rate'}</Typography>
                                                </>
                                            ) : (
                                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-amber-700)' }}>No rate yet: users type it on the quotation</Typography>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                            {!showBase && visible.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={5} sx={{ ...cellSx, textAlign: 'center', color: 'var(--mui-palette-text-secondary)', py: 3 }}>
                                        {term ? 'No currency matches your search.' : 'No other currency is offered yet. Open All currencies to add one.'}
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </Box>
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                    A fixed rate replaces the fetched one for new quotations. Saved quotations keep the rate they were made with. Taking a currency off the dropdown
                    doesn&apos;t change the quotations already in it.
                </Typography>
            </Box>
        </Box>
    );
}

function CurrencyName({ code, name, symbol }: { code: string; name: string; symbol: string }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                {code} <Box component="span" sx={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>· {symbol}</Box>
            </Typography>
            <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>{name}</Typography>
        </Box>
    );
}
