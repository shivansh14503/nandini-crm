'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Icons
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';

import { ROUTES } from '@/config/constants';
import { PdfActionsButton } from '@/components/pdf/PdfActionsButton';
import { recordActivitiesContext } from '@/components/activities/activityLinks';
import { withListOrigin } from '@/utils/listOrigin';
import type { Lead } from '@/types/lead.types';
import { useLead } from '@/hooks/queries';
import { EntityDetailDrawer } from '@/components/common/Drawer';
import { useLayoutDrawerProps } from '@/components/common/Drawer/layout';
import { AppToast } from '@/components/common/AppToast';
import { AssignmentWhy } from '@/components/common/AssignmentWhy';
import { LEAD_FORM_TABS } from './LeadForm';
import { useLeadConvertAction } from './LeadConvertAction';

export interface LeadDetailDrawerProps {
    lead: Lead | null;
    open: boolean;
    onClose: () => void;
    onEdit?: (id: string) => void;
    onLeadUpdated?: (updatedLead: Lead) => void;
    onShowToast?: (message: string, severity?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function LeadDetailDrawer({
    lead,
    open,
    onClose,
    onEdit,
    onLeadUpdated,
    onShowToast,
}: LeadDetailDrawerProps) {
    const router = useRouter();

    const { data: freshLead } = useLead(open && lead?.id ? lead.id : undefined);

    useEffect(() => {
        if (freshLead) {
            onLeadUpdated?.(freshLead);
        }
    }, [freshLead, onLeadUpdated]);

    const [toast, setToast] = useState<{
        open: boolean;
        message: string;
        severity: 'success' | 'error' | 'info' | 'warning';
    }>({
        open: false,
        message: '',
        severity: 'error',
    });

    // Header, badges and tabs come from the Leads drawer layout (Admin › Form Customization › Drawer Layout).
    const view = useLayoutDrawerProps('leads', freshLead ?? lead, LEAD_FORM_TABS);

    const l = freshLead ?? lead;

    const triggerToast = (message: string, severity: 'success' | 'error' | 'info' | 'warning' = 'error') => {
        setToast({ open: true, message, severity });
        onShowToast?.(message, severity);
    };

    // Convert Lead / Lead Converted, the same button as on the lead's page (CRM-438).
    const convertAction = useLeadConvertAction(l, triggerToast);

    if (!l) return null;

    const handleEdit = () => {
        if (onEdit) {
            onEdit(l.id);
        } else {
            router.push(ROUTES.LEAD_EDIT(l.id));
        }
    };

    // "Why was this assigned?" (AUT-02 + F-05) under the first tab, when the rules assigned this lead.
    const firstTab = view.formTabs[0]?.id;
    const tabContents = firstTab
        ? {
              ...view.tabContents,
              [firstTab]: (
                  <>
                      {view.tabContents[firstTab]}
                      <AssignmentWhy module="leads" id={l.id} assignedTo={l.assignedTo} />
                  </>
              ),
          }
        : view.tabContents;

    return (
        <>
            <EntityDetailDrawer
            open={open}
            module="leads"
            onClose={onClose}
            title={view.title}
            subtitle={view.subtitle}
            avatarIcon={view.avatarIcon}
            avatarBg={view.avatarBg}
            verified={true}
            badges={view.badges}
            headerAside={view.headerAside}
            headerActions={{
                onEdit: handleEdit,
                onView: () => router.push(withListOrigin(ROUTES.LEAD_DETAIL(l.id))),
                custom: <PdfActionsButton module="LEAD" recordId={l.id} variant="icon" />,
            }}
            formTabs={view.formTabs}
            tabContents={tabContents}
            auditEntity={{ type: 'leads', id: l.id }}
            activities={recordActivitiesContext('leads', l)}
            emails={{ module: 'leads', id: l.id }}
            customerEmail={{ module: 'leads', id: l.id }}
            recordAudit={l}
            includeChangesTab={true}
            primaryAction={{
                label: 'Edit Lead',
                onClick: handleEdit,
                icon: <EditOutlinedIcon sx={{ fontSize: 16 }} />,
            }}
            secondaryAction={convertAction ?? undefined}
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
