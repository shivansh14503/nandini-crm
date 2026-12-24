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
import ViewQuiltOutlinedIcon from '@mui/icons-material/ViewQuiltOutlined';
import { Box, Button } from '@mui/material';
import { setReducedMotion, useReducedMotion } from '@/components/common/motion/motionPreference';
import { Navbar } from '@/components/layout/Navbar';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useDashboardPulse, useRefreshNow } from '@/hooks/queries/useDashboardScreens';
import { useDashboardMutations, useDashboardPeople, useDashboards, useSavedDashboard } from '@/hooks/queries/useDashboards';
import type { DashboardDto, DashboardFilterPick, DashboardFilters, DashboardListDto, DashboardPeople, WidgetDto } from '@/types/dashboard.types';
import type { ScreenDto } from '@/types/dashboardScreens.types';
import { useDisplayFormats } from '@/utils/formats';
import { guardNavigation } from '@/hooks/useFormDraftGuard';
import { useBusinessToday } from '@/utils/userAvailability';
import { ALL_TIME, carriedPick, EVERYONE, usableFilters } from './filters/dashboardFilters';
import { canPickPeople, mayLookAt, PeoplePill } from './filters/PeoplePill';
import { PeriodPill } from './filters/PeriodPill';
import { dash, srOnly, surface, type Sx } from './kit/dash';
import { failureText } from './kit/failureText';
import { EmptyNote, FailNote, Ghost, GhostCard } from './kit/States';
import { TipLayer } from './kit/TipLayer';
import { useDesk } from './records/desk';
import { RecordsDesk } from './records/RecordsDesk';
import { BESIDE_PANEL } from './saved/board/panelWidth';
import type { DashboardAsk } from './saved/DashboardDialogs';
import { DashboardTabs } from './shell/DashboardTabs';
import { dashboardHref, isScreenKey, pickedHref } from './shell/links';
import { clockText, IconPill, MoreMenu, UpdatedPill, type MoreItem } from './shell/PagePills';
import { usePicks } from './shell/usePicks';
import { PILL_HEIGHT } from './filters/pill';
import { enterFullscreen, leaveFullscreen } from './tv/tvScreen';

// The board brings the charts and drag and drop with it, the dialogs their forms.
const BoardView = dynamic(() => import('./saved/BoardView').then((m) => m.BoardView), { ssr: false, loading: () => <PageGhost /> });
const DashboardDialogs = dynamic(() => import('./saved/DashboardDialogs').then((m) => m.DashboardDialogs), { ssr: false });
const DashboardWall = dynamic(() => import('./wall/DashboardWall').then((m) => m.DashboardWall), { ssr: false });

/** Nobody to pick: what the people picker falls back to when they can't be read. */
const NOBODY: DashboardPeople = { seesOthers: false, team: 0, members: [], users: [] };
/** The built-in tabs open on this month; what they count can't lie ahead of today. */
const TABS_OPEN_ON = 'this_month';

interface DashboardPageProps {
    id: string | null;
    tv: boolean;
}

/**
 * The Dashboard page: five built-in tabs, each answering one question (Today: what needs me? Sales: are we on track, and
 * what is driving it? Support: are customers waiting too long? Team: who is ahead, and who needs help? Renewals: what
 * money is about to slip?), and the dashboards people make for themselves or their roles, each in a tab of its own. All of
 * them are boards of dashlets that everybody can set up for themselves. `?id=` opens a tab by its key or a dashboard by its
 * id, `&tv=1` puts it on a wall. Without an id it opens on what the viewer chose.
 */
export function DashboardPage(props: DashboardPageProps) {
    // Amounts, times and dates are written as the company says. Another way of writing draws the page anew: the numbers
    // themselves stay the same, and the React Compiler keeps every text whose number did.
    return <Page key={JSON.stringify(useDisplayFormats())} {...props} />;
}

function Page({ id, tv }: DashboardPageProps) {
    const router = useRouter();
    const today = useBusinessToday();
    const [pick, setPick] = usePicks();
    const list = useDashboards(tv);
    const { user } = useAuth();
    const peopleQuery = useDashboardPeople();
    const people = peopleQuery.data ?? (peopleQuery.isError ? NOBODY : undefined);
    const still = useReducedMotion();

    const open = id ?? list.data?.homeId ?? null;
    const key = isScreenKey(open) ? open : null;
    const screen = list.data?.screens.find((other) => other.key === key);
    const saved = useSavedDashboard(key ? null : open, tv);
    const board = key ? list.data?.boards.find((other) => other.id === key) : saved.data;
    /** What is going on over the open dashboard: it is arranged, dashlets are added to it, or a dialog about it is open. */
    const [arranging, setArranging] = useState<string | null>(null);
    const [adding, setAdding] = useState<string | null>(null);
    const [ask, setAsk] = useState<DashboardAsk | null>(null);
    const [asked, setAsked] = useState(open);
    if (asked !== open) {
        // Back leads to another one; a dashboard that was just made opens with the library beside it.
        setAsked(open);
        if (adding !== open) setAdding(null);
        if (arranging !== open) setArranging(null);
        setAsk(null);
    }

    const opensOn = key ? TABS_OPEN_ON : (saved.data?.defaultPeriod ?? null);
    const usable = usableFilters(pick, people, opensOn);
    const picks = { people: key ? Boolean(screen?.people) : true, period: key ? Boolean(screen?.period) : true };
    const page = key ? tabFilters(screen, usable) : usable;
    const name = screen?.name ?? saved.data?.name ?? '';

    if (tv && board && (!key || screen?.tv)) {
        const leave = () => {
            leaveFullscreen();
            router.replace(pickedHref(open!, pick));
        };
        return <DashboardWall name={name} board={board} filters={page} people={people} onExit={leave} />;
    }

    // A wall display starts on an empty wall, not on the page with its bar and pickers.
    if (tv && !list.isError && !(key ? list.data : (saved.data ?? saved.isError))) return <Box aria-busy aria-label="Loading" sx={{ position: 'fixed', inset: 0, zIndex: 1250, backgroundColor: dash.page }} />;

    /** Its controls stand in their places while a saved dashboard is still being read, so that nothing beside them moves. */
    const here = Boolean(open && (board || (!key && !saved.isError)));
    const isArranging = Boolean(board && arranging === board.id);
    const isAdding = Boolean(board && adding === board.id);
    const changeable = Boolean(board && (board.canEdit || board.canPersonalize));
    /** Whether a dashlet has numbers to read: one that isn't open to the viewer, or is about somebody they may not look at, has none. */
    const reads = ({ report, builtin, people: whose }: WidgetDto) => Boolean(report || builtin) && !(whose?.kind === 'user' && people && !mayLookAt(whose.username, user, people));
    return (
        <Box sx={pageSx} data-still={still || undefined}>
            <Navbar />
            <TipLayer>
                <RecordsDesk open={open}>
                    <Box component="main" sx={mainSx}>
                        <Box component="h1" sx={srOnly}>
                            {name ? `${name} dashboard` : 'Dashboard'}
                        </Box>
                        {!isArranging && (
                            <Box component="header" sx={headerSx}>
                                {/* While a dashlet is set up, a new dashboard would take the page away from under it: that is asked about first. */}
                                {list.data && open ? <OpenTabs list={list.data} open={open} name={name || 'Dashboards'} onNew={() => guardNavigation(() => setAsk('new'))} /> : <TabsGhost />}
                                {/* On a phone the pickers take a row of their own, under the name and the buttons. */}
                                <Box sx={{ order: { xs: 1, sm: 0 }, ml: 'auto' }}>
                                    <UpdatedPill coming={here && (!board || board.widgets.some(reads))} />
                                </Box>
                                <Box sx={{ order: { xs: 2, sm: 0 }, display: 'flex', gap: '8px', flex: { xs: '1 1 100%', sm: '0 1 auto' }, minWidth: 0, '&:empty': { display: 'none' } }}>
                                    {here && picks.people && canPickPeople(people) && <PeoplePill people={people} value={usable?.people ?? EVERYONE} onChange={(next) => setPick({ people: next })} />}
                                    {/* Which period it opens on isn't known before it has been read. */}
                                    {here && picks.period && (
                                        <Box inert={!board} sx={{ display: 'flex', flex: { xs: '1 1 0', sm: '0 0 auto' }, minWidth: 0, ...(board || pick.period ? {} : { visibility: 'hidden' }) }}>
                                            <PeriodPill value={pick.period} opensOn={board ? opensOn : TABS_OPEN_ON} today={today} max={key ? today : null} onChange={(next) => setPick({ period: next })} />
                                        </Box>
                                    )}
                                </Box>
                                {here && list.data && (
                                    <Box data-page-tools sx={{ order: { xs: 1, sm: 0 }, display: 'flex', gap: '8px' }}>
                                        {/* On a phone it is in the menu: the name of the dashboard needs the room more. */}
                                        {(changeable || !board) && (
                                            <Box sx={{ display: { xs: 'none', sm: 'contents' } }}>
                                                <IconPill label="Add a dashlet" Icon={DashboardCustomizeOutlinedIcon} pressed={isAdding} onClick={() => setAdding(isAdding ? null : open)} />
                                            </Box>
                                        )}
                                        {board ? (
                                            <PageMenu list={list.data} board={board} pick={pick} tv={!key || Boolean(screen?.tv)} still={still} onAsk={setAsk} onArrange={() => setArranging(board.id)} onAdd={() => setAdding(board.id)} />
                                        ) : (
                                            <Box sx={{ width: PILL_HEIGHT, '@media (pointer: coarse)': { width: 40 } }} />
                                        )}
                                    </Box>
                                )}
                            </Box>
                        )}
                        <NotRefreshed />
                        {board ? (
                            <BoardView
                                key={board.id}
                                board={board}
                                page={page}
                                picks={picks}
                                arranging={isArranging}
                                onArranging={(on) => {
                                    setAdding(null);
                                    setArranging(on ? board.id : null);
                                }}
                                adding={isAdding}
                                onAdding={(on) => setAdding(on ? board.id : null)}
                            />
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
                            dashboard={board ?? null}
                            onClose={() => setAsk(null)}
                            onMade={(made, empty) => {
                                setAsk(null);
                                if (empty) setAdding(made);
                                router.push(`${dashboardHref(made)}${carriedPick(new URLSearchParams(window.location.search))}`);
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

/**
 * What the dashlets of a built-in tab go by where it has no picker: everybody whose records the viewer may see, and every
 * date. What is always the viewer's own (all of Today) says so itself.
 */
function tabFilters(tab: ScreenDto | undefined, picked: DashboardFilters | null): DashboardFilters | null {
    if (!tab || !(tab.people || tab.period)) return { people: EVERYONE, period: ALL_TIME };
    return picked && { people: tab.people ? picked.people : EVERYONE, period: tab.period ? picked.period : ALL_TIME };
}

const pageSx: Sx = {
    minHeight: '100vh',
    backgroundColor: dash.page,
    // The bar above fades scrolled content into the page's own colour.
    '--crm-page-bg': dash.page,
    // Windows' high contrast wipes out what is drawn as a background: bars, ticks and marks (`data-ink`) keep theirs.
    '@media (forced-colors: active)': { '& [data-ink]': { forcedColorAdjust: 'none' } },
    // "Reduce motion" in the menu stills the page like the device's own setting does.
    '&[data-still] *, &[data-still] *::before, &[data-still] *::after': { transitionDuration: '1ms !important', animation: 'none !important' },
};
/** Grows with the window, up to where a row of cards would get hard to read across. */
const mainSx: Sx = {
    maxWidth: 1688,
    mx: 'auto',
    px: { xs: '12px', sm: '16px', md: '24px' },
    pt: { xs: '14px', md: '20px' },
    pb: '40px',
    display: 'flex',
    flexDirection: 'column',
    gap: { xs: '12px', md: '16px' },
    minWidth: 0,
    // The library or the editor of a dashlet stands beside the board: the controls get shorter, so that they still fit in one row.
    '&:has([data-beside])': { pr: `calc(24px + ${BESIDE_PANEL})` },
    '&:has([data-beside]) [data-full]': { display: 'none' },
    '&:has([data-beside]) [data-brief]': { display: 'inline' },
    '&:has([data-beside]) > header .MuiAutocomplete-root': { width: 134 },
    // One thing at a time.
    '&:has([data-editing]) [data-page-tools]': { visibility: 'hidden' },
};
const headerSx: Sx = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 };

/** The tabs, with the picks of a shared address carried from one dashboard to the next. */
function OpenTabs({ list, open, name, onNew }: { list: DashboardListDto; open: string; name: string; onNew: () => void }) {
    return <DashboardTabs screens={list.screens} saved={list.dashboards} homeId={list.homeId} open={open} name={name} carry={carriedPick(useSearchParams())} onNew={onNew} />;
}

interface PageMenuProps {
    list: DashboardListDto;
    board: DashboardDto;
    pick: DashboardFilterPick;
    /** It can hang on a wall. */
    tv: boolean;
    still: boolean;
    onAsk: (ask: DashboardAsk) => void;
    onArrange: () => void;
    onAdd: () => void;
}

/** What else can be done with the open dashboard, the viewer's rights in mind. */
function PageMenu({ list, board, pick, tv, still, onAsk, onArrange, onAdd }: PageMenuProps) {
    const router = useRouter();
    const desk = useDesk();
    const { setHome } = useDashboardMutations();
    const { id, name, scope, canEdit, canPersonalize, personalized } = board;
    const makeHome = async () => {
        try {
            await setHome.mutateAsync(id);
            desk.say(`The Dashboard page opens on ${name} now.`);
        } catch (error) {
            desk.say(failureText(error, 'Couldn’t change it. Try again.'), true);
        }
    };
    const items: MoreItem[] = [
        ...(canEdit || canPersonalize
            ? [
                  { label: 'Add a dashlet', Icon: DashboardCustomizeOutlinedIcon, onClick: onAdd },
                  { label: 'Customize', Icon: ViewQuiltOutlinedIcon, onClick: onArrange },
              ]
            : []),
        ...(canEdit ? [{ label: 'Details', Icon: EditOutlinedIcon, onClick: () => onAsk('details') }] : []),
        { label: 'Save a copy', Icon: ContentCopyOutlinedIcon, onClick: () => onAsk('copy') },
        ...(scope === 'screen' ? [] : [{ label: 'Send on a schedule', Icon: ScheduleSendOutlinedIcon, onClick: () => onAsk('schedule') }]),
        ...(personalized ? [{ label: 'Reset to the default', Icon: RestartAltIcon, onClick: () => onAsk('reset') }] : []),
        ...(list.canSetGoals ? [{ label: 'Set monthly goals', Icon: FlagOutlinedIcon, onClick: () => onAsk('goals') }] : []),
        ...(tv
            ? [
                  {
                      label: 'Show on a TV',
                      Icon: TvOutlinedIcon,
                      apart: true,
                      onClick: () => {
                          // The press is what lets the browser fill the display; a bookmarked address opens in the window as it is.
                          enterFullscreen();
                          router.push(pickedHref(id, pick, true));
                      },
                  },
              ]
            : []),
        // The page never opens on the standard reports.
        ...(id === list.homeId || scope === 'starter' ? [] : [{ label: 'Open on this dashboard', Icon: HomeOutlinedIcon, onClick: () => void makeHome() }]),
        { label: 'Reduce motion', Icon: AnimationOutlinedIcon, checked: still, onClick: () => setReducedMotion(!still) },
        ...(canEdit ? [{ label: 'Delete', Icon: DeleteOutlineIcon, danger: true, apart: true, onClick: () => onAsk('delete') }] : []),
    ];
    return <MoreMenu items={items} />;
}

/** The one line that says the numbers on the page are old because reading them again failed. */
function NotRefreshed() {
    const { old, readAt } = useDashboardPulse();
    const refresh = useRefreshNow();
    return old ? <FailNote onRetry={refresh}>Couldn’t refresh. These are the numbers from {clockText(readAt)}.</FailNote> : null;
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
