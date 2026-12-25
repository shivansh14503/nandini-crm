'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, Tooltip } from '@mui/material';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';

import { QuotationIcon } from '@/components/common/QuotationIcon';
import type { DrawerActionButtonProps } from '@/components/common/Drawer/types';
import { ROUTES } from '@/config/constants';
import { useOpportunityQuoteReadiness, usePaginatedQuotations } from '@/hooks/queries';
import { usePermissions } from '@/hooks/usePermissions';
import { QuoteReadinessList, quoteReadinessMessage } from './QuoteReadinessList';
import { useRecordEditable } from '@/components/common/RecordEditAccess';
import { isClosedStage } from '@/utils/opportunityResponseRules';

const quoteButtonSx = { fontSize: '0.78rem', textTransform: 'none', fontWeight: 700, height: 36, px: 1.8, borderRadius: '6px' } as const;

const viewQuoteSx = {
    ...quoteButtonSx,
    color: 'var(--crm-emerald-700)',
    borderColor: 'var(--mui-palette-success-softBorder)',
    backgroundColor: 'var(--mui-palette-success-soft)',
    '&:hover': { borderColor: 'var(--crm-emerald-700)', backgroundColor: 'var(--crm-emerald-100)' },
} as const;

const createQuoteSx = (ready: boolean) =>
    ({
        ...quoteButtonSx,
        color: ready ? 'var(--crm-emerald-700)' : 'var(--mui-palette-error-main)',
        borderColor: ready ? 'var(--mui-palette-success-softBorder)' : 'var(--crm-red-300)',
        backgroundColor: ready ? 'var(--mui-palette-success-soft)' : 'var(--mui-palette-error-soft)',
        '&:hover': {
            borderColor: ready ? 'var(--crm-emerald-600)' : 'var(--crm-red-500)',
            backgroundColor: ready ? 'var(--crm-emerald-100)' : 'var(--crm-red-100)',
        },
    }) as const;

/**
 * The opportunity's quote button, shared by its drawer and its record page (CRM-378): "View Quote" opens the latest
 * quotation once one exists (CRM-289); otherwise "Create Quote", red with what is still missing until the opportunity
 * is ready (CRM-279), which opens the Create Quote page. `notify` shows why a red button didn't open it. Create Quote
 * is offered only to a role that may create quotations (CRM-706), on an opportunity the user may edit (CRM-489:
 * `editable`, by default the record's RecordEditableProvider), and never on a closed deal (Sales Stage Closed Won /
 * Closed Lost, CRM-585); View Quote to anyone.
 */
export function useOpportunityQuoteAction(
    opportunityId: string | null | undefined,
    {
        enabled = true,
        notify,
        editable,
        salesStage,
    }: { enabled?: boolean; notify: (message: string) => void; editable?: boolean; salesStage?: string | null }
): DrawerActionButtonProps | null {
    const router = useRouter();
    const recordEditable = useRecordEditable();
    const { can } = usePermissions();
    const id = opportunityId || undefined;
    // The same list the API enforces: the organization's address, a line item and every required field.
    const { data: readiness } = useOpportunityQuoteReadiness(id, { enabled });
    // The opportunity's latest quotation (its newest version, revised or not): one row of its quotations, newest first.
    const { data: linkedQuotes, isPlaceholderData: quotesLoading } = usePaginatedQuotations(
        id ? { opportunityId: id, page: 1, limit: 1, sortBy: 'createdAt', sortOrder: 'desc' } : undefined,
        { enabled: Boolean(enabled && id) }
    );
    if (!id) return null;

    // While another opportunity's answer is still on screen, don't claim a quote exists.
    const latestQuote = quotesLoading ? undefined : linkedQuotes?.data?.[0];
    if (latestQuote) {
        return {
            label: 'View Quote',
            icon: <VisibilityOutlinedIcon sx={{ fontSize: 16 }} />,
            onClick: () => router.push(ROUTES.QUOTATION_DETAIL(latestQuote.id)),
            variant: 'outlined',
            tooltip: `Open ${latestQuote.quotationCode || 'the latest quotation'}`,
            sx: viewQuoteSx,
        };
    }

    if (!can('quotations', 'create') || !(editable ?? recordEditable) || isClosedStage(salesStage)) return null;

    // Red until nothing is missing; while the answer loads the button stays as it was (the Create Quote page and the
    // API check again).
    const missing = readiness?.missing ?? [];
    const ready = missing.length === 0;
    return {
        label: 'Create Quote',
        icon: <QuotationIcon sx={{ fontSize: 16 }} />,
        onClick: () => (ready ? router.push(ROUTES.OPPORTUNITY_CREATE_QUOTE(id)) : notify(quoteReadinessMessage(missing))),
        variant: 'outlined',
        tooltip: ready ? 'Create Quotation from Opportunity details' : <QuoteReadinessList missing={missing} />,
        sx: createQuoteSx(ready),
    };
}

/** The quote button as a standalone button, for the opportunity's record page header. */
export function OpportunityQuoteButton({
    opportunityId,
    salesStage,
    notify,
}: {
    opportunityId?: string | null;
    salesStage?: string | null;
    notify: (message: string) => void;
}) {
    const action = useOpportunityQuoteAction(opportunityId, { notify, salesStage });
    if (!action) return null;
    return (
        <Tooltip title={action.tooltip ?? ''}>
            {/* The span keeps the tooltip working however the button renders. */}
            <Box component="span" sx={{ display: 'inline-flex' }}>
                <Button variant="outlined" size="small" startIcon={action.icon} onClick={action.onClick} sx={action.sx}>
                    {action.label}
                </Button>
            </Box>
        </Tooltip>
    );
}
