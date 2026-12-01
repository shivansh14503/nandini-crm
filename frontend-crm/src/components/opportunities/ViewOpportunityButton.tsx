'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@mui/material';
import TrendingUpOutlinedIcon from '@mui/icons-material/TrendingUpOutlined';

import { ROUTES } from '@/config/constants';
import { withListOrigin } from '@/utils/listOrigin';

/** Solid Opportunities module color (violet), so the button reads as "go to the opportunity". */
const VIEW_OPPORTUNITY_SX = {
    fontSize: '0.82rem',
    textTransform: 'none',
    fontWeight: 700,
    height: 36,
    px: 1.8,
    borderRadius: '8px',
    color: '#ffffff',
    background: 'var(--crm-module-opportunities-fill)',
    boxShadow: 'none',
    transition: 'all 0.15s ease',
    '&:hover': {
        color: '#ffffff',
        background: 'var(--crm-module-opportunities-fill-hover)',
        boxShadow: '0 4px 14px color-mix(in srgb, var(--crm-module-opportunities-fill) 35%, transparent)',
    },
} as const;

/**
 * "View Opportunity" footer button for drawers of records linked to an opportunity (quotations, contracts,
 * documents). Pass it as `footerActions`; renders nothing when the record has no linked opportunity.
 */
export function ViewOpportunityButton({ opportunityId }: { opportunityId?: string | null }) {
    const router = useRouter();
    if (!opportunityId) return null;
    return (
        <Button
            variant="contained"
            size="small"
            startIcon={<TrendingUpOutlinedIcon sx={{ fontSize: 16 }} />}
            onClick={() => router.push(withListOrigin(ROUTES.OPPORTUNITY_DETAIL(opportunityId)))}
            sx={VIEW_OPPORTUNITY_SX}
        >
            View Opportunity
        </Button>
    );
}

export default ViewOpportunityButton;
