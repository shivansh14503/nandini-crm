'use client';

import { useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import AddTaskIcon from '@mui/icons-material/AddTask';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import CheckIcon from '@mui/icons-material/Check';
import EditNoteIcon from '@mui/icons-material/EditNote';
import EventRepeatOutlinedIcon from '@mui/icons-material/EventRepeatOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import PanToolAltOutlinedIcon from '@mui/icons-material/PanToolAltOutlined';
import PersonAddAltOutlinedIcon from '@mui/icons-material/PersonAddAltOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import { Box, CircularProgress } from '@mui/material';
import { ActivityTypeIcon } from '@/components/activities/ActivityBadges';
import { UserAvatar } from '@/components/common/UserAvatar';
import { SEARCH_CATEGORY_META } from '@/components/search/searchCategories';
import { getModuleColor } from '@/theme/moduleColors';
import type { PersonDto, RecordRowDto, RowAction, RowTone } from '@/types/dashboardScreens.types';
import { telHref, whatsappHref } from '@/utils/contactLinks';
import { dash, ellipsis, focusRing, HOVER, stillSx, tint, tnum, type, type Sx } from '../kit/dash';
import { Figure } from '../kit/Figure';
import { exactMoney } from '../kit/numbers';
import { useDesk } from './desk';
import { standingOf } from './standing';
import { useNow } from './useNow';

const ACTIONS: Readonly<Record<RowAction, { label: string; Icon: SvgIconComponent; tip: string }>> = {
    done: { label: 'Done', Icon: CheckIcon, tip: 'Mark it complete' },
    move: { label: 'Move', Icon: EventRepeatOutlinedIcon, tip: 'Move it to another time' },
    followup: { label: 'Follow up', Icon: EditNoteIcon, tip: 'Record the follow-up' },
    plan: { label: 'Plan', Icon: AddTaskIcon, tip: 'Plan an activity' },
    take: { label: 'Take', Icon: PanToolAltOutlinedIcon, tip: 'Assign it to yourself' },
    assign: { label: 'Assign', Icon: PersonAddAltOutlinedIcon, tip: 'Assign it to someone' },
    review: { label: 'Review', Icon: FactCheckOutlinedIcon, tip: 'Approve or reject it' },
};

/** Under this width of the list the time and the amount go under the title, and only two actions stay. */
const NARROW = '@container (max-width: 599px)';
const TINY = '@container (max-width: 419px)';

/** How a row stands, in two or three letters and a word. */
export function StandingChip({ text, tip, tone }: { text: string; tip?: string; tone: RowTone }) {
    const look: Sx = tone === 'bad' ? { color: dash.badText, backgroundColor: tint(dash.bad, 11) } : tone === 'warn' ? { color: dash.warnText, backgroundColor: tint(dash.warn, 15) } : { color: dash.muted, px: 0, fontWeight: 500 };
    return (
        <Box component="span" data-tip={tip} sx={{ display: 'inline-flex', alignItems: 'center', height: 22, px: '8px', borderRadius: '7px', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap', ...tnum, ...look }}>
            {text}
        </Box>
    );
}

/** Whose it is: their photo or initials, or a dashed circle for nobody's. */
export const OwnerMark = ({ person, size = 28 }: { person: PersonDto | null; size?: number }) =>
    person ? (
        <Box component="span" data-tip={`${person.name}${person.away ? '\nOn leave' : ''}`} sx={{ display: 'inline-flex' }}>
            <UserAvatar name={person.name} photoUrl={person.photoUrl} size={size} />
        </Box>
    ) : (
        <Box component="span" data-tip="Unassigned" role="img" aria-label="Unassigned" sx={{ width: size, height: size, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0, border: `1.5px dashed ${dash.warn}`, color: dash.warnText }}>
            <PersonOutlineIcon sx={{ fontSize: Math.round(size * 0.58) }} />
        </Box>
    );

/** What it is: the icon of its Followup Type or its module, on a tile in the module's own tint. */
function KindMark({ row }: { row: Pick<RecordRowDto, 'module' | 'type'> }) {
    const color = row.module === 'approvals' ? { main: dash.accentText, soft: tint(dash.accent, 10) } : getModuleColor(row.type ? 'activities' : row.module);
    const Icon = row.module === 'approvals' ? FactCheckOutlinedIcon : row.module === 'activities' ? null : SEARCH_CATEGORY_META[row.module].Icon;
    return (
        <Box component="span" aria-hidden sx={{ width: 32, height: 32, borderRadius: '10px', display: 'grid', placeItems: 'center', flexShrink: 0, color: color.main, backgroundColor: color.soft }}>
            {row.type || !Icon ? <ActivityTypeIcon type={row.type} sx={{ fontSize: 17, color: color.main }} /> : <Icon sx={{ fontSize: 17 }} />}
        </Box>
    );
}

const iconAction: Sx = {
    appearance: 'none',
    border: 0,
    background: 'none',
    font: 'inherit',
    cursor: 'pointer',
    width: 32,
    height: 32,
    borderRadius: '9px',
    display: 'inline-grid',
    placeItems: 'center',
    flexShrink: 0,
    color: dash.muted,
    transition: `background-color ${HOVER}, color ${HOVER}`,
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: tint(dash.accent, 11) },
    '@media (pointer: coarse)': { width: 40, height: 40 },
    ...focusRing,
};

const mainAction: Sx = {
    ...iconAction,
    width: 'auto',
    height: 30,
    px: '10px',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '5px',
    fontSize: '0.75rem',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    color: dash.ink2,
    backgroundColor: dash.card,
    boxShadow: `inset 0 0 0 1px ${dash.lineStrong}`,
    '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)', boxShadow: 'inset 0 0 0 1px var(--crm-blue-300)' },
    '&:focus-visible': { boxShadow: `inset 0 0 0 1px ${dash.lineStrong}, 0 0 0 2px ${dash.card}, 0 0 0 4px ${tint(dash.accent, 70)}` },
    '@media (pointer: coarse)': { height: 38 },
    [TINY]: { px: '9px', '& .word': { display: 'none' } },
};

/** What can be done from a row: call, WhatsApp, and the record's own actions, the first of them as a button. */
export function RowActions({ row }: { row: RecordRowDto }) {
    const desk = useDesk();
    const { contact, actions } = row;
    const whatsapp = contact ? whatsappHref(contact.phone) : null;
    const who = contact?.name ? `${contact.name}\n${contact.phone}` : contact?.phone;
    const running = desk.busy(row.key);
    const [main, ...others] = actions;
    return (
        <Box component="span" data-press sx={{ gridArea: 'acts', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '2px', position: 'relative', zIndex: 1 }}>
            {contact && (
                <Box component="a" href={telHref(contact.phone)} aria-label={`Call ${contact.name ?? row.title}`} data-tip={`Call\n${who}`} sx={iconAction}>
                    <CallOutlinedIcon sx={{ fontSize: 17 }} />
                </Box>
            )}
            {whatsapp && (
                <Box component="a" href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${contact?.name ?? row.title}`} data-tip={`WhatsApp\n${who}`} sx={{ ...iconAction, [NARROW]: { display: 'none' } }}>
                    <WhatsAppIcon sx={{ fontSize: 17 }} />
                </Box>
            )}
            {others.map((action) => {
                const { label, Icon, tip } = ACTIONS[action];
                return (
                    <Box key={action} component="button" type="button" aria-disabled={running || undefined} onClick={() => desk.act(action, row)} aria-label={`${label}: ${row.title}`} data-tip={tip} sx={{ ...iconAction, [NARROW]: { display: 'none' } }}>
                        <Icon sx={{ fontSize: 17 }} />
                    </Box>
                );
            })}
            {main && (
                // Never `disabled`: the button would lose the focus, which a dialog gives back to it.
                <Box component="button" type="button" aria-disabled={running || undefined} onClick={() => desk.act(main, row)} aria-label={`${ACTIONS[main].label}: ${row.title}`} data-tip={ACTIONS[main].tip} sx={{ ...mainAction, ml: '4px' }}>
                    {running ? <CircularProgress size={14} color="inherit" /> : <MainIcon action={main} />}
                    <span className="word">{ACTIONS[main].label}</span>
                </Box>
            )}
        </Box>
    );
}

function MainIcon({ action }: { action: RowAction }) {
    const { Icon } = ACTIONS[action];
    return <Icon sx={{ fontSize: 15 }} />;
}

/** The rows run to the edges of their card; what is on them keeps the card's side padding. */
const PAD = { xs: '16px', md: '20px' } as const;
const OUT = { xs: '-16px', md: '-20px' } as const;

export interface RecordRowsProps<R extends RecordRowDto> {
    /** What the list holds, for screen readers. */
    label: string;
    rows: readonly R[];
    /** What leads a row: what it is where kinds mix, whose it is where they don't. */
    lead: 'kind' | 'owner';
    /** When they were counted. */
    asOf: string;
    /** The business day. */
    today: string;
    /** A column for amounts: for records that carry them. */
    amounts?: boolean;
    /** A small heading before the first row of each group; the rows of a group follow each other. */
    groupOf?: (row: R) => string;
    sx?: Sx;
}

/**
 * Records as rows: what each is, how it stands, what it is worth, and what can be done about it from here. A press on a row
 * opens it. The columns are as wide as the list needs, and lay themselves out by the width of the list, not the window's.
 *
 * While the pointer is on the list its rows stay where they are, also when the numbers are read again: another record must
 * not slide under a press. Give the list a `key` that changes with its filter, so that another list does replace it at once.
 */
export function RecordRows<R extends RecordRowDto>({ label, rows, lead, asOf, today, amounts = false, groupOf, sx }: RecordRowsProps<R>) {
    const now = useNow();
    const [held, setHeld] = useState<{ rows: readonly R[]; asOf: string } | null>(null);
    const fresh = new Map(rows.map((row) => [row.key, row]));
    const still = held && held.asOf !== asOf && held.rows.some((row) => fresh.has(row.key)) ? held : null;
    const shown = still ? still.rows.map((row) => fresh.get(row.key) ?? row) : rows;
    return (
        <Box sx={{ containerType: 'inline-size', ...sx }}>
            <Box
                component="ul"
                aria-label={label}
                onPointerEnter={(event) => event.pointerType === 'mouse' && setHeld({ rows, asOf })}
                onPointerLeave={() => setHeld(null)}
                sx={{
                    m: 0,
                    p: 0,
                    px: PAD,
                    listStyle: 'none',
                    display: 'grid',
                    columnGap: '12px',
                    gridTemplateColumns: `32px minmax(0, 1fr) auto ${amounts ? 'minmax(64px, auto)' : ''} auto`,
                    [NARROW]: { gridTemplateColumns: '32px minmax(0, 1fr) auto' },
                    [TINY]: { gridTemplateColumns: 'minmax(0, 1fr) auto', columnGap: '8px' },
                    '& > li': { gridColumn: '1 / -1', mx: OUT, px: PAD },
                    '& > li + li': { boxShadow: `0 -1px 0 0 ${dash.line}` },
                }}
            >
                {shown.flatMap((row, i) => {
                    const group = groupOf?.(row);
                    const gone = !fresh.has(row.key);
                    return [
                        ...(group && (i === 0 || groupOf?.(shown[i - 1]) !== group)
                            ? [
                                  <Box component="li" key={`group:${group}`} sx={{ pt: i ? '14px' : '2px', pb: '4px', ...type.small, fontWeight: 600 }}>
                                      {group}
                                  </Box>,
                              ]
                            : []),
                        <RecordRow key={row.key} row={row} lead={lead} asOf={gone && still ? still.asOf : asOf} gone={gone} now={now} today={today} amounts={amounts} />,
                    ];
                })}
            </Box>
        </Box>
    );
}

interface RecordRowProps extends Pick<RecordRowsProps<RecordRowDto>, 'lead' | 'asOf' | 'today' | 'amounts'> {
    row: RecordRowDto;
    /** It left the list since the pointer came onto it: only its place is kept. */
    gone: boolean;
    now: Date;
}

function RecordRow({ row, lead, asOf, gone, now, today, amounts }: RecordRowProps) {
    const desk = useDesk();
    const standing = standingOf(row, now, today);
    const settled = desk.settled(row.key, asOf);
    const over = settled || gone;
    return (
        <Box
            component="li"
            sx={{
                position: 'relative',
                display: 'grid',
                gridTemplateColumns: 'subgrid',
                gridTemplateAreas: `"lead title state ${amounts ? 'amount' : ''} acts" "lead detail state ${amounts ? 'amount' : ''} acts"`,
                alignItems: 'center',
                minHeight: 56,
                py: '8px',
                transition: `background-color ${HOVER}, opacity ${HOVER}`,
                '&:hover': { backgroundColor: tint(dash.accent, 5) },
                ...(over || row.state === 'done' ? { '& > .fades, & .fades': { opacity: 0.55 } } : {}),
                [NARROW]: { gridTemplateAreas: '"lead title acts" "lead meta acts"' },
                [TINY]: { gridTemplateAreas: '"title acts" "meta acts"', '& > .lead': { display: 'none' } },
                ...stillSx,
            }}
        >
            <Box component="span" className="lead fades" sx={{ gridArea: 'lead', position: 'relative', zIndex: lead === 'owner' ? 1 : 0, display: 'grid', placeItems: 'center' }}>
                {lead === 'owner' ? <OwnerMark person={row.owner} /> : <KindMark row={row} />}
            </Box>
            <Box
                component="button"
                type="button"
                className="fades"
                onClick={() => desk.open(row)}
                sx={{
                    gridArea: 'title',
                    alignSelf: 'end',
                    appearance: 'none',
                    border: 0,
                    p: 0,
                    background: 'none',
                    font: 'inherit',
                    textAlign: 'left',
                    cursor: 'pointer',
                    outline: 'none',
                    ...type.body,
                    fontWeight: 500,
                    ...ellipsis,
                    // The whole row opens the record; what else can be pressed on it sits above.
                    '&::after': { content: '""', position: 'absolute', inset: 0 },
                    '&:focus-visible::after': { boxShadow: `inset 0 0 0 2px ${tint(dash.accent, 70)}`, borderRadius: '10px' },
                }}
            >
                {row.title}
            </Box>
            <Box component="span" sx={{ display: 'contents', [NARROW]: { gridArea: 'meta', display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 } }}>
                <Box component="span" sx={{ gridArea: 'state', justifySelf: 'end', position: 'relative', zIndex: 1, display: 'flex', flexShrink: 0, [NARROW]: { '&:empty': { display: 'none' } } }}>
                    {settled ? (
                        <Box component="span" role="status" sx={{ display: 'inline-flex', alignItems: 'center', gap: '4px', height: 22, fontSize: '0.75rem', fontWeight: 600, color: dash.goodText }}>
                            <CheckIcon sx={{ fontSize: 15 }} />
                            {settled}
                        </Box>
                    ) : (
                        standing && !gone && <StandingChip {...standing} tone={row.state === 'done' ? 'plain' : row.tone} />
                    )}
                </Box>
                {amounts && (
                    <Box component="span" className="fades" sx={{ gridArea: 'amount', textAlign: 'right', flexShrink: 0, ...type.body, fontWeight: 600, [NARROW]: { fontSize: '0.75rem', order: 1, '&:empty': { display: 'none' } } }}>
                        {row.amount !== null ? (
                            <Box component="span" data-tip={exactMoney(row.amount)} sx={{ position: 'relative', zIndex: 1 }}>
                                <Figure value={row.amount} money />
                            </Box>
                        ) : (
                            // Where kinds mix, most rows never carry an amount: nothing is missing there.
                            lead === 'owner' && (
                                <Box component="span" sx={{ color: dash.muted, fontWeight: 400 }}>
                                    —
                                </Box>
                            )
                        )}
                    </Box>
                )}
                <Box component="span" className="fades" sx={{ gridArea: 'detail', alignSelf: 'start', ...type.small, ...ellipsis, [NARROW]: { order: 2, alignSelf: 'center' } }}>
                    {row.detail}
                </Box>
            </Box>
            {!over && <RowActions row={row} />}
        </Box>
    );
}
