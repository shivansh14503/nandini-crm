'use client';

import React from 'react';
import { Box, Drawer, IconButton, Tooltip, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { AuditTrailTimeline } from '@/components/common/Drawer/AuditTrailTimeline';
import type { PdfTemplateListItem } from '@/types/pdfTemplate.types';

/**
 * Right-side drawer with one PDF template's history from the audit log (created, edited, activated / deactivated,
 * set as default, duplicated…), newest first, with who and when. Full width on phones.
 */
export function PdfTemplateHistoryDrawer({ template, onClose }: { template: PdfTemplateListItem | null; onClose: () => void }) {
    return (
        <Drawer
            anchor="right"
            open={Boolean(template)}
            onClose={onClose}
            slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 }, maxWidth: '100%', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <Box
                sx={{
                    px: { xs: 2, sm: 2.5 },
                    py: 1.75,
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 1.5,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    position: 'sticky',
                    top: 0,
                    zIndex: 1,
                }}
            >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>History of changes</Typography>
                    <Typography component="h2" sx={{ fontSize: '1rem', fontWeight: 700, color: 'var(--crm-slate-900)', wordBreak: 'break-word' }}>
                        {template?.name}
                    </Typography>
                </Box>
                <Tooltip title="Close">
                    <IconButton
                        size="small"
                        onClick={onClose}
                        aria-label="Close"
                        sx={{
                            width: 34,
                            height: 34,
                            color: 'var(--mui-palette-text-secondary)',
                            '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                        }}
                    >
                        <CloseRoundedIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
            </Box>
            <Box sx={{ p: { xs: 2, sm: 2.5 } }}>{template && <AuditTrailTimeline entityType="pdf-templates" entityId={template.id} />}</Box>
        </Drawer>
    );
}
