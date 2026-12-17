'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@mui/material';
import IntegrationInstructionsOutlinedIcon from '@mui/icons-material/IntegrationInstructionsOutlined';

import { sameOption } from '@/components/common/filterPills/useDropdownPillOptions';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import { DEV_PROJECT_SALES_STAGES } from '@/types/opportunity.types';
import { useRecordEditable } from '@/components/common/RecordEditAccess';

const buttonSx = {
    fontSize: '0.82rem',
    textTransform: 'none',
    fontWeight: 700,
    height: 36,
    px: 1.8,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

/** Whether an opportunity at this Sales Stage offers "Create Development Project" (PO, Advance Received; CRM-585). */
export const offersDevProject = (salesStage: string | null | undefined) => DEV_PROJECT_SALES_STAGES.some((stage) => sameOption(salesStage, stage));

/**
 * "Create Development Project" on a won opportunity (owner's answer Q2, CRM-315): opens the New Development Project form
 * filled in from it. Shown only at Sales Stage PO or Advance Received (never on a closed deal, CRM-585), to roles that may create projects.
 */
export function CreateDevProjectButton({ opportunityId, salesStage }: { opportunityId?: string | null; salesStage?: string | null }) {
    const router = useRouter();
    const { can } = usePermissions();
    // Only from an opportunity the user may edit (CRM-489).
    const editable = useRecordEditable();
    if (!editable || !opportunityId || !offersDevProject(salesStage) || !can('development-projects', 'create')) return null;
    return (
        <Button
            variant="outlined"
            size="small"
            startIcon={<IntegrationInstructionsOutlinedIcon sx={{ fontSize: 16 }} />}
            onClick={() => router.push(ROUTES.DEVELOPMENT_PROJECT_FROM_OPPORTUNITY(opportunityId))}
            sx={buttonSx}
        >
            Create Development Project
        </Button>
    );
}
