'use client';

import { useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import LoginIcon from '@mui/icons-material/Login';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { Box } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, focusRing, HOVER, plainButton, tint, tnum, type } from '@/components/dashboards/kit/dash';
import type { PulseMoment } from '@/types/pulseScreens.types';
import { PulseCard } from '../kit/PulseCard';
import { RecordName } from '../kit/RecordName';
import { clockOf, lengthText, secondsBetween } from '../kit/time';
import { placeName } from '../places';

const FIRST = 14;

type Group = 'all' | 'changes' | 'opened' | 'contact';
const GROUPS: readonly { key: Group; label: string; kinds: readonly PulseMoment['kind'][] | null }[] = [
    { key: 'all', label: 'Everything', kinds: null },
    { key: 'changes', label: 'Changes', kinds: ['change'] },
    { key: 'opened', label: 'Opened', kinds: ['open'] },
    { key: 'contact', label: 'Calls, meetings, emails', kinds: ['call', 'meeting', 'visit', 'email'] },
];

const LOOK: Record<PulseMoment['kind'], { Icon: SvgIconComponent; /** Before the record. */ verb: string; /** In place of its module. */ is?: string }> = {
    change: { Icon: EditOutlinedIcon, verb: 'Changed' },
    open: { Icon: VisibilityOutlinedIcon, verb: 'Opened' },
    call: { Icon: CallOutlinedIcon, verb: '', is: 'Call' },
    meeting: { Icon: EventOutlinedIcon, verb: '', is: 'Meeting' },
    visit: { Icon: PlaceOutlinedIcon, verb: '', is: 'Visit' },
    email: { Icon: MailOutlinedIcon, verb: 'Emailed' },
    signin: { Icon: LoginIcon, verb: 'Signed in' },
};

function Moment({ moment: { kind, at, to, action, text, record } }: { moment: PulseMoment }) {
    const { Icon, verb, is } = LOOK[kind];
    const seconds = to ? secondsBetween(at, to) : 0;
    const more = [record && (is ?? (record.name ? placeName(record.module) : null)), seconds >= 60 ? lengthText(seconds) : seconds > 0 ? 'under a minute' : null, text].filter(Boolean).join(' · ');
    return (
        <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: '11px', px: '16px', py: '7px', borderTop: `1px solid ${dash.line}` }}>
            <Box component="time" dateTime={at} sx={{ width: 62, flexShrink: 0, fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                {clockOf(at)}
            </Box>
            <Box aria-hidden sx={{ width: 28, height: 28, borderRadius: '8px', display: 'grid', placeItems: 'center', flexShrink: 0, color: dash.ink2, backgroundColor: dash.soft }}>
                <Icon sx={{ fontSize: 16 }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ display: 'flex', gap: '4px', fontSize: '0.84rem', color: dash.ink2, minWidth: 0 }}>
                    {(action || verb) && (
                        <Box component="span" sx={{ flexShrink: 0 }}>
                            {kind === 'email' && !record ? 'Sent an email' : (action ?? verb)}
                        </Box>
                    )}
                    {record && <RecordName record={record} />}
                </Box>
                {more && (
                    <Box data-tip={more} sx={{ fontSize: '0.75rem', color: dash.ink2, ...ellipsis }}>
                        {more}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

/** Everything a person did on a day, the newest first. */
export function DayFeed({ moments, own, stale }: { moments: readonly PulseMoment[]; own: boolean; stale: boolean }) {
    const [group, setGroup] = useState<Group>('all');
    const [all, setAll] = useState(false);
    const kinds = GROUPS.find((one) => one.key === group)!.kinds;
    const rows = kinds ? moments.filter((one) => kinds.includes(one.kind)) : moments;
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <PulseCard
            title={own ? 'What you did' : 'What they did'}
            stale={stale}
            aside={
                <Box role="group" aria-label="Show" sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {GROUPS.map(({ key, label }) => {
                        const on = key === group;
                        return (
                            <Box
                                key={key}
                                component="button"
                                type="button"
                                aria-pressed={on}
                                onClick={() => setGroup(key)}
                                sx={{
                                    ...plainButton,
                                    minHeight: 28,
                                    px: '11px',
                                    borderRadius: '99px',
                                    border: `1px solid ${on ? 'var(--mui-palette-primary-softBorder)' : dash.lineStrong}`,
                                    backgroundColor: on ? 'var(--mui-palette-primary-soft)' : dash.card,
                                    color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    whiteSpace: 'nowrap',
                                    transition: `background-color ${HOVER}, color ${HOVER}`,
                                    '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' },
                                    '@media (pointer: coarse)': { minHeight: 36 },
                                    ...focusRing,
                                }}
                            >
                                {label}
                            </Box>
                        );
                    })}
                </Box>
            }
        >
            {rows.length === 0 ? (
                <Box sx={{ ...type.label, color: dash.muted, p: '22px 16px', textAlign: 'center' }}>Nothing on this day.</Box>
            ) : (
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, mt: '-1px' }}>
                    {shown.map((moment) => (
                        <Moment key={moment.id} moment={moment} />
                    ))}
                </Box>
            )}
            {rows.length > shown.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {rows.length}</MoreButton>
                </Box>
            )}
        </PulseCard>
    );
}
