'use client';

import type { ReactNode } from 'react';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { HealthChip, HealthMark } from '@/components/customer-360/health/HealthChip';
import { cell, CustomerName, Head, right, Tickets, Why } from '@/components/customer-360/health/HealthList';
import { listEndSx } from '@/components/customer-360/kit';
import { LEVEL_WORD, sinceText } from '@/components/customer-360/words';
import { MoreButton } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, HOVER, stillSx, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { exactMoney, plural } from '@/components/dashboards/kit/numbers';
import { useShowAll } from '@/components/dashboards/kit/useShowAll';
import { StateMark } from '@/components/pulse/kit/marks';
import { PulseCard } from '@/components/pulse/kit/PulseCard';
import type { CustomerRow, Customers, Employee360Dto } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { firstName, whose } from '../words';

/** Rows before "Show all". */
const FIRST = 7;

/** Who else of ours the customer talks with: with nobody, they are left alone when this person is away. */
const AlsoKnows = ({ name }: { name: string | null }) =>
    name === null ? (
        <Box component="span" data-tip={'Nobody else talked with them in a year'} sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 500 }}>
            <StateMark mark="attention" size={10} />
            Nobody
        </Box>
    ) : (
        name
    );

const lastTalk = (day: string | null, today: string) => (day === null ? 'None' : day === today ? 'Today' : `${sinceText(day, today)} ago`);

interface Column {
    key: string;
    label: string;
    tip?: string;
    sx?: Sx;
    /** Of the cells alone. */
    cellSx?: Sx;
    show: (row: CustomerRow) => ReactNode;
}

/** The table's columns: how the customers somebody owns are doing, or who asks most of somebody who owns none. */
function columnsOf({ by, rows }: Customers, today: string): Column[] {
    const health: Column = { key: 'health', label: 'Health', show: ({ level }) => (level ? <HealthChip level={level} /> : '–') };
    const knows: Column = { key: 'knows', label: 'Also knows them', tip: 'Who else of ours talked with them last, within a year', sx: { pl: '26px', pr: '16px' }, show: ({ alsoKnows }) => <AlsoKnows name={alsoKnows} /> };
    const name: Column = {
        key: 'name',
        label: 'Customer',
        sx: { pl: '16px' },
        cellSx: { width: by === 'owner' ? '26%' : '40%', maxWidth: 0, minWidth: 160 },
        show: (row) => (
            <Box data-tip={row.name} sx={ellipsis}>
                <CustomerName id={row.id}>{row.name}</CustomerName>
            </Box>
        ),
    };
    if (by === 'talks') {
        return [
            name,
            ...(rows.some(({ level }) => level) ? [health] : []),
            { key: 'talks', label: 'Talks, 90 days', tip: 'Calls, meetings, visits and chats where somebody was reached,\nand tickets not from email', sx: right, show: ({ talks }) => fmtCount(talks) },
            ...(rows.some(({ tickets }) => tickets) ? [{ key: 'tickets', label: 'Open tickets', sx: right, show: ({ tickets }: CustomerRow) => <Tickets tickets={tickets} /> }] : []),
            knows,
        ];
    }
    return [
        name,
        health,
        { key: 'why', label: 'Why', cellSx: { width: '34%', maxWidth: 0, minWidth: 190, ...ellipsis }, show: ({ reasons }) => <Why reasons={reasons} /> },
        ...(rows.some(({ yearly }) => yearly !== null) ? [{ key: 'yearly', label: 'A year', tip: 'What their contracts are worth in a year', sx: right, show: ({ yearly }: CustomerRow) => (yearly === null ? '–' : exactMoney(yearly)) }] : []),
        { key: 'talk', label: 'Last talk', tip: 'By anybody of ours', sx: right, show: ({ talk }) => lastTalk(talk, today) },
        knows,
    ];
}

function Table({ label, columns, rows, minWidth }: { label: string; columns: readonly Column[]; rows: readonly CustomerRow[]; minWidth: number }) {
    return (
        <Box sx={{ position: 'relative', overflowX: 'auto' }}>
            <Box component="table" aria-label={label} sx={{ width: '100%', minWidth, borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8125rem' }}>
                <Box component="thead" sx={{ ...type.small, color: dash.ink2 }}>
                    <tr>
                        {columns.map((column) => (
                            <Head key={column.key} tip={column.tip} sx={column.sx}>
                                {column.label}
                            </Head>
                        ))}
                    </tr>
                </Box>
                <tbody>
                    {rows.map((row) => (
                        <Box component="tr" key={row.id} sx={{ transition: `background-color ${HOVER}`, '&:hover': { backgroundColor: tint(dash.accent, 5) }, ...stillSx }}>
                            {columns.map((column) => (
                                <Box component="td" key={column.key} sx={{ ...cell, ...column.sx, ...column.cellSx }}>
                                    {column.show(row)}
                                </Box>
                            ))}
                        </Box>
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/** The same on a phone: a block each. */
const Blocks = ({ label, by, rows, today }: { label: string; by: Customers['by']; rows: readonly CustomerRow[]; today: string }) => (
    <Box component="ul" aria-label={label} sx={{ listStyle: 'none', m: 0, p: 0, fontSize: '0.8125rem', '& > li:not(:first-of-type)': { borderTop: `1px solid ${dash.line}` } }}>
        {rows.map(({ id, name, level, reasons, yearly, talk, talks, tickets, alsoKnows }) => (
            <Box component="li" key={id} sx={{ p: '11px 14px' }}>
                <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px', fontSize: '0.875rem' }}>
                    <CustomerName id={id}>{name}</CustomerName>
                    {level && <HealthChip level={level} />}
                </Box>
                {by === 'owner' && reasons.length > 0 && (
                    <Box sx={{ mt: '3px' }}>
                        <Why reasons={reasons} />
                    </Box>
                )}
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '1px 12px', mt: '3px', color: dash.ink2, ...tnum }}>
                    {by === 'talks' ? (
                        <>
                            <span>{plural(talks, 'talk')} in 90 days</span>
                            {tickets !== null && tickets.open > 0 && <span>{plural(tickets.open, 'open ticket')}</span>}
                        </>
                    ) : (
                        <>
                            {yearly !== null && <span>{exactMoney(yearly)} a year</span>}
                            <span>{talk ? `Last talk ${lastTalk(talk, today).toLowerCase()}` : 'No talk yet'}</span>
                        </>
                    )}
                    <span>{alsoKnows === null ? 'Nobody else knows them' : `${alsoKnows} knows them too`}</span>
                </Box>
            </Box>
        ))}
    </Box>
);

/** The customers of somebody, who needs us most first; of somebody who owns none, those who talk to them most. */
export function CustomersCard({ data: { customers, person, self, day } }: { data: Employee360Dto }) {
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [all, showAll] = useShowAll(FIRST);
    if (!customers) return null;
    const { by, counts, rows } = customers;
    const title = by === 'owner' ? `${whose(person.name, self)} customers` : `Talks to ${self ? 'you' : firstName(person.name)} most`;
    const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST);
    return (
        <PulseCard
            title={title}
            sx={{ width: '100%' }}
            aside={
                counts && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px', ...type.small, color: dash.ink2, ...tnum }}>
                        {(['risk', 'watch', 'good', 'new'] as const)
                            .filter((level) => counts[level] > 0)
                            .map((level) => (
                                <Box component="span" key={level} sx={{ display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                                    <HealthMark level={level} />
                                    {LEVEL_WORD[level]}
                                    <Box component="span" sx={{ fontWeight: 600, color: dash.ink }}>
                                        {fmtCount(counts[level])}
                                    </Box>
                                </Box>
                            ))}
                    </Box>
                )
            }
        >
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {phone ? <Blocks label={title} by={by} rows={shown} today={day} /> : <Table label={title} columns={columnsOf(customers, day)} rows={shown} minWidth={by === 'owner' ? 780 : 560} />}
                {rows.length > shown.length && (
                    <Box sx={{ ...listEndSx, mt: 'auto' }}>
                        <MoreButton onClick={showAll}>Show all {fmtCount(rows.length)}</MoreButton>
                    </Box>
                )}
            </Box>
        </PulseCard>
    );
}
