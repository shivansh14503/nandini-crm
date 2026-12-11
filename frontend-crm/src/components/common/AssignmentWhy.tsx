'use client';

import React, { useState } from 'react';
import { Box, ButtonBase, Collapse, Typography } from '@mui/material';
import AltRouteRoundedIcon from '@mui/icons-material/AltRouteRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { useAssignmentWhy } from '@/hooks/queries/useAutoAssignment';
import type { AutoAssignModule } from '@/types/autoAssignment.types';
import { fmtInstant } from '@/utils/formats';
import { AssignmentExplanation, personName } from './AssignmentExplanation';

/**
 * "Why was this assigned?" (AUT-02 + F-05) on a record drawer: the record's latest auto-assignment, folded, with each
 * rule the engine tried. Shows nothing when no rule ever assigned the record.
 */
export function AssignmentWhy({ module, id, assignedTo }: { module: AutoAssignModule; id: string | null | undefined; assignedTo?: string | null }) {
    const why = useAssignmentWhy(module, id);
    const [open, setOpen] = useState(false);
    const run = why.data;
    if (!run) return null;
    return (
        <Box sx={{ mx: { xs: 1.5, md: 2 }, my: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-paper)', minWidth: 0 }}>
            <ButtonBase
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                sx={{
                    width: '100%',
                    minHeight: 44,
                    px: 1.5,
                    py: 1,
                    gap: 1,
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    borderRadius: '10px',
                    color: 'var(--crm-slate-900)',
                    transition: 'background-color 0.15s ease',
                    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                }}
            >
                <AltRouteRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-primary-main)' }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'inherit' }}>Why was this assigned?</Typography>
                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>Auto-assigned {fmtInstant(run.at)}</Typography>
                </Box>
                <ExpandMoreRoundedIcon sx={{ fontSize: 20, color: 'var(--mui-palette-text-secondary)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
            </ButtonBase>
            <Collapse in={open} unmountOnExit>
                <Box sx={{ px: 1.5, pb: 1.5 }}>
                    {assignedTo && run.result && assignedTo.toLowerCase() !== run.result.toLowerCase() && (
                        <Typography sx={{ mb: 1, fontSize: '0.78rem', color: 'var(--crm-amber-700)', overflowWrap: 'anywhere' }}>
                            Reassigned by hand since: it is now with {personName(assignedTo)}.
                        </Typography>
                    )}
                    <AssignmentExplanation
                        explanation={{
                            outcome: run.outcome,
                            username: run.result,
                            team: run.detail?.team ?? null,
                            ruleName: run.ruleName,
                            trials: run.detail?.trials ?? [],
                            businessOpen: run.detail?.businessOpen ?? null,
                            fallback: run.detail?.fallback ?? null,
                        }}
                    />
                </Box>
            </Collapse>
        </Box>
    );
}
