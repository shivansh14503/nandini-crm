'use client';

import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { Box } from '@mui/material';
import { listEndSx, listSx, PAD, RecordRow, rowButtonSx } from '@/components/customer-360/kit';
import { dueText, lateText } from '@/components/customer-360/words';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, type } from '@/components/dashboards/kit/dash';
import { shiftDay } from '@/components/dashboards/kit/numbers';
import { EmptyNote } from '@/components/dashboards/kit/States';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { ChoicePills } from '@/components/pulse/kit/ChoicePills';
import { WarnChip } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import { RowButton } from '@/components/pulse/kit/RowButton';
import { RemindButton } from '@/components/pulse/now/RemindButton';
import { recordHref } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import type { Employee360Dto, WorkCounts, WorkRow } from '@/types/employee360.types';
import { telHref } from '@/utils/contactLinks';
import { fmtCount } from '@/utils/formats';
import { firstName, workText } from '../words';

/** Rows before "Show all": as high as the card of the days away beside it. */
const FIRST = 8;

export type WorkView = keyof WorkCounts;
const VIEWS = [
    { key: 'all', label: 'All' },
    { key: 'late', label: 'Late' },
    { key: 'today', label: 'Today' },
    { key: 'week', label: 'This week' },
] as const satisfies readonly { key: WorkView; label: string }[];
const EMPTY: Readonly<Record<WorkView, string>> = { all: 'Nothing open.', late: 'Nothing late.', today: 'Nothing else due today.', week: 'Nothing else due this week.' };

/** The Sunday of the week `day` is in. */
const weekEnd = (day: string) => shiftDay(day, (7 - new Date(`${day}T00:00:00Z`).getUTCDay()) % 7);

/** Whether a row is in a view, as the server counts them. */
export function isIn(view: WorkView, { late, day }: Pick<WorkRow, 'late' | 'day'>, today: string): boolean {
    if (view === 'all') return true;
    if (view === 'late' || late) return view === 'late' && late;
    return day !== null && (view === 'today' ? day === today : day >= today && day <= weekEnd(today));
}

export interface OpenWorkCardProps {
    data: Employee360Dto;
    view: WorkView;
    onView: (view: WorkView) => void;
    /** The record they are being reminded of. */
    sending: string | null;
    onRemind: (row: WorkRow) => void;
}

/** What they have to do, the late things first. */
export function OpenWorkCard({ data: { work, person, day: today, asOf }, view, onView, sending, onRemind }: OpenWorkCardProps) {
    const { counts } = work;
    const rows = work.rows.filter((row) => isIn(view, row, today));
    const [all, showAll] = useShowAll(FIRST, view);
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    // Only the first few hundred are sent.
    const unsent = view === 'all' && all ? counts.all - rows.length : 0;
    return (
        <PulseCard title="Open work" sx={{ width: '100%' }}>
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                <Box sx={{ px: PAD, py: '11px', borderBottom: `1px solid ${dash.line}` }}>
                    <ChoicePills label="Show" choices={VIEWS.map((choice) => ({ ...choice, count: counts[choice.key] }))} value={view} onChange={onView} />
                </Box>
                {rows.length === 0 ? (
                    <EmptyNote Icon={TaskAltIcon} title={EMPTY[view]} />
                ) : (
                    <Box component="ul" sx={listSx}>
                        {shown.map((row) => {
                            const { title, about } = workText(row);
                            const { kind, module, id, late } = row;
                            return (
                                <RecordRow
                                    key={`${kind}:${id}`}
                                    record={row.open ? { module, id } : null}
                                    module={kind === 'renewal' ? 'quotations' : kind === 'followup' ? 'activities' : module}
                                    activityType={row.type}
                                    title={title}
                                    about={about}
                                    late={late}
                                    when={late ? <WarnChip>{lateText(row, today, asOf)}</WarnChip> : dueText(row, today)}
                                >
                                    <Action row={row} title={title} name={firstName(person.name)} sending={sending === id} onRemind={() => onRemind(row)} />
                                </RecordRow>
                            );
                        })}
                    </Box>
                )}
                {(rows.length > shown.length || unsent > 0) && (
                    <Box sx={{ ...listEndSx, mt: 'auto' }}>
                        {unsent > 0 ? (
                            <Box sx={{ ...type.small, py: '10px' }}>The first {fmtCount(rows.length)}. {fmtCount(unsent)} more are due later.</Box>
                        ) : (
                            <MoreButton onClick={showAll}>Show all {fmtCount(counts[view])}</MoreButton>
                        )}
                    </Box>
                )}
            </Box>
        </PulseCard>
    );
}

/** The button of a row: a reminder of what is late, or on the user's own page what to do about it. */
function Action({ row, title, name, sending, onRemind }: { row: WorkRow; title: string; name: string; sending: boolean; onRemind: () => void }) {
    const { action, module, id, organization, opportunityId, remindedAt } = row;
    const call = telHref(row.phone);
    if (action === 'remind') return <RemindButton name={`${name} of ${title}`} remindedAt={remindedAt} sending={sending} onRemind={onRemind} sx={rowButtonSx} />;
    if (action === 'quote') {
        return (
            <RowButton
                href={opportunityId ? ROUTES.OPPORTUNITY_CREATE_QUOTE(opportunityId) : `${ROUTES.OPPORTUNITY_NEW}?${new URLSearchParams({ organizationId: organization?.id ?? '' })}`}
                label={`Create quote: ${title}`}
                tip={opportunityId ? 'From the open opportunity for it' : 'Opens a new opportunity first: a quotation is made from one'}
                sx={rowButtonSx}
            >
                Create quote
            </RowButton>
        );
    }
    if (action === 'call' && call) {
        return (
            <RowButton href={call} label={`Call: ${title}`} tip={row.phone ?? undefined} sx={rowButtonSx}>
                Call
            </RowButton>
        );
    }
    if (action === 'open' || action === 'call') {
        return (
            <RowButton href={recordHref(module, id) ?? ''} label={`Open ${title}`} sx={rowButtonSx}>
                Open
            </RowButton>
        );
    }
    return null;
}
