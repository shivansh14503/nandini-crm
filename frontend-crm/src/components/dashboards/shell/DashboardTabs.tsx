'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { SvgIconComponent } from '@mui/icons-material';
import AddIcon from '@mui/icons-material/Add';
import DashboardCustomizeOutlinedIcon from '@mui/icons-material/DashboardCustomizeOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import { Box, Drawer, ListSubheader, Menu, MenuItem } from '@mui/material';
import type { DashboardSummaryDto } from '@/types/dashboard.types';
import { dash, ellipsis, focusRing, HOVER, plainButton, pressedSx, stillSx, tint, type, type Sx } from '../kit/dash';
import { PILL_HEIGHT, pillSx } from '../filters/pill';
import { SCREEN_ICONS } from '../screens/icons';
import { dashboardHref, isScreenKey, SAVED_GROUPS, type DashboardsOpen } from './links';
import { tabsOf, tabsThatFit } from './tabRow';

export interface DashboardTabsProps extends DashboardsOpen {
    /** The built-in tab or saved dashboard that is open, and its name. */
    open: string;
    name: string;
    /** What a link to another one carries along: the people and period of a shared address. */
    carry: string;
    onNew: () => void;
}

/** From here on every dashboard has its own tab; below, one button opens a sheet with all of them. */
const WIDE = 'md';
/** Between two tabs. */
const GAP = 2;
/** A long name is cut here; its tooltip says all of it. */
const NAME_WIDTH = 170;

/** The dashboards side by side: the built-in tabs, one for each saved dashboard, and the menu with all the saved ones at the end. */
export function DashboardTabs(props: DashboardTabsProps) {
    return (
        <Box component="nav" aria-label="Dashboards" sx={{ minWidth: 0, flex: { xs: '1 1 0', [WIDE]: '1 1 auto' } }}>
            <Box sx={{ display: { xs: 'none', [WIDE]: 'flex' }, alignItems: 'center', gap: `${GAP}px`, minWidth: 0 }}>
                {props.screens.map((screen) => (
                    <Tab key={screen.key} href={`${dashboardHref(screen.key)}${props.carry}`} label={screen.name} on={screen.key === props.open} />
                ))}
                <SavedTabs {...props} />
            </Box>
            <Box sx={{ display: { xs: 'block', [WIDE]: 'none' } }}>
                <TabsSheet {...props} />
            </Box>
        </Box>
    );
}

/** How wide each saved dashboard's tab is by its name, and whether that was cut; `menu`: the button after them. */
interface Widths {
    room: number;
    menu: number;
    tabs: ReadonlyMap<string, { width: number; cut: boolean }>;
}

/** The saved dashboards' own tabs, as many as there is room for before the pickers, and the menu with all of them. */
function SavedTabs(props: DashboardTabsProps) {
    const { saved, open, homeId, carry } = props;
    const room = useRef<HTMLDivElement>(null);
    const ruler = useRef<HTMLDivElement>(null);
    const [widths, setWidths] = useState<Widths | null>(null);
    const tabs = tabsOf(saved, open, homeId);
    const names = JSON.stringify(tabs.map(({ id, name }) => [id, name]));
    // Before the first paint, and whenever the window, the names or the font change.
    useLayoutEffect(() => {
        const line = room.current;
        const marks = Array.from(ruler.current?.children ?? []) as HTMLElement[];
        if (!line) return;
        const measure = () =>
            setWidths({
                room: line.offsetWidth,
                menu: marks.at(-1)?.offsetWidth ?? 0,
                tabs: new Map(marks.slice(0, -1).map((mark) => [mark.dataset.tab!, { width: mark.offsetWidth, cut: Array.from(mark.querySelectorAll('span span')).some((text) => text.scrollWidth > text.clientWidth) }])),
            });
        measure();
        const watcher = new ResizeObserver(measure);
        [line, ...marks].forEach((part) => watcher.observe(part));
        return () => watcher.disconnect();
    }, [names]);

    const widthOf = (id: string) => widths?.tabs.get(id)?.width ?? 0;
    const fit = tabsThatFit(
        tabs.map(({ id }) => ({ id, width: widthOf(id) })),
        widths ? widths.room - widths.menu : 0,
        props,
        GAP,
    );
    return (
        <Box
            ref={room}
            // The open one and the menu always have their room: the pickers go to a line of their own first.
            style={{ minWidth: widths ? widthOf(open) + GAP + widths.menu : undefined }}
            sx={{ position: 'relative', flex: '1 1 0', width: 0, display: 'flex', alignItems: 'center', gap: `${GAP}px` }}
        >
            {tabs
                .filter(({ id }) => fit.has(id))
                .map(({ id, name }) => (
                    <Tab key={id} href={`${dashboardHref(id)}${carry}`} label={name} on={id === open} tip={widths?.tabs.get(id)?.cut ? name : undefined} />
                ))}
            <SavedMenu {...props} />
            <Box ref={ruler} aria-hidden sx={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', visibility: 'hidden', display: 'flex' }}>
                {tabs.map(({ id, name }) => (
                    <Box key={id} component="span" data-tab={id} sx={tabSx(false)}>
                        <TabLabel>{name}</TabLabel>
                    </Box>
                ))}
                <SavedLabel />
            </Box>
        </Box>
    );
}

const tabSx = (on: boolean): Sx => ({
    appearance: 'none',
    font: 'inherit',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    height: PILL_HEIGHT,
    flexShrink: 0,
    minWidth: 0,
    px: '13px',
    borderRadius: '10px',
    border: `1px solid ${on ? dash.lineStrong : 'transparent'}`,
    backgroundColor: on ? dash.card : 'transparent',
    boxShadow: on ? dash.shadowCard : 'none',
    fontSize: '0.875rem',
    fontWeight: on ? 600 : 500,
    color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
    textDecoration: 'none',
    transition: `background-color ${HOVER}, color ${HOVER}`,
    ...(on ? {} : { '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' } }),
    ...focusRing,
    ...stillSx,
});

/** As wide when open as when not, though its letters get heavier: the other tabs stay where they are. */
const TabLabel = ({ children }: { children: string }) => (
    <Box component="span" data-label={children} sx={{ display: 'inline-grid', minWidth: 0, maxWidth: NAME_WIDTH, '& > span': ellipsis, '&::after': { content: 'attr(data-label)', height: 0, overflow: 'hidden', visibility: 'hidden', fontWeight: 600 } }}>
        <span>{children}</span>
    </Box>
);

const Tab = ({ href, label, on, tip }: { href: string; label: string; on: boolean; tip?: string }) => (
    <Box component={Link} href={href} aria-current={on ? 'page' : undefined} data-tip={tip} sx={tabSx(on)}>
        <TabLabel>{label}</TabLabel>
    </Box>
);

/** Its place on the list: the name, and a house on the one the page opens on. */
const SavedName = ({ dashboard, home }: { dashboard: DashboardSummaryDto; home: boolean }) => (
    <>
        <Box component="span" sx={{ flex: 1, ...ellipsis }}>
            {dashboard.name}
        </Box>
        {home && <HomeOutlinedIcon titleAccess="The Dashboard page opens on it" sx={{ fontSize: 16, color: dash.muted }} />}
    </>
);

const groupsOf = (saved: readonly DashboardSummaryDto[]) => SAVED_GROUPS.map((group) => ({ ...group, list: saved.filter((dashboard) => dashboard.scope === group.scope) })).filter((group) => group.list.length > 0);

/** The face of the menu: always the same, whatever is open. */
const SavedLabel = () => (
    <Box component="span" sx={{ ...tabSx(false), pr: '8px' }}>
        Saved
        <ExpandMoreIcon sx={{ fontSize: 18, flexShrink: 0, color: dash.muted }} />
    </Box>
);

/** Every saved dashboard by whose it is, and a new one. */
function SavedMenu({ saved, open, homeId, carry, onNew }: DashboardTabsProps) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const close = () => setAnchor(null);
    return (
        <>
            <Box component="button" type="button" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(event.currentTarget)} sx={{ ...plainButton, flexShrink: 0, borderRadius: '10px', '&:hover > span': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' } }}>
                <SavedLabel />
            </Box>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={close} slotProps={{ paper: { sx: { mt: '6px', width: 280, maxWidth: 'calc(100vw - 16px)', borderRadius: '12px', boxShadow: dash.shadowPop } } }}>
                {groupsOf(saved).flatMap((group) => [
                    <ListSubheader key={`group:${group.scope}`} disableSticky sx={{ ...type.small, lineHeight: '28px', backgroundColor: 'transparent' }}>
                        {group.label}
                    </ListSubheader>,
                    ...group.list.map((dashboard) => (
                        <MenuItem key={dashboard.id} component={Link} href={`${dashboardHref(dashboard.id)}${carry}`} selected={dashboard.id === open} onClick={close} sx={{ gap: 1, minHeight: 36, fontSize: '0.8125rem' }}>
                            <SavedName dashboard={dashboard} home={dashboard.id === homeId} />
                        </MenuItem>
                    )),
                ])}
                <MenuItem
                    onClick={() => {
                        close();
                        onNew();
                    }}
                    sx={{ gap: 1, minHeight: 36, mt: '5px', pt: '8px', fontSize: '0.8125rem', fontWeight: 600, color: dash.accentText, borderTop: `1px solid ${dash.line}` }}
                >
                    <AddIcon sx={{ fontSize: 17 }} />
                    New dashboard
                </MenuItem>
            </Menu>
        </>
    );
}

/** On a phone: the open dashboard's name, and a sheet with a grid of the built-in tabs and the saved dashboards under it. */
function TabsSheet({ screens, saved, open, name, homeId, carry, onNew }: DashboardTabsProps) {
    const [sheet, setSheet] = useState(false);
    const Icon = isScreenKey(open) ? SCREEN_ICONS[open] : DashboardCustomizeOutlinedIcon;
    const close = () => setSheet(false);
    return (
        <>
            <Box component="button" type="button" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setSheet(true)} sx={{ ...tabSx(true), ...pillSx, cursor: 'pointer', gap: '8px', width: '100%', fontSize: '0.9375rem', pr: '8px' }}>
                <Icon sx={{ fontSize: 18, color: dash.muted }} />
                <Box component="span" sx={{ flex: 1, textAlign: 'left', ...ellipsis }}>
                    {name}
                </Box>
                <ExpandMoreIcon sx={{ fontSize: 20, color: dash.muted }} />
            </Box>
            <Drawer
                anchor="bottom"
                open={sheet}
                onClose={close}
                sx={{ zIndex: 1300 }}
                slotProps={{ paper: { role: 'dialog', 'aria-label': 'Dashboards', sx: { maxHeight: '86dvh', borderRadius: '18px 18px 0 0', px: '14px', pt: '16px', pb: 'calc(14px + env(safe-area-inset-bottom))' } } }}
            >
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
                    {screens.map((screen) => (
                        <ScreenCell key={screen.key} href={`${dashboardHref(screen.key)}${carry}`} label={screen.name} Icon={SCREEN_ICONS[screen.key]} on={screen.key === open} home={screen.key === homeId} onClick={close} />
                    ))}
                </Box>
                {groupsOf(saved).map((group) => (
                    <Box key={group.scope} sx={{ mt: '14px' }}>
                        <Box sx={{ ...type.small, px: '8px', mb: '2px' }}>{group.label}</Box>
                        {group.list.map((dashboard) => (
                            <SheetRow key={dashboard.id} href={`${dashboardHref(dashboard.id)}${carry}`} on={dashboard.id === open} onClick={close}>
                                <SavedName dashboard={dashboard} home={dashboard.id === homeId} />
                            </SheetRow>
                        ))}
                    </Box>
                ))}
                <SheetRow
                    onClick={() => {
                        close();
                        onNew();
                    }}
                    sx={{ mt: '8px', fontWeight: 600, color: dash.accentText }}
                >
                    <AddIcon sx={{ fontSize: 18 }} />
                    New dashboard
                </SheetRow>
            </Drawer>
        </>
    );
}

const ScreenCell = ({ href, label, Icon, on, home, onClick }: { href: string; label: string; Icon: SvgIconComponent; on: boolean; home: boolean; onClick: () => void }) => (
    <Box
        component={Link}
        href={href}
        aria-current={on ? 'page' : undefined}
        onClick={onClick}
        sx={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            height: 78,
            borderRadius: '14px',
            fontSize: '0.8125rem',
            fontWeight: on ? 600 : 500,
            color: on ? dash.accentText : dash.ink2,
            textDecoration: 'none',
            ...(on ? pressedSx() : { backgroundColor: dash.soft }),
            ...focusRing,
        }}
    >
        <Icon sx={{ fontSize: 22 }} />
        {label}
        {home && <HomeOutlinedIcon titleAccess="The Dashboard page opens on it" sx={{ position: 'absolute', top: 7, right: 7, fontSize: 14, color: dash.muted }} />}
    </Box>
);

function SheetRow({ href, on = false, onClick, children, sx }: { href?: string; on?: boolean; onClick: () => void; children: ReactNode; sx?: Sx }) {
    return (
        <Box
            {...(href ? { component: Link, href, 'aria-current': on ? ('page' as const) : undefined } : { component: 'button', type: 'button' as const })}
            onClick={onClick}
            sx={{
                appearance: 'none',
                border: 0,
                background: 'none',
                font: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                width: '100%',
                minHeight: 44,
                px: '8px',
                borderRadius: '10px',
                ...type.body,
                textDecoration: 'none',
                ...(on ? { fontWeight: 600, backgroundColor: tint(dash.accent, 8) } : {}),
                ...focusRing,
                ...sx,
            }}
        >
            {children}
        </Box>
    );
}
