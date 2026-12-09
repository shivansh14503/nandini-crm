'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Backdrop, Box, ButtonBase, IconButton, List, ListItem, ListItemButton, Tooltip, Typography, useMediaQuery, useTheme } from '@mui/material';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import CloseIcon from '@mui/icons-material/Close';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import { glassSurfaceSx, GLASS_SHADOW, GLASS_SHADOW_RAISED, GLASS_RADIUS, FLOAT_INSET, NAVBAR_HEIGHT } from '@/theme/glass';

export interface RelatedModuleItem {
    id: string;
    label: string;
    icon: React.ReactNode;
    count: number;
    /** No count badge or chip: an entry that isn't a list of records (the record's own Details, CRM-376). */
    hideCount?: boolean;
    onClick?: () => void;
}

/** Geometry of the floating dock (px). */
export const DOCK = {
    /** Gap between the dock and the viewport edge (same as the floating navbar's, so their left edges line up). */
    inset: FLOAT_INSET,
    /** Below the floating navbar: inset + navbar + inset. */
    top: FLOAT_INSET + NAVBAR_HEIGHT + FLOAT_INSET,
    railWidth: 64,
    /** The open dock is as wide as its longest submodule name needs (useDockExpandedWidth), within these bounds. */
    minExpandedWidth: 240,
    maxExpandedWidth: 360,
    /** Gap between the dock and the page content / module table (same 12px as every other floating surface). */
    contentGap: FLOAT_INSET,
} as const;

/**
 * Space a row takes besides its name (px): the dock's 8px padding on both sides, the 48px icon column, the row's 8px
 * right padding and the count chip (8px gap + up to 40px for "999"), plus a few px so the bold name never clips.
 */
const ROW_CHROME = 8 * 2 + 48 + 8 + 8 + 40 + 4;
/** Labels are 0.8rem; measured bold, as the selected row shows its name in 700. */
const LABEL_FONT_REM = 0.8;

/**
 * Width of the open dock: wide enough for the longest submodule name in full, never narrower than
 * `DOCK.minExpandedWidth` nor wider than `DOCK.maxExpandedWidth` (a longer name ellipsizes, with the full name in its
 * tooltip). Measured with the page's own font once fonts load.
 */
export function useDockExpandedWidth(labels: readonly string[]): number {
    const key = labels.join('\n');
    const [width, setWidth] = useState<number>(DOCK.minExpandedWidth);
    useEffect(() => {
        let cancelled = false;
        const measure = () => {
            const ctx = document.createElement('canvas').getContext('2d');
            if (cancelled || !ctx) return;
            const rootPx = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
            ctx.font = `700 ${LABEL_FONT_REM * rootPx}px ${getComputedStyle(document.body).fontFamily}`;
            const longest = key ? Math.max(...key.split('\n').map((label) => ctx.measureText(label).width)) : 0;
            setWidth(Math.min(DOCK.maxExpandedWidth, Math.max(DOCK.minExpandedWidth, Math.ceil(longest) + ROW_CHROME)));
        };
        void document.fonts.ready.then(measure);
        return () => {
            cancelled = true;
        };
    }, [key]);
    return width;
}

/** Left space the page content reserves for the dock (`expandedWidth` from useDockExpandedWidth). */
export function dockContentOffset(expanded: boolean, expandedWidth: number): number {
    return DOCK.inset + (expanded ? expandedWidth : DOCK.railWidth) + DOCK.contentGap;
}

/**
 * Phones (below `sm`) have no room for the rail beside the page: the dock becomes a "Related" button in the
 * bottom-left corner that opens the full panel over the page, and the page reserves no space for it.
 */
export function useDockAsButton(): boolean {
    const theme = useTheme();
    return useMediaQuery(theme.breakpoints.down('sm'));
}

export interface RelatedModulesSidebarProps {
    modules: RelatedModuleItem[];
    activeModuleId?: string;
    onModuleSelect?: (moduleId: string) => void;
    /** Pinned: stays expanded and the page makes room for it. Unpinned: an icon rail that peeks open on hover. */
    pinned: boolean;
    onTogglePinned: () => void;
    /** Width of the open dock, from useDockExpandedWidth over the same modules' labels. */
    expandedWidth: number;
    /** Distance from the viewport top; defaults to just below the floating navbar. */
    top?: number;
}

const PEEK_OPEN_DELAY = 120;
const PEEK_CLOSE_DELAY = 280;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/**
 * Floating glass dock with the record's related modules. Rail (icons + count badges) by default; hovering or
 * focusing it peeks the full panel over the page, revealing a header whose pin button (or Ctrl+\) keeps it open.
 */
export function RelatedModulesSidebar({
    modules,
    activeModuleId,
    onModuleSelect,
    pinned,
    onTogglePinned,
    expandedWidth,
    top = DOCK.top,
}: RelatedModulesSidebarProps) {
    const [peek, setPeek] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Phones: the panel opens from the floating "Related" button and closes once a module is picked.
    const asButton = useDockAsButton();
    const [sheetOpen, setSheetOpen] = useState(false);
    const expanded = asButton || pinned || peek;
    const totalCount = modules.reduce((sum, m) => sum + (m.count > 0 ? m.count : 0), 0);

    const schedulePeek = (next: boolean) => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setPeek(next), next ? PEEK_OPEN_DELAY : PEEK_CLOSE_DELAY);
    };

    useEffect(() => () => {
        if (timer.current) clearTimeout(timer.current);
    }, []);

    // Pinning/unpinning ends any peek so the dock settles into its new resting state (reset during render).
    const [lastPinned, setLastPinned] = useState(pinned);
    if (pinned !== lastPinned) {
        setLastPinned(pinned);
        setPeek(false);
    }

    const labelSx = {
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        opacity: expanded ? 1 : 0,
        transition: `opacity 0.15s ${EASE} ${expanded ? '0.06s' : '0s'}`,
    } as const;

    // Peeking on hover / focus is for the rail; the phone panel is opened and closed explicitly.
    const peekEnabled = !pinned && !asButton;

    return (
        <>
        {asButton && (
            <>
                <ButtonBase
                    onClick={() => setSheetOpen(true)}
                    aria-label={`Related records (${totalCount})`}
                    aria-expanded={sheetOpen}
                    sx={{
                        position: 'fixed',
                        left: DOCK.inset,
                        bottom: `calc(${DOCK.inset}px + env(safe-area-inset-bottom, 0px))`,
                        zIndex: 1300,
                        height: 44,
                        pl: 1.5,
                        pr: totalCount > 0 ? 1 : 1.75,
                        gap: 1,
                        borderRadius: '22px',
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        color: '#ffffff',
                        background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                        boxShadow: '0 6px 18px rgb(var(--crm-accent-rgb) / 0.35)',
                        transition: 'background 0.15s ease, box-shadow 0.15s ease',
                        '&:hover': {
                            background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)',
                        },
                        '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.32)' },
                    }}
                >
                    <AccountTreeOutlinedIcon sx={{ fontSize: 18 }} />
                    Related
                    {totalCount > 0 && (
                        <Box
                            component="span"
                            sx={{
                                minWidth: 22,
                                height: 22,
                                px: 0.6,
                                borderRadius: '11px',
                                fontSize: '0.7rem',
                                lineHeight: '22px',
                                textAlign: 'center',
                                color: 'var(--crm-text-blue-900)',
                                backgroundColor: 'var(--mui-palette-background-paper)',
                            }}
                        >
                            {totalCount > 99 ? '99+' : totalCount}
                        </Box>
                    )}
                </ButtonBase>
                <Backdrop
                    open={sheetOpen}
                    onClick={() => setSheetOpen(false)}
                    sx={{
                        zIndex: 1299,
                        backgroundColor: 'rgba(15, 23, 42, 0.25)',
                        backdropFilter: 'blur(4px)',
                        WebkitBackdropFilter: 'blur(4px)',
                    }}
                />
            </>
        )}
        <Box
            component="nav"
            aria-label="Related records"
            onMouseEnter={() => peekEnabled && schedulePeek(true)}
            onMouseLeave={() => peekEnabled && schedulePeek(false)}
            onFocus={() => peekEnabled && setPeek(true)}
            onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false);
            }}
            onKeyDown={(e) => {
                if (e.key === 'Escape' && asButton) setSheetOpen(false);
                if (e.key === 'Escape' && peek) {
                    setPeek(false);
                    (document.activeElement as HTMLElement | null)?.blur();
                }
            }}
            sx={{
                ...glassSurfaceSx,
                ...(asButton && {
                    display: sheetOpen ? 'flex' : 'none',
                    backgroundColor: 'color-mix(in srgb, var(--mui-palette-background-paper) 94%, transparent)',
                }),
                position: 'fixed',
                top,
                left: DOCK.inset,
                zIndex: 1300,
                width: asButton
                    ? `min(${expandedWidth + 40}px, calc(100vw - ${DOCK.inset * 2}px))`
                    : expanded
                      ? expandedWidth
                      : DOCK.railWidth,
                maxHeight: `calc(100vh - ${top + DOCK.inset}px)`,
                ...(!asButton && { display: 'flex' }),
                flexDirection: 'column',
                p: 1,
                boxSizing: 'border-box',
                overflow: 'hidden',
                borderRadius: GLASS_RADIUS,
                boxShadow: (peek && !pinned) || asButton ? GLASS_SHADOW_RAISED : GLASS_SHADOW,
                transition: `width 0.22s ${EASE}, top 0.22s ${EASE}, box-shadow 0.22s ${EASE}`,
                '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
            }}
        >
            {/* Header: hidden on the resting rail, slides in when the dock opens (peek or pinned). */}
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexShrink: 0,
                    height: expanded ? 36 : 0,
                    mb: expanded ? 0.5 : 0,
                    pl: 1.25,
                    overflow: 'hidden',
                    transition: `height 0.22s ${EASE}, margin 0.22s ${EASE}`,
                }}
            >
                <Typography
                    component="span"
                    sx={{
                        ...labelSx,
                        fontSize: '0.66rem',
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: 'var(--mui-palette-text-muted)',
                    }}
                >
                    Related
                </Typography>
                <Tooltip title={asButton ? 'Close' : `${pinned ? 'Collapse' : 'Keep open'} (Ctrl+\\)`} placement="right">
                    <IconButton
                        size="small"
                        onClick={asButton ? () => setSheetOpen(false) : onTogglePinned}
                        aria-pressed={asButton ? undefined : pinned}
                        aria-label={asButton ? 'Close related records' : pinned ? 'Collapse sidebar' : 'Keep sidebar open'}
                        tabIndex={expanded ? 0 : -1}
                        sx={{
                            ...labelSx,
                            width: 30,
                            height: 30,
                            borderRadius: '9px',
                            border: '1px solid transparent',
                            color: 'var(--mui-palette-text-secondary)',
                            transition: 'all 0.15s ease',
                            '& svg': { fontSize: 17 },
                            '&:hover': {
                                borderColor: 'var(--crm-blue-300)',
                                backgroundColor: 'var(--mui-palette-primary-soft)',
                                color: 'var(--crm-text-blue-700)',
                            },
                            '&.Mui-focusVisible': { boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)' },
                        }}
                    >
                        {asButton ? <CloseIcon /> : pinned ? <KeyboardDoubleArrowLeftIcon /> : <PushPinOutlinedIcon />}
                    </IconButton>
                </Tooltip>
            </Box>

            <Box
                sx={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    overflowX: 'hidden',
                    scrollbarWidth: 'none',
                    msOverflowStyle: 'none',
                    '&::-webkit-scrollbar': { display: 'none' },
                }}
            >
                <List disablePadding sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {modules.map((item) => {
                        const isActive = item.id === activeModuleId;
                        const hasCount = !item.hideCount && item.count > 0;

                        return (
                            <ListItem key={item.id} disablePadding>
                                <ListItemButton
                                    onClick={() => {
                                        item.onClick?.();
                                        onModuleSelect?.(item.id);
                                        setSheetOpen(false);
                                    }}
                                    selected={isActive}
                                    aria-label={item.hideCount ? item.label : `${item.label} (${item.count})`}
                                    sx={{
                                        borderRadius: '12px',
                                        minHeight: 44,
                                        p: 0,
                                        pr: 1,
                                        color: isActive ? 'var(--crm-text-blue-700)' : 'var(--crm-slate-700)',
                                        backgroundColor: isActive ? 'var(--mui-palette-primary-soft) !important' : 'transparent',
                                        boxShadow: isActive ? 'inset 0 0 0 1px var(--mui-palette-primary-softBorder)' : 'none',
                                        transition: 'background-color 0.15s ease, color 0.15s ease',
                                        '&:hover': {
                                            backgroundColor: 'var(--mui-palette-primary-soft)',
                                            color: 'var(--crm-text-blue-700)',
                                        },
                                        '&.Mui-focusVisible': {
                                            boxShadow: '0 0 0 3px rgb(var(--crm-accent-rgb) / 0.22)',
                                        },
                                    }}
                                >
                                    {/* Fixed 48px icon column so icons don't move while the dock widens. */}
                                    <Box
                                        sx={{
                                            position: 'relative',
                                            width: 48,
                                            minWidth: 48,
                                            height: 44,
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: isActive ? 'var(--crm-text-blue-700)' : 'inherit',
                                            '& svg': { fontSize: 20 },
                                        }}
                                    >
                                        {item.icon}
                                        {hasCount && (
                                            <Box
                                                aria-hidden
                                                sx={{
                                                    position: 'absolute',
                                                    top: 6,
                                                    right: 6,
                                                    minWidth: 16,
                                                    height: 16,
                                                    px: 0.4,
                                                    borderRadius: '8px',
                                                    fontSize: '0.6rem',
                                                    fontWeight: 700,
                                                    lineHeight: '16px',
                                                    textAlign: 'center',
                                                    color: '#ffffff',
                                                    backgroundColor: 'var(--crm-fill-blue-600)',
                                                    boxShadow: '0 0 0 2px var(--mui-palette-background-paper)',
                                                    opacity: expanded ? 0 : 1,
                                                    transform: expanded ? 'scale(0.6)' : 'scale(1)',
                                                    transition: `opacity 0.15s ${EASE}, transform 0.15s ${EASE}`,
                                                }}
                                            >
                                                {item.count > 99 ? '99+' : item.count}
                                            </Box>
                                        )}
                                    </Box>

                                    <Typography
                                        component="span"
                                        title={item.label}
                                        sx={{
                                            ...labelSx,
                                            flex: 1,
                                            minWidth: 0,
                                            textOverflow: 'ellipsis',
                                            fontSize: '0.8rem',
                                            fontWeight: isActive ? 700 : 600,
                                            color: 'inherit',
                                        }}
                                    >
                                        {item.label}
                                    </Typography>

                                    {!item.hideCount && <Box
                                        component="span"
                                        sx={{
                                            ...labelSx,
                                            ml: 1,
                                            minWidth: 24,
                                            height: 20,
                                            px: 0.75,
                                            borderRadius: '6px',
                                            fontSize: '0.68rem',
                                            fontWeight: 700,
                                            lineHeight: '18px',
                                            textAlign: 'center',
                                            boxSizing: 'border-box',
                                            backgroundColor: hasCount ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-hover)',
                                            color: hasCount ? 'var(--crm-text-blue-600)' : 'var(--mui-palette-text-secondary)',
                                            border: hasCount
                                                ? '1px solid var(--mui-palette-primary-softBorder)'
                                                : '1px solid var(--mui-palette-border-main)',
                                        }}
                                    >
                                        {item.count}
                                    </Box>}
                                </ListItemButton>
                            </ListItem>
                        );
                    })}
                </List>
            </Box>

        </Box>
        </>
    );
}
