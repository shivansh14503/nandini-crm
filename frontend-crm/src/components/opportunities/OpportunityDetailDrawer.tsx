'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

// Icons
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';

import { ROUTES } from '@/config/constants';
import { recordActivitiesContext } from '@/components/activities/activityLinks';
import { withListOrigin } from '@/utils/listOrigin';
import type { Opportunity } from '@/types/opportunity.types';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { AppToast } from '@/components/common/AppToast';
import { useOpportunity, useOpportunityQuoteReadiness, usePaginatedQuotations } from '@/hooks/queries';
import { OPPORTUNITY_FORM_TABS } from './OpportunityForm';
import { useQuotationRevisionRules } from '@/components/quotations/quotationRevisions';
import { opportunityChangedSinceQuote } from './opportunityQuoteRevision';
import { QuoteReadinessList, quoteReadinessMessage } from './QuoteReadinessList';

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
    // Whether a quotation exists, and its latest one: one row of the opportunity's quotations, newest first (total =
    // how many).
    const { data: linkedQuotes, isPlaceholderData: quotesLoading } = usePaginatedQuotations(
        opp?.id ? { opportunityId: opp.id, page: 1, limit: 1, sortBy: 'createdAt', sortOrder: 'desc' } : undefined,
        { enabled: Boolean(open && opp?.id) }
    );
    const revisionRules = useQuotationRevisionRules();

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

    // While another opportunity's answer is still on screen, don't claim a quote exists.
    const isQuoteCreated = !quotesLoading && (linkedQuotes?.total ?? linkedQuotes?.data?.length ?? 0) > 0;
    // Jira CRM-250: once the opportunity is edited after its latest quotation, "Quote Created" turns into "Revise
    // Quote", which makes the next version of that quotation with the opportunity's line items and Product Category.
    const latestQuote = isQuoteCreated ? linkedQuotes?.data?.[0] : undefined;
    const canReviseQuote = Boolean(latestQuote && revisionRules.canRevise(latestQuote) && opportunityChangedSinceQuote(opp, latestQuote));
    const quoteButton = !isQuoteCreated ? 'create' : canReviseQuote ? 'revise' : 'created';

    const handleCreateQuote = () => {
        if (quoteButton === 'revise' && latestQuote) {
            router.push(ROUTES.QUOTATION_REVISE(latestQuote.id, true));
            return;
        }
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
            recordAudit={opp}
            includeChangesTab={true}
            primaryAction={{
                label: 'Edit Opportunity',
                onClick: handleEdit,
                icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />,
            }}
            secondaryAction={quoteButton === 'revise' ? {
                label: 'Revise Quote',
                icon: <ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />,
                onClick: handleCreateQuote,
                variant: 'outlined',
                tooltip: `The opportunity changed after ${latestQuote?.quotationCode ?? 'its latest quotation'}: make its next version with the current line items`,
                sx: { fontSize: '0.78rem', fontWeight: 700, height: 36, px: 1.8, borderRadius: '6px' },
            } : {
                label: isQuoteCreated ? 'Quote Created' : 'Create Quote',
                icon: isQuoteCreated ? (
                    <CheckCircleOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-emerald-600)' }} />
                ) : (
                    <RequestQuoteOutlinedIcon sx={{ fontSize: 16 }} />
                ),
                onClick: handleCreateQuote,
                variant: 'outlined',
                tooltip: !quoteReady
                    ? <QuoteReadinessList missing={quoteMissing} />
                    : isQuoteCreated
                    ? 'Quotation already created for this opportunity'
                    : 'Create Quotation from Opportunity details',
                sx: {
                    fontSize: '0.78rem',
                    textTransform: 'none',
                    fontWeight: 700,
                    height: 36,
                    px: 1.8,
                    borderRadius: '6px',
                    color: isQuoteCreated ? 'var(--crm-emerald-700)' : quoteReady ? 'var(--crm-emerald-700)' : 'var(--mui-palette-error-main)',
                    borderColor: isQuoteCreated ? 'var(--mui-palette-success-softBorder)' : quoteReady ? 'var(--mui-palette-success-softBorder)' : 'var(--crm-red-300)',
                    backgroundColor: isQuoteCreated ? 'var(--mui-palette-success-soft)' : quoteReady ? 'var(--mui-palette-success-soft)' : 'var(--mui-palette-error-soft)',
                    '&:hover': {
                        borderColor: isQuoteCreated ? 'var(--crm-emerald-700)' : quoteReady ? 'var(--crm-emerald-600)' : 'var(--crm-red-500)',
                        backgroundColor: isQuoteCreated ? 'var(--crm-emerald-100)' : quoteReady ? 'var(--crm-emerald-100)' : 'var(--crm-red-100)',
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
