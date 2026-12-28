'use client';

import { useState } from 'react';
import { Box } from '@mui/material';
import { ClampedText } from '@/components/common/ClampedText';
import { UserAvatar } from '@/components/common/UserAvatar';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseChangedField, PulseListedPerson, PulseSignedInAs } from '@/types/pulseScreens.types';
import { fmtCount } from '@/utils/formats';
import { ListedName } from '../kit/ListedName';
import { StateMark } from '../kit/marks';
import { clockOf, lengthText, momentText, secondsBetween } from '../kit/time';
import { MomentRow } from '../person/MomentRow';

export interface TimesListProps {
    times: readonly PulseSignedInAs[];
    today: string;
    asOf: string;
    /** The query of the screen, for the way back from a person's day. */
    back: string | null;
    /** How many stand there at once, the others a press away; all of them by default. */
    first?: number;
}

/** Of each time what stands there at once; the others are a press away. */
const FIRST_MOMENTS = 3;
const FIRST_FIELDS = 4;

/** Who was signed in as whom, each time with what they did then. */
export function TimesList({ times, today, asOf, back, first = times.length }: TimesListProps) {
    const [all, setAll] = useState(false);
    const shown = all || times.length <= first + 1 ? times : times.slice(0, first);
    return (
        <>
            <Box component="ul" aria-label="Who was signed in as whom" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {shown.map((time) => (
                    <Time key={time.id} time={time} today={today} asOf={asOf} back={back} />
                ))}
            </Box>
            {shown.length < times.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `6px solid ${dash.soft}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {times.length} times</MoreButton>
                </Box>
            )}
        </>
    );
}

const lengthWords = (seconds: number) => (seconds < 60 ? 'under a minute' : lengthText(seconds));

/** From when to when, as far as it is known. */
function whenOf({ from, to, active, endsBy }: PulseSignedInAs, today: string, asOf: string): { when: string; length: string; tip: string } {
    const start = momentText(from, today);
    if (to) return { when: `${start} to ${clockOf(to)}`, length: lengthWords(secondsBetween(from, to)), tip: 'Until they went back to their own account' };
    if (active) return { when: `Since ${start}`, length: `${lengthWords(secondsBetween(from, asOf))} so far`, tip: `Still signed in. It ends by itself at ${clockOf(endsBy)}.` };
    return { when: start, length: `over by ${clockOf(endsBy)}`, tip: 'They didn’t go back to their own account: it ended by itself, or they signed out. The exact time isn’t known.' };
}

const didWords = ({ changes, taken }: PulseSignedInAs) => [changes > 0 && plural(changes, 'change'), taken > 0 && plural(taken, 'export or print', 'exports and prints')].filter(Boolean).join(', ') || 'Nothing changed';

function Time({ time, today, asOf, back }: { time: PulseSignedInAs } & Omit<TimesListProps, 'times' | 'first'>) {
    const { by, as, active, moments, changes, taken } = time;
    const [all, setAll] = useState(false);
    const { when, length, tip } = whenOf(time, today, asOf);
    const shown = all || moments.length <= FIRST_MOMENTS + 1 ? moments : moments.slice(0, FIRST_MOMENTS);
    return (
        <Box component="li" sx={{ '&:not(:first-of-type)': { borderTop: `6px solid ${dash.soft}` } }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 16px', px: '16px', py: '11px' }}>
                <Box sx={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', fontSize: '0.875rem', color: dash.ink2 }}>
                    <Person person={by} back={back} />
                    <span>signed in as</span>
                    <Person person={as} back={back} />
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 12px', fontSize: '0.8125rem', color: dash.ink2, ...tnum }}>
                    <Box data-tip={tip} sx={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {active && <StateMark mark="active" size={11} />}
                        <span>
                            {when} · {length}
                        </span>
                    </Box>
                    <Box component="span" sx={{ fontWeight: 600, color: moments.length > 0 ? dash.ink : dash.muted }}>
                        {didWords(time)}
                    </Box>
                </Box>
            </Box>
            {moments.length > 0 && (
                <Box component="ul" aria-label={`What ${by.name} did as ${as.name}`} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                    {shown.map((moment) => (
                        <MomentRow key={moment.id} moment={moment}>
                            {moment.fields.length > 0 && <Fields fields={moment.fields} />}
                        </MomentRow>
                    ))}
                </Box>
            )}
            {shown.length < moments.length && (
                <Box sx={{ display: 'flex', justifyContent: 'center', borderTop: `1px solid ${dash.line}`, pb: '4px' }}>
                    <MoreButton onClick={() => setAll(true)}>Show all {moments.length}</MoreButton>
                </Box>
            )}
            {all && moments.length < changes + taken && (
                <Box sx={{ ...type.small, color: dash.ink2, textAlign: 'center', borderTop: `1px solid ${dash.line}`, p: '8px 16px' }}>
                    The newest {fmtCount(moments.length)} of {fmtCount(changes + taken)}. The audit log has the others.
                </Box>
            )}
        </Box>
    );
}

const Person = ({ person, back }: { person: PulseListedPerson; back: string | null }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
        <UserAvatar name={person.name} photoUrl={person.photoUrl} size={24} />
        <ListedName person={person} back={back} />
    </Box>
);

const valueSx: Sx = { fontSize: '0.78rem', lineHeight: 1.5 };
const Value = ({ children }: { children: string | null }) => (children === null ? <Box sx={{ ...valueSx, color: dash.muted }}>empty</Box> : <ClampedText sx={valueSx}>{children}</ClampedText>);

/** The columns fit all of the fields: the name, what was in it, and what is now; on a phone the name has a line of its own. */
const fieldsSx: Sx = { listStyle: 'none', m: 0, p: 0, mt: '4px', display: 'grid', gridTemplateColumns: { xs: 'fit-content(42%) 14px minmax(0, 1fr)', sm: 'fit-content(170px) fit-content(40%) 14px minmax(0, 1fr)' }, gap: '3px 14px' };

/** What was changed in a record, field by field: what was in it before, and after. */
function Fields({ fields }: { fields: readonly PulseChangedField[] }) {
    const [all, setAll] = useState(false);
    const shown = all || fields.length <= FIRST_FIELDS + 1 ? fields : fields.slice(0, FIRST_FIELDS);
    return (
        <>
            <Box component="ul" sx={fieldsSx}>
                {shown.map(({ label, before, after }, i) => (
                    <Box component="li" key={`${label}${i}`} sx={{ display: 'grid', gridTemplateColumns: 'subgrid', gridColumn: '1 / -1', alignItems: 'baseline', color: dash.ink2 }}>
                        <Box sx={{ ...valueSx, gridColumn: { xs: '1 / -1', sm: 'auto' }, overflowWrap: 'anywhere' }}>{label}</Box>
                        <Value>{before}</Value>
                        <Box role="img" aria-label="changed to" sx={{ ...valueSx, color: dash.muted }}>
                            →
                        </Box>
                        <Box sx={{ color: dash.ink, fontWeight: 500, minWidth: 0 }}>
                            <Value>{after}</Value>
                        </Box>
                    </Box>
                ))}
            </Box>
            {shown.length < fields.length && (
                <MoreButton onClick={() => setAll(true)} sx={{ ml: '-10px', mt: '2px', fontSize: '0.75rem' }}>
                    {plural(fields.length - shown.length, 'more field')}
                </MoreButton>
            )}
        </>
    );
}
