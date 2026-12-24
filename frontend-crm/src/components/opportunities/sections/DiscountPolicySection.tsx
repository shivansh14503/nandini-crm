'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import { useWatch } from 'react-hook-form';
import { useLineProducts } from '@/components/forms/rhf/lineItemCategories';
import { SectionCard } from '@/components/forms/SectionCard';
import { useFormMode } from '@/context/FormModeContext';
import { useDiscountPolicy } from '@/hooks/queries/useDiscountPolicy';
import { discountBenefit, EXEMPT_FROM_DISCOUNT_POLICY, type DiscountBenefit } from '@/lib/line-items/discountBenefit';
import type { OpportunityFormData } from '@/types/opportunity.types';
import { fmtMoney, fmtNumber } from '@/utils/formats';

const money = (amount: number) => fmtMoney(amount, { minDecimals: Number.isInteger(amount) ? 0 : 2 });
const percent = (value: number) => `${fmtNumber(value)}%`;
const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5, overflowWrap: 'anywhere' } as const;

const tones = {
    plain: { color: 'var(--crm-slate-900)' },
    good: { color: 'var(--mui-palette-success-main)' },
    over: { color: 'var(--mui-palette-error-main)' },
} as const;

function Figure({ label, value, note, tone = 'plain' }: { label: string; value: string; note?: string; tone?: keyof typeof tones }) {
    return (
        <Box sx={{ minWidth: 0, p: 1.25, borderRadius: '8px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
            <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 700, overflowWrap: 'anywhere', ...tones[tone] }}>{value}</Typography>
            {note && <Typography sx={hintSx}>{note}</Typography>}
        </Box>
    );
}

/** "Product discounts ₹13,000 + Commission ₹4,000", without the parts that are 0. */
function benefitParts(benefit: DiscountBenefit): string {
    return [
        `Product discounts ${money(benefit.productDiscount)}`,
        ...(benefit.commission > 0 ? [`Commission ${money(benefit.commission)}`] : []),
        ...(benefit.lumpSumDiscount > 0 ? [`Lump Sum Discount ${money(benefit.lumpSumDiscount)}`] : []),
    ].join(' + ');
}

/**
 * Where the opportunity stands under the discount policy while it is filled in (CRM-701): the permissible limit, the
 * actual benefit and what is left of it, and each product over its own permissible discount. The same rule as the save
 * is measured by (`lib/line-items/discountBenefit.ts`). Nothing in view mode, without lines or while the policy is off.
 */
export function DiscountPolicySection() {
    const editing = useFormMode().mode !== 'view';
    const [lineItems, commission, commissionAmount, lumpSumDiscount] = useWatch<OpportunityFormData, ['lineItems', 'commission', 'commissionAmount', 'lumpSumDiscount']>({
        name: ['lineItems', 'commission', 'commissionAmount', 'lumpSumDiscount'],
    });
    const { data: policy } = useDiscountPolicy(editing);
    const shown = editing && policy?.enabled === true;
    const lines = (lineItems ?? []).filter((line) => line.grossAmount > 0);
    const { products } = useLineProducts(lines, shown);
    if (!shown || lines.length === 0) return null;

    const productOf = (productId: string | null | undefined) => products.find((product) => product.id === productId);
    const benefit = discountBenefit(
        {
            lines: lines.map((line) => ({ productName: line.productName, grossAmount: line.grossAmount, discountAmount: line.discountAmount, product: productOf(line.productId) })),
            commission,
            commissionAmount,
            lumpSumDiscount,
        },
        policy,
    );
    if (!benefit) return null;
    const { productsOver, overBy, permissibleLimit, actualBenefit } = benefit;
    const over = productsOver.length > 0 || overBy > 0;
    const exempted = [...new Set(lines.filter((line) => productOf(line.productId)?.maxDiscount === EXEMPT_FROM_DISCOUNT_POLICY).map((line) => line.productName))];

    return (
        <SectionCard
            label="Discount policy"
            icon={<PercentOutlinedIcon />}
            action={
                <Typography
                    role="status"
                    sx={{
                        px: 1.25,
                        py: 0.375,
                        borderRadius: '999px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        border: `1px solid var(--mui-palette-${over ? 'warning' : 'success'}-softBorder)`,
                        backgroundColor: `var(--mui-palette-${over ? 'warning' : 'success'}-soft)`,
                        color: over ? 'var(--crm-amber-700)' : 'var(--crm-emerald-700)',
                    }}
                >
                    {over ? 'Over the policy' : 'Within the policy'}
                </Typography>
            }
            contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}
        >
            {policy.checkCombined && (
                <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' } }}>
                    <Figure label="Permissible limit" value={money(permissibleLimit)} note="The permissible discount of every product, added up" />
                    <Figure label="Actual benefit" value={money(actualBenefit)} note={benefitParts(benefit)} />
                    {overBy > 0 ? (
                        <Figure label="Over the limit by" value={money(overBy)} tone="over" />
                    ) : (
                        <Figure label="Left within the limit" value={money(permissibleLimit - actualBenefit)} tone="good" />
                    )}
                </Box>
            )}
            {productsOver.length > 0 && (
                <Box>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Over the permissible discount of the product</Typography>
                    <Box component="ul" sx={{ m: 0, pl: 2.5, fontSize: '0.82rem', lineHeight: 1.6, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {productsOver.map((line) => (
                            <li key={line.index}>
                                {line.productName || 'Product without a name'}: {percent(line.discountPercent)} ({money(line.discountAmount)}) of a permissible {percent(line.permissiblePercent)} (
                                {money(line.permissibleAmount)})
                            </li>
                        ))}
                    </Box>
                </Box>
            )}
            {over && <Typography sx={hintSx}>It can still be saved. Approval is asked for when it is changed to Closed Won, or when one of its sub-opportunities is.</Typography>}
            {exempted.length > 0 && <Typography sx={hintSx}>Not counted, as exempted: {exempted.join(', ')}.</Typography>}
        </SectionCard>
    );
}
