'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import HubOutlinedIcon from '@mui/icons-material/HubOutlined';
import AppsOutlinedIcon from '@mui/icons-material/AppsOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import PeopleOutlineRoundedIcon from '@mui/icons-material/PeopleOutlineRounded';
import { AllIntegrationsView } from './AllIntegrationsView';
import { PillTabs } from '@/components/settings/form-customization/builderUi';
import { cardSx } from './integrationUi';
import { CalendarAndPeopleView } from './CalendarAndPeopleView';

export type IntegrationsTab = 'overview' | 'calendar' | 'people';

const TABS: readonly IntegrationsTab[] = ['overview', 'calendar', 'people'];
const isTab = (v: string | null): v is IntegrationsTab => Boolean(v && (TABS as readonly string[]).includes(v));

/** Follows `?tab=` on load and on later navigations (the notification bell pushes `?tab=people&issue=…`). */
function TabListener({ onTab }: { onTab: (tab: IntegrationsTab) => void }) {
    const params = useSearchParams();
    const tab = params.get('tab');
    useEffect(() => {
        if (isTab(tab)) onTab(tab);
    }, [tab, onTab]);
    return null;
}

/**
 * Admin › Integrations (CRM-275): All integrations (every connector's health, INT-07),
 * Calendar & email (Google / Microsoft set-up and the company calendar settings) and People. The calendar part loads on
 * first visit and then stays mounted, so switching tabs keeps unsaved edits.
 */
export function IntegrationsView() {
    const router = useRouter();
    const pathname = usePathname();
    const [tab, setTab] = useState<IntegrationsTab>('overview');
    const [calendarLoaded, setCalendarLoaded] = useState(false);

    const show = useCallback((next: IntegrationsTab) => {
        setTab(next);
        if (next !== 'overview') setCalendarLoaded(true);
    }, []);
    const choose = useCallback(
        (next: IntegrationsTab) => {
            show(next);
            router.replace(next === 'overview' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
        },
        [pathname, router, show],
    );
    const openCalendar = useCallback(() => choose('calendar'), [choose]);
    const openPeople = useCallback(() => choose('people'), [choose]);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Suspense fallback={null}>
                <TabListener onTab={show} />
            </Suspense>
            <Box sx={{ ...cardSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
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
                    <HubOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Integrations
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        The outside services the CRM connects to, whether each is working, and their set-up. Connect the company&apos;s Google Workspace or Microsoft
                        365 once under Calendar &amp; email, and everyone with a company email gets CRM meetings and follow-ups on their work calendar; People shows who is
                        synced.
                    </Typography>
                </Box>
            </Box>

            <PillTabs<IntegrationsTab>
                items={[
                    { key: 'overview', label: 'All integrations', icon: <AppsOutlinedIcon sx={{ fontSize: 18 }} /> },
                    { key: 'calendar', label: 'Calendar & email', icon: <CalendarMonthOutlinedIcon sx={{ fontSize: 18 }} /> },
                    { key: 'people', label: 'People', icon: <PeopleOutlineRoundedIcon sx={{ fontSize: 18 }} /> },
                ]}
                value={tab}
                onChange={choose}
            />

            <Box sx={{ display: tab === 'overview' ? 'block' : 'none', minWidth: 0 }}>
                <AllIntegrationsView onManageCalendar={openCalendar} />
            </Box>
            {calendarLoaded && (
                <Box sx={{ display: tab === 'overview' ? 'none' : 'block', minWidth: 0 }}>
                    <CalendarAndPeopleView part={tab === 'people' ? 'people' : 'calendar'} onOpenPeople={openPeople} />
                </Box>
            )}
        </Box>
    );
}
