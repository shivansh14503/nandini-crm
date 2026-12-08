'use client';

import React from 'react';
import { Box, Typography } from '@mui/material';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import { surfaceSx } from '@/components/settings/form-customization/builderUi';
import { QuotationDefaultsPanel } from './QuotationDefaultsPanel';

/**
 * Admin › Sales setup › Quotation Settings (admin plan SAL-01, Jira CRM-297): what new opportunities and quotations start
 * with, and each issuing company's quotation defaults and PDF template.
 */
export function QuotationSettingsView() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <RequestQuoteOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Quotation Settings
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        What new opportunities and quotations start with, and each issuing company&apos;s terms and PDF template.
                    </Typography>
                </Box>
            </Box>
            <QuotationDefaultsPanel />
        </Box>
    );
}
