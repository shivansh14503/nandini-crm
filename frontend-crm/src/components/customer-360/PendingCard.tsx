'use client';

import { useState, type ReactNode } from 'react';
import CheckIcon from '@mui/icons-material/Check';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box, Menu, MenuItem } from '@mui/material';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, tnum, type } from '@/components/dashboards/kit/dash';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { plural } from '@/components/dashboards/kit/numbers';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { RemindButton } from '@/components/pulse/now/RemindButton';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import type { Customer360Dto, Module360, Ours360, Record360, Theirs360 } from '@/types/customer360.types';
import { fmtCount } from '@/utils/formats';
import type { WriteEmail } from './EmailDesk';
import { lateRowSx, listEndSx, listSx, PAD, RecordTile, RecordTitle, twoLines } from './kit';
import { dayText, dueText, joined, lateText, listEmail, MODULE_WORD, oursText, rowEmail, sinceText, theirsText } from './words';

/** Rows of a side before "Show all". */
const FIRST = 4;
/** The buttons of a column are as wide as each other. */
const buttonSx = { minWidth: 82 } as const;

interface RowProps {
    record: Record360;
    module: Module360;
    activityType?: string | null;
    title: string;
    about: string;
    when: ReactNode;
    late?: boolean;
    children: ReactNode;
}

/** One pending thing: what, on what and whose, when, and what to do about it. On a phone the button stands under the date. */
const Row = ({ record, module, activityType, title, about, when, late = false, children }: RowProps) => (
    <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: '12px', minHeight: 55, px: PAD, py: '8px', ...(late ? lateRowSx : {}) }}>
        <RecordTile module={module} type={activityType} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box data-tip-cut sx={{ ...twoLines, fontSize: '0.84rem', lineHeight: 1.4 }}>
                <RecordTitle record={record} sx={{ fontWeight: 600 }}>
                    {title}
                </RecordTitle>
            </Box>
            <Box sx={{ ...type.small, color: dash.ink2, overflowWrap: 'anywhere' }}>{about}</Box>
        </Box>
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { xs: 'flex-end', sm: 'center' }, gap: { xs: '6px', sm: '12px' }, flexShrink: 0 }}>
            <Box sx={{ fontSize: '0.79rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>{when}</Box>
            {children}
        </Box>
    </Box>
);

/** One side: how much is pending, and its first rows. */
function Side<T>({ title, rows, chip, action, render }: { title: string; rows: readonly T[]; chip?: ReactNode; action?: ReactNode; render: (row: T) => ReactNode }) {
    const [all, showAll] = useShowAll(FIRST);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <Box role="group" aria-label={title} sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', backgroundColor: dash.card }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: 47, px: PAD, py: '6px', borderBottom: `1px solid ${dash.line}` }}>
                <Box component="h3" sx={{ m: 0, fontSize: '0.84rem', fontWeight: 600, color: dash.ink }}>
                    {title}
                </Box>
                <Box sx={{ fontSize: '1.25rem', lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.02em', color: dash.ink }}>{fmtCount(rows.length)}</Box>
                {chip}
                <Box sx={{ ml: 'auto' }}>{action}</Box>
            </Box>
            {rows.length === 0 ? (
                <Box sx={{ flex: 1, minHeight: 72, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', ...type.label }}>
                    <CheckIcon aria-hidden sx={{ fontSize: 17, color: dash.goodText }} />
                    Nothing pending
                </Box>
            ) : (
                <Box component="ul" sx={listSx}>
                    {shown.map(render)}
                </Box>
            )}
            {rows.length > shown.length && (
                <Box sx={{ ...listEndSx, mt: 'auto' }}>
                    <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                </Box>
            )}
        </Box>
    );
}

/** What a row of ours has as its button. */
function OursAction({ row, organizationId, title, sending, onRemind, onPlan }: { row: Ours360; organizationId: string; title: string; sending: boolean; onRemind: () => void; onPlan: () => void }) {
    const { action, module, id, opportunityId, owner, remindedAt } = row;
    if (action === 'quote') {
        return (
            <RowButton
                href={opportunityId ? ROUTES.OPPORTUNITY_CREATE_QUOTE(opportunityId) : `${ROUTES.OPPORTUNITY_NEW}?organizationId=${encodeURIComponent(organizationId)}`}
                label={`Create quote: ${title}`}
                tip={opportunityId ? 'From the open opportunity for it' : 'Opens a new opportunity first: a quotation is made from one'}
                sx={buttonSx}
            >
                Create quote
            </RowButton>
        );
    }
    if (action === 'plan') {
        return (
            <RowButton onClick={onPlan} label={`Plan visit: ${title}`} sx={buttonSx}>
                Plan visit
            </RowButton>
        );
    }
    if (action === 'remind') return <RemindButton name={`${owner?.name ?? 'its owner'} of ${title}`} remindedAt={remindedAt} sending={sending} onRemind={onRemind} sx={buttonSx} />;
    return (
        <RowButton href={recordHref(module, id) ?? ''} label={`Open ${title}`} sx={buttonSx}>
            Open
        </RowButton>
    );
}

interface Debtor {
    name: string;
    record: Record360;
    rows: Theirs360[];
}

/** Everybody who owes us something and can be emailed, each with all of theirs. About one thing, the email is written from its record; about several, from the contact where the viewer may. */
function debtorsOf(rows: readonly Theirs360[], people: Customer360Dto['people']): Debtor[] {
    const debtors = new Map<string, Debtor>();
    for (const row of rows) {
        const { contact, email } = row;
        if (!contact || !email) continue;
        const key = contact.id ?? contact.name;
        const known = debtors.get(key);
        if (!known) {
            debtors.set(key, { name: contact.name, record: email, rows: [row] });
            continue;
        }
        known.rows.push(row);
        if (people?.some(({ id, canEmail }) => canEmail && id === contact.id)) known.record = { module: 'contacts', id: contact.id! };
    }
    return [...debtors.values()];
}

/** One email about everything a person owes us; with several people, whose list it is comes first. */
function EmailTheList({ debtors, today, onEmail }: { debtors: readonly Debtor[]; today: string; onEmail: WriteEmail }) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const write = ({ name, record, rows }: Debtor) => {
        setAnchor(null);
        onEmail(record, listEmail(name, rows, today));
    };
    if (debtors.length === 0) return null;
    return (
        <>
            <RowButton Icon={MailOutlinedIcon} onClick={({ currentTarget }) => (debtors.length === 1 ? write(debtors[0]) : setAnchor(currentTarget))} label="Email the list of what they owe us">
                Email the list
            </RowButton>
            <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                {debtors.map((debtor) => (
                    <MenuItem key={debtor.record.id} onClick={() => write(debtor)} sx={{ fontSize: '0.84rem', gap: '16px', justifyContent: 'space-between', minHeight: 40 }}>
                        {debtor.name}
                        <Box component="span" sx={{ color: dash.ink2 }}>
                            {plural(debtor.rows.length, 'thing')}
                        </Box>
                    </MenuItem>
                ))}
            </Menu>
        </>
    );
}

export interface PendingCardProps {
    organizationId: string;
    data: Pick<Customer360Dto, 'pending' | 'people' | 'day' | 'asOf'>;
    /** The record somebody is being reminded of. */
    sending: string | null;
    onRemind: (record: Record360) => void;
    /** Plans one of the agreed visits of a contract. */
    onPlanVisit: (contractId: string) => void;
    onEmail: WriteEmail;
}

/** What we have to do for the customer, and what they have to do before we can go on. */
export function PendingCard({ organizationId, data: { pending, people, day: today, asOf }, sending, onRemind, onPlanVisit, onEmail }: PendingCardProps) {
    const { ours, theirs } = pending;
    const late = ours.filter((row) => row.late).length;
    return (
        <PulseCard title="Pending on both sides">
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: '1px', backgroundColor: dash.line }}>
                <Side
                    title="We owe"
                    rows={ours}
                    chip={late > 0 && <WarnChip>{fmtCount(late)} late</WarnChip>}
                    render={(row) => {
                        const { title, about } = oursText(row);
                        const { kind, module, id } = row;
                        return (
                            <Row
                                key={`${kind}:${id}`}
                                record={{ module, id }}
                                module={kind === 'renewal' ? 'quotations' : kind === 'followup' ? 'activities' : module}
                                activityType={kind === 'visits' ? 'visit' : row.type}
                                title={title}
                                about={joined(about, row.owner?.name ?? 'Nobody’s')}
                                late={row.late}
                                when={row.late ? <WarnChip>{lateText(row, today, asOf)}</WarnChip> : dueText(row, today)}
                            >
                                <OursAction row={row} organizationId={organizationId} title={title} sending={sending === id} onRemind={() => onRemind({ module, id })} onPlan={() => onPlanVisit(id)} />
                            </Row>
                        );
                    }}
                />
                <Side
                    title="They owe"
                    rows={theirs}
                    action={<EmailTheList debtors={debtorsOf(theirs, people)} today={today} onEmail={onEmail} />}
                    render={(row) => {
                        const { module, id, email, contact, since } = row;
                        const title = theirsText(row);
                        return (
                            <Row key={`${module}:${id}`} record={{ module, id }} module={module} title={title} about={joined(MODULE_WORD[module], contact?.name)} when={<span data-tip={`Since ${dayText(since, today)}`}>{sinceText(since, today)}</span>}>
                                {email && (
                                    <RowButton onClick={() => onEmail(email, rowEmail(row, today))} label={`Email about ${title}`} sx={buttonSx}>
                                        Email
                                    </RowButton>
                                )}
                            </Row>
                        );
                    }}
                />
            </Box>
        </PulseCard>
    );
}
