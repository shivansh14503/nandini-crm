'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import TranslateOutlinedIcon from '@mui/icons-material/TranslateOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import CurrencyExchangeOutlinedIcon from '@mui/icons-material/CurrencyExchangeOutlined';
import { PillTabs, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { CurrenciesPanel } from './CurrenciesPanel';
import { DisplayFormatsPanel } from './DisplayFormatsPanel';

export type CompanyFormatsTab = 'formats' | 'currencies';

const TABS: readonly CompanyFormatsTab[] = ['formats', 'currencies'];
const isTab = (v: string | null): v is CompanyFormatsTab => Boolean(v && (TABS as readonly string[]).includes(v));

/** Follows `?tab=` on load and on later navigations to it. Renders nothing; it reads useSearchParams. */
function TabListener({ onTab }: { onTab: (tab: CompanyFormatsTab) => void }) {
    const params = useSearchParams();
    const tab = params.get('tab');
    useEffect(() => {
        if (isTab(tab)) onTab(tab);
    }, [tab, onTab]);
    return null;
}

/**
 * Admin › Company Formats: Dates & numbers (date, time and number formats, Profile Phase 5) and Currencies (the
 * quotation currencies and exchange rates, ORG-04, moved here from their own page by CRM-294; `?tab=currencies`).
 * Each tab saves on its own; a tab stays mounted after its first visit, so switching keeps unsaved edits.
 */
export function CompanyFormatsView() {
    const router = useRouter();
    const pathname = usePathname();
    const [tab, setTab] = useState<CompanyFormatsTab>('formats');
    const [currenciesLoaded, setCurrenciesLoaded] = useState(false);

    const show = useCallback((next: CompanyFormatsTab) => {
        setTab(next);
        if (next === 'currencies') setCurrenciesLoaded(true);
    }, []);
    const choose = useCallback(
        (next: CompanyFormatsTab) => {
            show(next);
            router.replace(next === 'formats' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
        },
        [pathname, router, show],
    );
    const openCurrencies = useCallback(() => choose('currencies'), [choose]);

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
                    <TranslateOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Company Formats
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        How dates, times and numbers appear for everyone, and the currencies quotations can be in with their exchange rates.
                    </Typography>
                </Box>
            </Box>

            <PillTabs<CompanyFormatsTab>
                items={[
                    { key: 'formats', label: 'Dates & numbers', icon: <EventNoteOutlinedIcon sx={{ fontSize: 18 }} /> },
                    { key: 'currencies', label: 'Currencies', icon: <CurrencyExchangeOutlinedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={choose}
            />

            <Box sx={{ display: tab === 'formats' ? 'block' : 'none', minWidth: 0 }}>
                <DisplayFormatsPanel onOpenCurrencies={openCurrencies} />
            </Box>
            {currenciesLoaded && (
                <Box sx={{ display: tab === 'currencies' ? 'block' : 'none', minWidth: 0 }}>
                    <CurrenciesPanel />
                </Box>
            )}
        </Box>
    );
}
