'use client';

import React from 'react';
import { Alert, Button } from '@mui/material';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';

import type { Quotation } from '@/types/quotation.types';
import { versionLabel } from './quotationRevisions';

/** "Revise Quotation" on the quotation's page, beside Edit (Jira CRM-235): outlined toolbar button. */
export function ReviseQuotationButton({ onClick }: { onClick: () => void }) {
    return (
        <Button
            variant="outlined"
            size="small"
            onClick={onClick}
            startIcon={<ContentCopyOutlinedIcon sx={{ fontSize: 16 }} />}
            sx={{
                height: 36,
                px: 1.75,
                borderRadius: '8px',
                textTransform: 'none',
                fontWeight: 600,
                fontSize: '0.82rem',
                whiteSpace: 'nowrap',
                border: '1px solid var(--mui-palette-border-main)',
                color: 'var(--crm-slate-700)',
                backgroundColor: 'var(--mui-palette-background-paper)',
                transition: 'all 0.15s ease',
                '&:hover': {
                    borderColor: 'var(--crm-blue-300)',
                    backgroundColor: 'var(--mui-palette-primary-soft)',
                    color: 'var(--crm-text-blue-700)',
                },
            }}
        >
            Revise Quotation
        </Button>
    );
}

/** The revise form's note: which version is being revised and what happens on save. */
export function RevisionBanner({ quotation, fromOpportunity }: { quotation: Pick<Quotation, 'quotationCode' | 'revisionNumber'>; fromOpportunity: boolean }) {
    return (
        <Alert severity="info" sx={{ mb: 1.5, borderRadius: '10px' }}>
            You are revising <strong>{quotation.quotationCode}</strong> ({versionLabel(quotation.revisionNumber)}). Saving creates the next version
            (R{(quotation.revisionNumber ?? 0) + 1}) as a new quotation and moves this one to Revised; it stays as it was sent.
            {fromOpportunity ? ' Line items and Product Category are taken from the opportunity as it is now.' : ''}
        </Alert>
    );
}
