'use client';

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { Alert, Box, Container, IconButton, InputAdornment, TextField, Typography } from '@mui/material';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { useAuth } from '@/context/AuthContext';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { Navbar } from '@/components/layout/Navbar';
import { AppBreadcrumbsBar } from '@/components/common/AppBreadcrumbsBar';
import { PendingPage } from '@/components/layout/PendingPage';
import { ErrorAlert } from '@/components/common/ErrorAlert';
import { ADMIN_AREAS, adminPagesForAreas, searchAdminPages, type AdminPage, type AdminSearchResult } from '@/config/adminPages';
import { adminAreaTitle, adminAreasOf } from '@/utils/adminRoles';
import { readRecentAdminPages, serverRecentAdminPages, subscribeRecentAdminPages } from '@/utils/adminRecentPages';

const surfaceSx = {
    borderRadius: '12px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-paper)',
} as const;

const iconTileSx = (size: number) =>
    ({
        width: size,
        height: size,
        borderRadius: size >= 40 ? '10px' : '8px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        backgroundColor: 'var(--mui-palette-primary-soft)',
        border: '1px solid var(--mui-palette-primary-softBorder)',
        color: 'var(--crm-text-blue-600)',
        '& svg': { fontSize: size >= 40 ? 24 : 18 },
    }) as const;

const linkHoverSx = {
    transition: 'border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease',
    '&:hover, &:focus-visible': {
        borderColor: 'var(--crm-blue-300)',
        boxShadow: '0 4px 16px rgb(var(--crm-accent-rgb) / 0.10)',
        outline: 'none',
    },
} as const;

function PageCard({ page }: { page: AdminPage }) {
    return (
        <Box
            component={NextLink}
            href={page.href}
            sx={{
                ...surfaceSx,
                ...linkHoverSx,
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                p: { xs: 2, md: 2.5 },
                height: '100%',
                minWidth: 0,
                color: 'inherit',
                textDecoration: 'none',
                '&:hover .admin-card-cta, &:focus-visible .admin-card-cta': { gap: 1 },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
                <Box sx={iconTileSx(40)}>{page.icon}</Box>
                <Typography component="h3" sx={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--crm-slate-900)', minWidth: 0 }}>
                    {page.title}
                </Typography>
            </Box>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>{page.description}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {page.highlights.map((h) => (
                    <Box
                        key={h}
                        component="span"
                        sx={{
                            px: 1,
                            py: 0.25,
                            borderRadius: '6px',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            color: 'var(--crm-slate-600)',
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            border: '1px solid var(--mui-palette-border-main)',
                        }}
                    >
                        {h}
                    </Box>
                ))}
            </Box>
            <Box sx={{ mt: 'auto', pt: 1.5, borderTop: '1px dashed var(--mui-palette-border-main)' }}>
                <Box
                    className="admin-card-cta"
                    sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-text-blue-600)', transition: 'gap 0.15s ease' }}
                >
                    Open
                    <ArrowForwardRoundedIcon sx={{ fontSize: 16 }} />
                </Box>
            </Box>
        </Box>
    );
}

/** Under a search hit: the page a setting is in, and the area, unless that is named like the page (Pulse). */
function whereText({ page, setting }: AdminSearchResult): string {
    const area = ADMIN_AREAS.find((a) => a.key === page.area)!;
    if (area.title === page.title) return setting ? page.title : area.description;
    return setting ? `${page.title} · ${area.title}` : area.title;
}

function SearchResultRow({ result }: { result: AdminSearchResult }) {
    const { page, setting } = result;
    return (
        <Box
            component={NextLink}
            href={result.href}
            role="listitem"
            sx={{
                ...surfaceSx,
                ...linkHoverSx,
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                px: { xs: 1.5, md: 2 },
                py: 1.25,
                minHeight: 48,
                minWidth: 0,
                color: 'inherit',
                textDecoration: 'none',
                '&:hover, &:focus-visible': { ...linkHoverSx['&:hover, &:focus-visible'], backgroundColor: 'var(--mui-palette-primary-soft)' },
            }}
        >
            <Box sx={iconTileSx(32)}>{page.icon}</Box>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {setting ? setting.label : page.title}
                </Typography>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                    {whereText(result)}
                </Typography>
            </Box>
            <ArrowForwardRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
        </Box>
    );
}

/**
 * Administration home (admin plan F-06): admin pages grouped by admin area, a search over pages and the settings
 * inside them, and the pages this browser opened last. Pages and areas come from `config/adminPages`. Only the areas the
 * user's role holds are shown (SEC-10); a role without any gets a note instead.
 */
export default function AdminHubPage() {
    const { user, loading, error, clearError } = useAuth();
    const router = useRouter();
    const [query, setQuery] = useState('');
    // `cacheComponents` keeps the hub alive (hidden) after a page is opened from it and restores its state on Back,
    // which would bring the old search and its results back. Leaving the hub (effects clean up when it hides) clears
    // the search, so Back lands on the plain hub (CRM-457).
    useEffect(() => () => setQuery(''), []);
    // localStorage is browser-only: the server render (and hydration) shows no recent pages, the browser fills them in.
    const recentKeys = useSyncExternalStore(subscribeRecentAdminPages, readRecentAdminPages, serverRecentAdminPages);

    useRequireAuth();

    const areas = useMemo(() => adminAreasOf(user), [user]);
    const pages = useMemo(() => adminPagesForAreas(areas), [areas]);
    const results = useMemo(() => searchAdminPages(query, pages), [query, pages]);
    const searching = query.trim().length > 0;
    const recentPages = useMemo(
        () => {
            const seen = new Set<string>();
            return recentKeys
                // Rating & Response Rules shares Form Customization's path, so its visits are recorded as
                // 'form-customization': someone holding Automation without Customization sees them as the rules page.
                .map((key) => pages.find((p) => p.key === key) ?? (key === 'form-customization' ? pages.find((p) => p.key === 'rating-rules') : undefined))
                .filter((p): p is AdminPage => Boolean(p) && !seen.has(p!.key) && Boolean(seen.add(p!.key)));
        },
        [recentKeys, pages],
    );
    const sections = useMemo(
        () => ADMIN_AREAS.map((area) => ({ area, pages: pages.filter((p) => p.area === area.key) })).filter((s) => s.pages.length > 0),
        [pages],
    );

    if (loading) return <PendingPage variant="page" label="Loading administration..." />;
    if (!user) return null;

    return (
        <Box sx={{ minHeight: '100vh', backgroundColor: 'var(--mui-palette-background-subtle)', display: 'flex', flexDirection: 'column' }}>
            <Navbar />
            <ErrorAlert error={error} onClose={clearError} />

            <Container maxWidth="xl" sx={{ pt: 2, pb: 4, flex: 1 }}>
                <AppBreadcrumbsBar items={[{ label: 'Admin' }]} />

                {areas.length === 0 ? (
                    <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '13px' }}>
                        Your role doesn&apos;t include any part of Admin. Ask an Admin or Super Admin for access.
                    </Alert>
                ) : pages.length === 0 ? (
                    <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '13px' }}>
                        The admin areas your role holds ({areas.map(adminAreaTitle).join(', ')}) have no pages yet.
                    </Alert>
                ) : (
                    <>
                        <Box
                            sx={{
                                ...surfaceSx,
                                mb: 2.5,
                                p: { xs: 2, md: 3 },
                                display: 'flex',
                                flexDirection: { xs: 'column', md: 'row' },
                                alignItems: { xs: 'stretch', md: 'center' },
                                gap: 2,
                            }}
                        >
                            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, flex: 1, minWidth: 0 }}>
                                <Box sx={iconTileSx(40)}>
                                    <AdminPanelSettingsOutlinedIcon />
                                </Box>
                                <Box sx={{ minWidth: 0 }}>
                                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.15rem', color: 'var(--crm-slate-900)' }}>
                                        Administration Hub
                                    </Typography>
                                    <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, overflowWrap: 'anywhere' }}>
                                        Configure how Nandini CRM works for your organization. Signed in as{' '}
                                        <strong style={{ color: 'var(--crm-slate-700)' }}>{user.username}</strong> ({user.role}).
                                    </Typography>
                                </Box>
                            </Box>
                            <TextField
                                size="small"
                                placeholder="Search settings, e.g. password, numbering, email"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && results[0]) router.push(results[0].href);
                                    if (e.key === 'Escape') setQuery('');
                                }}
                                sx={{
                                    width: { xs: '100%', md: 380 },
                                    flexShrink: 0,
                                    '& .MuiOutlinedInput-root': { backgroundColor: 'var(--mui-palette-background-paper)', borderRadius: '10px' },
                                }}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                            </InputAdornment>
                                        ),
                                        endAdornment: query ? (
                                            <InputAdornment position="end">
                                                <IconButton
                                                    size="small"
                                                    aria-label="Clear search"
                                                    onClick={() => setQuery('')}
                                                    sx={{ color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                                                >
                                                    <CloseRoundedIcon sx={{ fontSize: 16 }} />
                                                </IconButton>
                                            </InputAdornment>
                                        ) : undefined,
                                    },
                                    htmlInput: { 'aria-label': 'Search admin pages and settings' },
                                }}
                            />
                        </Box>

                        {searching ? (
                            <Box component="section" aria-label="Search results">
                                <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)', mb: 1.25 }}>
                                    {results.length === 0
                                        ? `Nothing in the admin panel matches “${query.trim()}”.`
                                        : `${results.length} result${results.length === 1 ? '' : 's'} · Enter opens the first`}
                                </Typography>
                                <Box role="list" sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 1 }}>
                                    {results.map((r) => (
                                        <SearchResultRow key={`${r.page.key}:${r.setting?.label ?? ''}`} result={r} />
                                    ))}
                                </Box>
                            </Box>
                        ) : (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                {recentPages.length > 0 && (
                                    <Box component="section" aria-labelledby="admin-recent">
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
                                            <HistoryRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                            <Typography id="admin-recent" component="h2" sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>
                                                Recently opened
                                            </Typography>
                                        </Box>
                                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                            {recentPages.map((page) => (
                                                <Box
                                                    key={page.key}
                                                    component={NextLink}
                                                    href={page.href}
                                                    sx={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: 0.75,
                                                        minHeight: 36,
                                                        px: 1.5,
                                                        borderRadius: '9999px',
                                                        border: '1px solid var(--mui-palette-border-main)',
                                                        backgroundColor: 'var(--mui-palette-background-paper)',
                                                        color: 'var(--crm-slate-700)',
                                                        fontSize: '0.8rem',
                                                        fontWeight: 600,
                                                        textDecoration: 'none',
                                                        maxWidth: '100%',
                                                        transition: 'all 0.15s ease',
                                                        '& svg': { fontSize: 16, color: 'var(--crm-text-blue-600)' },
                                                        '&:hover, &:focus-visible': {
                                                            borderColor: 'var(--crm-blue-300)',
                                                            backgroundColor: 'var(--mui-palette-primary-soft)',
                                                            color: 'var(--crm-text-blue-700)',
                                                            outline: 'none',
                                                        },
                                                    }}
                                                >
                                                    {page.icon}
                                                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                        {page.title}
                                                    </Box>
                                                </Box>
                                            ))}
                                        </Box>
                                    </Box>
                                )}

                                {sections.map(({ area, pages }) => (
                                    <Box key={area.key} component="section" aria-labelledby={`admin-area-${area.key}`}>
                                        <Box sx={{ mb: 1.25 }}>
                                            <Typography id={`admin-area-${area.key}`} component="h2" sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                                {area.title}
                                            </Typography>
                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{area.description}</Typography>
                                        </Box>
                                        <Box
                                            sx={{
                                                display: 'grid',
                                                gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' },
                                                gap: 2,
                                            }}
                                        >
                                            {pages.map((page) => (
                                                <PageCard key={page.key} page={page} />
                                            ))}
                                        </Box>
                                    </Box>
                                ))}
                            </Box>
                        )}
                    </>
                )}
            </Container>
        </Box>
    );
}
