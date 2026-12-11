'use client';

import React, { useMemo, useState } from 'react';
import { Badge, Box, Button, Popover, Tooltip, Typography } from '@mui/material';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import TaskAltRoundedIcon from '@mui/icons-material/TaskAltRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { validateConditions, type ConditionGroup } from '@/lib/conditions/conditions';
import { preflight, registryRefsOf, showRuleFields, showRulesOf, type DocumentIssue, type PdfDocument, type PreflightIssue } from '@/lib/pdf-document';
import type { PdfFieldRegistry } from '@/types/pdfTemplate.types';
import { useBuilder, useBuilderEnv } from './state/builderState';

/** The template's issues: the document library's checks plus the show / hide rules' conditions (the server refuses both kinds of error). */
function issuesOf(doc: PdfDocument, registry: PdfFieldRegistry): PreflightIssue[] {
    const fields = showRuleFields(registry.fields);
    const ruleErrors = showRulesOf(doc).flatMap(({ rule, path }) => validateConditions(rule.when as ConditionGroup, fields).map((problem): DocumentIssue => ({ path, message: `Show / hide rule: ${problem.message}` })));
    return preflight(doc, registryRefsOf(registry), ruleErrors);
}

/**
 * Preflight (CRM-421): a toolbar button counting what is wrong (errors, which the server refuses on save) or doubtful
 * (warnings) in the template, and the list behind it. A click on an issue selects the section or block it is about.
 */
export function PreflightButton() {
    const { doc, select } = useBuilder();
    const { registry } = useBuilderEnv();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const issues = useMemo(() => issuesOf(doc, registry), [doc, registry]);
    const errors = issues.filter((issue) => issue.severity === 'error').length;
    const summary = issues.length === 0 ? 'No issues found' : `${errors ? `${errors} error${errors === 1 ? '' : 's'}` : ''}${errors && issues.length > errors ? ', ' : ''}${issues.length > errors ? `${issues.length - errors} warning${issues.length - errors === 1 ? '' : 's'}` : ''}`;

    return (
        <>
            <Tooltip title={`Check the template before publishing: ${summary.toLowerCase()}`} arrow>
                <Badge badgeContent={issues.length} color={errors ? 'error' : 'warning'} overlap="rectangular" sx={{ '& .MuiBadge-badge': { fontSize: '0.64rem', minWidth: 16, height: 16 } }}>
                    <Button
                        variant="outlined"
                        size="small"
                        aria-label={`Check: ${summary}`}
                        aria-haspopup="dialog"
                        startIcon={<FactCheckOutlinedIcon sx={{ fontSize: 18 }} />}
                        onClick={(e) => setAnchor(e.currentTarget)}
                        sx={{ ...secondaryButtonSx, height: 34 }}
                    >
                        Check
                    </Button>
                </Badge>
            </Tooltip>
            <Popover
                open={Boolean(anchor)}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 0.5, width: 380, maxWidth: 'calc(100vw - 24px)', maxHeight: 'min(70vh, 520px)', borderRadius: '12px', display: 'flex', flexDirection: 'column' } } }}
            >
                <Box sx={{ px: 2, py: 1.25, borderBottom: '1px solid var(--mui-palette-border-main)' }}>
                    <Typography sx={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Template check</Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                        {issues.length === 0 ? 'Nothing to fix.' : `${summary}. Errors must be fixed before the template can be saved; warnings print, but maybe not as you meant.`}
                    </Typography>
                </Box>
                {issues.length === 0 ? (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 2 }}>
                        <TaskAltRoundedIcon sx={{ fontSize: 20, color: 'var(--mui-palette-success-main)' }} />
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-primary)' }}>No issues found in this template.</Typography>
                    </Box>
                ) : (
                    <Box component="ul" sx={{ m: 0, p: 0.75, listStyle: 'none', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                        {issues.map((issue, i) => {
                            const part = issue.part;
                            const Icon = issue.severity === 'error' ? ErrorOutlineRoundedIcon : WarningAmberRoundedIcon;
                            return (
                                <Box component="li" key={i}>
                                    <Box
                                        component={part ? 'button' : 'div'}
                                        {...(part
                                            ? {
                                                  type: 'button',
                                                  onClick: () => {
                                                      select({ kind: part.kind, id: part.id });
                                                      setAnchor(null);
                                                  },
                                              }
                                            : {})}
                                        sx={{
                                            width: '100%',
                                            display: 'flex',
                                            alignItems: 'flex-start',
                                            gap: 1,
                                            p: 1,
                                            minHeight: 40,
                                            border: 0,
                                            borderRadius: '8px',
                                            background: 'transparent',
                                            textAlign: 'left',
                                            font: 'inherit',
                                            cursor: part ? 'pointer' : 'default',
                                            ...(part ? { '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-primary-soft)', outline: 'none' } } : {}),
                                        }}
                                    >
                                        <Icon sx={{ fontSize: 18, mt: '1px', flexShrink: 0, color: issue.severity === 'error' ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-warning-main)' }} />
                                        <Box sx={{ minWidth: 0 }}>
                                            {part && <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>{part.name}</Typography>}
                                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-primary)', overflowWrap: 'anywhere' }}>{issue.message}</Typography>
                                        </Box>
                                    </Box>
                                </Box>
                            );
                        })}
                    </Box>
                )}
            </Popover>
        </>
    );
}
