'use client';

import { useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import CheckIcon from '@mui/icons-material/Check';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { Box, ListItemIcon, Menu, MenuItem } from '@mui/material';
import { DASHBOARD_REFRESH_MS } from '@/hooks/queries/dashboardKeys';
import { useDashboardPulse, useRefreshNow } from '@/hooks/queries/useDashboardScreens';
import { businessWallClock, fmtTime } from '@/utils/formats';
import { dash, focusRing, HOVER, stillSx, tint, tnum, type Sx } from '../kit/dash';
import { PILL_HEIGHT, pillSx } from '../filters/pill';

/** `14:32`, on the business clock. */
export const clockText = (ms: number) => {
    const wall = businessWallClock(new Date(ms));
    return wall ? fmtTime(wall.slice(11, 16)) : '';
};

/** A time of day with as many digits as any has. */
const TEN_O_CLOCK = new Date(2026, 0, 1, 10, 0).getTime();

/** When the numbers were read; a press reads all of them again. `coming`: there will be some, though nothing is being read yet. */
export function UpdatedPill({ coming }: { coming: boolean }) {
    const { reading, readAt, failed } = useDashboardPulse();
    const refresh = useRefreshNow();
    const time = readAt ? clockText(readAt) : '';
    // A dashboard with nothing on it yet.
    if (!reading && !failed && !time && !coming) return null;
    const text = failed ? 'Not updated' : reading || !time ? 'Updating…' : `Updated ${time}`;
    /** As wide as it ever gets, so that nothing beside it moves while the page is read. */
    const widest = `Updated ${clockText(TEN_O_CLOCK)}`;
    return (
        <Box
            component="button"
            type="button"
            onClick={refresh}
            aria-label={`${text}. Refresh now`}
            data-tip={`${failed && time ? `Numbers of ${time}` : 'Refresh now'}\nReads itself again every ${DASHBOARD_REFRESH_MS / 60_000} minutes`}
            sx={{
                appearance: 'none',
                font: 'inherit',
                cursor: 'pointer',
                ...pillSx,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                px: { xs: '10px', sm: '12px' },
                fontWeight: 500,
                color: failed ? dash.warnText : dash.ink2,
                whiteSpace: 'nowrap',
                ...tnum,
                ...focusRing,
                ...stillSx,
            }}
        >
            <Box
                component="span"
                aria-hidden
                sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: failed ? dash.warn : 'var(--mui-palette-success-main)', boxShadow: `0 0 0 3px ${tint(failed ? dash.warn : 'var(--mui-palette-success-main)', 20)}`, opacity: reading ? 0.35 : 1, transition: `opacity ${HOVER}`, ...stillSx }}
            />
            <Box component="span" data-full={failed ? undefined : true} sx={{ display: { xs: failed ? 'inline' : 'none', sm: 'inline-grid' }, textAlign: 'left', '&::after': { content: `"${widest}"`, height: 0, overflow: 'hidden', visibility: 'hidden' } }}>
                {text}
            </Box>
            {/* On a phone, and beside the editor of a dashlet, the time says it all. */}
            {!failed && (
                <Box component="span" data-brief sx={{ display: { sm: 'none' } }}>
                    {time || '…'}
                </Box>
            )}
        </Box>
    );
}

export interface IconPillProps {
    label: string;
    Icon: SvgIconComponent;
    /** What it opens is open. */
    pressed: boolean;
    onClick: () => void;
}

/** A control of the header that is only its icon; the tooltip has its name. */
export const IconPill = ({ label, Icon, pressed, onClick }: IconPillProps) => (
    <Box component="button" type="button" aria-label={label} aria-pressed={pressed} data-tip={label} onClick={onClick} sx={{ ...squareSx, ...(pressed ? { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' } : {}) }}>
        <Icon sx={{ fontSize: 20 }} />
    </Box>
);

const squareSx: Sx = { appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, width: PILL_HEIGHT, p: 0, display: 'inline-grid', placeItems: 'center', flexShrink: 0, color: dash.ink2, '@media (pointer: coarse)': { width: 40, height: 40 }, ...focusRing };

export interface MoreItem {
    label: string;
    Icon: SvgIconComponent;
    onClick: () => void;
    /** A switch, and how it stands. */
    checked?: boolean;
    danger?: boolean;
    /** A hairline before it: another kind of action. */
    apart?: boolean;
}

/** What else can be done with the open dashboard. */
export function MoreMenu({ items }: { items: readonly MoreItem[] }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    if (!items.length) return null;
    return (
        <>
            <Box
                component="button"
                type="button"
                aria-label="More"
                aria-haspopup="menu"
                aria-expanded={Boolean(anchor)}
                onClick={(event) => setAnchor(event.currentTarget)}
                sx={squareSx}
            >
                <MoreHorizIcon sx={{ fontSize: 20 }} />
            </Box>
            <Menu
                anchorEl={anchor}
                open={Boolean(anchor)}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: '6px', minWidth: 232, borderRadius: '12px', boxShadow: dash.shadowPop } } }}
            >
                {items.map(({ label, Icon, onClick, checked, danger, apart }) => (
                    <MenuItem
                        key={label}
                        {...(checked === undefined ? {} : { role: 'menuitemcheckbox', 'aria-checked': checked })}
                        onClick={() => {
                            setAnchor(null);
                            onClick();
                        }}
                        sx={{
                            minHeight: 38,
                            fontSize: '0.8125rem',
                            ...(danger ? { color: 'var(--mui-palette-error-main)' } : {}),
                            ...(apart ? { borderTop: `1px solid ${dash.line}`, mt: '5px', pt: '9px' } : {}),
                        }}
                    >
                        <ListItemIcon sx={{ minWidth: '28px !important', color: danger ? 'inherit' : dash.muted }}>
                            <Icon sx={{ fontSize: 18 }} />
                        </ListItemIcon>
                        <Box component="span" sx={{ flex: 1 }}>
                            {label}
                        </Box>
                        {checked && <CheckIcon aria-hidden sx={{ fontSize: 17, ml: 2, color: dash.accentText }} />}
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}
