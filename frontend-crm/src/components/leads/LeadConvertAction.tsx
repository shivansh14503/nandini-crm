'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Box, Button, Tooltip } from '@mui/material';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import PublishedWithChangesIcon from '@mui/icons-material/PublishedWithChanges';

import type { DrawerActionButtonProps } from '@/components/common/Drawer/types';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { Lead } from '@/types/lead.types';

type Notify = (message: string, severity: 'error' | 'info') => void;

/** What the Convert Lead button reads from a lead: its id, organisation, status and the owner fields the role check uses. */
export type ConvertibleLead = Pick<Lead, 'id' | 'organizationName' | 'status' | 'assignedTo' | 'createdBy'>;

// Company-logo green in both themes; red while the lead has no organisation to convert to.
const convertLeadSx = (green: boolean) =>
    ({
        fontSize: '0.78rem',
        textTransform: 'none',
        fontWeight: 700,
        height: 36,
        px: 1.8,
        borderRadius: '6px',
        color: green ? 'var(--crm-logo-green-text)' : 'var(--mui-palette-error-main)',
        borderColor: green ? 'var(--crm-logo-green-border)' : 'var(--crm-red-300)',
        backgroundColor: green ? 'var(--crm-logo-green-soft)' : 'var(--mui-palette-error-soft)',
        '&:hover': {
            borderColor: green ? 'var(--crm-logo-green-border-hover)' : 'var(--crm-red-500)',
            backgroundColor: green ? 'var(--crm-logo-green-soft-hover)' : 'var(--crm-red-100)',
        },
    }) as const;

/**
 * The lead's Convert Lead button, shared by its drawer and its record page (CRM-438): opens the Convert Lead page,
 * red with the reason while the lead has no Organisation Name, and "Lead Converted" once it is converted. Hidden
 * from a role that can't convert an open lead. `notify` shows why a click didn't open the page.
 */
export function useLeadConvertAction(lead: ConvertibleLead | null | undefined, notify: Notify): DrawerActionButtonProps | null {
    const router = useRouter();
    const permissions = usePermissions();
    if (!lead?.id) return null;

    const hasOrg = Boolean(lead.organizationName && lead.organizationName.trim().length > 0);
    const isConverted = lead.status === 'Converted';
    // Admin › Roles: converting edits the lead and creates an opportunity.
    const canConvert = permissions.canRecord('leads', 'edit', lead) && permissions.can('opportunities', 'create');
    if (!isConverted && !canConvert) return null;

    return {
        label: isConverted ? 'Lead Converted' : 'Convert Lead',
        icon: isConverted ? (
            <CheckCircleOutlinedIcon sx={{ fontSize: 16, color: 'var(--crm-logo-green-text)' }} />
        ) : (
            <PublishedWithChangesIcon sx={{ fontSize: 16 }} />
        ),
        onClick: () => {
            if (!hasOrg) return notify('Organisation Name is required.', 'error');
            if (isConverted) return notify('This lead has already been converted.', 'info');
            router.push(ROUTES.LEAD_CONVERT(lead.id));
        },
        variant: 'outlined',
        tooltip: !hasOrg
            ? 'Organisation Name is required to convert lead'
            : isConverted
              ? 'Lead has already been converted'
              : 'Convert Lead to Organization & Contact',
        sx: convertLeadSx(isConverted || hasOrg),
    };
}

/** The Convert Lead button as a standalone button, for the lead's record page header. */
export function LeadConvertButton({ lead, notify }: { lead?: ConvertibleLead | null; notify: Notify }) {
    const action = useLeadConvertAction(lead, notify);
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
