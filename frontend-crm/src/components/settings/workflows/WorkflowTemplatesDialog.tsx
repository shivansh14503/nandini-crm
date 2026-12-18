'use client';

import React from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogActions, DialogContent, DialogTitle, Skeleton, Typography, useMediaQuery, useTheme } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useWorkflowTemplates } from '@/hooks/queries/useWorkflows';
import type { WorkflowModule, WorkflowTemplate } from '@/types/workflow.types';
import { moduleTitle, smallText } from './workflowUi';

/** "From a template" (CRM-637): the module's ready-made rules; picking one opens it in the rule editor, unsaved. */
export function WorkflowTemplatesDialog({ module, onPick, onClose }: { module: WorkflowModule; onPick: (template: WorkflowTemplate) => void; onClose: () => void }) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const templates = useWorkflowTemplates(module, true);
    return (
        <Dialog open onClose={onClose} fullScreen={phone} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>Start from a template</DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography sx={smallText}>Pick a ready-made {moduleTitle(module).toLowerCase()} rule. It opens in the editor to change as you like; nothing is saved until you save it.</Typography>
                {templates.isLoading ? (
                    <Skeleton variant="rounded" height={160} />
                ) : templates.isError ? (
                    <Alert severity="error">{errorMessage(templates.error, 'Could not load the templates.')}</Alert>
                ) : (
                    (templates.data ?? []).map((t) => (
                        <ButtonBase
                            key={t.key}
                            onClick={() => onPick(t)}
                            sx={{
                                display: 'block',
                                textAlign: 'left',
                                p: 1.5,
                                borderRadius: '10px',
                                border: '1px solid var(--mui-palette-border-main)',
                                backgroundColor: 'var(--mui-palette-background-paper)',
                                transition: 'all 0.15s ease',
                                '&:hover, &.Mui-focusVisible': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)' },
                            }}
                        >
                            <Box sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{t.name}</Box>
                            <Box sx={{ ...smallText, mt: 0.25 }}>{t.description}</Box>
                        </ButtonBase>
                    ))
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                    Cancel
                </Button>
            </DialogActions>
        </Dialog>
    );
}
