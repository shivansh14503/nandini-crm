'use client';

import { useState } from 'react';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { Box } from '@mui/material';
import type { CountAmountDto, DaysDto, RenewalsScreenDto } from '@/types/dashboardScreens.types';
import { BarChart, type BarColumn } from '../../kit/BarChart';
import { Card } from '../../kit/Card';
import { dash } from '../../kit/dash';
import { Figure } from '../../kit/Figure';
import { daysText, exactMoney, monthName, monthTitle, plural } from '../../kit/numbers';
import { Grow } from '../../kit/Layout';
import { useDesk } from '../../records/desk';
import { NoRows } from '../asked';
import { contractsOn, totalOf, worthOf } from './renewalParts';

export interface RenewalMonthsPanelProps {
    data: RenewalsScreenDto;
    stale: boolean;
    title: string;
}

/** `January 2027`; the days that are left of this month: `22–31 Dec`. */
const nameOf = (month: DaysDto, today: string) => (month.from.endsWith('-01') ? monthTitle(month.from) : daysText(month, today));
const countOf = (count: number) => (count ? plural(count, 'contract') : 'No contracts');

/** How much comes up for renewal in each month of the year ahead, in a chart as tall as the card beside it. A month that is pointed at lends its figures to the heading; a press lists its contracts. */
export function RenewalMonthsPanel({ data, stale, title }: RenewalMonthsPanelProps) {
    const desk = useDesk();
    const [point, setPoint] = useState<number | null>(null);
    const { contracts, day } = data;
    if (!contracts) return null;
    const { months } = contracts;
    const total = totalOf(months);
    // Contracts without a Contract Value can only be counted.
    const money = total.amount > 0;
    const looked = point === null ? null : months[point];

    const amountText = (month: CountAmountDto) => (worthOf(month).amount === null ? '—' : exactMoney(month.amount));
    const columnOf = (month: DaysDto & CountAmountDto, index: number): BarColumn => {
        const name = nameOf(month, day);
        const held = countOf(month.count);
        const lines = month.count && money ? [amountText(month), held, name] : [held, name];
        return {
            key: month.from,
            axis: monthName(month.from),
            now: index === 0,
            blank: month.count === 0,
            // Contracts whose value nobody entered still end: a paisa draws the lowest bar there is.
            value: money && month.count ? month.amount || 0.01 : month.count,
            tip: lines.join('\n'),
            say: `${name}: ${lines.slice(0, -1).join(', ')}`,
        };
    };

    return (
        <Card title={title} figure={total.count > 0 && <Headline name={looked && nameOf(looked, day)} {...(looked ?? total)} money={money} />} stale={stale}>
            {total.count === 0 ? (
                <NoRows of={['contracts']} Icon={EventAvailableOutlinedIcon} title="Contracts that end within a year, month by month" />
            ) : (
                <Grow min={{ xs: 190, md: 262 }}>
                    <BarChart
                        label="Contracts by the month they end"
                        columns={months.map(columnOf)}
                        money={money}
                        hue={money ? 'money' : 'accent'}
                        point={point}
                        onPoint={setPoint}
                        onPick={(index) => desk.show(contractsOn(months[index], nameOf(months[index], day)))}
                    />
                </Grow>
            )}
        </Card>
    );
}

/** `35 contracts · ₹55.2L`, with the month in front while one is looked at. */
function Headline({ name, count, amount, money }: CountAmountDto & { name: string | null; money: boolean }) {
    const worth = worthOf({ count, amount }).amount;
    return (
        <>
            {name && (
                <Box component="span" sx={{ mr: '4px', fontWeight: 600, color: dash.ink }}>
                    {name}{' '}
                </Box>
            )}
            {countOf(count)}
            {money && count > 0 && <> · {worth === null ? '—' : <Figure value={worth} money />}</>}
        </>
    );
}
