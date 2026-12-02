'use client';

import React from 'react';
import { Typography } from '@mui/material';
import { ScorecardValueChip } from '../common/scorecard/scorecardDisplay';
import { useScorecardValueColor } from '../common/scorecard/useScorecardValueColor';

/** Dropdown field key of the Sales Stage (form, scorecard and drawer layouts). */
export const SALES_STAGE_FIELD = 'salesStage';

/** Color of each Sales Stage: the Opportunities score card color of that stage (see useScorecardValueColor). */
export function useSalesStageColor(): (stage: string) => string | undefined {
    return useScorecardValueColor('opportunities', SALES_STAGE_FIELD);
}

/**
 * An opportunity's Sales Stage as a pill in its stage color (the list's score card color), used wherever the stage
 * is shown: list column, document details. `label` is the admin's label for the stored `stage` when it differs.
 */
export function SalesStageChip({ stage, label }: { stage: string; label?: string }) {
    const colorOf = useSalesStageColor();
    if (!stage) return <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)' }}>-</Typography>;
    // A stage no card colors (e.g. one with no score card yet) reads as a neutral pill.
    return <ScorecardValueChip label={label || stage} color={colorOf(stage) ?? 'var(--crm-slate-500)'} />;
}
