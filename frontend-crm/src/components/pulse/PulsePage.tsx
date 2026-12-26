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
import { PulseIcon } from './PulseIcon';
import { RightNowTab } from './now/RightNowTab';
import { PulseSettingsTab } from './settings/PulseSettingsTab';
import { TeamTab } from './team/TeamTab';
import { tabsFor, type TeamPeriodPick } from './tabs';
import { ViewLogTab } from './views/ViewLogTab';

export interface PulsePageProps {
    tab: string | null;
    /** The manager whose people are shown. */
    team: string | null;
    /** The days of the Team tab. */
    period: TeamPeriodPick;
}

/**
 * The Pulse page (CRM-685): who is using what right now, one person's day, the team's work over days, who looked at it, and the settings.
 * Whose activity somebody sees is up to their role (Admin › Roles); the view log and the settings are the admin area Pulse.
 */
export function PulsePage({ tab, team, period }: PulsePageProps) {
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
    return open === 'team' ? <TeamTab tabs={tabs} me={me} team={team} period={period} /> : <RightNowTab tabs={tabs} me={me} team={team} />;
}
