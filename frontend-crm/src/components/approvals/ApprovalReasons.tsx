'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import type { ApprovalNeed, DiscountOver } from '@/types/approval.types';
import { fmtMoney, fmtNumber } from '@/utils/formats';

const money = (amount: number): string => fmtMoney(amount, { minDecimals: Number.isInteger(amount) ? 0 : 2 });
const percent = (value: number): string => `${fmtNumber(value)}%`;

/** How much the deal is over: by its products' own limits together, or by the combined limit, whichever is more. */
function overBy(discounts: readonly DiscountOver[]): number {
    const total = (kind: DiscountOver['kind']) => discounts.filter((d) => d.kind === kind).reduce((sum, d) => sum + d.overBy, 0);
    return Math.max(total('product'), total('combined'));
}

/** What a combined benefit is made of, leaving out what is 0. */
const partsOf = (parts: NonNullable<DiscountOver['parts']>) =>
    [
        { label: 'Product discounts', amount: parts.productDiscount },
        { label: 'Commission', amount: parts.commission },
        { label: 'Lump Sum Discount', amount: parts.lumpSumDiscount },
    ].filter((part) => part.amount > 0);

const headCellSx = {
    px: { xs: 1, sm: 1.75 },
    py: 1.25,
    textAlign: 'right',
    fontSize: '0.75rem',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
} as const;
const cellSx = { px: { xs: 1, sm: 1.75 }, pt: 1.5, pb: 1.5, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } as const;
const amountSx = { fontSize: '0.94rem', lineHeight: 1.4 } as const;
const underSx = { fontSize: '0.8rem', lineHeight: 1.4, fontWeight: 400, color: 'var(--mui-palette-text-secondary)' } as const;
const firstColumnSx = { textAlign: 'left', whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

function DiscountRow({ discount, last }: { discount: DiscountOver; last: boolean }) {
    const parts = discount.parts ? partsOf(discount.parts) : [];
    // One part is the whole amount: nothing to split.
    const split = parts.length > 1 ? parts : [];
    const line = '1px solid var(--mui-palette-border-main)';
    const mainSx = { ...cellSx, borderBottom: last || split.length > 0 ? 'none' : line, ...(split.length > 0 ? { pb: 1 } : {}) };
    return (
        <>
            <Box component="tr">
                <Box component="th" scope="row" sx={{ ...mainSx, ...firstColumnSx }}>
                    <Box sx={{ fontSize: '0.875rem', lineHeight: 1.5, fontWeight: 700, color: 'var(--crm-slate-900)' }}>{discount.kind === 'product' ? discount.productName : 'Combined benefit'}</Box>
                    <Box sx={underSx}>{discount.kind === 'product' ? 'Product discount' : split.length > 0 ? 'Everything given on this deal' : parts[0]?.label}</Box>
                </Box>
                <Box component="td" sx={mainSx}>
                    <Box sx={{ ...amountSx, fontWeight: 700, color: 'var(--crm-slate-900)' }}>{money(discount.asked)}</Box>
                    {discount.askedPercent !== null && <Box sx={underSx}>{percent(discount.askedPercent)}</Box>}
                </Box>
                <Box component="td" sx={mainSx}>
                    <Box sx={{ ...amountSx, fontWeight: 500, color: 'var(--crm-slate-700)' }}>{money(discount.permissible)}</Box>
                    {discount.permissiblePercent !== null && <Box sx={underSx}>{percent(discount.permissiblePercent)}</Box>}
                </Box>
                <Box component="td" sx={mainSx}>
                    <Box sx={{ ...amountSx, fontWeight: 700, color: 'var(--crm-red-700)' }}>{money(discount.overBy)}</Box>
                </Box>
            </Box>
            {split.map((part, i) => {
                const end = i === split.length - 1;
                const partSx = { ...cellSx, pt: 0, pb: end ? 1.75 : 0.5, fontSize: '0.8rem', lineHeight: 1.45, color: 'var(--crm-slate-700)', borderBottom: end && !last ? line : 'none' };
                return (
                    <Box component="tr" key={part.label}>
                        <Box component="td" sx={{ ...partSx, ...firstColumnSx, pl: { xs: 2, sm: 3.5 } }}>
                            {part.label}
                        </Box>
                        <Box component="td" sx={partSx}>
                            {money(part.amount)}
                        </Box>
                        <Box component="td" colSpan={2} sx={partSx} />
                    </Box>
                );
            })}
        </>
    );
}

function DiscountTable({ discounts }: { discounts: readonly DiscountOver[] }) {
    return (
        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '12px', overflowX: 'auto' }}>
            <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                    <tr>
                        <Box component="th" scope="col" sx={{ ...headCellSx, textAlign: 'left' }}>
                            Discount on
                        </Box>
                        {['Asked for', 'Permissible', 'Over by'].map((label) => (
                            <Box component="th" scope="col" key={label} sx={headCellSx}>
                                {label}
                            </Box>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {discounts.map((discount, i) => (
                        <DiscountRow key={discount.reason} discount={discount} last={i === discounts.length - 1} />
                    ))}
                </tbody>
            </Box>
        </Box>
    );
}

/**
 * Why a record needs approval (CRM-736), in a request and in the dialog that sends one: how much it is over the discount
 * policy, with a table of what was asked for and what is permissible. Reasons that aren't discounts (another process's
 * conditions, or a request made before its figures were kept) are a list, under `title` when no discount is over.
 */
export function ApprovalReasons({ need, title }: { need: ApprovalNeed; title?: string }) {
    const { discounts } = need;
    const heading = discounts.length > 0 ? `${money(overBy(discounts))} over the discount policy` : title;
    const inTable = new Set(discounts.map((d) => d.reason));
    const others = need.reasons.filter((reason) => !inTable.has(reason));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            {heading && (
                <Typography component="h3" sx={{ fontSize: { xs: '1.2rem', sm: '1.45rem' }, lineHeight: 1.3, fontWeight: 800, letterSpacing: '-0.01em', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {heading}
                </Typography>
            )}
            {discounts.length > 0 && <DiscountTable discounts={discounts} />}
            {others.length > 0 && (
                <Box
                    component="ul"
                    sx={{
                        m: 0,
                        py: 1.5,
                        pr: 1.75,
                        pl: 4,
                        listStyle: 'disc',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 0.75,
                        borderRadius: '12px',
                        border: '1px solid var(--mui-palette-border-main)',
                        fontSize: '0.9rem',
                        lineHeight: 1.5,
                        color: 'var(--crm-slate-900)',
                        overflowWrap: 'anywhere',
                    }}
                >
                    {others.map((reason) => (
                        <li key={reason}>{reason}</li>
                    ))}
                </Box>
            )}
        </Box>
    );
}
