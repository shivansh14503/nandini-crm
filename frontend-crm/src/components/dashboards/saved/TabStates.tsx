'use client';

import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import WbSunnyOutlinedIcon from '@mui/icons-material/WbSunnyOutlined';
import { Box, Button } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { ScreenKey } from '@/types/dashboardScreens.types';
import { surface } from '../kit/dash';
import { EmptyNote } from '../kit/States';

interface FirstStep {
    label: string;
    href: string;
}

type Permissions = ReturnType<typeof usePermissions>;

/** For an account without a record to count: what a built-in tab will show, and what starts it. */
const FIRST: Readonly<Record<ScreenKey, { Icon: SvgIconComponent; title: (may: Permissions) => string; start: (may: Permissions) => FirstStep | null }>> = {
    today: {
        Icon: WbSunnyOutlinedIcon,
        title: () => 'Your calls and meetings of the day, what is late, and what waits for you',
        start: ({ can }) => (can('activities', 'create') ? { label: 'Plan an activity', href: ROUTES.ACTIVITY_NEW } : null),
    },
    sales: {
        Icon: InsightsOutlinedIcon,
        title: () => 'Deals won, new leads and quotations over time, and the deals that need a push',
        start: ({ can }) => (can('leads', 'create') ? { label: 'New lead', href: ROUTES.LEAD_NEW } : can('opportunities', 'create') ? { label: 'New opportunity', href: ROUTES.OPPORTUNITY_NEW } : null),
    },
    support: {
        Icon: SupportAgentOutlinedIcon,
        title: () => 'The tickets that wait, who has them, and how fast they are answered',
        start: ({ can }) => (can('tickets', 'create') ? { label: 'New ticket', href: ROUTES.TICKET_NEW } : null),
    },
    team: {
        Icon: GroupsOutlinedIcon,
        title: () => 'How everyone is doing, side by side',
        start: ({ can }) => (can('activities', 'create') ? { label: 'Open the calendar', href: ROUTES.CALENDAR } : null),
    },
    renewals: {
        Icon: AutorenewOutlinedIcon,
        title: ({ canList }) => `${!canList('opportunities') ? 'Contracts that are about to end' : !canList('contracts') ? 'Deals still to bill' : 'Contracts that end and deals still to bill'}, before they slip`,
        start: ({ can }) => (can('contracts', 'create') ? { label: 'New contract', href: ROUTES.CONTRACT_NEW } : null),
    },
};

/** A built-in tab before there is anything to count on it. */
export function TabEmpty({ tab }: { tab: ScreenKey }) {
    const may = usePermissions();
    const { Icon, title, start } = FIRST[tab];
    const step = start(may);
    return (
        <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>
            <EmptyNote Icon={Icon} title={title(may)} sx={{ textWrap: 'balance' }}>
                {step && (
                    <Button component={Link} href={step.href} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                        {step.label}
                    </Button>
                )}
            </EmptyNote>
        </Box>
    );
}
