'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import PercentOutlinedIcon from '@mui/icons-material/PercentOutlined';
import { useFormMode } from '@/context/FormModeContext';
import { useMyDiscountLimits } from '@/hooks/queries/useDiscountPolicy';
import type { DiscountPolicyModule } from '@/types/discountPolicy.types';

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/**
 * The signed-in user's discount limits (SAL-03), over the line items of a quotation or opportunity form: how much
 * they may give on a line and as a Lump Sum Discount, whether below MSP is allowed, and what happens over that.
 * Says when some products have a Maximum Discount of their own (CRM-669). Shows nothing in view mode, while the policy
 * is off, when it doesn't cover the module, or when neither the user's role nor any product has a limit.
 */
export function DiscountPolicyHint({ module }: { module: DiscountPolicyModule }) {
    const isView = useFormMode().mode === 'view';
    const { data } = useMyDiscountLimits();
    if (isView || !data?.enabled || !data.modules.includes(module)) return null;
    const limits: string[] = [];
    if (data.lineDiscountPercent !== null) limits.push(`up to ${pct(data.lineDiscountPercent)} discount on a line`);
    if (data.lumpSumPercent !== null) limits.push(`a Lump Sum Discount of up to ${pct(data.lumpSumPercent)} of the Total Taxable Amount`);
    if (!data.belowMsp) limits.push('no rate below a product’s MSP after the discount');
    if (limits.length === 0 && !data.productLimits) return null;
    const noun = module === 'quotations' ? 'quotation' : 'opportunity';
    // CRM-669: a product's own Maximum Discount (Own limit / No limit) replaces the role's line limit on its lines.
    const products = data.productLimits ? 'Some products have a discount limit of their own (or none), which counts on their lines instead.' : '';
    return (
        <Box
            role="note"
            sx={{
                mb: 1.5,
                px: 1.25,
                py: 1,
                display: 'flex',
                gap: 1,
                alignItems: 'flex-start',
                borderRadius: '8px',
                border: '1px solid var(--mui-palette-primary-softBorder)',
                backgroundColor: 'var(--mui-palette-primary-soft)',
                minWidth: 0,
            }}
        >
            <PercentOutlinedIcon sx={{ fontSize: 18, mt: 0.125, color: 'var(--crm-text-blue-600)', flexShrink: 0 }} />
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {limits.length > 0 ? `Discount policy for your role: ${limits.join('; ')}. ` : 'Discount policy: '}
                {products && `${products} `}
                {data.action !== 'approval'
                    ? `Over that, the ${noun} can't be saved.`
                    : module === 'opportunities'
                      ? 'Over that, you are asked to send the opportunity for approval when you change it to Closed Won.'
                      : `Over that, the ${noun} needs approval: you are asked to send it, or to change the discount.`}
            </Typography>
        </Box>
    );
}
