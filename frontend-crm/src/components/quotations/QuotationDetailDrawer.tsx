'use client';

import React from 'react';
import { useRouter } from 'next/navigation';

import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';

import { ROUTES } from '@/config/constants';
import { recordActivitiesContext } from '@/components/activities/activityLinks';
import { withListOrigin } from '@/utils/listOrigin';
import type { Quotation } from '@/types/quotation.types';
import { useQuotation } from '@/hooks/queries';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { QUOTATION_FORM_TABS } from './CreateQuoteForm';
import { ViewOpportunityButton } from '@/components/opportunities/ViewOpportunityButton';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { QuotationVersionsLine, useQuotationRevisionRules } from './quotationRevisions';
import { StageBar } from '@/components/common/StageBar';
import { useQuotationPdfTemplate } from '@/hooks/queries/useQuotationSettings';

export interface QuotationDetailDrawerProps {
    quotation: Quotation | null;
    open: boolean;
    onClose: () => void;
    onEdit?: (id: string) => void;
    onShowToast?: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function QuotationDetailDrawer({ quotation: initialQuotation, open, onClose, onEdit }: QuotationDetailDrawerProps) {
    const router = useRouter();

    const { data: freshQuotation, isError, refetch } = useQuotation(open && initialQuotation?.id ? initialQuotation.id : undefined);
    const quotation = freshQuotation ?? initialQuotation;
    const revisions = useQuotationRevisionRules();

    // Header, badges and tabs come from the Quotations drawer layout (Admin › Form Customization › Drawer Layout).
    // A list row has no line items (CRM-159): if the record's load fails (or it is gone), its Line items say so instead of loading.
    const view = useLayoutDrawerProps('quotations', quotation, QUOTATION_FORM_TABS, { failed: freshQuotation === null || (isError && !freshQuotation), retry: () => void refetch() });
    // Prints with its issuing company's template unless the user picks another (SAL-01).
    const companyTemplateId = useQuotationPdfTemplate(quotation?.company);

    if (!quotation) return null;

    // An older version stays as it was sent (CRM-237): no Edit. Revise is for anyone who may create quotations (CRM-235).
    const superseded = revisions.isSuperseded(quotation);
    const canRevise = revisions.canRevise(quotation);

    const handleEdit = () => {
        if (onEdit) {
            onEdit(quotation.id);
        } else {
            router.push(ROUTES.QUOTATION_EDIT(quotation.id));
        }
    };

    return (
        <EntityDetailDrawer
            open={open}
            module="quotations"
            onClose={onClose}
            stageBar={<StageBar module="quotations" value={quotation.quoteStage} />}
            title={view.title}
            subtitle={view.subtitle}
            avatarIcon={view.avatarIcon}
            avatarBg={view.avatarBg}
            badges={view.badges}
            headerNote={<QuotationVersionsLine quotation={quotation} />}
            headerActions={{
                onEdit: superseded ? undefined : handleEdit,
                onView: () => router.push(withListOrigin(ROUTES.QUOTATION_DETAIL(quotation.id))),
                custom: <PdfActionsButton module="QUOTATION" recordId={quotation.id} variant="icon" preferredTemplateId={companyTemplateId} />,
            }}
            footerActions={<ViewOpportunityButton opportunityId={quotation.opportunityId} />}
            secondaryAction={
                canRevise
                    ? {
                          label: 'Revise Quotation',
                          onClick: () => router.push(ROUTES.QUOTATION_REVISE(quotation.id)),
                          icon: <ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />,
                          variant: 'outlined',
                          tooltip: 'Make the next version of this quotation (the current one stays as it is)',
                      }
                    : undefined
            }
            primaryAction={
                superseded
                    ? undefined
                    : {
                          label: 'Edit Quotation',
                          onClick: handleEdit,
                          icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />,
                      }
            }
            formTabs={view.formTabs}
            tabContents={view.tabContents}
            auditEntity={{ type: 'quotations', id: quotation.id }}
            activities={recordActivitiesContext('quotations', quotation)}
            recordAudit={quotation}
            includeChangesTab={true}
        />
    );
}

export default QuotationDetailDrawer;
