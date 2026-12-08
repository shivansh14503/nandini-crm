'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import GavelOutlinedIcon from '@mui/icons-material/GavelOutlined';
import { PillTabs, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { QuotationDefaultsPanel } from './QuotationDefaultsPanel';
import { TermsLibraryPanel } from './TermsLibraryPanel';

export type QuotationSettingsTab = 'defaults' | 'terms';

const TABS: readonly QuotationSettingsTab[] = ['defaults', 'terms'];
const isTab = (v: string | null): v is QuotationSettingsTab => Boolean(v && (TABS as readonly string[]).includes(v));

/** Follows `?tab=` on load and on later navigations to it. Renders nothing; it reads useSearchParams. */
function TabListener({ onTab }: { onTab: (tab: QuotationSettingsTab) => void }) {
    const params = useSearchParams();
    const tab = params.get('tab');
    useEffect(() => {
        if (isTab(tab)) onTab(tab);
    }, [tab, onTab]);
    return null;
}

/**
 * Admin › Sales setup › Quotation Settings (admin plan SAL-01, Jira CRM-297): Defaults (what new opportunities and
 * quotations start with, and each issuing company's terms and PDF template) and the Terms library (`?tab=terms`). Each
 * tab saves on its own; a tab stays mounted after its first visit, so switching keeps unsaved edits.
 */
export function QuotationSettingsView() {
    const router = useRouter();
    const pathname = usePathname();
    const [tab, setTab] = useState<QuotationSettingsTab>('defaults');
    const [termsLoaded, setTermsLoaded] = useState(false);

    const show = useCallback((next: QuotationSettingsTab) => {
        setTab(next);
        if (next === 'terms') setTermsLoaded(true);
    }, []);
    const choose = useCallback(
        (next: QuotationSettingsTab) => {
            show(next);
            router.replace(next === 'defaults' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
        },
        [pathname, router, show],
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Suspense fallback={null}>
                <TabListener onTab={show} />
            </Suspense>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <RequestQuoteOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Quotation Settings
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        What new opportunities and quotations start with, each issuing company&apos;s terms and PDF template, and the library of terms
                        quotations pick from.
                    </Typography>
                </Box>
            </Box>

            <PillTabs<QuotationSettingsTab>
                items={[
                    { key: 'defaults', label: 'Defaults', icon: <TuneOutlinedIcon sx={{ fontSize: 18 }} /> },
                    { key: 'terms', label: 'Terms library', icon: <GavelOutlinedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={choose}
            />

            <Box sx={{ display: tab === 'defaults' ? 'block' : 'none', minWidth: 0 }}>
                <QuotationDefaultsPanel />
            </Box>
            {termsLoaded && (
                <Box sx={{ display: tab === 'terms' ? 'block' : 'none', minWidth: 0 }}>
                    <TermsLibraryPanel />
                </Box>
            )}
        </Box>
    );
}
