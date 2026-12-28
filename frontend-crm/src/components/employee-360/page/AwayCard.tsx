'use client';

import { useState, type ReactNode } from 'react';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box, Button } from '@mui/material';
import { AppToast } from '@/components/common/AppToast';
import { listEndSx, listSx, PAD } from '@/components/customer-360/kit';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { failureText } from '@/components/dashboards/kit/failureText';
import { EmptyNote, FailNote, GhostRows } from '@/components/dashboards/kit/States';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useHandOver, useUndoHandOver, useWhileAway } from '@/hooks/queries/useEmployee360';
import type { AwayItem, DaysAway, Deputy, DueWhileAway, Employee360Dto, HandedOver, HandOverResult, UndoResult, WhileAwayDto } from '@/types/employee360.types';
import { fmtCount, fmtShortDay } from '@/utils/formats';
import { awayTitle, firstName, staysText, whyText, workText } from '../words';
import { AwayRow, Good, WithDeputy } from './AwayRow';
import { DayChoice } from './DayChoice';
import { DeputyPicker, isThere } from './DeputyPicker';

/** Rows before "Show all": as many as the open work beside it shows. */
const FIRST = 6;

const buttonSx = { height: 36, whiteSpace: 'nowrap', '@media (pointer: coarse)': { height: 44 } } as const;
const keyOf = ({ module, id }: Pick<AwayItem, 'module' | 'id'>) => `${module}:${id}`;
const Strong = ({ children }: { children: ReactNode }) => (
    <Box component="span" sx={{ fontWeight: 600, color: dash.ink, ...tnum }}>
        {children}
    </Box>
);

/** What is due while they are away, who takes each thing over, and what others have already (CRM-747). */
export function AwayCard({ data: { person, self, day: today, asOf } }: { data: Employee360Dto }) {
    const username = self ? null : person.username;
    const owner = self ? null : firstName(person.name);
    // Their days out of office decide; without any, the days picked here.
    const [picked, setPicked] = useState<DaysAway | null>(null);
    const asked = person.away ? null : (picked ?? { from: today, to: today });
    const { data, error, isPlaceholderData, refetch } = useWhileAway(username, asked);
    const title = awayTitle(person, self);

    return (
        <PulseCard title={title} stale={isPlaceholderData} sx={{ width: '100%' }}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {(asked || (data && data.due.length + data.handed.length > 0)) && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '6px 12px', minHeight: 51, px: PAD, py: '8px', borderBottom: `1px solid ${dash.line}`, ...type.label, color: dash.ink2 }}>
                        {asked && <DayChoice days={asked} today={today} onChange={setPicked} />}
                        {data && <Counts data={data} short={asked !== null} />}
                    </Box>
                )}
                {error && (
                    <Box sx={{ p: '12px' }}>
                        <FailNote onRetry={() => void refetch()}>{data ? 'Couldn’t refresh. This is from before.' : failureText(error, 'Couldn’t read what is due then.')}</FailNote>
                    </Box>
                )}
                {data ? <Plan data={data} username={username} owner={owner} now={asOf} /> : !error && <GhostRows rows={FIRST} height={64} sx={{ px: PAD }} />}
            </Box>
        </PulseCard>
    );
}

function Counts({ data: { due, handed }, short }: { data: WhileAwayDto; short: boolean }) {
    const doing = handed.length > 0 && (
        <>
            <Strong>{fmtCount(handed.length)}</Strong> with others
        </>
    );
    if (due.length === 0) return doing && <span>{doing}</span>;
    return (
        <span>
            <Strong>{fmtCount(due.length)}</Strong> due{short ? '' : ' in these days'}
            {doing && <>, {doing}</>}
        </span>
    );
}

/** What the server says about a hand-over that didn't go through as a whole. */
function handOverSays({ results }: HandOverResult): string | null {
    const notes = [...new Set(results.flatMap(({ note }) => note ?? []))];
    if (notes.length === 0) return null;
    const left = results.filter(({ handed }) => !handed).length;
    return [left > 0 && `${fmtCount(left)} of ${fmtCount(results.length)} not handed over.`, ...notes].filter(Boolean).join(' ');
}
const undoSays = ({ notes }: UndoResult): string | null => notes.join(' ') || null;

interface PlanProps {
    data: WhileAwayDto;
    /** Null on the user's own page, as is `owner`, their first name. */
    username: string | null;
    owner: string | null;
    now: string;
}

function Plan({ data, username, owner, now }: PlanProps) {
    const { day: today, days, back, onLeave, due, handed, deputies } = data;
    /** Who was picked instead of the one suggested; null: it stays with its owner. */
    const [picks, setPicks] = useState<ReadonlyMap<string, string | null>>(new Map());
    const [said, setSaid] = useState<string | null>(null);
    const [all, showAll] = useShowAll(FIRST, `${days.from}:${days.to}`);
    const handOver = useHandOver(username);
    const undo = useUndoHandOver(username);
    const busy = handOver.isPending || undo.isPending;

    const byName = new Map(deputies.map((one) => [one.username, one]));
    const deputyOf = (item: DueWhileAway): Deputy | null => {
        const pick = picks.get(keyOf(item));
        const deputy = byName.get((pick === undefined ? item.suggested?.username : pick) ?? '');
        // Somebody picked for other days may be away on these.
        return deputy && isThere(deputy, item, today) ? deputy : null;
    };
    const canPick = deputies.length > 0;
    const handable = due.filter(({ stays }) => stays === null);
    const going = handable.flatMap((item) => (deputyOf(item) ? [{ module: item.module, id: item.id, to: deputyOf(item)!.username }] : []));
    const returning = handed.filter(({ done }) => !done);

    const noteOf = (item: DueWhileAway): ReactNode => {
        const deputy = deputyOf(item);
        if (!deputy) return `Stays with ${owner ?? 'you'}`;
        const { suggested } = item;
        return suggested?.username === deputy.username ? whyText(suggested, item.at) : `${fmtCount(deputy.open)} open now`;
    };
    const rows = [
        ...due.map((item) => {
            const name = workText(item).title;
            const canGo = item.stays === null && canPick;
            return (
                <AwayRow key={keyOf(item)} item={item} today={today} now={now} note={item.stays ? staysText(item.stays, owner) : canGo ? noteOf(item) : null}>
                    {canGo && <DeputyPicker label={`Who does it: ${name}`} item={item} deputies={deputies} today={today} value={deputyOf(item)} disabled={busy} onChange={(deputy) => setPicks((before) => new Map(before).set(keyOf(item), deputy?.username ?? null))} />}
                </AwayRow>
            );
        }),
        ...handed.map((item) => (
            <AwayRow key={`handed:${item.handOver}`} item={item} today={today} now={now} note={<Good>{item.done ? 'Done' : 'Handed\u00a0over'}</Good>}>
                <WithDeputy row={item} label={`Give back: ${workText(item).title}`} disabled={busy} onUndo={() => giveBack([item])} />
            </AwayRow>
        )),
    ];
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);

    const hand = () => handOver.mutate({ days, items: going }, { onSuccess: (result) => setSaid(handOverSays(result)) });
    const giveBack = (these: readonly HandedOver[]) => undo.mutate(these, { onSuccess: (result) => setSaid(undoSays(result)) });

    const lastBack = returning.map((row) => row.back).sort().at(-1);
    const backText = (day: string) => `Back to ${owner ?? 'you'} ${onLeave ? 'when the leave ends' : `on ${fmtShortDay(day, { weekday: true })}`}`;
    const handing = handable.length > 0 && canPick;
    const failed = handOver.error ?? undo.error;

    return (
        <>
            {rows.length === 0 ? (
                <EmptyNote Icon={TaskAltIcon} title={days.from === days.to ? 'Nothing is due that day.' : 'Nothing is due in these days.'} />
            ) : (
                <Box component="ul" sx={listSx}>
                    {shown}
                </Box>
            )}
            {(rows.length > shown.length || handable.length > 0 || returning.length > 0) && (
                <Box sx={{ mt: 'auto' }}>
                    {rows.length > shown.length && (
                        <Box sx={listEndSx}>
                            <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                        </Box>
                    )}
                    {(handable.length > 0 || returning.length > 0) && (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', minHeight: 52, px: PAD, py: '8px', borderTop: `1px solid ${dash.line}` }}>
                            <Box role="status" sx={{ flex: '1 1 180px', minWidth: 0, ...type.label, color: dash.ink2 }}>
                                {lastBack ? (
                                    <Good>
                                        {handing ? `${fmtCount(returning.length)} handed over` : 'Handed over'}. {backText(lastBack)}
                                    </Good>
                                ) : handing ? (
                                    backText(back)
                                ) : (
                                    `Your role can’t assign records to others.${owner ? '' : ' Ask your manager to hand these over.'}`
                                )}
                            </Box>
                            <Box sx={{ display: 'flex', gap: '8px', ml: 'auto' }}>
                                {returning.length > 0 && (
                                    <Button variant="outlined" disabled={busy} data-tip={`Gives ${returning.length === 1 ? 'it' : `all ${fmtCount(returning.length)}`} back now`} onClick={() => giveBack(returning)} sx={{ ...secondaryButtonSx, ...buttonSx }}>
                                        {undo.isPending ? 'Giving back…' : 'Undo'}
                                    </Button>
                                )}
                                {handing && (
                                    <Button variant="contained" disabled={busy || going.length === 0} startIcon={<PeopleAltOutlinedIcon sx={{ fontSize: 17 }} />} data-tip={'They become the owner until then\nBoth are told by a notification'} onClick={hand} sx={{ ...primaryButtonSx, ...buttonSx }}>
                                        {handOver.isPending ? 'Handing over…' : going.length > 0 ? `Hand over ${fmtCount(going.length)}` : 'Hand over'}
                                    </Button>
                                )}
                            </Box>
                        </Box>
                    )}
                </Box>
            )}
            <AppToast open={said !== null} severity="warning" autoHideDuration={10_000} message={said ?? ''} onClose={() => setSaid(null)} />
            <AppToast open={failed !== null} severity="error" message={failureText(failed, handOver.error ? 'Couldn’t hand the work over. Try again.' : 'Couldn’t give the work back. Try again.')} onClose={() => (handOver.error ? handOver : undo).reset()} />
        </>
    );
}
