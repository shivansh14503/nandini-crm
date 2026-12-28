'use client';

import Link from 'next/link';
import { Box, Button } from '@mui/material';
import { Navbar } from '@/components/layout/Navbar';
import { PendingPage } from '@/components/layout/PendingPage';
import { dash, surface } from '@/components/dashboards/kit/dash';
import { EmptyNote, FailNote } from '@/components/dashboards/kit/States';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePulseMe } from '@/hooks/queries/usePulse';
import type { PulseUsageLevel } from '@/types/pulseScreens.types';
import { PulseIcon } from './PulseIcon';
import { ExportsTab } from './exports/ExportsTab';
import { LocationTab } from './location/LocationTab';
import { NeglectedTab } from './neglected/NeglectedTab';
import { RightNowTab } from './now/RightNowTab';
import { OverviewTab } from './overview/OverviewTab';
import { PulseSettingsTab } from './settings/PulseSettingsTab';
import { SignedInAsTab } from './signedInAs/SignedInAsTab';
import { TeamTab } from './team/TeamTab';
import { tabsFor, USUAL_PERIOD, type NeglectedDays, type TeamPeriodPick } from './tabs';
import { UsageTab } from './usage/UsageTab';
import { ViewLogTab } from './views/ViewLogTab';

export interface PulsePageProps {
    tab: string | null;
    /** The manager whose people are shown. */
    team: string | null;
    /** The days of a tab about some days; null = the usual ones of the tab. */
    period: TeamPeriodPick | null;
    /** The level CRM usage opens narrowed to. */
    level: PulseUsageLevel | null;
    /** Untouched for how many days: the Neglected tab. */
    days: NeglectedDays;
}

/**
 * The Pulse page (CRM-685): everybody on one page, who is using what right now, where they are, the team's work over days,
 * how much everybody uses the CRM, what they took out of it, who was in somebody else's account, the records nobody touches, who looked at it, and the settings.
 * Whose activity somebody sees is up to their role (Admin › Roles); the view log and the settings are the admin area Pulse.
 */
export function PulsePage({ tab, team, period, level, days }: PulsePageProps) {
    const { data: me, isError, refetch } = usePulseMe();
    if (!me && !isError) return <PendingPage variant="page" label="Loading Pulse..." />;

    const tabs = me ? tabsFor(me) : [];
    const open = tabs.find((other) => other === tab) ?? tabs[0];
    if (!me || !open) {
        return (
            <Box sx={{ minHeight: '100vh', backgroundColor: dash.page }}>
                <Navbar />
                <Box sx={{ maxWidth: 1688, mx: 'auto', p: { xs: '14px 12px', md: '20px 24px' } }}>
                    {me ? (
                        <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>
                            <EmptyNote Icon={PulseIcon} title="Pulse is for managers and admins.">
                                {me.ownDay && (
                                    <Button component={Link} href={ROUTES.PROFILE_MY_DAY} variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                        See your own day
                                    </Button>
                                )}
                            </EmptyNote>
                        </Box>
                    ) : (
                        <FailNote onRetry={() => void refetch()}>Couldn’t open Pulse.</FailNote>
                    )}
                </Box>
            </Box>
        );
    }
    if (open === 'settings') return <PulseSettingsTab tabs={tabs} />;
    if (open === 'views') return <ViewLogTab tabs={tabs} />;
    if (open === 'location') return <LocationTab tabs={tabs} me={me} team={team} />;
    if (open === 'neglected') return <NeglectedTab tabs={tabs} me={me} team={team} days={days} />;
    if (open === 'exports') return <ExportsTab tabs={tabs} me={me} team={team} period={period ?? USUAL_PERIOD.exports} />;
    if (open === 'signed-in-as') return <SignedInAsTab tabs={tabs} me={me} team={team} period={period ?? USUAL_PERIOD['signed-in-as']} />;
    if (open === 'usage') return <UsageTab tabs={tabs} me={me} team={team} period={period ?? USUAL_PERIOD.usage} level={level} />;
    if (open === 'overview') return <OverviewTab tabs={tabs} me={me} team={team} period={period ?? USUAL_PERIOD.overview} />;
    return open === 'team' ? <TeamTab tabs={tabs} me={me} team={team} period={period ?? USUAL_PERIOD.team} /> : <RightNowTab tabs={tabs} me={me} team={team} />;
}
