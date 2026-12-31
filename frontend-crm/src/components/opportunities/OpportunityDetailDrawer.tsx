'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

// Icons
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { withListOrigin } from '@/utils/listOrigin';
import type { Opportunity } from '@/types/opportunity.types';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useDrawerLayout, useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { layoutUsesBilling } from '@/lib/drawer-layout';
import { useWithBillingValues } from '@/components/sub-opportunities/opportunityBillingValues';
import { AppToast } from '@/components/common/AppToast';
import { useOpportunity } from '@/hooks/queries';
import { OPPORTUNITY_FORM_TABS } from './opportunityFormTabs';
import { useOpportunityQuoteAction } from './OpportunityQuoteAction';
import { ParentLockedNotice } from './ParentLockedNotice';
import { CreateDevProjectButton } from '@/components/development-projects/CreateDevProjectButton';
import { CreateSubOpportunityButton } from '@/components/sub-opportunities/OpportunityBilling';
import { usePermissions } from '@/hooks/usePermissions';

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
    // Its Billing summary (sub-opportunity numbers, Billing Status, amounts, the Sub-opportunities block, CRM-633) loads
    // only while its drawer layout shows any of it.
    const { layout } = useDrawerLayout('opportunities');
    const opp = useWithBillingValues(freshOpp ?? opportunity, open && layoutUsesBilling(layout));

    // Header, badges and tabs come from the Opportunities drawer layout (Admin › Form Customization › Drawer Layout).
    // A list row has no line items (CRM-159): if the record's load fails (or it is gone), its Line items say so instead of loading.
    const view = useLayoutDrawerProps('opportunities', opp, OPPORTUNITY_FORM_TABS, { failed: freshOpp === null || (isError && !freshOpp), retry: () => void refetch() });

    const [toast, setToast] = useState<{
        open: boolean;
        message: string;
        severity: 'success' | 'error' | 'info' | 'warning';
    }>({
        open: false,
        message: '',
        severity: 'error',
    });
    const triggerToast = (
        message: string,
        severity: 'success' | 'error' | 'info' | 'warning' = 'error'
    ) => {
        setToast({ open: true, message, severity });
        onShowToast?.(message, severity);
    };

    // Create Quote / View Quote, shared with the opportunity's record page (CRM-378).
    // Create Quote only on an open opportunity the user may edit (CRM-489, CRM-585); View Quote to anyone who opens it.
    const { canRecord, parentLocked } = usePermissions();
    const quoteAction = useOpportunityQuoteAction(opp?.id, {
        enabled: open,
        editable: canRecord('opportunities', 'edit', opp),
        salesStage: opp?.salesStage,
        notify: (message) => triggerToast(message, 'error'),
    });

    if (!opp) return null;
    // It has a sub-opportunity and the role may not edit it any more (CRM-694): no Edit, everything else stays.
    const locked = parentLocked(opp);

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
                onEdit: locked ? undefined : handleEdit,
                onView: () => router.push(withListOrigin(ROUTES.OPPORTUNITY_DETAIL(opp.id))),
                custom: <PdfActionsButton module="OPPORTUNITY" recordId={opp.id} variant="icon" />,
            }}
            formTabs={view.formTabs}
            tabContents={view.tabContents}
            auditEntity={{ type: 'opportunities', id: opp.id }}
            customerEmail={{ module: 'opportunities', id: opp.id }}
            recordAudit={opp}
            includeChangesTab={true}
            footerActions={
                <>
                    <CreateDevProjectButton opportunityId={opp.id} salesStage={opp.salesStage} />
                    <CreateSubOpportunityButton opportunity={opp} />
                </>
            }
            notice={locked && <ParentLockedNotice />}
            primaryAction={
                locked
                    ? undefined
                    : {
                          label: 'Edit Opportunity',
                          onClick: handleEdit,
                          icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />,
                      }
            }
            secondaryAction={quoteAction ?? undefined}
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
