'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import AnimationOutlinedIcon from '@mui/icons-material/AnimationOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import ScheduleSendOutlinedIcon from '@mui/icons-material/ScheduleSendOutlined';
import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import TvOutlinedIcon from '@mui/icons-material/TvOutlined';
import { Box, Button } from '@mui/material';
import { setReducedMotion, useReducedMotion } from '@/components/common/motion/motionPreference';
import { Navbar } from '@/components/layout/Navbar';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useDashboardPulse, useRefreshDashboard } from '@/hooks/queries/useDashboardScreens';
import { useDashboardMutations, useDashboardPeople, useDashboards, useSavedDashboard } from '@/hooks/queries/useDashboards';
import type { DashboardFilters, DashboardListDto, DashboardPeople } from '@/types/dashboard.types';
import { useDisplayFormats } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { ALL_TIME, carriedPick, EVERYONE, usableFilters } from './filters/dashboardFilters';
import { canPickPeople, PeoplePill } from './filters/PeoplePill';
import { PeriodPill } from './filters/PeriodPill';
import { dash, srOnly, surface, type Sx } from './kit/dash';
import { EmptyNote, FailNote, Ghost, GhostCard } from './kit/States';
import { TipLayer } from './kit/TipLayer';
import { useDesk } from './records/desk';
import { RecordsDesk } from './records/RecordsDesk';
import type { DashboardAsk } from './saved/DashboardDialogs';
import { SCREEN_VIEWS } from './screens/registry';
import { failureText } from './screens/ScreenGate';
import { DashboardTabs } from './shell/DashboardTabs';
import { dashboardHref, isScreenKey } from './shell/links';
import { clockText, MoreMenu, UpdatedPill, type MoreItem } from './shell/PagePills';
import { usePicks } from './shell/usePicks';
import { enterFullscreen, leaveFullscreen } from './tv/tvScreen';

// A saved dashboard brings the report charts and drag and drop with it, the dialogs their forms.
const SavedDashboard = dynamic(() => import('./saved/SavedDashboard').then((m) => m.SavedDashboard), { ssr: false, loading: () => <PageGhost /> });
const DashboardDialogs = dynamic(() => import('./saved/DashboardDialogs').then((m) => m.DashboardDialogs), { ssr: false });
const DashboardWall = dynamic(() => import('./wall/DashboardWall').then((m) => m.DashboardWall), { ssr: false });

/** Nobody to pick: what the people picker falls back to when they can't be read. */
const NOBODY: DashboardPeople = { seesOthers: false, team: 0, users: [] };
/** The fixed screens open on this month; what they count can't lie ahead of today. */
const SCREENS_OPEN_ON = 'this_month';

/**
 * The Dashboard page: five fixed screens, each answering one question (Today: what needs me? Sales: are we on track, and
 * what is driving it? Support: are customers waiting too long? Team: who is ahead, and who needs help? Renewals: what
 * money is about to slip?), and the dashboards people save for themselves or their roles. `?id=` opens a screen by its
 * key or a dashboard by its id, `&tv=1` puts it on a wall. Without an id it opens on what the viewer chose.
 */
export function DashboardPage({ id, tv }: { id: string | null; tv: boolean }) {
    useDisplayFormats();
    const router = useRouter();
    const today = useBusinessToday();
    const [pick, setPick] = usePicks();
    const list = useDashboards();
    const peopleQuery = useDashboardPeople();
    const people = peopleQuery.data ?? (peopleQuery.isError ? NOBODY : undefined);
    const still = useReducedMotion();

    const open = id ?? list.data?.homeId ?? null;
    const key = isScreenKey(open) ? open : null;
    const screen = list.data?.screens.find((other) => other.key === key);
    const saved = useSavedDashboard(key ? null : open, tv);
    /** The dashboard being arranged. */
    const [arranging, setArranging] = useState<string | null>(null);
    const [ask, setAsk] = useState<DashboardAsk | null>(null);

    const opensOn = key ? SCREENS_OPEN_ON : (saved.data?.defaultPeriod ?? null);
    const usable = usableFilters(pick, people, opensOn);
    // Today is always the viewer's own, and what stands open now has no period: the records behind a number are counted the same way.
    const filters: DashboardFilters | null = screen && !(screen.people && screen.period) ? { people: screen.people ? (usable?.people ?? EVERYONE) : { kind: 'me' }, period: screen.period ? (usable?.period ?? ALL_TIME) : ALL_TIME } : usable;
    const name = screen?.name ?? saved.data?.name ?? '';

    if (tv && (key ? screen?.tv : saved.data)) {
        const leave = () => {
            leaveFullscreen();
            router.replace(dashboardHref(open!));
        };
        return <DashboardWall name={name} show={key ? { screen: key } : { dashboard: saved.data! }} filters={filters} people={people} onExit={leave} />;
    }

    // A wall display starts on an empty wall, not on the page with its bar and pickers.
    if (tv && !list.isError && !(key ? list.data : saved.data ?? saved.isError)) return <Box aria-busy aria-label="Loading" sx={{ position: 'fixed', inset: 0, zIndex: 1250, backgroundColor: dash.page }} />;

    const editing = Boolean(saved.data && arranging === saved.data.id);
    const View = key && screen ? SCREEN_VIEWS[key] : null;
    return (
        <Box sx={pageSx} data-still={still || undefined}>
            <Navbar />
            <TipLayer>
                <RecordsDesk filters={filters ?? { people: EVERYONE, period: ALL_TIME }} today={today}>
                    <Box component="main" sx={mainSx}>
                        <Box component="h1" sx={srOnly}>
                            {name ? `${name} dashboard` : 'Dashboard'}
                        </Box>
                        {!editing && (
                            <Box component="header" sx={headerSx}>
                                {list.data && open ? <OpenTabs list={list.data} open={open} name={name || 'Dashboards'} onNew={() => setAsk('new')} /> : <TabsGhost />}
                                {/* On a phone the pickers take a row of their own, under the name and the two buttons. */}
                                <Box sx={{ order: { xs: 1, sm: 0 }, ml: 'auto' }}>
                                    <UpdatedPill />
                                </Box>
                                <Box sx={{ order: { xs: 2, sm: 0 }, display: 'flex', gap: '8px', flex: { xs: '1 1 100%', sm: '0 1 auto' }, minWidth: 0, '&:empty': { display: 'none' } }}>
                                    {canPickPeople(people) && (key ? screen?.people : saved.data) && <PeoplePill people={people} value={usable?.people ?? EVERYONE} onChange={(next) => setPick({ people: next })} />}
                                    {(key ? screen?.period : saved.data) && <PeriodPill value={pick.period} opensOn={opensOn} today={today} max={key ? today : null} onChange={(next) => setPick({ period: next })} />}
                                </Box>
                                <Box sx={{ order: { xs: 1, sm: 0 }, '&:empty': { display: 'none' } }}>
                                    {list.data && open && <PageMenu list={list.data} open={open} name={name} saved={saved.data} still={still} onAsk={setAsk} onArrange={setArranging} />}
                                </Box>
                            </Box>
                        )}
                        <NotRefreshed />
                        {View ? (
                            <View key={key} filters={filters} />
                        ) : saved.data ? (
                            <SavedDashboard key={saved.data.id} dashboard={saved.data} filters={filters} editing={editing} onEditing={(on) => setArranging(on ? saved.data.id : null)} />
                        ) : list.isError && !list.data ? (
                            <FailNote onRetry={() => void list.refetch()}>Couldn’t open the dashboards.</FailNote>
                        ) : saved.isError || (key && list.data) ? (
                            <NotOpen text={saved.isError ? failureText(saved.error, 'Couldn’t open this dashboard.') : 'This dashboard isn’t open to your role.'} onHome={() => router.push(ROUTES.DASHBOARD)} />
                        ) : (
                            <PageGhost />
                        )}
                    </Box>
                    {ask && (
                        <DashboardDialogs
                            ask={ask}
                            dashboard={saved.data ?? null}
                            onClose={() => setAsk(null)}
                            onMade={(made, arrange) => {
                                setAsk(null);
                                if (arrange) setArranging(made);
                                router.push(dashboardHref(made));
                            }}
                            onDeleted={() => {
                                setAsk(null);
                                router.push(ROUTES.DASHBOARD);
                            }}
                        />
                    )}
                </RecordsDesk>
            </TipLayer>
        </Box>
    );
}

const pageSx: Sx = {
    minHeight: '100vh',
    backgroundColor: dash.page,
    // The bar above fades scrolled content into the page's own colour.
    '--crm-page-bg': dash.page,
    // "Reduce motion" in the menu stills the page like the device's own setting does.
    '&[data-still] *, &[data-still] *::before, &[data-still] *::after': { transitionDuration: '1ms !important', animation: 'none !important' },
};
/** Grows with the window, up to where a row of cards would get hard to read across. */
const mainSx: Sx = { maxWidth: 1688, mx: 'auto', px: { xs: '12px', sm: '16px', md: '24px' }, pt: { xs: '14px', md: '20px' }, pb: '40px', display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '16px' }, minWidth: 0 };
const headerSx: Sx = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 };

/** The tabs, with the picks of a shared address carried from one dashboard to the next. */
function OpenTabs({ list, open, name, onNew }: { list: DashboardListDto; open: string; name: string; onNew: () => void }) {
    return <DashboardTabs screens={list.screens} saved={list.dashboards} homeId={list.homeId} open={open} name={name} carry={carriedPick(useSearchParams())} onNew={onNew} />;
}

interface PageMenuProps {
    list: DashboardListDto;
    open: string;
    name: string;
    saved: ReturnType<typeof useSavedDashboard>['data'];
    still: boolean;
    onAsk: (ask: DashboardAsk) => void;
    onArrange: (id: string) => void;
}

/** What else can be done with the open dashboard, the viewer's rights in mind. */
function PageMenu({ list, open, name, saved, still, onAsk, onArrange }: PageMenuProps) {
    const router = useRouter();
    const desk = useDesk();
    const { setHome } = useDashboardMutations();
    const own = saved && saved.id === open ? saved : null;
    const makeHome = async () => {
        try {
            await setHome.mutateAsync(open);
            desk.say(`The Dashboard page opens on ${name} now.`);
        } catch (error) {
            desk.say(failureText(error, 'Couldn’t change it. Try again.'), true);
        }
    };
    const items: MoreItem[] = [
        ...(own
            ? [
                  // Someone else's is arranged as the viewer's own version of it; the built-in one is copied first.
                  { label: 'Customize', Icon: DashboardCustomizeOutlinedIcon, onClick: () => (own.canEdit || own.canPersonalize ? onArrange(own.id) : onAsk('mine')) },
                  ...(own.canEdit ? [{ label: 'Details', Icon: EditOutlinedIcon, onClick: () => onAsk('details') }] : []),
                  { label: 'Save a copy', Icon: ContentCopyOutlinedIcon, onClick: () => onAsk('copy') },
                  { label: 'Send on a schedule', Icon: ScheduleSendOutlinedIcon, onClick: () => onAsk('schedule') },
                  ...(own.personalized ? [{ label: 'Reset to my role’s default', Icon: RestartAltIcon, onClick: () => onAsk('reset') }] : []),
              ]
            : []),
        ...(list.canSetGoals ? [{ label: 'Set monthly goals', Icon: FlagOutlinedIcon, onClick: () => onAsk('goals') }] : []),
        ...(own || list.screens.some((screen) => screen.key === open && screen.tv)
            ? [
                  {
                      label: 'Show on a TV',
                      Icon: TvOutlinedIcon,
                      apart: true,
                      onClick: () => {
                          // The press is what lets the browser fill the display; a bookmarked address opens in the window as it is.
                          enterFullscreen();
                          router.push(dashboardHref(open, true));
                      },
                  },
              ]
            : []),
        ...(open === list.homeId ? [] : [{ label: 'Open on this dashboard', Icon: HomeOutlinedIcon, onClick: () => void makeHome() }]),
        { label: 'Reduce motion', Icon: AnimationOutlinedIcon, checked: still, onClick: () => setReducedMotion(!still) },
        ...(own?.canEdit ? [{ label: 'Delete', Icon: DeleteOutlineIcon, danger: true, apart: true, onClick: () => onAsk('delete') }] : []),
    ];
    return <MoreMenu items={items} />;
}

/** The one line that says the numbers on the page are old because reading them again failed. */
function NotRefreshed() {
    const { failed, readAt } = useDashboardPulse();
    const refresh = useRefreshDashboard();
    return failed ? <FailNote onRetry={refresh}>Couldn’t refresh. These are the numbers from {clockText(readAt)}.</FailNote> : null;
}

const NotOpen = ({ text, onHome }: { text: string; onHome: () => void }) => (
    <Box sx={{ ...surface, display: 'flex', minHeight: 320 }}>
        <EmptyNote Icon={SpaceDashboardOutlinedIcon} title={text}>
            <Button variant="contained" onClick={onHome} sx={{ ...primaryButtonSx, minHeight: 36 }}>
                Go to my dashboard
            </Button>
        </EmptyNote>
    </Box>
);

const TabsGhost = () => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '18px', height: 36, px: '13px', flex: { xs: 1, md: 'none' } }}>
        {[46, 40, 56, 42, 66].map((width, i) => (
            <Ghost key={i} sx={{ width, height: 12, display: { xs: i ? 'none' : 'block', md: 'block' } }} />
        ))}
    </Box>
);

/** The page before it is known what it opens on. */
function PageGhost() {
    return (
        <Box aria-busy aria-label="Loading" sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: { xs: '12px', md: '16px' } }}>
            {[0, 1, 2, 3].map((i) => (
                <GhostCard key={i} height={116} />
            ))}
            <GhostCard height={{ xs: 420, md: 520 }} sx={{ gridColumn: '1 / -1' }} />
        </Box>
    );
}
