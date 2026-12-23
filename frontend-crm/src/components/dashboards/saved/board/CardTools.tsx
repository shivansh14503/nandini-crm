'use client';

import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { DraggableSyntheticListeners } from '@dnd-kit/core';
import type { SvgIconComponent } from '@mui/icons-material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import { Box, ListSubheader, Menu, MenuItem, useMediaQuery, useTheme } from '@mui/material';
import { WIDGET_SIZES, type WidgetDto, type WidgetSize } from '@/types/dashboard.types';
import { reportModuleLabel } from '@/types/report.types';
import { dash, ellipsis, HOVER, plainButton, tint, type, type Sx } from '../../kit/dash';
import { widgetName } from '../widgetFace';
import { WidthPicture } from './WidthPicture';

/** What the lock of a card does: `set` for the admin of a role's dashboard, `obey` for somebody arranging it for themselves. */
export type Locks = 'set' | 'obey' | 'none';

/** The height of the tools: they lie exactly over the heading of the card. */
export const TOOLS_HEIGHT = 46;

const toolSx: Sx = {
    ...plainButton,
    display: 'inline-grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 32,
    height: 32,
    borderRadius: '8px',
    color: dash.muted,
    transition: `background-color ${HOVER}, color ${HOVER}`,
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 10) },
    '@media (pointer: coarse)': { width: 36, height: 36 },
};
const dangerHover = { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } as const;

/** What the card is, for its name's tooltip. */
const aboutWidget = ({ builtin, report, source }: WidgetDto) =>
    builtin?.description ?? (report ? (source.kind === 'own' ? `Records of ${reportModuleLabel(report.module)}` : `Report · ${reportModuleLabel(report.module)}`) : source.kind === 'saved' || source.kind === 'standard' ? 'Report not available' : 'Not open to your role');

interface Tool {
    label: string;
    /** In the menu, where no tooltip says the rest. */
    menuLabel?: string;
    Icon: SvgIconComponent;
    tip?: string;
    /** A switch, and how it stands. */
    on?: boolean;
    danger?: boolean;
    run: (event: MouseEvent) => void;
}

export interface CardToolsProps {
    widget: WidgetDto;
    locks: Locks;
    /** A `Grip`; null for the only card of a dashboard. */
    grip: ReactNode;
    onResize: (size: WidgetSize) => void;
    onEdit: () => void;
    onLock: (locked: boolean) => void;
    /** `byKey`: from the keyboard, whose focus goes with the card. */
    onRemove: (byKey: boolean) => void;
}

/**
 * The tools of a card while its dashboard is arranged, over the card's own heading: the grip, the name, and what can be
 * done with it. On a narrow card they are in one menu.
 */
export function CardTools({ widget, locks, grip, onResize, onEdit, onLock, onRemove }: CardToolsProps) {
    const [menu, setMenu] = useState<{ at: HTMLElement; all: boolean } | null>(null);
    const narrowScreen = useMediaQuery(useTheme().breakpoints.down('md'));
    const name = widgetName(widget);
    const width = WIDGET_SIZES.find(({ value }) => value === widget.size)?.label ?? '';
    // The admin's dashlet on somebody's own version: it stays, as the admin made it.
    const kept = locks === 'obey' && widget.locked;
    const tools: Tool[] = [
        ...(kept ? [] : [{ label: 'Edit', Icon: EditOutlinedIcon, run: onEdit }]),
        ...(locks === 'set'
            ? [{ label: 'Lock', menuLabel: 'Lock for its roles', Icon: widget.locked ? LockOutlinedIcon : LockOpenOutlinedIcon, on: widget.locked, tip: `${widget.locked ? 'Locked' : 'Lock'}\nEveryone in its roles keeps this dashlet`, run: () => onLock(!widget.locked) }]
            : []),
        // A press of Enter or Space is a click without a pointer behind it.
        ...(kept ? [] : [{ label: 'Remove', Icon: CloseIcon, danger: true, run: (event: MouseEvent) => onRemove(event.detail === 0) }]),
    ];
    // The grip, a name one can read, and the buttons: a card with less room than that has the menu.
    const NARROW = `@container (max-width: ${164 + 36 * (tools.length + 1 + Number(kept))}px)`;

    const pick = (run: () => void) => {
        setMenu(null);
        run();
    };
    return (
        <Box
            sx={{
                containerType: 'inline-size',
                position: 'absolute',
                zIndex: 1,
                top: '1px',
                left: '1px',
                right: '1px',
                height: TOOLS_HEIGHT,
                borderRadius: '15px 15px 0 0',
                backgroundColor: dash.soft,
                borderBottom: `1px solid ${dash.line}`,
                userSelect: 'none',
            }}
        >
            <Box role="group" aria-label={name} sx={{ height: '100%', display: 'flex', alignItems: 'center', gap: '2px', pl: grip ? '6px' : '18px', pr: '8px' }}>
                {grip}
                <Box component="span" data-tip={`${name}\n${aboutWidget(widget)}`} sx={{ ...type.title, ...ellipsis, fontSize: '0.875rem', px: '2px' }}>
                    {name}
                </Box>
                <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: '2px', [NARROW]: { display: 'none' } }}>
                    <Box
                        component="button"
                        type="button"
                        aria-haspopup="menu"
                        aria-expanded={Boolean(menu && !menu.all)}
                        aria-label={`Width of ${name}: ${width}`}
                        data-tip={widget.under ? 'Width\nOf the whole column' : `Width\n${width}`}
                        onClick={(event) => setMenu({ at: event.currentTarget, all: false })}
                        sx={{ ...toolSx, width: 38, '@media (pointer: coarse)': { width: 40, height: 36 } }}
                    >
                        <WidthPicture size={widget.size} />
                    </Box>
                    {tools.map(({ label, Icon, tip, on, danger, run }) => (
                        <Box
                            key={label}
                            component="button"
                            type="button"
                            aria-label={`${label} ${name}`}
                            aria-pressed={on}
                            data-tip={tip ?? label}
                            onClick={run}
                            sx={{ ...toolSx, ...(on ? { color: dash.accentText, backgroundColor: tint(dash.accent, 12) } : {}), ...(danger ? { '&:hover': dangerHover } : {}) }}
                        >
                            <Icon sx={{ fontSize: 18 }} />
                        </Box>
                    ))}
                </Box>
                {kept && (
                    <Box role="img" tabIndex={0} aria-label={`${name} is set by your role: it can be moved and resized`} data-tip={'Set by your role\nYou can move and resize it'} sx={{ ...toolSx, cursor: 'default', '&:hover': {}, [NARROW]: { ml: 'auto' } }}>
                        <LockOutlinedIcon sx={{ fontSize: 17 }} />
                    </Box>
                )}
                <Box
                    component="button"
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={Boolean(menu?.all)}
                    aria-label={`More for ${name}`}
                    onClick={(event) => setMenu({ at: event.currentTarget, all: true })}
                    sx={{ ...toolSx, ml: kept ? 0 : 'auto', display: 'none', [NARROW]: { display: 'inline-grid' } }}
                >
                    <MoreHorizIcon sx={{ fontSize: 20 }} />
                </Box>
            </Box>
            <Menu
                anchorEl={menu?.at}
                open={Boolean(menu)}
                onClose={() => setMenu(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: '4px', minWidth: 212, borderRadius: '12px', boxShadow: dash.shadowPop } } }}
            >
                {/* Below that width every card takes the whole row, or half of it. */}
                {narrowScreen && <ListSubheader sx={{ ...type.small, lineHeight: '28px', backgroundColor: 'transparent' }}>On a wide screen</ListSubheader>}
                {WIDGET_SIZES.map(({ value, label }) => (
                    <Row key={value} role="menuitemradio" selected={value === widget.size} picture={<WidthPicture size={value} />} label={label} onClick={() => pick(() => value !== widget.size && onResize(value))} />
                ))}
                {menu?.all &&
                    tools.map(({ label, menuLabel, Icon, on, danger, run }, i) => (
                        <Row
                            key={label}
                            role={on === undefined ? 'menuitem' : 'menuitemcheckbox'}
                            checked={on}
                            apart={i === 0}
                            danger={danger}
                            picture={<Icon sx={{ fontSize: 18 }} />}
                            label={menuLabel ?? label}
                            onClick={(event) => pick(() => run(event))}
                        />
                    ))}
            </Menu>
        </Box>
    );
}

export interface GripProps {
    name: string;
    attach: (grip: HTMLElement | null) => void;
    listeners: DraggableSyntheticListeners;
    /** Without its tooltip: right after a move it would lie over the board, by key at every step. */
    quiet: boolean;
    onMove: (by: -1 | 1) => void;
    onBlur: () => void;
}

const STEPS: Readonly<Record<string, -1 | 1>> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** What a card is moved by: pulled with the mouse or a finger, or with Alt and an arrow key, one place at a time. */
export function Grip({ name, attach, listeners, quiet, onMove, onBlur }: GripProps) {
    const onKeyDown = (event: KeyboardEvent) => {
        const by = STEPS[event.key];
        if (!event.altKey || !by) return;
        // Alt + an arrow is the browser's "back" otherwise.
        event.preventDefault();
        onMove(by);
    };
    return (
        <Box
            component="button"
            type="button"
            ref={attach}
            data-grip
            {...listeners}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            aria-label={`Move ${name}. Drag it, or press Alt and an arrow key.`}
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"
            data-tip={quiet ? undefined : 'Move\nDrag it, or Alt + arrow keys'}
            // Here a finger drags; a swipe over the rest of the card scrolls the page.
            sx={{ ...toolSx, cursor: 'grab', touchAction: 'none', '&:active': { cursor: 'grabbing' } }}
        >
            <DragIndicatorIcon sx={{ fontSize: 18 }} />
        </Box>
    );
}

interface RowProps {
    role: 'menuitem' | 'menuitemradio' | 'menuitemcheckbox';
    /** The one of several that holds now: the menu opens on it. */
    selected?: boolean;
    /** A switch, and how it stands. */
    checked?: boolean;
    picture: ReactNode;
    label: string;
    danger?: boolean;
    /** A hairline before it: another kind of action. */
    apart?: boolean;
    onClick: (event: MouseEvent) => void;
}

/** A row of the menu. The menu hands its items their focus through props it adds, so these are passed on. */
function Row({ role, selected, checked = selected, picture, label, danger = false, apart = false, ...rest }: RowProps) {
    return (
        <MenuItem
            {...rest}
            role={role}
            aria-checked={checked}
            sx={{ minHeight: 38, gap: '12px', fontSize: '0.8125rem', ...(danger ? { color: 'var(--mui-palette-error-main)' } : {}), ...(apart ? { borderTop: `1px solid ${dash.line}`, mt: '5px', pt: '9px' } : {}) }}
        >
            <Box component="span" sx={{ width: 24, display: 'inline-grid', placeItems: 'center', color: danger ? 'inherit' : checked ? dash.accentText : dash.muted }}>
                {picture}
            </Box>
            <Box component="span" sx={{ flex: 1 }}>
                {label}
            </Box>
            {checked && <CheckIcon aria-hidden sx={{ fontSize: 17, color: dash.accentText }} />}
        </MenuItem>
    );
}
