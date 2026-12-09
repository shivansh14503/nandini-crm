'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

// Icons
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { QuotationIcon } from '@/components/common/QuotationIcon';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';

import { ROUTES } from '@/config/constants';
import { recordActivitiesContext } from '@/components/activities/activityLinks';
import { withListOrigin } from '@/utils/listOrigin';
import type { Opportunity } from '@/types/opportunity.types';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { AppToast } from '@/components/common/AppToast';
import { useOpportunity, useOpportunityQuoteReadiness, usePaginatedQuotations } from '@/hooks/queries';
import { OPPORTUNITY_FORM_TABS } from './OpportunityForm';
import { QuoteReadinessList, quoteReadinessMessage } from './QuoteReadinessList';
import { CreateDevProjectButton } from '@/components/development-projects/CreateDevProjectButton';

const quoteButtonSx = { fontSize: '0.78rem', textTransform: 'none', fontWeight: 700, height: 36, px: 1.8, borderRadius: '6px' } as const;

export interface OpportunityDetailDrawerProps {
    opportunity: Opportunity | null;
    open: boolean;
    onClose: () => void;
    onEdit?: (id: string) => void;
    onShowToast?: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function OpportunityDetailDrawer({
    opportunity,
    open,
    onClose,
    onEdit,
    onShowToast,
}: OpportunityDetailDrawerProps) {
    const router = useRouter();

    const { data: freshOpp, isError, refetch } = useOpportunity(open && opportunity?.id ? opportunity.id : undefined);
    const opp = freshOpp ?? opportunity;

    // Header, badges and tabs come from the Opportunities drawer layout (Admin › Form Customization › Drawer Layout).
    // A list row has no line items (CRM-159): if the record's load fails (or it is gone), its Line items say so instead of loading.
    const view = useLayoutDrawerProps('opportunities', opp, OPPORTUNITY_FORM_TABS, { failed: freshOpp === null || (isError && !freshOpp), retry: () => void refetch() });

    // What the opportunity still needs before Create Quote (CRM-279): its organization's address, a line item and
    // every required field. The same list the API enforces.
    const { data: readiness } = useOpportunityQuoteReadiness(opp?.id, { enabled: open });
    // The opportunity's latest quotation (its newest version, revised or not): one row of its quotations, newest first.
    const { data: linkedQuotes, isPlaceholderData: quotesLoading } = usePaginatedQuotations(
        opp?.id ? { opportunityId: opp.id, page: 1, limit: 1, sortBy: 'createdAt', sortOrder: 'desc' } : undefined,
        { enabled: Boolean(open && opp?.id) }
    );

    const [toast, setToast] = useState<{
        open: boolean;
        message: string;
        severity: 'success' | 'error' | 'info' | 'warning';
    }>({
        open: false,
        message: '',
        severity: 'error',
    });

    if (!opp) return null;

    const triggerToast = (
        message: string,
        severity: 'success' | 'error' | 'info' | 'warning' = 'error'
    ) => {
        setToast({ open: true, message, severity });
        onShowToast?.(message, severity);
    };

    // Red until nothing is missing; while the answer loads the button stays as it was (the Create Quote page and the
    // API check again).
    const quoteMissing = readiness?.missing ?? [];
    const quoteReady = quoteMissing.length === 0;

    // Jira CRM-289: once a quotation exists the button is "View Quote" and opens the latest one. While another
    // opportunity's answer is still on screen, don't claim a quote exists.
    const latestQuote = quotesLoading ? undefined : linkedQuotes?.data?.[0];

    const handleCreateQuote = () => {
        if (!quoteReady) {
            triggerToast(quoteReadinessMessage(quoteMissing), 'error');
            return;
        }

        router.push(ROUTES.OPPORTUNITY_CREATE_QUOTE(opp.id));
    };

    const handleEdit = () => {
        if (onEdit) {
            onEdit(opp.id);
        } else {
            router.push(ROUTES.OPPORTUNITY_EDIT(opp.id));
        }
    };

    return (
        <>
            <EntityDetailDrawer
            open={open}
            module="opportunities"
            onClose={onClose}
            title={view.title}
            subtitle={view.subtitle}
            avatarIcon={view.avatarIcon}
            avatarBg={view.avatarBg}
            badges={view.badges}
            headerActions={{
                onEdit: handleEdit,
                onView: () => router.push(withListOrigin(ROUTES.OPPORTUNITY_DETAIL(opp.id))),
            }}
            formTabs={view.formTabs}
            tabContents={view.tabContents}
            auditEntity={{ type: 'opportunities', id: opp.id }}
            activities={recordActivitiesContext('opportunities', opp)}
            emails={{ module: 'opportunities', id: opp.id }}
            customerEmail={{ module: 'opportunities', id: opp.id }}
            recordAudit={opp}
            includeChangesTab={true}
            footerActions={<CreateDevProjectButton opportunityId={opp.id} salesStage={opp.salesStage} />}
            primaryAction={{
                label: 'Edit Opportunity',
                onClick: handleEdit,
                icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />,
            }}
            secondaryAction={latestQuote ? {
                label: 'View Quote',
                icon: <VisibilityOutlinedIcon sx={{ fontSize: 16 }} />,
                onClick: () => router.push(ROUTES.QUOTATION_DETAIL(latestQuote.id)),
                variant: 'outlined',
                tooltip: `Open ${latestQuote.quotationCode || 'the latest quotation'}`,
                sx: {
                    ...quoteButtonSx,
                    color: 'var(--crm-emerald-700)',
                    borderColor: 'var(--mui-palette-success-softBorder)',
                    backgroundColor: 'var(--mui-palette-success-soft)',
                    '&:hover': { borderColor: 'var(--crm-emerald-700)', backgroundColor: 'var(--crm-emerald-100)' },
                },
            } : {
                label: 'Create Quote',
                icon: <QuotationIcon sx={{ fontSize: 16 }} />,
                onClick: handleCreateQuote,
                variant: 'outlined',
                tooltip: quoteReady ? 'Create Quotation from Opportunity details' : <QuoteReadinessList missing={quoteMissing} />,
                sx: {
                    ...quoteButtonSx,
                    color: quoteReady ? 'var(--crm-emerald-700)' : 'var(--mui-palette-error-main)',
                    borderColor: quoteReady ? 'var(--mui-palette-success-softBorder)' : 'var(--crm-red-300)',
                    backgroundColor: quoteReady ? 'var(--mui-palette-success-soft)' : 'var(--mui-palette-error-soft)',
                    '&:hover': {
                        borderColor: quoteReady ? 'var(--crm-emerald-600)' : 'var(--crm-red-500)',
                        backgroundColor: quoteReady ? 'var(--crm-emerald-100)' : 'var(--crm-red-100)',
                    },
                },
            }}
        />
        <AppToast
            open={toast.open}
            message={toast.message}
            severity={toast.severity}
            onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        />
    </>
    );
}
